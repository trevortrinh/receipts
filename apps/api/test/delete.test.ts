import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { UploadResponse } from "@receipts/schemas";
import { eq } from "drizzle-orm";
import { documents, extractionRuns, receipts } from "../src/db/schema";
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
	const [doc] = await h.db
		.select({ storageKey: documents.storageKey })
		.from(documents)
		.where(eq(documents.id, document.id));
	return {
		id: document.id,
		storageKey: (doc as { storageKey: string }).storageKey,
	};
}

const remove = (id: string, headers: Record<string, string> = {}) =>
	h.app.request(`http://localhost:3000/api/documents/${id}`, {
		method: "DELETE",
		headers,
	});

describe("DELETE /documents/:id", () => {
	test("removes the document, its runs, its receipt and its image", async () => {
		const doc = await extractedDoc();
		expect(h.blobs.has(doc.storageKey)).toBe(true);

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
		await h.finishCleanup();
		expect(h.blobs.has(doc.storageKey)).toBe(false);
	});

	test("lets the same photo be uploaded again afterwards", async () => {
		const file = pngBlob(crypto.randomUUID());
		const first = (await (await upload(h, file)).json()) as UploadResponse;
		expect((await remove(first.document.id)).status).toBe(204);

		const again = await upload(h, file);
		expect(again.status).toBe(201);
	});

	test("a photo uploaded again while its delete is still finishing keeps its image", async () => {
		const file = pngBlob(crypto.randomUUID());
		const first = (await (await upload(h, file)).json()) as UploadResponse;
		const storage = h.deps.storage;
		const removeObject = storage.delete;
		const reached = Promise.withResolvers<void>();
		const resume = Promise.withResolvers<void>();
		storage.delete = async (key) => {
			reached.resolve();
			await resume.promise;
			return removeObject(key);
		};
		try {
			const deleting = remove(first.document.id);
			await Promise.race([reached.promise, deleting]);

			const again = await upload(h, file);
			expect(again.status).toBe(201);
			const second = (await again.json()) as UploadResponse;

			resume.resolve();
			expect((await deleting).status).toBe(204);
			await h.finishCleanup();

			const image = await h.app.request(
				`/api/documents/${second.document.id}/file`,
			);
			expect(image.status).toBe(200);
		} finally {
			storage.delete = removeObject;
		}
	});

	test("a delete during a storage outage succeeds and removes the image once storage is back", async () => {
		const before = new Set(h.blobs.keys());
		const doc = await extractedDoc();
		const stored = [...h.blobs.keys()].filter((key) => !before.has(key));
		expect(stored).not.toEqual([]);
		const storage = h.deps.storage;
		const removeObject = storage.delete;
		storage.delete = async () => {
			throw new Error("storage unavailable");
		};
		try {
			expect((await remove(doc.id)).status).toBe(204);
			await h.finishCleanup().catch(() => undefined);
		} finally {
			storage.delete = removeObject;
		}
		expect((await h.app.request(`/api/documents/${doc.id}`)).status).toBe(404);

		await h.finishCleanup();
		expect(stored.filter((key) => h.blobs.has(key))).toEqual([]);
	});

	test("a cleanup job for a photo that a receipt still uses removes nothing", async () => {
		const doc = await extractedDoc();
		await h.db.transaction((tx) =>
			h.deps.enqueueCleanup(tx, {
				storageKey: doc.storageKey,
				documentId: null,
			}),
		);
		await h.finishCleanup();

		expect(h.blobs.has(doc.storageKey)).toBe(true);
		const image = await h.app.request(`/api/documents/${doc.id}/file`);
		expect(image.status).toBe(200);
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
