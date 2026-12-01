import { describe, expect, test } from "bun:test";
import type { Receipt } from "@receipts/schemas";
import { runChecks } from "../src/checks";

const good: Receipt = {
	merchant: "Blue Door Cafe",
	purchased_on: "2026-03-14",
	currency: "USD",
	subtotal: "13.00",
	tax: "1.11",
	tip: "2.00",
	total: "16.11",
	payment_last4: "4242",
	category: "meals",
	line_items: [
		{ description: "Latte", quantity: 2, amount: "9.00", kind: null },
		{ description: "Croissant", quantity: 1, amount: "4.00", kind: null },
	],
};

describe("runChecks", () => {
	test("a consistent receipt fails nothing", () => {
		expect(runChecks(good, null)).toEqual([]);
	});

	test("floating point sums are compared in cents", () => {
		const r: Receipt = {
			...good,
			subtotal: "0.30",
			tax: null,
			tip: null,
			total: "0.30",
			line_items: [
				{ description: "a", quantity: 1, amount: "0.10", kind: null },
				{ description: "b", quantity: 1, amount: "0.20", kind: null },
			],
		};
		expect(runChecks(r, null)).toEqual([]);
	});

	test("flags line items that do not add to the subtotal", () => {
		expect(
			runChecks({ ...good, subtotal: "13.01", total: "16.12" }, null),
		).toEqual(["line_items_match_subtotal"]);
	});

	test("flags a total that disagrees with subtotal, tax and tip", () => {
		expect(runChecks({ ...good, total: "16.00" }, null)).toEqual([
			"subtotal_tax_tip_match_total",
		]);
	});

	test("a missing tip counts as zero", () => {
		expect(runChecks({ ...good, tip: null, total: "14.11" }, null)).toEqual([]);
	});

	test("flags a missing total and a missing date", () => {
		expect(
			runChecks({ ...good, total: null, purchased_on: null }, null),
		).toEqual(["total_present", "date_present"]);
	});

	test("skips arithmetic checks when there is nothing to compare", () => {
		expect(
			runChecks({ ...good, subtotal: null, line_items: [] }, null),
		).toEqual([]);
	});

	test("an unparseable amount fails its check", () => {
		expect(runChecks({ ...good, tax: "abc" }, null)).toEqual([
			"subtotal_tax_tip_match_total",
		]);
	});
});
