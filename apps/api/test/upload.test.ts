import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { UploadResponse } from "@receipts/schemas";
import { eq } from "drizzle-orm";
import { documents, extractionRuns } from "../src/db/schema";
import { createTestHarness, type Harness, pngBlob, upload } from "./helpers";

let h: Harness;
beforeAll(async () => {
	h = await createTestHarness();
});
afterAll(() => h.close());

describe("upload", () => {
	test("is idempotent on content hash", async () => {
		const first = await upload(h, pngBlob("a"));
		expect(first.status).toBe(201);
		const firstBody = (await first.json()) as UploadResponse;
		expect(firstBody.created).toBe(true);
		expect(firstBody.document.status).toBe("queued");

		const second = await upload(h, pngBlob("a"));
		expect(second.status).toBe(200);
		const secondBody = (await second.json()) as UploadResponse;
		expect(secondBody.created).toBe(false);
		expect(secondBody.document.id).toBe(firstBody.document.id);

		expect(await h.queuedRunIds()).toHaveLength(1);
		expect(await h.db.select().from(extractionRuns)).toHaveLength(1);
	});

	test("an upload that loses to another upload of the same photo leaves no extra image", async () => {
		const file = pngBlob("raced");
		const before = new Set(h.blobs.keys());
		const storage = h.deps.storage;
		const putObject = storage.put;
		let winner: UploadResponse | undefined;
		storage.put = async (key, bytes, mimeType) => {
			storage.put = putObject;
			await putObject(key, bytes, mimeType);
			winner = (await (await upload(h, file)).json()) as UploadResponse;
		};
		let loser: Response;
		try {
			loser = await upload(h, file);
		} finally {
			storage.put = putObject;
		}
		expect(winner?.created).toBe(true);
		expect(loser.status).toBe(200);
		const body = (await loser.json()) as UploadResponse;
		expect(body.created).toBe(false);
		expect(body.document.id).toBe(winner?.document.id as string);

		await h.finishCleanup();
		const [doc] = await h.db
			.select({ storageKey: documents.storageKey })
			.from(documents)
			.where(eq(documents.id, body.document.id));
		expect([...h.blobs.keys()].filter((key) => !before.has(key))).toEqual([
			(doc as { storageKey: string }).storageKey,
		]);
		const image = await h.app.request(
			`/api/documents/${body.document.id}/file`,
		);
		expect(image.status).toBe(200);
	});

	test("an upload that fails after storing its photo leaves no image", async () => {
		const before = new Set(h.blobs.keys());
		h.failNextEnqueue();
		expect((await upload(h, pngBlob("fails-once"))).status).toBe(500);
		expect([...h.blobs.keys()].filter((key) => !before.has(key))).toEqual([]);
	});

	test("an upload that fails during a storage outage has its image removed once storage is back", async () => {
		const before = new Set(h.blobs.keys());
		const storage = h.deps.storage;
		const removeObject = storage.delete;
		storage.delete = async () => {
			throw new Error("storage unavailable");
		};
		try {
			h.failNextEnqueue();
			expect((await upload(h, pngBlob("fails-in-outage"))).status).toBe(500);
		} finally {
			storage.delete = removeObject;
		}

		await h.finishCleanup();
		expect([...h.blobs.keys()].filter((key) => !before.has(key))).toEqual([]);
	});

	test("rejects unsupported types and oversized files", async () => {
		const gif = new File(["x"], "r.gif", { type: "image/gif" });
		expect((await upload(h, gif)).status).toBe(415);

		const big = new File([new Uint8Array(15 * 1024 * 1024 + 1)], "big.png", {
			type: "image/png",
		});
		expect((await upload(h, big)).status).toBe(413);
	});

	test("serves the stored file back", async () => {
		const res = await upload(h, pngBlob("file"));
		const { document } = (await res.json()) as UploadResponse;
		const file = await h.app.request(`/api/documents/${document.id}/file`);
		expect(file.status).toBe(200);
		expect(file.headers.get("content-type")).toBe("image/png");
		expect(await file.text()).toBe("fake-png-file");
	});
});
