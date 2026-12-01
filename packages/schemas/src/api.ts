import type { CheckName, Effort, RunStatus } from "./extraction";
import type { Grounding, ItemGrounding, OcrResult } from "./ocr";
import type { Category, ItemKind, LineItem, Receipt } from "./receipt";

export type RunDto = {
	id: string;
	model: string;
	effort: Effort;
	promptVersion: string;
	status: RunStatus;
	output: Receipt | null;
	grounding: Grounding | null;
	itemGrounding: ItemGrounding | null;
	failedChecks: CheckName[];
	error: string | null;
	inputTokens: number | null;
	outputTokens: number | null;
	costUsd: number | null;
	traceId: string | null;
	createdAt: string;
	finishedAt: string | null;
};

export type ReceiptDto = {
	merchant: string | null;
	purchasedOn: string | null;
	currency: string | null;
	subtotal: string | null;
	tax: string | null;
	tip: string | null;
	total: string | null;
	paymentLast4: string | null;
	category: Category | null;
	lineItems: LineItem[];
	deductiblePct: number | null;
	/** Set once a person saves a change. Extraction no longer overwrites the receipt, except on an explicit rerun of this document before approval. */
	editedAt: string | null;
	reviewedAt: string | null;
};

export type DocumentSummaryDto = {
	id: string;
	filename: string;
	createdAt: string;
	status: RunStatus;
	receipt: Pick<
		ReceiptDto,
		| "merchant"
		| "purchasedOn"
		| "currency"
		| "total"
		| "category"
		| "editedAt"
		| "reviewedAt"
	> | null;
};

export type DocumentDetailDto = {
	id: string;
	filename: string;
	mimeType: string;
	createdAt: string;
	fileUrl: string;
	ocr: OcrResult | null;
	latestRun: RunDto | null;
	receipt: ReceiptDto | null;
};

export type ReceiptPatch = Partial<
	Omit<ReceiptDto, "editedAt" | "reviewedAt"> & { approve: boolean }
>;

export type ReportRowDto = {
	category: Category | "uncategorized";
	count: number;
	total: string;
	writeOff: string;
	undecidedCount: number;
};

/** Every figure in this block is in one currency. Currencies are never summed together. */
export type ReportCurrencyDto = {
	/** ISO 4217 code, or null for receipts whose currency was not read. */
	currency: string | null;
	rows: ReportRowDto[];
	totalWriteOff: string;
};

export type ReportDto = {
	year: number;
	currencies: ReportCurrencyDto[];
	/** Receipts with no purchase date, which no year's report counts. */
	undatedCount: number;
};

export type InsightKindRowDto = {
	kind: ItemKind | "unclassified";
	itemCount: number;
	spend: string;
};

export type InsightItemDto = {
	/** Normalized description: lowercase, whitespace collapsed, trailing punctuation removed. */
	name: string;
	count: number;
	spend: string;
};

export type InsightMerchantDto = {
	merchant: string;
	receiptCount: number;
	spend: string;
};

/** Every figure in this block is in one currency. Currencies are never summed together. */
export type InsightsCurrencyDto = {
	/** ISO 4217 code, or null for receipts whose currency was not read. */
	currency: string | null;
	receiptCount: number;
	itemCount: number;
	spend: string;
	byKind: InsightKindRowDto[];
	topItemsByCount: InsightItemDto[];
	topItemsBySpend: InsightItemDto[];
	topMerchants: InsightMerchantDto[];
};

export type InsightsDto = {
	year: number;
	currencies: InsightsCurrencyDto[];
};

export type UploadResponse = { document: DocumentSummaryDto; created: boolean };

/**
 * Routes, all under /api:
 *   POST   /documents              multipart field "file"  -> UploadResponse (201 new, 200 duplicate)
 *   GET    /documents              -> DocumentSummaryDto[]
 *   GET    /documents/:id          -> DocumentDetailDto
 *   GET    /documents/:id/file     -> image bytes
 *   POST   /documents/:id/rerun    -> RunDto (queued)
 *   PATCH  /documents/:id/receipt  body ReceiptPatch -> ReceiptDto
 *   GET    /report?year=2026       -> ReportDto
 *   GET    /insights?year=2026     -> InsightsDto
 *   GET    /health                 -> { ok: true }
 */
export const API_PREFIX = "/api";
