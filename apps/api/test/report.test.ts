import { afterAll, beforeAll, expect, test } from "bun:test";
import type { ReportDto, RunStatus } from "@receipts/schemas";
import { documents, extractionRuns, receipts } from "../src/db/schema";
import { createTestHarness, type Harness } from "./helpers";

let h: Harness;
beforeAll(async () => {
	h = await createTestHarness();
});
afterAll(() => h.close());

/** Approved unless the values say otherwise, with one run in runStatus. */
async function addReceipt(
	n: number,
	values: Omit<typeof receipts.$inferInsert, "documentId">,
	runStatus: RunStatus = "succeeded",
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
	const documentId = (doc as { id: string }).id;
	await h.db.insert(extractionRuns).values({
		documentId,
		model: "fake",
		effort: "low",
		promptVersion: "test",
		status: runStatus,
	});
	await h.db
		.insert(receipts)
		.values({ documentId, reviewedAt: new Date(), ...values });
}

async function report(year: number) {
	const res = await h.app.request(`/api/report?year=${year}`);
	expect(res.status).toBe(200);
	return (await res.json()) as ReportDto;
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
	expect(usd?.count).toBe(5);
	expect(usd?.total).toBe("168.43");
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
				count: 1,
				total: "100.00",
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
				count: 1,
				total: "100.00",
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
				count: 1,
				total: "5.00",
				totalWriteOff: "5.00",
			},
		],
		waiting: [],
		undatedCount: 0,
		years: [2026, 2025, 2024],
	});
});

test("report counts receipts with no date, which no year includes", async () => {
	await addReceipt(20, {
		currency: "USD",
		category: "meals",
		purchasedOn: null,
		total: "40.00",
		deductiblePct: 100,
		reviewedAt: null,
	});
	await addReceipt(21, {
		currency: "EUR",
		category: null,
		purchasedOn: null,
		total: null,
		deductiblePct: null,
		reviewedAt: null,
	});

	for (const year of [2024, 2026, 2031]) {
		expect((await report(year)).undatedCount).toBe(2);
	}
});

test("report counts approved receipts only and lists the rest as waiting", async () => {
	await addReceipt(30, {
		currency: "USD",
		category: "meals",
		purchasedOn: "2023-03-01",
		total: "100.00",
		deductiblePct: 50,
	});
	await addReceipt(31, {
		currency: "USD",
		category: "meals",
		purchasedOn: "2023-03-02",
		total: "121.03",
		deductiblePct: 100,
		reviewedAt: null,
	});
	await addReceipt(32, {
		currency: "USD",
		category: "travel",
		purchasedOn: "2023-04-01",
		total: "80.00",
		deductiblePct: 100,
		reviewedAt: null,
	});
	await addReceipt(
		33,
		{
			currency: "USD",
			category: "meals",
			purchasedOn: "2023-05-01",
			total: "7.00",
			deductiblePct: null,
			reviewedAt: null,
		},
		"needs_review",
	);
	await addReceipt(34, {
		currency: "USD",
		category: "meals",
		purchasedOn: "2023-06-01",
		total: "12.00",
		deductiblePct: null,
	});

	const body = await report(2023);
	expect(body.currencies).toEqual([
		{
			currency: "USD",
			rows: [
				{
					category: "meals",
					count: 2,
					total: "112.00",
					writeOff: "50.00",
					undecidedCount: 1,
				},
			],
			count: 2,
			total: "112.00",
			totalWriteOff: "50.00",
		},
	]);
	expect(body.waiting).toEqual([
		{ status: "succeeded", count: 2 },
		{ status: "needs_review", count: 1 },
	]);
});

test("report years list every year with a dated receipt, newest first", async () => {
	await addReceipt(40, {
		currency: "USD",
		category: "other",
		purchasedOn: "2019-01-01",
		total: "1.00",
		reviewedAt: null,
	});
	expect((await report(2031)).years).toEqual([2026, 2025, 2024, 2023, 2019]);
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

test("report rounds each receipt's write-off before adding, as the web app does", async () => {
	const totals = ["26.60", "26.60", "10.01", "10.01"];
	for (const [i, total] of totals.entries())
		await addReceipt(70 + i, {
			currency: "USD",
			category: "meals",
			purchasedOn: "2019-04-01",
			total,
			deductiblePct: total === "26.60" ? 50 : 33,
		});
	const [usd] = (await report(2019)).currencies;
	expect(usd?.rows[0]?.writeOff).toBe("33.20");
	expect(usd?.totalWriteOff).toBe("33.20");
});

test.each(["0x7E9", "2e3", " 2026", "2026.0", "+2026", "1899", "2201", ""])(
	"report and insights answer 400 for year=%j",
	async (year) => {
		const q = encodeURIComponent(year);
		expect((await h.app.request(`/api/report?year=${q}`)).status).toBe(400);
		expect((await h.app.request(`/api/insights?year=${q}`)).status).toBe(400);
	},
);
