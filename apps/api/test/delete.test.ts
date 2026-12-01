import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { UploadResponse } from "@receipts/schemas";
import { eq } from "drizzle-orm";
import { documents, extractionRuns, receipts } from "../src/db/schema";
import { processExtract } from "../src/worker";
import { createTestHarness, type Harness, pngBlob, upload } from "./helpers";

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
	await processExtract(h.deps, (run as { id: string }).id, {
		finalAttempt: false,
	});
	const [doc] = await h.db
		.select({ sha256: documents.sha256 })
		.from(documents)
		.where(eq(documents.id, document.id));
	return { id: document.id, sha256: (doc as { sha256: string }).sha256 };
}

const remove = (id: string, headers: Record<string, string> = {}) =>
	h.app.request(`http://localhost:3000/api/documents/${id}`, {
		method: "DELETE",
		headers,
	});

describe("DELETE /documents/:id", () => {
	test("removes the document, its runs, its receipt and its image", async () => {
		const doc = await extractedDoc();
		expect(h.blobs.has(doc.sha256)).toBe(true);

		const res = await remove(doc.id);
		expect(res.status).toBe(204);

		expect((await h.app.request(`/api/documents/${doc.id}`)).status).toBe(404);
		const list = (await (await h.app.request("/api/documents")).json()) as {
			id: string;
		}[];
		expect(list.some((d) => d.id === doc.id)).toBe(false);
		const runs = await h.db
			.select()
			.from(extractionRuns)
			.where(eq(extractionRuns.documentId, doc.id));
		const rcpts = await h.db
			.select()
			.from(receipts)
			.where(eq(receipts.documentId, doc.id));
		expect(runs).toHaveLength(0);
		expect(rcpts).toHaveLength(0);
		expect(h.blobs.has(doc.sha256)).toBe(false);
	});

	test("lets the same photo be uploaded again afterwards", async () => {
		const file = pngBlob(crypto.randomUUID());
		const first = (await (await upload(h, file)).json()) as UploadResponse;
		expect((await remove(first.document.id)).status).toBe(204);

		const again = await upload(h, file);
		expect(again.status).toBe(201);
	});

	test("answers 404 for an unknown or malformed id", async () => {
		expect((await remove(crypto.randomUUID())).status).toBe(404);
		expect((await remove("not-a-uuid")).status).toBe(404);
	});

	test("refuses a delete from another site", async () => {
		const doc = await extractedDoc();
		const res = await remove(doc.id, {
			origin: "https://evil.example",
			host: "localhost:3000",
		});
		expect(res.status).toBe(403);
		expect((await h.app.request(`/api/documents/${doc.id}`)).status).toBe(200);
	});
});
