import { describe, expect, test } from "bun:test";
import { OcrResult, type Receipt } from "@receipts/schemas";
import { groundReceipt } from "../src/ground";
import fixture from "./fixtures/cafe.ocr.json";

const ocr = OcrResult.parse(fixture);

const receipt: Receipt = {
	merchant: "Blue Door Café",
	purchased_on: "2026-03-14",
	currency: "USD",
	subtotal: "13.00",
	tax: "1.11",
	tip: null,
	total: "14.11",
	payment_last4: "4242",
	category: "meals",
	line_items: [],
};

describe("groundReceipt", () => {
	test("links each field to the line that carries it", () => {
		const g = groundReceipt(receipt, ocr);
		expect(g.merchant?.matched_text).toBe("BLUE DOOR CAFE");
		expect(g.purchased_on?.matched_text).toBe("Date: 03/14/2026");
		expect(g.payment_last4?.matched_text).toBe("VISA ****4242");
		expect(g.total?.box).toEqual([0.7, 0.5, 0.9, 0.53]);
		expect(g.total?.ocr_confidence).toBe(0.99);
		expect(g.total?.page).toBe(0);
	});

	test("prefers the labelled line when SUBTOTAL and TOTAL amounts coincide", () => {
		const same: Receipt = { ...receipt, subtotal: "14.11", total: "14.11" };
		const g = groundReceipt(same, {
			...ocr,
			pages: [
				{
					width: 600,
					height: 900,
					lines: [
						{ text: "SUBTOTAL", box: [0.1, 0.4, 0.4, 0.43], confidence: 1 },
						{ text: "14.11", box: [0.7, 0.4, 0.9, 0.43], confidence: 1 },
						{ text: "TOTAL", box: [0.1, 0.5, 0.4, 0.53], confidence: 1 },
						{ text: "14.11", box: [0.7, 0.5, 0.9, 0.53], confidence: 1 },
					],
				},
			],
		});
		expect(g.subtotal?.box[1]).toBe(0.4);
		expect(g.total?.box[1]).toBe(0.5);
	});

	test("does not ground TOTAL on a SUBTOTAL-only line", () => {
		const g = groundReceipt(
			{ ...receipt, total: "13.00" },
			{
				...ocr,
				pages: [
					{
						width: 600,
						height: 900,
						lines: [
							{
								text: "SUBTOTAL $13.00",
								box: [0.1, 0.4, 0.9, 0.43],
								confidence: 1,
							},
						],
					},
				],
			},
		);
		expect(g.total).toBeNull();
		expect(g.subtotal?.matched_text).toBe("SUBTOTAL $13.00");
	});

	test("compares amounts in cents regardless of formatting", () => {
		const g = groundReceipt({ ...receipt, subtotal: "13" }, ocr);
		expect(g.subtotal?.matched_text).toBe("$13.00");
	});

	test("reads other date formats", () => {
		const lines = (text: string) => ({
			...ocr,
			pages: [
				{
					width: 600,
					height: 900,
					lines: [
						{
							text,
							box: [0, 0, 1, 0.1] as [number, number, number, number],
							confidence: 1,
						},
					],
				},
			],
		});
		for (const text of [
			"Mar 14, 2026",
			"14 March 2026",
			"2026-03-14",
			"3/14/26",
		]) {
			expect(
				groundReceipt(receipt, lines(text)).purchased_on?.matched_text,
			).toBe(text);
		}
		expect(groundReceipt(receipt, lines("03/15/2026")).purchased_on).toBeNull();
	});

	test("returns null for values absent from the OCR", () => {
		const g = groundReceipt(
			{
				...receipt,
				tip: "3.00",
				total: "99.99",
				payment_last4: "1111",
				merchant: "Zebra Hardware",
			},
			ocr,
		);
		expect(g.tip).toBeNull();
		expect(g.total).toBeNull();
		expect(g.payment_last4).toBeNull();
		expect(g.merchant).toBeNull();
	});

	test("grounds a card number the model wrote with its mask or a label", () => {
		for (const payment_last4 of ["****4242", "Visa ending 4242", "4242"]) {
			const g = groundReceipt({ ...receipt, payment_last4 }, ocr);
			expect(g.payment_last4?.matched_text).toBe("VISA ****4242");
		}
	});

	test("a card value with no four digits grounds nothing", () => {
		for (const payment_last4 of ["****", "(42", "[unreadable]"]) {
			const g = groundReceipt({ ...receipt, payment_last4 }, ocr);
			expect(g.payment_last4).toBeNull();
		}
	});

	test("subtotal, tax and tip need a labelled line", () => {
		const g = groundReceipt(
			{ ...receipt, subtotal: "4.00", tax: "9.00", tip: "4.00" },
			ocr,
		);
		expect(g.subtotal).toBeNull();
		expect(g.tax).toBeNull();
		expect(g.tip).toBeNull();
	});

	test("a bare year-like number is not a card number", () => {
		const g = groundReceipt({ ...receipt, payment_last4: "2026" }, ocr);
		expect(g.payment_last4).toBeNull();
	});

	test("matches a merchant whose words OCR ran together", () => {
		const line = (text: string, y: number) => ({
			text,
			box: [0, y, 1, y + 0.05] as [number, number, number, number],
			confidence: 0.9,
		});
		const g = groundReceipt(
			{ ...receipt, merchant: "Gray Owl Bakery" },
			{
				...ocr,
				pages: [
					{
						width: 600,
						height: 900,
						lines: [line("GRAY OWLBAKERY", 0), line("12 Elm Road", 0.1)],
					},
				],
			},
		);
		expect(g.merchant?.matched_text).toBe("GRAY OWLBAKERY");
	});

	test("does not match a short merchant word buried inside another word", () => {
		const g = groundReceipt(
			{ ...receipt, merchant: "Ace Owl" },
			{
				...ocr,
				pages: [
					{
						width: 600,
						height: 900,
						lines: [
							{ text: "SPACEBOWLING", box: [0, 0, 1, 0.05], confidence: 0.9 },
						],
					},
				],
			},
		);
		expect(g.merchant).toBeNull();
	});

	test("tolerates a one-letter OCR error in the merchant", () => {
		const g = groundReceipt(
			{ ...receipt, merchant: "Hartley Hardware" },
			{
				...ocr,
				pages: [
					{
						width: 600,
						height: 900,
						lines: [
							{
								text: "HARTLEY HARDWARF",
								box: [0, 0, 1, 0.1],
								confidence: 0.9,
							},
						],
					},
				],
			},
		);
		expect(g.merchant?.matched_text).toBe("HARTLEY HARDWARF");
	});

	test("every field is null when OCR is null", () => {
		const g = groundReceipt(receipt, null);
		expect(Object.keys(g).sort()).toEqual([
			"merchant",
			"payment_last4",
			"purchased_on",
			"subtotal",
			"tax",
			"tip",
			"total",
		]);
		expect(Object.values(g).every((v) => v === null)).toBe(true);
	});
});
