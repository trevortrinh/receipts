import type {
	DocumentSummaryDto,
	ReceiptDto,
	RunDto,
	RunStatus,
} from "@receipts/schemas";
import type { documents, extractionRuns, receipts } from "./db/schema";
import type { Extractor } from "./deps";

type RunRow = typeof extractionRuns.$inferSelect;
type ReceiptRow = typeof receipts.$inferSelect;
type DocumentRow = typeof documents.$inferSelect;

export function toRunDto(
	run: RunRow,
	estimateCostUsd: Extractor["estimateCostUsd"],
): RunDto {
	const costUsd =
		run.inputTokens !== null && run.outputTokens !== null
			? estimateCostUsd(run.model, {
					inputTokens: run.inputTokens,
					outputTokens: run.outputTokens,
				})
			: null;
	return {
		id: run.id,
		model: run.model,
		effort: run.effort,
		promptVersion: run.promptVersion,
		status: run.status,
		output: run.output,
		grounding: run.grounding,
		itemGrounding: run.itemGrounding,
		failedChecks: run.failedChecks,
		error: run.error,
		inputTokens: run.inputTokens,
		outputTokens: run.outputTokens,
		costUsd,
		traceId: run.traceId,
		createdAt: run.createdAt.toISOString(),
		finishedAt: run.finishedAt?.toISOString() ?? null,
	};
}

export function toReceiptDto(row: ReceiptRow): ReceiptDto {
	return {
		merchant: row.merchant,
		purchasedOn: row.purchasedOn,
		currency: row.currency,
		subtotal: row.subtotal,
		tax: row.tax,
		tip: row.tip,
		total: row.total,
		paymentLast4: row.paymentLast4,
		category: row.category,
		lineItems: row.lineItems,
		deductiblePct: row.deductiblePct,
		editedAt: row.editedAt?.toISOString() ?? null,
		reviewedAt: row.reviewedAt?.toISOString() ?? null,
	};
}

export function toSummaryDto(
	doc: Pick<DocumentRow, "id" | "filename" | "createdAt">,
	latestRunStatus: RunStatus | undefined,
	receipt:
		| Pick<
				ReceiptRow,
				| "merchant"
				| "purchasedOn"
				| "currency"
				| "total"
				| "category"
				| "editedAt"
				| "reviewedAt"
		  >
		| undefined,
): DocumentSummaryDto {
	return {
		id: doc.id,
		filename: doc.filename,
		createdAt: doc.createdAt.toISOString(),
		status: latestRunStatus ?? "queued",
		receipt: receipt
			? {
					merchant: receipt.merchant,
					purchasedOn: receipt.purchasedOn,
					currency: receipt.currency,
					total: receipt.total,
					category: receipt.category,
					editedAt: receipt.editedAt?.toISOString() ?? null,
					reviewedAt: receipt.reviewedAt?.toISOString() ?? null,
				}
			: null,
	};
}
