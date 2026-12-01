import { afterAll, expect, test } from "bun:test";
import type {
	DocumentDetailDto,
	InsightsDto,
	ReportDto,
} from "@receipts/schemas";
import { asc, eq, sql } from "drizzle-orm";
import { documents, extractionRuns, receipts } from "../src/db/schema";
import { createFakeExtractor, fakeReceipt } from "../src/fake-extractor";
import { processExtract } from "../src/worker";
import { createTestHarness, type Harness, pngBlob, upload } from "./helpers";

const open: Harness[] = [];
afterAll(() => Promise.all(open.map((h) => h.close())));

async function harnessReading(currencies: (string | null)[]) {
	const base = createFakeExtractor();
	let call = 0;
	const h = await createTestHarness({
		extract: async (input, cfg) => {
			const result = await base.extract(input, cfg);
			const currency = currencies[call++] ?? null;
			return { ...result, output: { ...result.output, currency } };
		},
	});
	open.push(h);
	return h;
}

async function extractUpload(h: Harness, seed: string) {
	const res = await upload(h, pngBlob(seed));
	const { document } = (await res.json()) as { document: { id: string } };
	const [run] = await h.db
		.select({ id: extractionRuns.id })
		.from(extractionRuns)
		.where(eq(extractionRuns.documentId, document.id));
	await processExtract(h.deps, (run as { id: string }).id, {
		finalAttempt: false,
	});
	const detail = await h.app.request(`/api/documents/${document.id}`);
	return ((await detail.json()) as DocumentDetailDto).receipt?.currency;
}

test("extraction stores the model's currency as an upper-case ISO code", async () => {
	const h = await harnessReading([" usd ", "Cad", "US$", "dollars", ""]);
	expect(await extractUpload(h, "usd")).toBe("USD");
	expect(await extractUpload(h, "cad")).toBe("CAD");
	expect(await extractUpload(h, "symbol")).toBeNull();
	expect(await extractUpload(h, "word")).toBeNull();
	expect(await extractUpload(h, "blank")).toBeNull();
});

test("report and insights group receipts read as usd and USD together", async () => {
	const h = await harnessReading(["usd", "USD"]);
	await extractUpload(h, "lower");
	await extractUpload(h, "upper");
	await h.db.update(receipts).set({ reviewedAt: new Date() });
	const year = Number(fakeReceipt.purchased_on?.slice(0, 4));

	const report = (await (
		await h.app.request(`/api/report?year=${year}`)
	).json()) as ReportDto;
	expect(report.currencies.map((c) => [c.currency, c.rows[0]?.count])).toEqual([
		["USD", 2],
	]);

	const insights = (await (
		await h.app.request(`/api/insights?year=${year}`)
	).json()) as InsightsDto;
	expect(insights.currencies.map((c) => [c.currency, c.receiptCount])).toEqual([
		["USD", 2],
	]);
});

test("the currency migration normalizes stored codes and is idempotent", async () => {
	const h = await createTestHarness();
	open.push(h);
	const stored = ["USD", "usd", " cad\t", "US$", "", "EURO", null];
	for (const [i, currency] of stored.entries()) {
		const [doc] = await h.db
			.insert(documents)
			.values({
				sha256: `currency-${i}`,
				filename: "r.png",
				mimeType: "image/png",
				sizeBytes: 1,
			})
			.returning();
		await h.db
			.insert(receipts)
			.values({ documentId: (doc as { id: string }).id, currency });
	}

	const migration = await Bun.file(
		new URL("../drizzle/0002_normalize_currency.sql", import.meta.url),
	).text();
	await h.db.execute(sql.raw(migration));
	await h.db.execute(sql.raw(migration));

	const rows = await h.db
		.select({ sha256: documents.sha256, currency: receipts.currency })
		.from(receipts)
		.innerJoin(documents, eq(documents.id, receipts.documentId))
		.orderBy(asc(documents.sha256));
	expect(rows.map((r) => r.currency)).toEqual([
		"USD",
		"USD",
		"CAD",
		null,
		null,
		null,
		null,
	]);
});
