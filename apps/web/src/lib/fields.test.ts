import { describe, expect, test } from "bun:test";
import { type ReceiptDto, type RunDto, StoredAmount } from "@receipts/schemas";
import {
	AMOUNT_PATTERN,
	buildFieldMap,
	buildItemMap,
	diffForm,
	type FormValues,
	mergeServer,
	parseForm,
	reviewIssues,
	tidy,
	toFormValues,
} from "./fields";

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

const saved = toFormValues(dto);
const edit = (patch: Partial<FormValues>): FormValues => ({
	...saved,
	...patch,
});

const item = (rowId: string): FormValues["lineItems"][number] => ({
	rowId,
	description: "Latte",
	quantity: "1",
	amount: "4.00",
	kind: null,
});

const run = (over: Partial<RunDto> = {}): RunDto => ({
	id: "run-1",
	model: "m",
	effort: "medium",
	promptVersion: "v1",
	status: "succeeded",
	output: {
		merchant: "Cafe",
		purchased_on: "2026-03-14",
		currency: "USD",
		subtotal: "13.00",
		tax: null,
		tip: null,
		total: "13.00",
		payment_last4: null,
		category: "meals",
		line_items: [
			{ description: "Latte", quantity: 2, amount: "9.00", kind: "coffee_tea" },
			{ description: "Mystery", quantity: null, amount: "4.00", kind: null },
		],
	},
	grounding: {
		merchant: {
			page: 0,
			box: [0, 0, 1, 0.1],
			matched_text: "CAFE",
			ocr_confidence: 0.99,
		},
		purchased_on: null,
		subtotal: null,
		tax: null,
		tip: null,
		total: {
			page: 0,
			box: [0, 0.8, 1, 0.9],
			matched_text: "13.00",
			ocr_confidence: 0.6,
		},
		payment_last4: null,
	},
	itemGrounding: [
		{
			page: 0,
			box: [0, 0.2, 1, 0.3],
			matched_text: "LATTE",
			ocr_confidence: 0.9,
		},
		{
			page: 0,
			box: [0, 0.3, 1, 0.4],
			matched_text: "MYSTERY",
			ocr_confidence: 0.9,
		},
	],
	failedChecks: [],
	error: null,
	inputTokens: null,
	outputTokens: null,
	costUsd: null,
	traceId: null,
	createdAt: "2026-03-14T00:00:00Z",
	finishedAt: "2026-03-14T00:00:01Z",
	...over,
});

test("line item kinds survive load and save", () => {
	const items = parseForm(saved).fields.lineItems;
	expect(items?.map((li) => li.kind)).toEqual(["coffee_tea", null]);
});

test("rows saved before kinds existed load as null", () => {
	const legacy = {
		...dto,
		lineItems: [{ description: "Latte", quantity: 2, amount: "9.00" }],
	} as unknown as ReceiptDto;
	expect(toFormValues(legacy).lineItems[0]?.kind).toBeNull();
});

describe("diffForm", () => {
	test("sends only the fields that changed", () => {
		expect(diffForm(saved, edit({ merchant: "Blue Door" }))).toEqual({
			merchant: "Blue Door",
		});
	});

	test("an amount typed differently from how it is stored is not a change", () => {
		expect(diffForm(saved, edit({ total: "$13" }))).toEqual({});
		expect(diffForm(saved, edit({ total: "13.0" }))).toEqual({});
	});

	test("a cleared amount is sent as null", () => {
		expect(diffForm(saved, edit({ total: "  " }))).toEqual({ total: null });
	});

	test("an unparseable value is held back with a message, not sent as null", () => {
		const draft = edit({ deductiblePct: "half", total: "12.5.0" });
		expect(diffForm(saved, draft)).toEqual({});
		expect(parseForm(draft).errors).toEqual({
			deductiblePct: "Enter a whole number from 0 to 100.",
			total: "Enter an amount, like 12.50.",
		});
	});

	test("deductible percent takes only a whole number from 0 to 100", () => {
		expect(diffForm(saved, edit({ deductiblePct: "40%" }))).toEqual({
			deductiblePct: 40,
		});
		for (const junk of ["250", "40.4", "-3", "abc"]) {
			expect(diffForm(saved, edit({ deductiblePct: junk }))).toEqual({});
			expect(parseForm(edit({ deductiblePct: junk })).errors).toEqual({
				deductiblePct: "Enter a whole number from 0 to 100.",
			});
		}
	});

	test("a bad quantity holds back every line item until it is fixed", () => {
		const draft = edit({
			lineItems: saved.lineItems.map((li, i) =>
				i === 1 ? { ...li, quantity: "two", amount: "5" } : li,
			),
		});
		expect(diffForm(saved, draft)).toEqual({});
		expect(parseForm(draft).errors).toEqual({
			"lineItems[1].quantity": "Enter a number.",
		});
	});

	test("the amount pattern accepts exactly what the API stores", () => {
		for (const s of ["0", "12", "12.5", "-3.25", "1234567890.99"])
			expect([s, AMOUNT_PATTERN.test(s)]).toEqual([
				s,
				StoredAmount.safeParse(s).success,
			]);
		for (const s of ["12.345", "1e3", "12345678901", ".5", "12."])
			expect([s, AMOUNT_PATTERN.test(s)]).toEqual([
				s,
				StoredAmount.safeParse(s).success,
			]);
	});
});

test("tidy reads values back the way they are stored", () => {
	expect(tidy.amount("$1,234.5")).toBe("1234.50");
	expect(tidy.amount("abc")).toBe("abc");
	expect(tidy.pct(" 40% ")).toBe("40");
	expect(tidy.pct("140")).toBe("140");
	expect(tidy.currency("eur")).toBe("EUR");
});

describe("mergeServer", () => {
	test("keeps an edit the server has not seen and takes the rest", () => {
		const draft = edit({ merchant: "Typing still" });
		const server = toFormValues({ ...dto, merchant: "Rerun", total: "14.00" });
		const { values, changed } = mergeServer(saved, draft, server);
		expect(values.merchant).toBe("Typing still");
		expect(values.total).toBe("14.00");
		expect(changed).toEqual(["total"]);
	});

	test("a value the server stores in another form is not a change", () => {
		const typed = edit({
			merchant: "Cafe ",
			total: "13",
			lineItems: [
				{ ...item("row-a"), quantity: "2.0", amount: "9" },
				{ ...item("row-b"), quantity: " 1", amount: "4.00" },
			],
		});
		const server = toFormValues({
			...dto,
			lineItems: [
				{ description: "Latte", quantity: 2, amount: "9.00", kind: null },
				{ description: "Latte", quantity: 1, amount: "4.00", kind: null },
			],
		});
		const { values, changed } = mergeServer(typed, typed, server);
		expect(changed).toEqual([]);
		expect(values.lineItems.map((li) => li.rowId)).toEqual(["row-a", "row-b"]);
	});

	test("line item row ids alone are not an edit", () => {
		const draft = edit({
			lineItems: saved.lineItems.map((li) => ({
				...li,
				rowId: crypto.randomUUID(),
			})),
		});
		const server = toFormValues({ ...dto, lineItems: [] });
		expect(mergeServer(saved, draft, server).values.lineItems).toEqual([]);
	});
});

describe("buildFieldMap", () => {
	test("a value the person changed loses its box on the photo", () => {
		const map = buildFieldMap(run(), edit({ merchant: "Someone else" }));
		expect(map.merchant.box).toBeNull();
		expect(buildFieldMap(run(), saved).merchant.box).toEqual([0, 0, 1, 0.1]);
	});

	test("an amount typed in another form keeps its box", () => {
		expect(
			buildFieldMap(run(), edit({ total: "13" })).total.box,
		).not.toBeNull();
	});

	test("low confidence and unlocated values are hard to read until edited", () => {
		const map = buildFieldMap(run(), saved);
		expect(map.total.hardToRead).toBe(true);
		expect(map.purchased_on.hardToRead).toBe(true);
		expect(map.merchant.hardToRead).toBe(false);
		expect(map.tip.hardToRead).toBe(false);
		expect(
			buildFieldMap(run(), edit({ total: "15.00" })).total.hardToRead,
		).toBe(false);
	});
});

test("line items keep their boxes by value after another row is removed", () => {
	const rows = [saved.lineItems[1]].filter((r) => r !== undefined);
	const map = buildItemMap(run(), rows);
	expect(map["saved-1"]?.box).toEqual([0, 0.3, 1, 0.4]);
	const edited = rows.map((r) => ({ ...r, amount: "5.00" }));
	expect(buildItemMap(run(), edited)["saved-1"]?.box).toBeNull();
});

describe("reviewIssues", () => {
	test("says what does not add up, with the numbers", () => {
		const draft = edit({
			subtotal: "21.75",
			tax: "1.85",
			tip: "3.00",
			total: "27.84",
		});
		expect(reviewIssues(draft, run()).map((i) => i.text)).toEqual([
			"Subtotal, tax and tip add up to $26.60, not the $27.84 total.",
			"Items add up to $13.00, not the $21.75 subtotal.",
		]);
	});

	test("clears as soon as the numbers reconcile", () => {
		expect(reviewIssues(saved, run())).toEqual([]);
	});

	test("missing date and total are named", () => {
		const checks = reviewIssues(
			edit({ total: "", purchasedOn: "" }),
			run(),
		).map((i) => i.check);
		expect(checks).toEqual(["total_present", "date_present"]);
	});

	test("the tip check keeps the run's verdict until a tip is entered", () => {
		const r = run({ failedChecks: ["tip_shown_but_missing"] });
		expect(reviewIssues(saved, r).map((i) => i.check)).toEqual([
			"tip_shown_but_missing",
		]);
		expect(reviewIssues(edit({ tip: "0.00" }), r)).toEqual([]);
	});
});
