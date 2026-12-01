import { describe, expect, test } from "bun:test";
import type { ItemKind, Receipt } from "@receipts/schemas";
import {
	compareDeterministic,
	compareKinds,
	lineItemShapeMatches,
} from "../compare";

const base: Receipt = {
	merchant: "Blue Door Cafe",
	purchased_on: "2026-03-14",
	currency: "USD",
	subtotal: "21.75",
	tax: "1.85",
	tip: null,
	total: "23.60",
	payment_last4: "4242",
	category: "meals",
	line_items: [
		{ description: "Latte", quantity: 2, amount: "9.00", kind: null },
		{ description: "Bagel", quantity: null, amount: "4.00", kind: null },
	],
};

describe("compareDeterministic", () => {
	test("identical receipts match everywhere", () => {
		expect(Object.values(compareDeterministic(base, base)).every(Boolean)).toBe(
			true,
		);
	});

	test("amounts compare in cents, not as strings", () => {
		const r = compareDeterministic(base, {
			...base,
			subtotal: "21.750",
			tax: "$1.85",
			total: "23.6",
		});
		expect(r.subtotal && r.tax && r.total).toBe(true);
		expect(compareDeterministic(base, { ...base, total: "23.61" }).total).toBe(
			false,
		);
	});

	test("null matches null but not a value", () => {
		expect(compareDeterministic(base, base).tip).toBe(true);
		expect(compareDeterministic(base, { ...base, tip: "0.00" }).tip).toBe(
			false,
		);
		expect(compareDeterministic({ ...base, tip: "3.00" }, base).tip).toBe(
			false,
		);
	});

	test("date, last4 and currency are exact", () => {
		const r = compareDeterministic(base, {
			...base,
			purchased_on: "2026-14-03",
			payment_last4: "4243",
			currency: "usd",
		});
		expect(r.purchased_on).toBe(false);
		expect(r.payment_last4).toBe(false);
		expect(r.currency).toBe(false);
	});
});

describe("lineItemShapeMatches", () => {
	test("ignores descriptions", () => {
		const renamed = {
			...base,
			line_items: base.line_items.map((i) => ({ ...i, description: "x" })),
		};
		expect(lineItemShapeMatches(base, renamed)).toBe(true);
	});

	test("fails on count, quantity or amount differences", () => {
		const [first, second] = base.line_items;
		if (!first || !second) throw new Error("fixture");
		expect(lineItemShapeMatches(base, { ...base, line_items: [first] })).toBe(
			false,
		);
		expect(
			lineItemShapeMatches(base, {
				...base,
				line_items: [{ ...first, quantity: 1 }, second],
			}),
		).toBe(false);
		expect(
			lineItemShapeMatches(base, {
				...base,
				line_items: [first, { ...second, amount: "4.01" }],
			}),
		).toBe(false);
	});
});

describe("compareKinds", () => {
	const withKinds = (kinds: (ItemKind | null)[]): Receipt => ({
		...base,
		line_items: kinds.map((kind, i) => ({
			description: `item ${i}`,
			quantity: null,
			amount: "1.00",
			kind,
		})),
	});

	test("counts exact kind matches in printed order", () => {
		const expected = withKinds(["coffee_tea", "breakfast", "dessert_bakery"]);
		expect(compareKinds(expected, expected)).toEqual({ matched: 3, total: 3 });
		expect(
			compareKinds(
				expected,
				withKinds(["coffee_tea", "main_dish", "dessert_bakery"]),
			),
		).toEqual({ matched: 2, total: 3 });
	});

	test("a missing item or a null kind is a miss", () => {
		const expected = withKinds(["fuel", "other"]);
		expect(compareKinds(expected, withKinds(["fuel"]))).toEqual({
			matched: 1,
			total: 2,
		});
		expect(compareKinds(expected, withKinds(["fuel", null]))).toEqual({
			matched: 1,
			total: 2,
		});
	});
});
