import type { FieldGrounding, Grounding, Receipt } from "@receipts/schemas";
import type { Extractor } from "./deps";

const box: FieldGrounding = {
	page: 0,
	box: [0.1, 0.1, 0.5, 0.15],
	matched_text: "fake",
	ocr_confidence: 0.99,
};

export const fakeReceipt: Receipt = {
	merchant: "Home Depot",
	purchased_on: "2026-03-14",
	currency: "USD",
	subtotal: "100.00",
	tax: "8.25",
	tip: null,
	total: "108.25",
	payment_last4: "4242",
	category: "supplies",
	line_items: [
		{
			description: "Lumber",
			quantity: 2,
			amount: "100.00",
			kind: "tools_materials",
		},
	],
};

export function createFakeExtractor(
	overrides: Partial<Extractor> = {},
): Extractor {
	return {
		async extract() {
			const grounding: Grounding = {
				merchant: box,
				purchased_on: box,
				subtotal: box,
				tax: box,
				tip: null,
				total: box,
				payment_last4: box,
			};
			return {
				output: fakeReceipt,
				grounding,
				itemGrounding: [box],
				failedChecks: [],
				usage: { inputTokens: 1200, outputTokens: 300 },
			};
		},
		async ocr() {
			return {
				engine: "fake",
				engine_version: "0",
				pages: [{ width: 100, height: 100, lines: [] }],
			};
		},
		estimateCostUsd: () => 0.0012,
		...overrides,
	};
}
