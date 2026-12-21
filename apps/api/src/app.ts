import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import {
	API_PREFIX,
	Category,
	type DocumentDetailDto,
	LineItem,
	MAX_RECEIPT_YEAR,
	type MetaDto,
	MIN_RECEIPT_YEAR,
	type ReceiptPatch,
	StoredAmount,
	StoredDate,
	THUMB_WIDTHS,
	type UploadResponse,
} from "@receipts/schemas";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { UNSURE_COMMIT_DELAY_SECONDS } from "./cleanup";
import { isHttpUrl } from "./config";
import {
	documents,
	extractionRuns,
	newStorageKey,
	receipts,
} from "./db/schema";
import type { Deps } from "./deps";
import { toReceiptDto, toRunDto, toSummaryDto } from "./dto";
import { buildInsights } from "./insights";
import { createPdfRenderer, PDF_LIMITS, type PdfLimits } from "./pdf-image";
import { buildReport } from "./report";
import { queueRun } from "./runs";
import { OI_SPAN_KIND, withSpan } from "./telemetry";
import { loadThumb, parseThumbWidth } from "./thumbs";
import { readUpload } from "./upload-file";
import { webHandler } from "./web";

export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;

const summaryDocumentColumns = {
	id: documents.id,
	filename: documents.filename,
	createdAt: documents.createdAt,
};
type SummaryDocument = Pick<
	typeof documents.$inferSelect,
	keyof typeof summaryDocumentColumns
>;

const summaryReceiptColumns = {
	documentId: receipts.documentId,
	merchant: receipts.merchant,
	purchasedOn: receipts.purchasedOn,
	currency: receipts.currency,
	total: receipts.total,
	category: receipts.category,
	editedAt: receipts.editedAt,
	reviewedAt: receipts.reviewedAt,
};

/** Postgres text and jsonb cannot hold a null byte. */
const Text = (max: number) =>
	z
		.string()
		.max(max)
		.refine((s) => !s.includes("\u0000"), "must not contain a null byte");

// Far past any printed receipt, and small enough that the list stays light.
const MAX_MERCHANT_LENGTH = 200;
const MAX_ITEM_DESCRIPTION_LENGTH = 500;
const MAX_LINE_ITEMS = 500;
const MAX_JSON_BODY_BYTES = 1024 * 1024;

const PatchSchema = z
	.object({
		merchant: Text(MAX_MERCHANT_LENGTH).nullable(),
		purchasedOn: StoredDate.nullable(),
		currency: z
			.string()
			.regex(/^[A-Z]{3}$/)
			.nullable(),
		subtotal: StoredAmount.nullable(),
		tax: StoredAmount.nullable(),
		tip: StoredAmount.nullable(),
		total: StoredAmount.nullable(),
		paymentLast4: z
			.string()
			.regex(/^\d{4}$/)
			.nullable(),
		category: Category.nullable(),
		lineItems: z
			.array(
				LineItem.extend({
					description: Text(MAX_ITEM_DESCRIPTION_LENGTH),
					amount: StoredAmount.nullable(),
					kind: LineItem.shape.kind.default(null),
				}),
			)
			.max(MAX_LINE_ITEMS),
		deductiblePct: z.number().int().min(0).max(100).nullable(),
		approve: z.boolean(),
	})
	.partial()
	.strict();

const YearSchema = z
	.string()
	.regex(/^\d{4}$/)
	.transform(Number)
	.pipe(z.number().min(MIN_RECEIPT_YEAR).max(MAX_RECEIPT_YEAR));
const yearOf = (c: Context) =>
	YearSchema.safeParse(c.req.query("year") ?? String(new Date().getFullYear()));

const IMMUTABLE = "private, max-age=31536000, immutable";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

const MAX_FILENAME_LENGTH = 255;

/** The name without control characters, where a null byte fails the insert, cut to a length any list can show. */
function cleanFilename(name: string) {
	// biome-ignore lint/suspicious/noControlCharactersInRegex: removing them is the point
	const clean = name.replace(/[\u0000-\u001f\u007f]/g, "").trim();
	return Array.from(clean).slice(0, MAX_FILENAME_LENGTH).join("") || "receipt";
}

export type AppOptions = { webDist?: string; pdfLimits?: PdfLimits };

export function createApp(deps: Deps, opts: AppOptions = {}) {
	const { db, storage, extractor } = deps;
	const pdfToImage = createPdfRenderer(opts.pdfLimits ?? PDF_LIMITS);
	const app = new Hono();
	const api = new Hono();

	app.use("*", async (c, next) => {
		await next();
		c.res.headers.set("x-content-type-options", "nosniff");
	});

	const fail = (
		c: Context,
		status: 400 | 403 | 404 | 413 | 415 | 422 | 503,
		error: string,
	) => c.json({ error }, status);

	api.use("*", (c, next) =>
		withSpan(
			`HTTP ${c.req.method} ${c.req.path}`,
			{
				[OI_SPAN_KIND]: "CHAIN",
				"http.method": c.req.method,
				"http.target": c.req.path,
			},
			async (span) => {
				await next();
				span.setAttribute("http.status_code", c.res.status);
			},
		),
	);

	api.onError((err, c) => {
		console.error("request failed:", err);
		return c.json({ error: "internal error" }, 500);
	});

	// A multipart upload is a CORS simple request, so without this check any
	// page the user visits could post receipts and spend model calls.
	api.use("*", async (c, next) => {
		const origin = c.req.header("origin");
		if (
			SAFE_METHODS.has(c.req.method) ||
			origin === undefined ||
			origin === deps.config.WEB_ORIGIN
		)
			return next();
		const parsed = URL.parse(origin);
		const host = c.req.header("host");
		if (
			parsed !== null &&
			(parsed.protocol === "http:" || parsed.protocol === "https:") &&
			host &&
			parsed.host === host
		)
			return next();
		return fail(c, 403, "cross-origin request refused");
	});

	api.get("/health", (c) => c.json({ ok: true }));
	api.get("/meta", (c) =>
		// On Railway the value is "https://" when phoenix has no public domain.
		c.json<MetaDto>({
			tracesUrl: isHttpUrl(deps.config.PHOENIX_URL)
				? deps.config.PHOENIX_URL
				: null,
		}),
	);

	async function loadSummaries(docs: SummaryDocument[]) {
		if (docs.length === 0) return [];
		const ids = docs.map((d) => d.id);
		const [runs, rcpts] = await Promise.all([
			db
				.selectDistinctOn([extractionRuns.documentId], {
					documentId: extractionRuns.documentId,
					status: extractionRuns.status,
				})
				.from(extractionRuns)
				.where(inArray(extractionRuns.documentId, ids))
				.orderBy(extractionRuns.documentId, desc(extractionRuns.queuedAt)),
			db
				.select(summaryReceiptColumns)
				.from(receipts)
				.where(inArray(receipts.documentId, ids)),
		]);
		return docs.map((doc) =>
			toSummaryDto(
				doc,
				runs.find((r) => r.documentId === doc.id)?.status,
				rcpts.find((r) => r.documentId === doc.id),
			),
		);
	}

	async function duplicate(c: Context, doc: SummaryDocument) {
		const [summary] = await loadSummaries([doc]);
		const body: UploadResponse = {
			document: summary as NonNullable<typeof summary>,
			created: false,
		};
		return c.json(body, 200);
	}

	// A failed upload has already stored its photo. A lost connection can
	// report a commit that landed as failed, so the upload never removes the
	// photo itself. It sends a delayed cleanup job, which removes the photo
	// only if no document names it by then. Three cases still leave an object
	// that no row names: a crash between the put and the insert, a failed
	// upload whose cleanup job could not be sent, and a put that the store
	// kept while the upload saw it fail.
	async function sendUnsureCleanup(storageKey: string) {
		try {
			await db.transaction((tx) =>
				deps.enqueueCleanup(
					tx,
					{ storageKey, documentId: null },
					UNSURE_COMMIT_DELAY_SECONDS,
				),
			);
		} catch (err) {
			console.error(`upload failed and left ${storageKey} in storage:`, err);
		}
	}

	api.post(
		"/documents",
		bodyLimit({
			maxSize: MAX_UPLOAD_BYTES + 64 * 1024,
			onError: (c) => fail(c, 413, "file too large"),
		}),
		async (c) => {
			const declared = Number(c.req.header("content-length") ?? 0);
			if (declared > MAX_UPLOAD_BYTES + 64 * 1024)
				return fail(c, 413, "file too large");

			const form = await c.req.parseBody().catch(() => undefined);
			if (!form) return fail(c, 400, "malformed form body");
			const file = form.file;
			if (!(file instanceof File)) return fail(c, 400, 'missing "file" field');
			if (file.size > MAX_UPLOAD_BYTES) return fail(c, 413, "file too large");

			const bytes = new Uint8Array(await file.arrayBuffer());
			// Of the bytes the user sent, so the same PDF is a duplicate and is
			// found before it is rendered again.
			const sha256 = createHash("sha256").update(bytes).digest("hex");
			const existing = await db
				.select(summaryDocumentColumns)
				.from(documents)
				.where(eq(documents.sha256, sha256));
			if (existing[0]) return duplicate(c, existing[0]);

			const stored = await readUpload(bytes, pdfToImage);
			if (stored.kind === "rejected")
				return fail(c, stored.status, stored.message);
			const { mimeType } = stored;

			const storageKey = newStorageKey();
			await storage.put(storageKey, stored.bytes, mimeType);
			const created = await db
				.transaction(async (tx) => {
					const [inserted] = await tx
						.insert(documents)
						.values({
							sha256,
							storageKey,
							filename: cleanFilename(file.name),
							mimeType,
							sizeBytes: stored.bytes.byteLength,
						})
						.onConflictDoNothing({ target: documents.sha256 })
						.returning();
					if (!inserted) {
						// Another upload of the same photo won, so no document owns the
						// object this one stored.
						await deps.enqueueCleanup(tx, { storageKey, documentId: null });
						return undefined;
					}
					return { inserted, run: await queueRun(tx, deps, inserted.id) };
				})
				.catch(async (err) => {
					await sendUnsureCleanup(storageKey);
					throw err;
				});

			if (!created) {
				const [winner] = await db
					.select(summaryDocumentColumns)
					.from(documents)
					.where(eq(documents.sha256, sha256));
				return duplicate(c, winner as NonNullable<typeof winner>);
			}

			const body: UploadResponse = {
				document: toSummaryDto(created.inserted, created.run.status, undefined),
				created: true,
			};
			return c.json(body, 201);
		},
	);

	api.get("/documents", async (c) => {
		const docs = await db
			.select(summaryDocumentColumns)
			.from(documents)
			.orderBy(desc(documents.createdAt));
		return c.json(await loadSummaries(docs));
	});

	api.get("/documents/:id", async (c) => {
		const id = c.req.param("id");
		if (!z.uuid().safeParse(id).success) return fail(c, 404, "not found");
		const [doc] = await db.select().from(documents).where(eq(documents.id, id));
		if (!doc) return fail(c, 404, "not found");
		const [[run], [receipt]] = await Promise.all([
			db
				.select()
				.from(extractionRuns)
				.where(eq(extractionRuns.documentId, id))
				.orderBy(desc(extractionRuns.queuedAt))
				.limit(1),
			db.select().from(receipts).where(eq(receipts.documentId, id)),
		]);
		const detail: DocumentDetailDto = {
			id: doc.id,
			filename: doc.filename,
			mimeType: doc.mimeType,
			createdAt: doc.createdAt.toISOString(),
			fileUrl: `${API_PREFIX}/documents/${doc.id}/file`,
			ocr: doc.ocr,
			latestRun: run ? toRunDto(run, extractor.estimateCostUsd) : null,
			receipt: receipt ? toReceiptDto(receipt) : null,
		};
		return c.json(detail);
	});

	api.get("/documents/:id/file", async (c) => {
		const id = c.req.param("id");
		if (!z.uuid().safeParse(id).success) return fail(c, 404, "not found");
		const [doc] = await db
			.select({
				storageKey: documents.storageKey,
				mimeType: documents.mimeType,
			})
			.from(documents)
			.where(eq(documents.id, id));
		if (!doc) return fail(c, 404, "not found");
		const bytes = await storage.get(doc.storageKey);
		return new Response(bytes, {
			headers: {
				"content-type": doc.mimeType,
				"cache-control": IMMUTABLE,
			},
		});
	});

	api.get("/documents/:id/thumb", async (c) => {
		const width = parseThumbWidth(c.req.query("w"));
		if (!width) return fail(c, 400, `w must be one of ${THUMB_WIDTHS}`);
		const id = c.req.param("id");
		if (!z.uuid().safeParse(id).success) return fail(c, 404, "not found");
		const [doc] = await db
			.select({ id: documents.id, storageKey: documents.storageKey })
			.from(documents)
			.where(eq(documents.id, id));
		if (!doc) return fail(c, 404, "not found");
		const thumb = await loadThumb(storage, doc, width);
		if (!thumb) return fail(c, 422, "the photo could not be read");
		if (thumb.stored) {
			// A delete whose cleanup ran before this write would leave the
			// thumbnail behind, so a write that finds its document gone sends
			// the cleanup again. A delete that commits after this check runs
			// its cleanup after the write and removes the thumbnail itself.
			const gone = await db.transaction(async (tx) => {
				const [still] = await tx
					.select({ id: documents.id })
					.from(documents)
					.where(eq(documents.id, id));
				if (still) return false;
				await deps.enqueueCleanup(tx, {
					storageKey: doc.storageKey,
					documentId: id,
				});
				return true;
			});
			if (gone) return fail(c, 404, "not found");
		}
		return new Response(thumb.bytes, {
			headers: { "content-type": "image/webp", "cache-control": IMMUTABLE },
		});
	});

	api.post("/documents/:id/rerun", async (c) => {
		const id = c.req.param("id");
		if (!z.uuid().safeParse(id).success) return fail(c, 404, "not found");
		const [doc] = await db
			.select({ id: documents.id })
			.from(documents)
			.where(eq(documents.id, id));
		if (!doc) return fail(c, 404, "not found");
		const run = await db.transaction(async (tx) => {
			// Rerunning one document asks for a fresh read, so unapproved edits
			// give way to it. Approved receipts stay as reviewed.
			await tx
				.update(receipts)
				.set({ editedAt: null })
				.where(
					and(eq(receipts.documentId, doc.id), isNull(receipts.reviewedAt)),
				);
			return queueRun(tx, deps, doc.id);
		});
		return c.json(toRunDto(run, extractor.estimateCostUsd));
	});

	api.delete("/documents/:id", async (c) => {
		const id = c.req.param("id");
		if (!z.uuid().safeParse(id).success) return fail(c, 404, "not found");
		// Runs and the receipt go with the document through ON DELETE CASCADE.
		// The stored objects go through a job sent in the same transaction, so
		// a storage outage delays their removal without failing the delete.
		const deleted = await db.transaction(async (tx) => {
			const [doc] = await tx
				.delete(documents)
				.where(eq(documents.id, id))
				.returning({ storageKey: documents.storageKey });
			if (!doc) return false;
			await deps.enqueueCleanup(tx, {
				storageKey: doc.storageKey,
				documentId: id,
			});
			return true;
		});
		if (!deleted) return fail(c, 404, "not found");
		return c.body(null, 204);
	});

	api.patch(
		"/documents/:id/receipt",
		bodyLimit({
			maxSize: MAX_JSON_BODY_BYTES,
			onError: (c) => fail(c, 413, "request body too large"),
		}),
		async (c) => {
			const id = c.req.param("id");
			if (!z.uuid().safeParse(id).success) return fail(c, 404, "not found");
			const body = await c.req.json().catch(() => undefined);
			const parsed = PatchSchema.safeParse(body);
			if (!parsed.success) return fail(c, 400, z.prettifyError(parsed.error));
			const { approve, ...fields }: ReceiptPatch = parsed.data;

			// An approved receipt has a date and a total, and a check constraint
			// holds the table to it. The row locks make the read of the current
			// values and the write one step, so a concurrent edit that clears
			// either value cannot land between them.
			return db.transaction(async (tx) => {
				const [doc] = await tx
					.select({ id: documents.id })
					.from(documents)
					.where(eq(documents.id, id))
					.for("no key update");
				if (!doc) return fail(c, 404, "not found");
				const [current] = await tx
					.select({ purchasedOn: receipts.purchasedOn, total: receipts.total })
					.from(receipts)
					.where(eq(receipts.documentId, id))
					.for("update");

				if (approve) {
					const next = {
						purchasedOn: null,
						total: null,
						...current,
						...fields,
					};
					const missing = [
						next.purchasedOn === null && "a date",
						next.total === null && "a total",
					].filter(Boolean);
					if (missing.length > 0)
						return fail(
							c,
							400,
							`cannot approve a receipt without ${missing.join(" or ")}`,
						);
				}

				// Clearing the date or total sends the receipt back to review,
				// where the page asks for the value again.
				const clearsRequired =
					fields.purchasedOn === null || fields.total === null;
				const unapprove =
					approve === false || (approve === undefined && clearsRequired);
				const now = new Date();
				const values = {
					...fields,
					...(Object.keys(fields).length > 0 ? { editedAt: now } : {}),
					...(approve
						? { reviewedAt: now }
						: unapprove
							? { reviewedAt: null }
							: {}),
				};
				// Postgres checks an insert's own values before it finds the
				// conflict, so an existing receipt takes a plain update.
				const [row] = current
					? await tx
							.update(receipts)
							.set({ ...values, updatedAt: now })
							.where(eq(receipts.documentId, id))
							.returning()
					: await tx
							.insert(receipts)
							.values({ documentId: id, ...values })
							.onConflictDoUpdate({
								target: receipts.documentId,
								set: { ...values, updatedAt: now },
							})
							.returning();
				return c.json(toReceiptDto(row as NonNullable<typeof row>));
			});
		},
	);

	api.get("/report", async (c) => {
		const year = yearOf(c);
		if (!year.success) return fail(c, 400, "invalid year");
		return c.json(await buildReport(db, year.data));
	});

	api.get("/insights", async (c) => {
		const year = yearOf(c);
		if (!year.success) return fail(c, 400, "invalid year");
		return c.json(await buildInsights(db, year.data));
	});

	api.all("*", (c) => fail(c, 404, "not found"));

	app.route(API_PREFIX, api);

	const { webDist } = opts;
	if (webDist && existsSync(webDist)) app.get("*", webHandler(webDist));

	return app;
}
