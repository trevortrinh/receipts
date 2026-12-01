import { afterAll, beforeAll, expect, test } from "bun:test";
import type { InsightsDto, ItemKind } from "@receipts/schemas";
import { documents, receipts } from "../src/db/schema";
import { normalizeName } from "../src/insights";
import { createTestHarness, type Harness } from "./helpers";

let h: Harness;
beforeAll(async () => {
	h = await createTestHarness();
});
afterAll(() => h.close());

const item = (
	description: string,
	amount: string | null,
	kind: ItemKind | null,
) => ({ description, quantity: null, amount, kind });

let seq = 0;
/** Approved unless the values say otherwise. */
async function addReceipt(
	values: Omit<typeof receipts.$inferInsert, "documentId">,
) {
	seq += 1;
	const [doc] = await h.db
		.insert(documents)
		.values({
			sha256: `insights-${seq}`,
			filename: "r.png",
			mimeType: "image/png",
			sizeBytes: 1,
		})
		.returning();
	await h.db.insert(receipts).values({
		documentId: (doc as { id: string }).id,
		reviewedAt: new Date(),
		...values,
	});
}

async function insights(year: number) {
	const res = await h.app.request(`/api/insights?year=${year}`);
	expect(res.status).toBe(200);
	return (await res.json()) as InsightsDto;
}

test("normalizeName folds case, spacing, accents and trailing punctuation", () => {
	expect(normalizeName("  Café  Latte. ")).toBe("cafe latte");
	expect(normalizeName("LATTE!!")).toBe("latte");
	expect(normalizeName("2x4 Stud 8ft")).toBe("2x4 stud 8ft");
});

test("groups by currency, kind and normalized item name for the year", async () => {
	await addReceipt({
		merchant: "Blue Door Cafe",
		currency: "USD",
		purchasedOn: "2026-03-14",
		total: "26.00",
		lineItems: [
			item("Latte", "4.50", "coffee_tea"),
			item("Croissant", "4.00", "dessert_bakery"),
			item("Tip", "3.00", "tax_tip_discount"),
		],
	});
	await addReceipt({
		merchant: "BLUE DOOR CAFE.",
		currency: "USD",
		purchasedOn: "2026-04-02",
		total: "9.00",
		lineItems: [
			item("LATTE.", "4.50", "coffee_tea"),
			item("latte", "4.50", "coffee_tea"),
			item("Mystery", null, null),
		],
	});
	await addReceipt({
		merchant: "Café Paris",
		currency: "EUR",
		purchasedOn: "2026-05-01",
		total: "12.00",
		lineItems: [item("Latte", "12.00", "coffee_tea")],
	});
	await addReceipt({
		merchant: "Blue Door Cafe",
		currency: "USD",
		purchasedOn: "2025-12-31",
		total: "999.00",
		lineItems: [item("Latte", "999.00", "coffee_tea")],
	});

	const body = await insights(2026);
	expect(body.year).toBe(2026);
	expect(body.currencies.map((c) => c.currency)).toEqual(["EUR", "USD"]);

	const [eur, usd] = body.currencies;
	expect(eur?.spend).toBe("12.00");
	expect(eur?.byKind).toEqual([
		{ kind: "coffee_tea", itemCount: 1, spend: "12.00" },
	]);

	expect(usd?.receiptCount).toBe(2);
	expect(usd?.itemCount).toBe(6);
	expect(usd?.spend).toBe("35.00");
	expect(usd?.itemSpend).toBe("20.50");
	expect(usd?.itemizedReceiptCount).toBe(2);
	expect(usd?.byKind).toEqual([
		{ kind: "coffee_tea", itemCount: 3, spend: "13.50" },
		{ kind: "dessert_bakery", itemCount: 1, spend: "4.00" },
		{ kind: "tax_tip_discount", itemCount: 1, spend: "3.00" },
		{ kind: "unclassified", itemCount: 1, spend: "0.00" },
	]);
	expect(usd?.topItemsByCount[0]).toEqual({
		name: "latte",
		count: 3,
		spend: "13.50",
	});
	expect(usd?.topItemsBySpend.map((i) => i.name)).toEqual([
		"latte",
		"croissant",
		"mystery",
	]);
	expect(usd?.topMerchants).toEqual([
		{ merchant: "Blue Door Cafe", receiptCount: 2, spend: "35.00" },
	]);
});

test("top lists stop at ten and tie-break by name", async () => {
	await addReceipt({
		merchant: "Many Items",
		currency: "CAD",
		purchasedOn: "2026-06-01",
		total: "100.00",
		lineItems: Array.from({ length: 12 }, (_, i) =>
			item(`item ${String.fromCharCode(97 + i)}`, "1.00", "other"),
		),
	});
	const cad = (await insights(2026)).currencies.find(
		(c) => c.currency === "CAD",
	);
	expect(cad?.topItemsByCount).toHaveLength(10);
	expect(cad?.topItemsByCount[0]?.name).toBe("item a");
	expect(cad?.topItemsByCount[9]?.name).toBe("item j");
});

test("an item amount that is not a number counts as zero, not NaN", async () => {
	await addReceipt({
		merchant: "Odd Shop",
		currency: "GBP",
		purchasedOn: "2026-08-01",
		total: "3.00",
		lineItems: [item("Pen", "n/a", "other"), item("Pad", "$1,003.00", "other")],
	});
	const gbp = (await insights(2026)).currencies.find(
		(c) => c.currency === "GBP",
	);
	expect(gbp?.byKind).toEqual([
		{ kind: "other", itemCount: 2, spend: "1003.00" },
	]);
});

test("receipts with no currency stay in their own block, last", async () => {
	await addReceipt({
		merchant: "Cash Shop",
		currency: null,
		purchasedOn: "2026-07-01",
		total: "5.00",
		lineItems: [item("Gum", "5.00", "snack")],
	});
	const currencies = (await insights(2026)).currencies.map((c) => c.currency);
	expect(currencies.at(-1)).toBeNull();
});

test("counts approved receipts only, so the receipt total and merchants agree", async () => {
	await addReceipt({
		merchant: "Hardware Co",
		currency: "AUD",
		purchasedOn: "2022-02-01",
		total: "50.00",
		lineItems: [item("Screws", "20.00", "other")],
	});
	await addReceipt({
		merchant: "Fuel Stop",
		currency: "AUD",
		purchasedOn: "2022-02-02",
		total: "30.00",
		lineItems: [],
	});
	await addReceipt({
		merchant: "Hardware Co",
		currency: "AUD",
		purchasedOn: "2022-02-03",
		total: "999.00",
		lineItems: [item("Drill", "999.00", "other")],
		reviewedAt: null,
	});

	const [aud] = (await insights(2022)).currencies;
	expect(aud?.receiptCount).toBe(2);
	expect(aud?.spend).toBe("80.00");
	expect(aud?.itemSpend).toBe("20.00");
	expect(aud?.itemizedReceiptCount).toBe(1);
	expect(aud?.byKind).toEqual([
		{ kind: "other", itemCount: 1, spend: "20.00" },
	]);
	const merchantCents = (aud?.topMerchants ?? []).reduce(
		(c, m) => c + Math.round(Number(m.spend) * 100),
		0,
	);
	expect(merchantCents).toBe(8000);
});

test("an empty year returns no currency blocks and a bad year is rejected", async () => {
	const empty = await insights(2001);
	expect(empty.currencies).toEqual([]);
	expect(empty.years).toEqual([2026, 2025, 2022]);
	expect((await h.app.request("/api/insights?year=abc")).status).toBe(400);
});
