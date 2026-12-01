import { parseCents } from "@receipts/extractor";
import type { Receipt } from "@receipts/schemas";

export const EXACT_FIELDS = [
	"purchased_on",
	"currency",
	"payment_last4",
] as const;
export const AMOUNT_FIELDS = ["subtotal", "tax", "tip", "total"] as const;
export const JUDGED_FIELDS = ["merchant", "category", "line_items"] as const;
export const KIND_FIELD = "kind" as const;

export type ExactField = (typeof EXACT_FIELDS)[number];
export type AmountField = (typeof AMOUNT_FIELDS)[number];
export type JudgedField = (typeof JUDGED_FIELDS)[number];
export type ScoredField =
	| ExactField
	| AmountField
	| JudgedField
	| typeof KIND_FIELD;

export const SCORED_FIELDS: readonly ScoredField[] = [
	"merchant",
	"purchased_on",
	"currency",
	"subtotal",
	"tax",
	"tip",
	"total",
	"payment_last4",
	"category",
	"line_items",
	KIND_FIELD,
];

export function amountsEqual(a: string | null, b: string | null): boolean {
	if (a === null || b === null) return a === b;
	const ca = parseCents(a);
	const cb = parseCents(b);
	return ca !== null && ca === cb;
}

export function compareDeterministic(
	expected: Receipt,
	actual: Receipt,
): Record<ExactField | AmountField, boolean> {
	return {
		purchased_on: expected.purchased_on === actual.purchased_on,
		currency: expected.currency === actual.currency,
		payment_last4: expected.payment_last4 === actual.payment_last4,
		subtotal: amountsEqual(expected.subtotal, actual.subtotal),
		tax: amountsEqual(expected.tax, actual.tax),
		tip: amountsEqual(expected.tip, actual.tip),
		total: amountsEqual(expected.total, actual.total),
	};
}

export function lineItemShapeMatches(
	expected: Receipt,
	actual: Receipt,
): boolean {
	if (expected.line_items.length !== actual.line_items.length) return false;
	return expected.line_items.every((item, i) => {
		const other = actual.line_items[i];
		return (
			other !== undefined &&
			item.quantity === other.quantity &&
			amountsEqual(item.amount, other.amount)
		);
	});
}

export type KindScore = { matched: number; total: number };

/** Exact enum comparison per expected item, aligned by printed order. */
export function compareKinds(expected: Receipt, actual: Receipt): KindScore {
	const matched = expected.line_items.filter(
		(item, i) => item.kind === actual.line_items[i]?.kind,
	).length;
	return { matched, total: expected.line_items.length };
}
