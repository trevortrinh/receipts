import {
	type CheckName,
	GROUNDED_FIELDS,
	type Grounding,
	type ImageMimeType,
	type Receipt,
	type RunStatus,
	SUPPORTED_MIME_TYPES,
} from "@receipts/schemas";
import { and, eq, inArray, isNull } from "drizzle-orm";
import type { PgBoss } from "pg-boss";
import { documents, extractionRuns, receipts } from "./db/schema";
import type { Deps } from "./deps";
import { currentTraceId, OI_SPAN_KIND, withSpan } from "./telemetry";

export const EXTRACT_QUEUE = "extract";
export const RETRY_LIMIT = 2;

const AMOUNT = /^-?\d+(\.\d+)?$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function numeric(value: string | null): string | null {
	if (value === null) return null;
	const cleaned = value.replace(/[^\d.-]/g, "");
	return AMOUNT.test(cleaned) ? cleaned : null;
}

function isoDate(value: string | null): string | null {
	if (value === null || !ISO_DATE.test(value)) return null;
	return Number.isNaN(Date.parse(value)) ? null : value;
}

export function receiptValues(output: Receipt) {
	return {
		merchant: output.merchant,
		purchasedOn: isoDate(output.purchased_on),
		currency: output.currency,
		subtotal: numeric(output.subtotal),
		tax: numeric(output.tax),
		tip: numeric(output.tip),
		total: numeric(output.total),
		paymentLast4: output.payment_last4,
		category: output.category,
		lineItems: output.line_items,
	};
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

function isSupportedMime(mime: string): mime is ImageMimeType {
	return (SUPPORTED_MIME_TYPES as readonly string[]).includes(mime);
}

/**
 * Runs one extraction as a state machine over run.status. Terminal runs are a
 * no-op, so a redelivered job never repeats work or clobbers a result.
 * Non-final failures leave the run `running` and rethrow so pg-boss retries;
 * only the final attempt marks it `failed`.
 */
export async function processExtract(
	deps: Deps,
	runId: string,
	opts: { finalAttempt: boolean },
): Promise<void> {
	const { db, storage, extractor, config } = deps;

	const [run] = await db
		.update(extractionRuns)
		.set({ status: "running", error: null })
		.where(
			and(
				eq(extractionRuns.id, runId),
				inArray(extractionRuns.status, ["queued", "running"]),
			),
		)
		.returning();
	if (!run) return;

	try {
		const [doc] = await db
			.select()
			.from(documents)
			.where(eq(documents.id, run.documentId));
		if (!doc) throw new Error(`document ${run.documentId} not found`);
		if (!isSupportedMime(doc.mimeType))
			throw new Error(`unsupported mime type ${doc.mimeType}`);
		const mimeType = doc.mimeType;

		const image = await storage.get(doc.sha256);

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

		const result = await withSpan(
			"extract_receipt",
			{
				[OI_SPAN_KIND]: "LLM",
				"llm.model_name": run.model,
				"llm.provider": "anthropic",
			},
			async (span) => {
				const r = await extractor.extract(
					{ image, mimeType, ocr },
					{
						model: run.model,
						effort: run.effort,
						promptVersion: run.promptVersion,
					},
				);
				span.setAttributes({
					"llm.token_count.prompt": r.usage.inputTokens,
					"llm.token_count.completion": r.usage.outputTokens,
					"llm.token_count.total": r.usage.inputTokens + r.usage.outputTokens,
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
			await tx
				.update(extractionRuns)
				.set({
					status,
					output: result.output,
					grounding: result.grounding,
					failedChecks: result.failedChecks,
					inputTokens: result.usage.inputTokens,
					outputTokens: result.usage.outputTokens,
					traceId: currentTraceId(),
					finishedAt: new Date(),
				})
				.where(eq(extractionRuns.id, run.id));
			await tx
				.insert(receipts)
				.values({ documentId: run.documentId, ...values })
				.onConflictDoUpdate({
					target: receipts.documentId,
					set: { ...values, updatedAt: new Date() },
					setWhere: isNull(receipts.reviewedAt),
				});
		});
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		await db
			.update(extractionRuns)
			.set(
				opts.finalAttempt
					? {
							status: "failed",
							error: message,
							traceId: currentTraceId(),
							finishedAt: new Date(),
						}
					: { error: message },
			)
			.where(eq(extractionRuns.id, run.id));
		throw err;
	}
}

export async function startWorker(boss: PgBoss, deps: Deps) {
	await boss.work<{ runId: string }>(
		EXTRACT_QUEUE,
		{ batchSize: 1 },
		async ([job]) => {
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
						finalAttempt: job.retryCount >= RETRY_LIMIT,
					}),
			);
		},
	);
}
