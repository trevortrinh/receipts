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

	test("a whole-number total beside its label", () => {
		const g = groundReceipt(
			{ ...base, currency: "JPY", total: "4480" },
			ocrOf([
				["2 x 1200", [0.2, 0.3, 0.5, 0.32]],
				["合計", [0.2, 0.5, 0.3, 0.52]],
				["Total", [0.3, 0.5, 0.4, 0.52]],
				["¥4,480", [0.6, 0.5, 0.8, 0.52]],
			]),
		);
		expect(g.total?.matched_text).toBe("¥4,480");
	});

	test("a whole number with no total label on its row stays ungrounded", () => {
		const g = groundReceipt(
			{ ...base, currency: "JPY", total: "4480" },
			ocrOf([
				["Room 4480", top(0.3)],
				["Total", top(0.5)],
			]),
		);
		expect(g.total).toBeNull();
	});

	test.each([
		["tax", "8", "Tax 8%"],
		["tax", "8", "Tax 8 %"],
		["total", "12", "Total 12:30"],
		["total", "3", "Total 2026-03-01"],
		["total", "10", "Total 10/15/2026"],
	] as const)(
		"a whole-number %s of %s does not ground on a rate, time or date: %s",
		(field, value, text) => {
			const g = groundReceipt(
				{ ...base, currency: "JPY", [field]: value },
				ocrOf([[text, top(0.5)]]),
			);
			expect(g[field]).toBeNull();
		},
	);

	test("a total with cents does not ground to a whole number", () => {
		const g = groundReceipt(
			{ ...base, total: "12.00" },
			ocrOf([["Total items 12", top(0.5)]]),
		);
		expect(g.total).toBeNull();
	});
});

describe("other scripts and punctuation", () => {
	test.each(["Jul 22，2026 18:04", "Jul 22,2026", "Jul 22, 2026"])(
		"a month name with the year after a comma: %s",
		(text) => {
			const g = groundReceipt(
				{ ...base, purchased_on: "2026-07-22" },
				ocrOf([[text, top(0.1)]]),
			);
			expect(g.purchased_on?.matched_text).toBe(text);
		},
	);

	test("a merchant name in Japanese", () => {
		const g = groundReceipt(
			{ ...base, merchant: "スーパーホテル 新横浜" },
			ocrOf([
				["領収書", top(0.05)],
				["スーパーホテル 新横浜", top(0.1)],
			]),
		);
		expect(g.merchant?.matched_text).toBe("スーパーホテル 新横浜");
	});

	test("a merchant name in Cyrillic", () => {
		const g = groundReceipt(
			{ ...base, merchant: "Кофе Хауз" },
			ocrOf([["КОФЕ ХАУЗ", top(0.1)]]),
		);
		expect(g.merchant?.matched_text).toBe("КОФЕ ХАУЗ");
	});
});

describe("photographed at a slight angle", () => {
	const tilted = (totalAmountRow: number): OcrResult =>
		ocrOf([
			["Subtotal", [0.3, 0.642, 0.38, 0.663]],
			["$80.50", [0.59, 0.63, 0.66, 0.65]],
			["Tax", [0.3, 0.665, 0.34, 0.681]],
			["$7.15", [0.61, 0.648, 0.66, 0.668]],
			["Total", [0.3, 0.68, 0.35, 0.701]],
			["$87.65", [0.6, totalAmountRow, 0.66, totalAmountRow + 0.022]],
		]);

	test("pairs each label with the amount that rides above it", () => {
		const g = groundReceipt(
			{ ...base, subtotal: "80.50", tax: "7.15", total: "87.65" },
			tilted(0.666),
		);
		expect(g.total?.matched_text).toBe("$87.65");
		expect(g.subtotal?.matched_text).toBe("$80.50");
	});

	test("an amount between rows of unrelated labels stays ungrounded", () => {
		const g = groundReceipt(
			{ ...base, total: "55.55" },
			ocrOf([
				["Subtotal", [0.3, 0.642, 0.38, 0.663]],
				["$80.50", [0.59, 0.63, 0.66, 0.65]],
				["Tax", [0.3, 0.665, 0.34, 0.681]],
				["$7.15", [0.61, 0.648, 0.66, 0.668]],
				["Discount", [0.3, 0.68, 0.35, 0.701]],
				["$55.55", [0.6, 0.666, 0.66, 0.688]],
			]),
		);
		expect(g.total).toBeNull();
	});
});
