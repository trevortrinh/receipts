import { describe, expect, test } from "bun:test";
import { OcrResult, type Receipt } from "@receipts/schemas";
import { runChecks } from "../src/checks";
import { groundReceipt } from "../src/ground";
import checkedFixture from "./fixtures/tip-checked.ocr.json";
import handwrittenFixture from "./fixtures/tip-handwritten.ocr.json";
import unchosenFixture from "./fixtures/tip-unchosen.ocr.json";

// OCR output of the synthetic slips in evals/cases: copper_kettle_bistro has
// the 20% box checked, lantern_noodle_house has tip and total written by hand,
// saltgrass_grill has nothing chosen.
const checked = OcrResult.parse(checkedFixture);
const handwritten = OcrResult.parse(handwrittenFixture);
const unchosen = OcrResult.parse(unchosenFixture);

const slip = (over: Partial<Receipt>): Receipt => ({
	merchant: null,
	purchased_on: "2026-09-18",
	currency: "USD",
	subtotal: null,
	tax: null,
	tip: null,
	total: null,
	payment_last4: null,
	category: "meals",
	line_items: [],
	...over,
});

const checkedPreTip = slip({ subtotal: "94.00", tax: "8.23", total: "102.23" });
const checkedCharged = { ...checkedPreTip, tip: "18.80", total: "121.03" };

describe("a chosen tip", () => {
	test("a pre-tip total with no tip fails review on a slip that shows tip amounts", () => {
		expect(runChecks(checkedPreTip, checked)).toEqual([
			"tip_shown_but_missing",
		]);
		expect(
			runChecks(
				slip({ subtotal: "32.75", tax: "2.95", total: "35.70" }),
				handwritten,
			),
		).toEqual(["tip_shown_but_missing"]);
	});

	test("the charged total with the chosen tip passes", () => {
		expect(runChecks(checkedCharged, checked)).toEqual([]);
	});

	test("an unmarked tip table still asks a human to confirm no tip", () => {
		expect(
			runChecks(
				slip({ subtotal: "39.50", tax: "3.16", total: "42.66" }),
				unchosen,
			),
		).toEqual(["tip_shown_but_missing"]);
	});

	test("a missing OCR result cannot flag a tip", () => {
		expect(runChecks(checkedPreTip, null)).toEqual([]);
	});

	test("tip and total ground to the checked option's line", () => {
		const g = groundReceipt(checkedCharged, checked);
		expect(g.tip?.matched_text).toBe("20%: (Tip $18.80 Total $121.03)");
		expect(g.total?.matched_text).toBe("20%: (Tip $18.80 Total $121.03)");
	});

	test("tip and total ground to the handwritten amounts", () => {
		const g = groundReceipt(slip({ tip: "7.00", total: "42.70" }), handwritten);
		expect(g.tip?.matched_text).toBe("7.00");
		expect(g.total?.matched_text).toBe("42.70");
	});
});
