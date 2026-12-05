import { cardLast4, ExtractionError, renderRequest } from "@receipts/extractor";
import {
	type CheckName,
	GROUNDED_FIELDS,
	type Grounding,
	type ImageMimeType,
	type Receipt,
	type RunStatus,
	StoredAmount,
	StoredDate,
	SUPPORTED_MIME_TYPES,
} from "@receipts/schemas";
import { and, eq, isNull, lt, or, type SQL, sql } from "drizzle-orm";
import { fromDrizzle, type Job, type PgBoss } from "pg-boss";
import { claudeImage } from "./claude-image";
import { CLEANUP_QUEUE, type CleanupJob, runCleanupJob } from "./cleanup";
import type { Tx } from "./db/client";
import { documents, extractionRuns, receipts } from "./db/schema";
import type { Deps } from "./deps";
import {
	currentTraceId,
	llmInput,
	llmOutput,
	OI_SPAN_KIND,
	withSpan,
} from "./telemetry";

// The first queue, "extract", has the standard policy, and pg-boss cannot
// change a queue's policy after creation. Runs left queued on it are picked up
// by requeueStrandedRuns when a worker starts.
export const EXTRACT_QUEUE = "extract-run";
// Jobs that were active or in retry on the old queue at the rename belong to
// runs marked running, which requeueStrandedRuns skips until they go stale, so
// a worker still drains it. Remove this once the old queue holds no jobs.
export const LEGACY_EXTRACT_QUEUE = "extract";
const EXTRACT_QUEUE_POLICY = "short";
export const RETRY_LIMIT = 2;
export const JOB_EXPIRY_SECONDS = 15 * 60;

export async function createExtractQueue(boss: PgBoss) {
	await boss.createQueue(EXTRACT_QUEUE, { policy: EXTRACT_QUEUE_POLICY });
	const queue = await boss.getQueue(EXTRACT_QUEUE);
	if (queue?.policy !== EXTRACT_QUEUE_POLICY)
		throw new Error(
			`queue ${EXTRACT_QUEUE} has policy ${queue?.policy}, expected ${EXTRACT_QUEUE_POLICY}`,
		);
}

// The short policy keeps at most one created job per singletonKey, so a
// retried upload, a rerun, or a requeue adds no second job while the first
// waits. It does not dedupe against a job already active or in retry, so a
// run can have two live jobs. processExtract lets one of them hold the run.
export async function sendExtractJob(boss: PgBoss, tx: Tx, runId: string) {
	await boss.send(
		EXTRACT_QUEUE,
		{ runId },
		{
			retryLimit: RETRY_LIMIT,
			expireInSeconds: JOB_EXPIRY_SECONDS,
			singletonKey: runId,
			db: fromDrizzle(tx, sql),
		},
	);
}

// A worker killed mid-run, or a final attempt that outlived its job, leaves a
// run marked running with no job left to finish it. No live attempt can have
// started before the job expiry, so such a run is queued again.
export async function requeueStrandedRuns(deps: Deps) {
	await deps.db.transaction(async (tx) => {
		await tx
			.update(extractionRuns)
			.set({
				status: "queued",
				queuedAt: sql`now()`,
				attempt: sql`${extractionRuns.attempt} + 1`,
				claimedBy: null,
			})
			.where(
				and(
					eq(extractionRuns.status, "running"),
					lt(
						sql`coalesce(${extractionRuns.startedAt}, ${extractionRuns.queuedAt})`,
						sql`now() - make_interval(secs => ${JOB_EXPIRY_SECONDS})`,
					),
				),
			);
		const queued = await tx
			.select({ id: extractionRuns.id })
			.from(extractionRuns)
			.where(eq(extractionRuns.status, "queued"))
			.orderBy(extractionRuns.id);
		for (const run of queued) await deps.enqueueExtract(tx, run.id);
	});
}

// A comma counts only as a thousands separator before a dot decimal, as in
// "1,234.56". "12,50" may mean 12.50 or 1250, so it stays unread.
const THOUSANDS = /^-?\d{1,3}(,\d{3})+\.\d{1,2}$/;
const CURRENCY_CODE = /^[A-Z]{3}$/;

function amount(value: string | null): string | null {
	if (value === null) return null;
	const cleaned = value.replace(/[^\d.,-]/g, "");
	const plain = (
		THOUSANDS.test(cleaned) ? cleaned.replaceAll(",", "") : cleaned
	).replace(/^(-?)\./, (_, sign) => `${sign}0.`);
	return StoredAmount.safeParse(plain).success ? plain : null;
}

function isoDate(value: string | null): string | null {
	return value !== null && StoredDate.safeParse(value).success ? value : null;
}

function currencyCode(value: string | null): string | null {
	const code = value?.trim().toUpperCase();
	return code && CURRENCY_CODE.test(code) ? code : null;
}

export function receiptValues(output: Receipt) {
	return {
		merchant: output.merchant,
		purchasedOn: isoDate(output.purchased_on),
		currency: currencyCode(output.currency),
		subtotal: amount(output.subtotal),
		tax: amount(output.tax),
		tip: amount(output.tip),
		total: amount(output.total),
		paymentLast4:
			output.payment_last4 === null ? null : cardLast4(output.payment_last4),
		category: output.category,
		lineItems: output.line_items.map((li) => ({
			...li,
			amount: amount(li.amount),
		})),
	};
}

// A read never changes an approved receipt (see setWhere below). On a receipt
// a person has edited it keeps every value there is and fills only the empty
// ones, and line items only when there are none. Rerunning a document clears
// editedAt first, so that read replaces everything.
function fillAroundEdits(
	values: ReturnType<typeof receiptValues>,
): Record<keyof typeof values, SQL> {
	const entries = Object.keys(values).map((key) => {
		const column = receipts[key as keyof typeof values];
		const read = sql`excluded.${sql.identifier(column.name)}`;
		const kept =
			column === receipts.lineItems
				? sql`nullif(${column}, '[]'::jsonb)`
				: sql`${column}`;
		return [
			key,
			sql`case when ${receipts.editedAt} is null then ${read} else coalesce(${kept}, ${read}) end`,
		];
	});
	return Object.fromEntries(entries);
}

export function resultStatus(
	output: Receipt,
	grounding: Grounding,
	failedChecks: CheckName[],
): RunStatus {
	if (failedChecks.length > 0) return "needs_review";
	const ungrounded = GROUNDED_FIELDS.some(
		(field) => output[field] !== null && !grounding[field],
	);
	return ungrounded ? "needs_review" : "succeeded";
}

const EXTRACTION_FAILURES: Record<ExtractionError["reason"], string> = {
	refusal: "Claude declined to read this photo.",
	max_tokens: "Claude's answer ran too long to finish.",
	no_output: "Claude's answer was incomplete. Try again.",
	invalid_output: "Claude's answer was incomplete. Try again.",
	rejected:
		"Claude could not open this file as an image. Upload the photo again as a JPEG, PNG or WebP.",
	credentials:
		"The server's Anthropic API key is missing or was refused. Check ANTHROPIC_API_KEY.",
};

/**
 * What the person sees on a failed run. The raw error, with its status and
 * request id, goes to the server log and the run's trace instead.
 */
function failureMessage(err: unknown): string {
	return err instanceof ExtractionError
		? EXTRACTION_FAILURES[err.reason]
		: "The reading service is busy or unreachable. Try again in a few minutes.";
}

function isSupportedMime(mime: string): mime is ImageMimeType {
	return (SUPPORTED_MIME_TYPES as readonly string[]).includes(mime);
}

// A run can have two live jobs, and a rerun can queue it again while an
// attempt is still calling the model. So a job takes a run only when it is
// queued or when the job itself already holds it, and each claim gets its own
// attempt number. Every later write checks that number, so an attempt that a
// rerun or a requeue has replaced changes nothing when it finishes.
// A running run that no job holds was claimed by a worker from before
// claimedBy existed, so the retry of that worker's job may take it.
export async function processExtract(
	deps: Deps,
	runId: string,
	opts: { jobId: string; finalAttempt: boolean },
): Promise<void> {
	const { db, storage, extractor, config } = deps;

	const [run] = await db
		.update(extractionRuns)
		.set({
			status: "running",
			error: null,
			startedAt: sql`now()`,
			attempt: sql`${extractionRuns.attempt} + 1`,
			claimedBy: opts.jobId,
		})
		.where(
			and(
				eq(extractionRuns.id, runId),
				or(
					eq(extractionRuns.status, "queued"),
					and(
						eq(extractionRuns.status, "running"),
						or(
							eq(extractionRuns.claimedBy, opts.jobId),
							isNull(extractionRuns.claimedBy),
						),
					),
				),
			),
		)
		.returning();
	if (!run) return;
	const stillThisAttempt = and(
		eq(extractionRuns.id, run.id),
		eq(extractionRuns.attempt, run.attempt),
	);

	try {
		const [doc] = await db
			.select()
			.from(documents)
			.where(eq(documents.id, run.documentId));
		if (!doc) throw new Error(`document ${run.documentId} not found`);
		if (!isSupportedMime(doc.mimeType))
			throw new Error(`unsupported mime type ${doc.mimeType}`);
		const mimeType = doc.mimeType;

		const image = await storage.get(doc.storageKey);

		let ocr = doc.ocr;
		if (!ocr) {
			try {
				ocr = await extractor.ocr(image, mimeType, config.OCR_URL);
				await db.update(documents).set({ ocr }).where(eq(documents.id, doc.id));
			} catch (err) {
				console.warn(
					`ocr failed for document ${doc.id}, continuing without it:`,
					err instanceof Error ? err.message : err,
				);
				ocr = null;
			}
		}

		const input = { ...(await claudeImage(image, mimeType)), ocr };
		const result = await withSpan(
			"extract_receipt",
			{
				[OI_SPAN_KIND]: "LLM",
				"llm.model_name": run.model,
				"llm.provider": "anthropic",
				"llm.system": "anthropic",
				...llmInput(renderRequest(input, run.promptVersion)),
			},
			async (span) => {
				const r = await extractor.extract(input, {
					model: run.model,
					effort: run.effort,
					promptVersion: run.promptVersion,
				});
				const costUsd = extractor.estimateCostUsd(run.model, r.usage);
				span.setAttributes({
					// The model may copy a whole card number. The receipt keeps four digits, and so does the trace.
					...llmOutput({
						...r.output,
						payment_last4:
							r.output.payment_last4 === null
								? null
								: cardLast4(r.output.payment_last4),
					}),
					"llm.token_count.prompt": r.usage.inputTokens,
					"llm.token_count.completion": r.usage.outputTokens,
					"llm.token_count.total": r.usage.inputTokens + r.usage.outputTokens,
					...(costUsd !== null && { "llm.cost.total": costUsd }),
				});
				return r;
			},
		);

		const status = resultStatus(
			result.output,
			result.grounding,
			result.failedChecks,
		);
		const values = receiptValues(result.output);

		await db.transaction(async (tx) => {
			const [finished] = await tx
				.update(extractionRuns)
				.set({
					status,
					output: result.output,
					grounding: result.grounding,
					itemGrounding: result.itemGrounding,
					failedChecks: result.failedChecks,
					inputTokens: result.usage.inputTokens,
					outputTokens: result.usage.outputTokens,
					traceId: currentTraceId(),
					finishedAt: new Date(),
				})
				.where(stillThisAttempt)
				.returning({ id: extractionRuns.id });
			if (!finished) return;
			await tx
				.insert(receipts)
				.values({ documentId: run.documentId, ...values })
				.onConflictDoUpdate({
					target: receipts.documentId,
					set: { ...fillAroundEdits(values), updatedAt: new Date() },
					setWhere: isNull(receipts.reviewedAt),
				});
		});
	} catch (err) {
		console.error(`extract run ${run.id} attempt ${run.attempt} failed:`, err);
		const message = failureMessage(err);
		// A refusal, a cut-off or malformed answer, or a rejected request comes
		// back the same on retry, so it ends the run without spending another call.
		const deterministic = err instanceof ExtractionError;
		await db
			.update(extractionRuns)
			.set(
				opts.finalAttempt || deterministic
					? {
							status: "failed",
							error: message,
							traceId: currentTraceId(),
							finishedAt: new Date(),
						}
					: { error: message },
			)
			.where(stillThisAttempt);
		if (!deterministic) throw err;
	}
}

export async function startWorker(boss: PgBoss, deps: Deps) {
	await requeueStrandedRuns(deps);
	const handle = async ([job]: Job<{ runId: string }>[]) => {
		if (!job) return;
		await withSpan(
			"job extract",
			{
				[OI_SPAN_KIND]: "CHAIN",
				"job.id": job.id,
				"run.id": job.data.runId,
			},
			() =>
				processExtract(deps, job.data.runId, {
					jobId: job.id,
					finalAttempt: job.retryCount >= RETRY_LIMIT,
				}),
		);
	};
	// The handler reads only the first job of a batch, so scale with
	// localConcurrency and keep batchSize at 1.
	const options = {
		batchSize: 1,
		localConcurrency: deps.config.WORKER_CONCURRENCY,
	};
	await boss.work(EXTRACT_QUEUE, options, handle);
	// A database created after the rename never had the old queue, and working
	// a missing queue raises an error on every poll.
	if (await boss.getQueue(LEGACY_EXTRACT_QUEUE))
		await boss.work(LEGACY_EXTRACT_QUEUE, options, handle);
	await boss.work(CLEANUP_QUEUE, options, async ([job]: Job<CleanupJob>[]) => {
		if (job) await runCleanupJob(deps, job);
	});
}
