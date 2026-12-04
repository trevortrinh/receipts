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

/** One category of approved receipts. */
export type ReportRowDto = {
	category: Category | "uncategorized";
	count: number;
	total: string;
	writeOff: string;
	/** Approved receipts with no deductible percent, which add nothing to writeOff. */
	undecidedCount: number;
};

/** Every figure in this block is in one currency. Currencies are never summed together. */
export type ReportCurrencyDto = {
	/** ISO 4217 code, or null for receipts whose currency was not read. */
	currency: string | null;
	rows: ReportRowDto[];
	count: number;
	total: string;
	totalWriteOff: string;
};

/** Receipts dated in the report's year that nobody has approved, by the status of their latest run. */
export type ReportWaitingDto = { status: RunStatus; count: number };

/** Counts approved receipts only. */
export type ReportDto = {
	year: number;
	currencies: ReportCurrencyDto[];
	/** Left out of every figure until approved. Largest group first. */
	waiting: ReportWaitingDto[];
	/** Receipts with no purchase date, which no year's report counts. */
	undatedCount: number;
	/** Years with at least one dated receipt, approved or not, newest first. */
	years: number[];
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
	/** Sum of receipt totals. */
	spend: string;
	/** Sum of line item amounts, tax and tip lines included. Falls short of spend when lines are missing or unread. */
	itemSpend: string;
	/** Receipts with at least one line item. */
	itemizedReceiptCount: number;
	byKind: InsightKindRowDto[];
	topItemsByCount: InsightItemDto[];
	topItemsBySpend: InsightItemDto[];
	topMerchants: InsightMerchantDto[];
};

/** Counts approved receipts only, like ReportDto. */
export type InsightsDto = {
	year: number;
	currencies: InsightsCurrencyDto[];
	/** Same list as ReportDto.years. */
	years: number[];
};

export type UploadResponse = { document: DocumentSummaryDto; created: boolean };

/** Read once by the web app. tracesUrl is Phoenix's UI, or null when the API names none. */
export type MetaDto = { tracesUrl: string | null };

/**
 * Routes, all under /api:
 *   POST   /documents              multipart field "file"  -> UploadResponse (201 new, 200 duplicate)
 *   GET    /documents              -> DocumentSummaryDto[]
 *   GET    /documents/:id          -> DocumentDetailDto
 *   GET    /documents/:id/file     -> image bytes
 *   GET    /documents/:id/thumb?w= -> WebP at a THUMB_WIDTHS width, made on first request and kept
 *   DELETE /documents/:id          -> 204, with its runs, receipt, stored image and thumbnails
 *   POST   /documents/:id/rerun    -> RunDto (queued)
 *   PATCH  /documents/:id/receipt  body ReceiptPatch -> ReceiptDto (clearing the date or total of an approved receipt unapproves it)
 *   GET    /report?year=2026       -> ReportDto
 *   GET    /insights?year=2026     -> InsightsDto
 *   GET    /meta                   -> MetaDto
 *   GET    /health                 -> { ok: true }
 */
export const API_PREFIX = "/api";

/** 96 covers list rows at up to 3x; 720 covers the preview panel at 2x. */
export const THUMB_WIDTHS = [96, 720] as const;
export type ThumbWidth = (typeof THUMB_WIDTHS)[number];
