import { expect, test } from "bun:test";
import type { ReceiptDto } from "@receipts/schemas";
import { toFormValues, toPatch } from "./fields";

const dto: ReceiptDto = {
	merchant: "Cafe",
	purchasedOn: "2026-03-14",
	currency: "USD",
	subtotal: "13.00",
	tax: null,
	tip: null,
	total: "13.00",
	paymentLast4: null,
	category: "meals",
	lineItems: [
		{ description: "Latte", quantity: 2, amount: "9.00", kind: "coffee_tea" },
		{ description: "Mystery", quantity: null, amount: "4.00", kind: null },
	],
	deductiblePct: null,
	editedAt: null,
	reviewedAt: null,
};

test("line item kinds survive load and save", () => {
	const patch = toPatch(toFormValues(dto), false);
	expect(patch.lineItems?.map((li) => li.kind)).toEqual(["coffee_tea", null]);
});

test("rows saved before kinds existed load as null", () => {
	const legacy = {
		...dto,
		lineItems: [{ description: "Latte", quantity: 2, amount: "9.00" }],
	} as unknown as ReceiptDto;
	expect(toFormValues(legacy).lineItems[0]?.kind).toBeNull();
});
