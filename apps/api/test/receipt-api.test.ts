import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type {
	DocumentDetailDto,
	DocumentSummaryDto,
	MetaDto,
	UploadResponse,
} from "@receipts/schemas";
import { eq } from "drizzle-orm";
import { createApp } from "../src/app";
import { extractionRuns, receipts } from "../src/db/schema";
import {
	createTestHarness,
	type Harness,
	pngBlob,
	runExtract,
	upload,
} from "./helpers";

let h: Harness;
beforeAll(async () => {
	h = await createTestHarness();
});
afterAll(() => h.close());

async function extractedDoc() {
	const res = await upload(h, pngBlob(crypto.randomUUID()));
	const { document } = (await res.json()) as UploadResponse;
	const [run] = await h.db
		.select({ id: extractionRuns.id })
		.from(extractionRuns)
		.where(eq(extractionRuns.documentId, document.id));
	await runExtract(h, (run as { id: string }).id);
	return document.id;
}

function patch(docId: string, body: object) {
	return h.app.request(`/api/documents/${docId}/receipt`, {
		method: "PATCH",
		headers: { "content-type": "application/json" },
		body: JSON.stringify(body),
	});
}

const errorOf = async (res: Response) =>
	((await res.json()) as { error: string }).error;

describe("PATCH validation", () => {
	test.each([
		{ purchasedOn: "2026-13-45" },
		{ purchasedOn: "2026-02-30" },
		{ total: "99999999999.99" },
		{ total: "12.345" },
		{ purchasedOn: "0000-01-01" },
		{ purchasedOn: "1026-05-01" },
		{ purchasedOn: "2201-01-01" },
		{ merchant: "Cafe\u0000" },
		{ merchant: "x".repeat(201) },
		{
			lineItems: [
				{ description: "La\u0000tte", quantity: 1, amount: "4.50", kind: null },
			],
		},
		{
			lineItems: [
				{
					description: "x".repeat(501),
					quantity: 1,
					amount: "4.50",
					kind: null,
				},
			],
		},
		{
			lineItems: Array.from({ length: 501 }, () => ({
				description: "Latte",
				quantity: 1,
				amount: "4.50",
				kind: null,
			})),
		},
		{ paymentLast4: "Visa ending 1234" },
		{
			lineItems: [
				{ description: "Latte", quantity: 1, amount: "4,50", kind: null },
			],
		},
		{
			lineItems: [
				{ description: "Latte", quantity: 1, amount: "n/a", kind: null },
			],
		},
	])("rejects %j with 400", async (body) => {
		const docId = await extractedDoc();
		expect((await patch(docId, body)).status).toBe(400);
	});

	test("answers 413 for a body over 1 MB", async () => {
		const docId = await extractedDoc();
		const res = await patch(docId, { merchant: "x".repeat(1024 * 1024) });
		expect(res.status).toBe(413);
	});

	test("accepts the longest values allowed and the edges of the year range", async () => {
		const docId = await extractedDoc();
		for (const purchasedOn of ["1900-01-01", "2200-12-31"]) {
			const res = await patch(docId, {
				purchasedOn,
				merchant: "m".repeat(200),
				lineItems: Array.from({ length: 500 }, () => ({
					description: "d".repeat(500),
					quantity: 1,
					amount: "4.50",
					kind: null,
				})),
			});
			expect(res.status).toBe(200);
		}
	});

	test("accepts the largest amount the column holds and a leap day", async () => {
		const docId = await extractedDoc();
		const res = await patch(docId, {
			purchasedOn: "2024-02-29",
			total: "9999999999.99",
			lineItems: [
				{ description: "Latte", quantity: 1, amount: "4.50", kind: null },
			],
		});
		expect(res.status).toBe(200);
		expect(await res.json()).toMatchObject({
			purchasedOn: "2024-02-29",
			total: "9999999999.99",
		});
	});
});

describe("approval", () => {
	test("needs a date and a total", async () => {
		const docId = await extractedDoc();
		const noDate = await patch(docId, { purchasedOn: null, approve: true });
		expect(noDate.status).toBe(400);
		expect(await errorOf(noDate)).toBe(
			"cannot approve a receipt without a date",
		);

		await patch(docId, { purchasedOn: null, total: null });
		const neither = await patch(docId, { approve: true });
		expect(neither.status).toBe(400);
		expect(await errorOf(neither)).toBe(
			"cannot approve a receipt without a date or a total",
		);

		const fixed = await patch(docId, {
			purchasedOn: "2026-03-14",
			total: "10.00",
			approve: true,
		});
		expect(fixed.status).toBe(200);
		expect(
			((await fixed.json()) as { reviewedAt: string | null }).reviewedAt,
		).not.toBeNull();
	});

	test.each([[{ total: null }], [{ purchasedOn: null }]])(
		"an approved receipt cleared with %j returns to review",
		async (cleared) => {
			const docId = await extractedDoc();
			expect((await patch(docId, { approve: true })).status).toBe(200);

			const res = await patch(docId, cleared);
			expect(res.status).toBe(200);
			expect(await res.json()).toMatchObject({ ...cleared, reviewedAt: null });

			const detail = (await (
				await h.app.request(`/api/documents/${docId}`)
			).json()) as DocumentDetailDto;
			expect(detail.receipt).toMatchObject({ ...cleared, reviewedAt: null });
		},
	);

	test("an approved receipt stays approved when its date or total changes to another value", async () => {
		const docId = await extractedDoc();
		await patch(docId, { approve: true });
		const res = await patch(docId, {
			total: "12.00",
			purchasedOn: "2026-03-15",
		});
		expect(
			((await res.json()) as { reviewedAt: string | null }).reviewedAt,
		).not.toBeNull();
	});

	test("an approval racing a cleared total never leaves an approved receipt without one", async () => {
		for (let round = 0; round < 10; round++) {
			const docId = await extractedDoc();
			const responses = await Promise.all([
				...Array.from({ length: 9 }, () => patch(docId, { approve: true })),
				patch(docId, { total: null }),
			]);
			for (const res of responses) expect([200, 400]).toContain(res.status);
			const [row] = await h.db
				.select({ total: receipts.total, reviewedAt: receipts.reviewedAt })
				.from(receipts)
				.where(eq(receipts.documentId, docId));
			if (row?.reviewedAt) expect(row.total).not.toBeNull();
		}
	});

	test("the database refuses an approved receipt without a total", async () => {
		const docId = await extractedDoc();
		const write = h.db
			.update(receipts)
			.set({ total: null, reviewedAt: new Date() })
			.where(eq(receipts.documentId, docId))
			.execute();
		await expect(write).rejects.toThrow();
	});

	test("approving alone does not mark the receipt edited", async () => {
		const docId = await extractedDoc();
		const res = await patch(docId, { approve: true });
		expect(res.status).toBe(200);
		expect(await res.json()).toMatchObject({ editedAt: null });
	});
});

describe("origin check", () => {
	const post = (origin?: string) => {
		const form = new FormData();
		form.set("file", pngBlob(crypto.randomUUID()));
		return h.app.request("http://localhost:3000/api/documents", {
			method: "POST",
			body: form,
			headers: origin ? { origin, host: "localhost:3000" } : {},
		});
	};

	test("refuses a write from another site", async () => {
		expect((await post("https://evil.example")).status).toBe(403);
		expect((await post("null")).status).toBe(403);
	});

	test("allows the web app, the same origin, and clients that send no Origin", async () => {
		expect((await post(h.deps.config.WEB_ORIGIN)).status).toBe(201);
		expect((await post("http://localhost:3000")).status).toBe(201);
		expect((await post()).status).toBe(201);
	});

	test("allows reads from any origin", async () => {
		const res = await h.app.request("/api/documents", {
			headers: { origin: "https://evil.example" },
		});
		expect(res.status).toBe(200);
	});
});

test("the document list carries summary fields only, with the currency", async () => {
	const docId = await extractedDoc();
	const res = await h.app.request("/api/documents");
	const summary = ((await res.json()) as DocumentSummaryDto[]).find(
		(d) => d.id === docId,
	);
	expect(summary).toEqual({
		id: docId,
		filename: "r.png",
		createdAt: expect.any(String),
		status: "succeeded",
		receipt: {
			merchant: "Home Depot",
			purchasedOn: "2026-03-14",
			currency: "USD",
			total: "108.25",
			category: "supplies",
			editedAt: null,
			reviewedAt: null,
		},
	});
});

test("meta names Phoenix's UI, and null when PHOENIX_URL is empty", async () => {
	const meta = async (PHOENIX_URL: string) => {
		const app = createApp({
			...h.deps,
			config: { ...h.deps.config, PHOENIX_URL },
		});
		return (await (await app.request("/api/meta")).json()) as MetaDto;
	};
	expect(await meta("https://phoenix.example")).toEqual({
		tracesUrl: "https://phoenix.example",
	});
	expect(await meta("")).toEqual({ tracesUrl: null });
	expect(await meta("https://")).toEqual({ tracesUrl: null });
});
