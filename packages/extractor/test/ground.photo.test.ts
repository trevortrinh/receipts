import { describe, expect, test } from "bun:test";
import type { OcrResult, Receipt } from "@receipts/schemas";
import { groundReceipt } from "../src/ground";

type Row = [text: string, box: [number, number, number, number]];

function ocrOf(rows: Row[]): OcrResult {
	return {
		engine: "synthetic",
		engine_version: "0",
		pages: [
			{
				width: 600,
				height: 900,
				lines: rows.map(([text, box]) => ({ text, box, confidence: 0.9 })),
			},
		],
	};
}

const base: Receipt = {
	merchant: null,
	purchased_on: null,
	currency: "USD",
	subtotal: null,
	tax: null,
	tip: null,
	total: null,
	payment_last4: null,
	category: "meals",
	line_items: [],
};

const top = (y: number): [number, number, number, number] => [
	0.2,
	y,
	0.8,
	y + 0.02,
];

describe("dates printed next to a time", () => {
	test("a time glued to a 4-digit year", () => {
		const g = groundReceipt(
			{ ...base, purchased_on: "2031-04-09" },
			ocrOf([["04-09-203110:34", top(0.1)]]),
		);
		expect(g.purchased_on?.matched_text).toBe("04-09-203110:34");
	});

	test("a time glued to a 2-digit year", () => {
		const g = groundReceipt(
			{ ...base, purchased_on: "2031-04-09" },
			ocrOf([["04/09/313:13 PM", top(0.1)]]),
		);
		expect(g.purchased_on?.matched_text).toBe("04/09/313:13 PM");
	});

	test("a glued time does not invent a different year", () => {
		const g = groundReceipt(
			{ ...base, purchased_on: "2033-04-09" },
			ocrOf([["04/09/313:13 PM", top(0.1)]]),
		);
		expect(g.purchased_on).toBeNull();
	});

	test("day-month-year with hyphens and a zero read for the O in the month", () => {
		const g = groundReceipt(
			{ ...base, purchased_on: "2031-10-09" },
			ocrOf([["09-0ct-20312:25:00A", top(0.1)]]),
		);
		expect(g.purchased_on?.matched_text).toBe("09-0ct-20312:25:00A");
	});

	test("a zero inside a non-month word is not a month", () => {
		const g = groundReceipt(
			{ ...base, purchased_on: "2031-10-09" },
			ocrOf([["09-0cx-2031", top(0.1)]]),
		);
		expect(g.purchased_on).toBeNull();
	});
});

describe("amounts", () => {
	test("a middle dot read for the decimal point", () => {
		const g = groundReceipt(
			{ ...base, total: "41.68" },
			ocrOf([
				["Total", [0.2, 0.3, 0.3, 0.32]],
				["$41·68", [0.6, 0.3, 0.8, 0.32]],
			]),
		);
		expect(g.total?.matched_text).toBe("$41·68");
	});

	test("a lone Amount label grounds the total", () => {
		const g = groundReceipt(
			{ ...base, total: "88.12" },
			ocrOf([
				["Card Reader", [0.2, 0.2, 0.4, 0.22]],
				["Amount", [0.2, 0.3, 0.3, 0.32]],
				["$88.12", [0.6, 0.3, 0.8, 0.32]],
				["Add a Tip:", [0.2, 0.4, 0.4, 0.42]],
			]),
		);
		expect(g.total?.matched_text).toBe("$88.12");
	});

	test("Amount does not label the total when the value appears twice", () => {
		const g = groundReceipt(
			{ ...base, total: "88.12" },
			ocrOf([
				["Amount", [0.2, 0.3, 0.3, 0.32]],
				["$88.12", [0.6, 0.3, 0.8, 0.32]],
				["Burger", [0.2, 0.5, 0.3, 0.52]],
				["$88.12", [0.6, 0.5, 0.8, 0.52]],
			]),
		);
		expect(g.total).toBeNull();
	});

	test("Tip Amount and Amount Tendered do not label the total", () => {
		for (const label of ["Tip Amount", "Amount Tendered"]) {
			const g = groundReceipt(
				{ ...base, total: "20.00" },
				ocrOf([
					[label, [0.2, 0.3, 0.4, 0.32]],
					["$20.00", [0.6, 0.3, 0.8, 0.32]],
				]),
			);
			expect(g.total).toBeNull();
		}
	});
});

describe("photographed at a slight angle", () => {
	// The amount column rides 0.013 above its labels, close to the row pitch.
	const tilted = (totalAmountRow: number): OcrResult =>
		ocrOf([
			["Subtotal", [0.3, 0.642, 0.38, 0.663]],
			["$104.00", [0.59, 0.63, 0.66, 0.65]],
			["Tax", [0.3, 0.665, 0.34, 0.681]],
			["$9.24", [0.61, 0.648, 0.66, 0.668]],
			["Total", [0.3, 0.68, 0.35, 0.701]],
			["$113.24", [0.6, totalAmountRow, 0.66, totalAmountRow + 0.022]],
		]);

	test("pairs each label with the amount that rides above it", () => {
		const g = groundReceipt(
			{ ...base, subtotal: "104.00", tax: "9.24", total: "113.24" },
			tilted(0.666),
		);
		expect(g.total?.matched_text).toBe("$113.24");
		expect(g.subtotal?.matched_text).toBe("$104.00");
	});

	test("an amount between rows of unrelated labels stays ungrounded", () => {
		const g = groundReceipt(
			{ ...base, total: "55.55" },
			ocrOf([
				["Subtotal", [0.3, 0.642, 0.38, 0.663]],
				["$104.00", [0.59, 0.63, 0.66, 0.65]],
				["Tax", [0.3, 0.665, 0.34, 0.681]],
				["$9.24", [0.61, 0.648, 0.66, 0.668]],
				["Discount", [0.3, 0.68, 0.35, 0.701]],
				["$55.55", [0.6, 0.666, 0.66, 0.688]],
			]),
		);
		expect(g.total).toBeNull();
	});
});
