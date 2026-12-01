import { describe, expect, test } from "bun:test";
import type { LineItem, OcrLine, OcrResult } from "@receipts/schemas";
import { groundItems } from "../src/ground-items";

const ROW_H = 0.02;

function line(text: string, row: number, x0 = 0.1, x1 = 0.5): OcrLine {
	const y0 = 0.1 + row * 0.03;
	return { text, box: [x0, y0, x1, y0 + ROW_H], confidence: 0.95 };
}

// One printed row arrives as a description segment and a separate amount segment.
function printed(description: string, amount: string, row: number): OcrLine[] {
	return [line(description, row), line(amount, row, 0.75, 0.9)];
}

function page(lines: OcrLine[]): OcrResult {
	return {
		engine: "test",
		engine_version: "0",
		pages: [{ width: 600, height: 1800, lines }],
	};
}

const item = (description: string, amount: string | null): LineItem => ({
	description,
	quantity: null,
	amount,
	kind: null,
});

describe("groundItems", () => {
	test("returns null for every item without OCR", () => {
		expect(groundItems([item("Milk", "3.99")], null)).toEqual([null]);
	});

	test("boxes the description and its amount segment as one row", () => {
		const ocr = page([
			line("QUIET HARBOR MARKET", 0),
			...printed("Oat Milk", "4.25", 2),
			...printed("Sourdough Loaf", "6.50", 3),
		]);
		const [milk, bread] = groundItems(
			[item("Oat Milk", "4.25"), item("Sourdough Loaf", "6.50")],
			ocr,
		);
		expect(milk?.matched_text).toBe("Oat Milk 4.25");
		expect(milk?.box).toEqual([0.1, 0.16, 0.9, 0.18]);
		expect(bread?.matched_text).toBe("Sourdough Loaf 6.50");
	});

	test("matches a description OCR ran together", () => {
		const ocr = page(printed("OATMILKORGANIC", "4.25", 2));
		const [g] = groundItems([item("Organic Oat Milk", "4.25")], ocr);
		expect(g?.matched_text).toContain("OATMILKORGANIC");
	});

	test("gives repeated descriptions distinct lines, matched by amount", () => {
		const ocr = page([
			...printed("Sparkling Water", "1.25", 1),
			...printed("Sparkling Water", "1.50", 2),
			...printed("Sparkling Water", "1.25", 3),
		]);
		const result = groundItems(
			[
				item("Sparkling Water", "1.50"),
				item("Sparkling Water", "1.25"),
				item("Sparkling Water", "1.25"),
			],
			ocr,
		);
		const rows = result.map((g) => g?.box[1] ?? 0);
		expect(rows[0]).toBe(0.16);
		expect(rows.slice(1).sort()).toEqual([0.13, 0.19]);
	});

	test("never assigns one OCR line to two items", () => {
		const ocr = page(printed("Sparkling Water", "1.25", 1));
		const result = groundItems(
			[item("Sparkling Water", "1.25"), item("Sparkling Water", "1.25")],
			ocr,
		);
		expect(result[0]).not.toBeNull();
		expect(result[1]).toBeNull();
	});

	test("resolves identical items with identical amounts in reading order", () => {
		const ocr = page([
			...printed("Fuji Apple", "0.89", 1),
			...printed("Fuji Apple", "0.89", 2),
		]);
		const result = groundItems(
			[item("Fuji Apple", "0.89"), item("Fuji Apple", "0.89")],
			ocr,
		);
		expect(result.map((g) => g?.box[1])).toEqual([0.13, 0.16]);
	});

	test("joins a description that wraps onto the next row", () => {
		const ocr = page([
			line("Heavy Duty Contractor", 1),
			line("Trash Bags", 2),
			line("21.99", 2, 0.75, 0.9),
		]);
		const [g] = groundItems(
			[item("Heavy Duty Contractor Trash Bags", "21.99")],
			ocr,
		);
		expect(g?.matched_text).toBe("Heavy Duty Contractor Trash Bags 21.99");
		expect(g?.box).toEqual([0.1, 0.13, 0.9, 0.18]);
	});

	test("leaves an item null when no line resembles it", () => {
		const ocr = page(printed("Oat Milk", "4.25", 1));
		expect(groundItems([item("Cordless Drill", "89.00")], ocr)).toEqual([null]);
	});

	test("grounds an item with no amount on its description alone", () => {
		const ocr = page([line("Gift Wrap Service", 3)]);
		const [g] = groundItems([item("Gift Wrap Service", null)], ocr);
		expect(g?.matched_text).toBe("Gift Wrap Service");
	});

	test("does not hand an item the amount that belongs to a neighbour row", () => {
		const ocr = page([
			line("Copper Elbow", 1),
			...[line("2.10", 2, 0.75, 0.9)],
			line("Brass Valve", 2),
		]);
		const [g] = groundItems([item("Copper Elbow", "2.10")], ocr);
		expect(g?.matched_text).toBe("Copper Elbow");
	});

	test("grounds every item on a 40-line grocery receipt", () => {
		const names = Array.from(
			{ length: 40 },
			(_, i) => `Grocery Product ${String.fromCharCode(97 + (i % 26))}${i}`,
		);
		const items = names.map((n, i) =>
			item(n, `${1 + (i % 7)}.${String(10 + i).slice(-2)}`),
		);
		const lines = [
			line("QUIET HARBOR MARKET", 0),
			...items.flatMap((it, i) =>
				printed(it.description, it.amount ?? "", i + 2),
			),
			...printed("TOTAL", "99.99", 44),
		];
		const result = groundItems(items, page(lines));
		expect(result.every((g) => g !== null)).toBe(true);
		const rows = result.map((g) => g?.box[1] ?? 0);
		expect(rows).toEqual([...rows].sort((a, b) => a - b));
		expect(new Set(rows).size).toBe(40);
	});

	test("repeated grocery items among 40 lines stay on their own rows", () => {
		const lines = Array.from({ length: 40 }, (_, i) =>
			printed(i % 5 === 0 ? "Whole Milk" : `Pantry Staple ${i}`, "2.49", i),
		).flat();
		const items = Array.from({ length: 40 }, (_, i) =>
			item(i % 5 === 0 ? "Whole Milk" : `Pantry Staple ${i}`, "2.49"),
		);
		const result = groundItems(items, page(lines));
		const rows = result.map((g) => g?.box[1]);
		expect(rows.every((r) => r !== undefined)).toBe(true);
		expect(new Set(rows).size).toBe(40);
		expect(result.map((g) => g?.matched_text.startsWith("Whole"))).toEqual(
			items.map((it) => it.description === "Whole Milk"),
		);
	});

	test("pairs amounts by row on a tilted page", () => {
		const tilt = 0.02;
		const tilted = (text: string, row: number, x0: number, x1: number) => {
			const drift = tilt * ((x0 + x1) / 2 - 0.5);
			const l = line(text, row, x0, x1);
			return {
				...l,
				box: [l.box[0], l.box[1] + drift, l.box[2], l.box[3] + drift],
			} as OcrLine;
		};
		const ocr = page([
			tilted("Cedar Shim", 1, 0.1, 0.4),
			tilted("3.10", 1, 0.75, 0.9),
			tilted("Wood Glue", 2, 0.1, 0.4),
			tilted("5.20", 2, 0.75, 0.9),
			tilted("TOTAL", 3, 0.1, 0.4),
			tilted("8.30", 3, 0.75, 0.9),
		]);
		const [shim, glue] = groundItems(
			[item("Cedar Shim", "3.10"), item("Wood Glue", "5.20")],
			ocr,
		);
		expect(shim?.matched_text).toBe("Cedar Shim 3.10");
		expect(glue?.matched_text).toBe("Wood Glue 5.20");
	});
});
