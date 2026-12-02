import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type {
	DocumentDetailDto,
	DocumentSummaryDto,
	UploadResponse,
} from "@receipts/schemas";
import { eq } from "drizzle-orm";
import { extractionRuns } from "../src/db/schema";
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
