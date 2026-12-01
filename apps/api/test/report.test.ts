import { afterAll, beforeAll, expect, test } from "bun:test";
import type { ReportDto } from "@receipts/schemas";
import { documents, receipts } from "../src/db/schema";
import { createTestHarness, type Harness } from "./helpers";

let h: Harness;
beforeAll(async () => {
	h = await createTestHarness();
});
afterAll(() => h.close());

async function addReceipt(
	n: number,
	values: Omit<typeof receipts.$inferInsert, "documentId">,
) {
	const [doc] = await h.db
		.insert(documents)
		.values({
			sha256: `sha-${n}`,
			filename: "r.png",
			mimeType: "image/png",
			sizeBytes: 1,
		})
		.returning();
	await h.db
		.insert(receipts)
		.values({ documentId: (doc as { id: string }).id, ...values });
}

test("report groups by category with write-off math", async () => {
	await addReceipt(1, {
		currency: "USD",
		category: "meals",
		purchasedOn: "2026-02-01",
		total: "100.00",
		deductiblePct: 50,
	});
	await addReceipt(2, {
		currency: "USD",
		category: "meals",
		purchasedOn: "2026-05-01",
		total: "33.33",
		deductiblePct: 100,
	});
	await addReceipt(3, {
		currency: "USD",
		category: "meals",
		purchasedOn: "2026-06-01",
		total: "20.00",
		deductiblePct: null,
	});
	await addReceipt(4, {
		currency: "USD",
		category: "software",
		purchasedOn: "2026-07-01",
		total: "10.10",
		deductiblePct: 33,
	});
	await addReceipt(5, {
		currency: "USD",
		category: null,
		purchasedOn: "2026-08-01",
		total: "5.00",
		deductiblePct: null,
	});
	await addReceipt(6, {
		currency: "USD",
		category: "meals",
		purchasedOn: "2025-12-31",
		total: "999.00",
		deductiblePct: 100,
	});

	const res = await h.app.request("/api/report?year=2026");
	expect(res.status).toBe(200);
	const report = (await res.json()) as ReportDto;
	expect(report.year).toBe(2026);
	expect(report.currencies.map((c) => c.currency)).toEqual(["USD"]);
	const [usd] = report.currencies;
	expect(usd?.rows).toEqual([
		{
			category: "meals",
			count: 3,
			total: "153.33",
			writeOff: "83.33",
			undecidedCount: 1,
		},
		{
			category: "software",
			count: 1,
			total: "10.10",
			writeOff: "3.33",
			undecidedCount: 0,
		},
		{
			category: "uncategorized",
			count: 1,
			total: "5.00",
			writeOff: "0.00",
			undecidedCount: 1,
		},
	]);
	expect(usd?.totalWriteOff).toBe("86.66");

	expect((await h.app.request("/api/report?year=abc")).status).toBe(400);
});

test("report totals each currency separately", async () => {
	await addReceipt(10, {
		currency: "CAD",
		category: "meals",
		purchasedOn: "2024-03-01",
		total: "100.00",
		deductiblePct: 50,
	});
	await addReceipt(11, {
		currency: "USD",
		category: "meals",
		purchasedOn: "2024-04-01",
		total: "100.00",
		deductiblePct: 100,
	});
	await addReceipt(12, {
		currency: null,
		category: "software",
		purchasedOn: "2024-05-01",
		total: "5.00",
		deductiblePct: 100,
	});

	const res = await h.app.request("/api/report?year=2024");
	expect(await res.json()).toEqual({
		year: 2024,
		currencies: [
			{
				currency: "CAD",
				rows: [
					{
						category: "meals",
						count: 1,
						total: "100.00",
						writeOff: "50.00",
						undecidedCount: 0,
					},
				],
				totalWriteOff: "50.00",
			},
			{
				currency: "USD",
				rows: [
					{
						category: "meals",
						count: 1,
						total: "100.00",
						writeOff: "100.00",
						undecidedCount: 0,
					},
				],
				totalWriteOff: "100.00",
			},
			{
				currency: null,
				rows: [
					{
						category: "software",
						count: 1,
						total: "5.00",
						writeOff: "5.00",
						undecidedCount: 0,
					},
				],
				totalWriteOff: "5.00",
			},
		],
		undatedCount: 0,
	});
});

test("report counts receipts with no date, which no year includes", async () => {
	await addReceipt(20, {
		currency: "USD",
		category: "meals",
		purchasedOn: null,
		total: "40.00",
		deductiblePct: 100,
	});
	await addReceipt(21, {
		currency: "EUR",
		category: null,
		purchasedOn: null,
		total: null,
		deductiblePct: null,
	});

	for (const year of [2024, 2026, 2031]) {
		const report = (await (
			await h.app.request(`/api/report?year=${year}`)
		).json()) as ReportDto;
		expect(report.undatedCount).toBe(2);
	}
});

test("patch validation rejects bad input", async () => {
	const res = await h.app.request(
		`/api/documents/${crypto.randomUUID()}/receipt`,
		{
			method: "PATCH",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ deductiblePct: 150 }),
		},
	);
	expect(res.status).toBe(400);
});
