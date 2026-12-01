import { createHash } from "node:crypto";
import { existsSync, statSync } from "node:fs";
import { join, normalize } from "node:path";
import {
	API_PREFIX,
	Category,
	type DocumentDetailDto,
	type ImageMimeType,
	LineItem,
	type ReceiptPatch,
	SUPPORTED_MIME_TYPES,
	type UploadResponse,
} from "@receipts/schemas";
import { desc, eq, inArray } from "drizzle-orm";
import { type Context, Hono } from "hono";
import { z } from "zod";
import { documents, extractionRuns, receipts } from "./db/schema";
import type { Deps } from "./deps";
import { toReceiptDto, toRunDto, toSummaryDto } from "./dto";
import { buildInsights } from "./insights";
import { buildReport } from "./report";
import { queueRun } from "./runs";
import { OI_SPAN_KIND, withSpan } from "./telemetry";

export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;

const amount = z.string().regex(/^-?\d+(\.\d{1,2})?$/);

const PatchSchema = z
	.object({
		merchant: z.string().nullable(),
		purchasedOn: z
			.string()
			.regex(/^\d{4}-\d{2}-\d{2}$/)
			.nullable(),
		currency: z
			.string()
			.regex(/^[A-Z]{3}$/)
			.nullable(),
		subtotal: amount.nullable(),
		tax: amount.nullable(),
		tip: amount.nullable(),
		total: amount.nullable(),
		paymentLast4: z
			.string()
			.regex(/^\d{4}$/)
			.nullable(),
		category: Category.nullable(),
		lineItems: z.array(
			LineItem.extend({ kind: LineItem.shape.kind.default(null) }),
		),
		deductiblePct: z.number().int().min(0).max(100).nullable(),
		approve: z.boolean(),
	})
	.partial()
	.strict();

const YearSchema = z.coerce.number().int().min(1900).max(2200);

const isSupportedMime = (mime: string): mime is ImageMimeType =>
	(SUPPORTED_MIME_TYPES as readonly string[]).includes(mime);

export type AppOptions = { webDist?: string };

export function createApp(deps: Deps, opts: AppOptions = {}) {
	const { db, storage, extractor } = deps;
	const app = new Hono();
	const api = new Hono();

	const fail = (c: Context, status: 400 | 404 | 413 | 415, error: string) =>
		c.json({ error }, status);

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

	api.get("/health", (c) => c.json({ ok: true }));

	async function loadSummaries(docs: (typeof documents.$inferSelect)[]) {
		if (docs.length === 0) return [];
		const ids = docs.map((d) => d.id);
		const [runs, rcpts] = await Promise.all([
			db
				.select()
				.from(extractionRuns)
				.where(inArray(extractionRuns.documentId, ids))
				.orderBy(desc(extractionRuns.createdAt)),
			db.select().from(receipts).where(inArray(receipts.documentId, ids)),
		]);
		return docs.map((doc) =>
			toSummaryDto(
				doc,
				runs.find((r) => r.documentId === doc.id),
				rcpts.find((r) => r.documentId === doc.id),
			),
		);
	}

	async function duplicate(c: Context, doc: typeof documents.$inferSelect) {
		const [summary] = await loadSummaries([doc]);
		const body: UploadResponse = {
			document: summary as NonNullable<typeof summary>,
			created: false,
		};
		return c.json(body, 200);
	}

	api.post("/documents", async (c) => {
		const declared = Number(c.req.header("content-length") ?? 0);
		if (declared > MAX_UPLOAD_BYTES + 64 * 1024)
			return fail(c, 413, "file too large");

		const form = await c.req.parseBody();
		const file = form.file;
		if (!(file instanceof File)) return fail(c, 400, 'missing "file" field');
		if (!isSupportedMime(file.type))
			return fail(c, 415, `unsupported type ${file.type || "unknown"}`);
		if (file.size > MAX_UPLOAD_BYTES) return fail(c, 413, "file too large");

		const bytes = new Uint8Array(await file.arrayBuffer());
		const sha256 = createHash("sha256").update(bytes).digest("hex");

		const existing = await db
			.select()
			.from(documents)
			.where(eq(documents.sha256, sha256));
		if (existing[0]) return duplicate(c, existing[0]);

		await storage.put(sha256, bytes, file.type);
		const created = await db.transaction(async (tx) => {
			const [inserted] = await tx
				.insert(documents)
				.values({
					sha256,
					filename: file.name || "receipt",
					mimeType: file.type,
					sizeBytes: bytes.byteLength,
				})
				.onConflictDoNothing({ target: documents.sha256 })
				.returning();
			if (!inserted) return undefined;
			return { inserted, run: await queueRun(tx, deps, inserted.id) };
		});

		if (!created) {
			const [winner] = await db
				.select()
				.from(documents)
				.where(eq(documents.sha256, sha256));
			return duplicate(c, winner as NonNullable<typeof winner>);
		}

		const body: UploadResponse = {
			document: toSummaryDto(created.inserted, created.run, undefined),
			created: true,
		};
		return c.json(body, 201);
	});

	api.get("/documents", async (c) => {
		const docs = await db
			.select()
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
				.orderBy(desc(extractionRuns.createdAt))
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
		const [doc] = await db.select().from(documents).where(eq(documents.id, id));
		if (!doc) return fail(c, 404, "not found");
		const bytes = await storage.get(doc.sha256);
		return new Response(bytes, {
			headers: {
				"content-type": doc.mimeType,
				"cache-control": "private, max-age=31536000, immutable",
			},
		});
	});

	api.post("/documents/:id/rerun", async (c) => {
		const id = c.req.param("id");
		if (!z.uuid().safeParse(id).success) return fail(c, 404, "not found");
		const [doc] = await db.select().from(documents).where(eq(documents.id, id));
		if (!doc) return fail(c, 404, "not found");
		const run = await db.transaction((tx) => queueRun(tx, deps, doc.id));
		return c.json(toRunDto(run, extractor.estimateCostUsd));
	});

	api.patch("/documents/:id/receipt", async (c) => {
		const id = c.req.param("id");
		if (!z.uuid().safeParse(id).success) return fail(c, 404, "not found");
		const body = await c.req.json().catch(() => undefined);
		const parsed = PatchSchema.safeParse(body);
		if (!parsed.success) return fail(c, 400, z.prettifyError(parsed.error));
		const { approve, ...fields }: ReceiptPatch = parsed.data;

		const [doc] = await db.select().from(documents).where(eq(documents.id, id));
		if (!doc) return fail(c, 404, "not found");

		const values = {
			...fields,
			...(approve === undefined
				? {}
				: { reviewedAt: approve ? new Date() : null }),
		};
		const [row] = await db
			.insert(receipts)
			.values({ documentId: id, ...values })
			.onConflictDoUpdate({
				target: receipts.documentId,
				set: { ...values, updatedAt: new Date() },
			})
			.returning();
		return c.json(toReceiptDto(row as NonNullable<typeof row>));
	});

	api.get("/report", async (c) => {
		const year = YearSchema.safeParse(
			c.req.query("year") ?? new Date().getFullYear(),
		);
		if (!year.success) return fail(c, 400, "invalid year");
		return c.json(await buildReport(db, year.data));
	});

	api.get("/insights", async (c) => {
		const year = YearSchema.safeParse(
			c.req.query("year") ?? new Date().getFullYear(),
		);
		if (!year.success) return fail(c, 400, "invalid year");
		return c.json(await buildInsights(db, year.data));
	});

	api.all("*", (c) => fail(c, 404, "not found"));

	app.route(API_PREFIX, api);

	const { webDist } = opts;
	if (webDist && existsSync(webDist)) {
		app.get("*", async (c) => {
			const rel = normalize(c.req.path).replace(/^(\.\.[/\\])+/, "");
			const candidate = join(webDist, rel);
			const inDist = candidate.startsWith(webDist);
			const target =
				inDist && existsSync(candidate) && statSync(candidate).isFile()
					? candidate
					: join(webDist, "index.html");
			return new Response(Bun.file(target));
		});
	}

	return app;
}
