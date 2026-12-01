import type { CheckName, Effort, RunStatus } from "./extraction";
import type { Grounding, OcrResult } from "./ocr";
import type { Category, LineItem, Receipt } from "./receipt";

export type RunDto = {
	id: string;
	model: string;
	effort: Effort;
	promptVersion: string;
	status: RunStatus;
	output: Receipt | null;
	grounding: Grounding | null;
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
	reviewedAt: string | null;
};

export type DocumentSummaryDto = {
	id: string;
	filename: string;
	createdAt: string;
	status: RunStatus;
	receipt: Pick<
		ReceiptDto,
		"merchant" | "purchasedOn" | "total" | "category" | "reviewedAt"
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
	Omit<ReceiptDto, "reviewedAt"> & { approve: boolean }
>;

export type ReportRowDto = {
	category: Category | "uncategorized";
	count: number;
	total: string;
	writeOff: string;
	undecidedCount: number;
};

export type ReportDto = {
	year: number;
	rows: ReportRowDto[];
	totalWriteOff: string;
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
 *   GET    /health                 -> { ok: true }
 */
export const API_PREFIX = "/api";
