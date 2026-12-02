import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { UploadResponse } from "@receipts/schemas";
import { eq } from "drizzle-orm";
import { CLEANUP_QUEUE } from "../src/cleanup";
import { documents, extractionRuns } from "../src/db/schema";
import {
	createTestHarness,
	type Harness,
	pngBlob,
	pngBytes,
	upload,
} from "./helpers";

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

	test("an upload that fails after storing its photo has it removed later, not at once", async () => {
		const before = new Set(h.blobs.keys());
		const added = () => [...h.blobs.keys()].filter((key) => !before.has(key));
		h.failNextEnqueue();
		expect((await upload(h, pngBlob("fails-once"))).status).toBe(500);

		expect(added()).toHaveLength(1);
		expect(await h.boss.fetch(CLEANUP_QUEUE)).toEqual([]);

		await h.finishCleanup();
		expect(added()).toEqual([]);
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
		expect(new Uint8Array(await file.arrayBuffer())).toEqual(pngBytes("file"));
	});

	test("stores the type the bytes hold, not the one the name claims", async () => {
		const misnamed = new File([pngBytes("misnamed")], "photo.jpg", {
			type: "image/jpeg",
		});
		const res = await upload(h, misnamed);
		expect(res.status).toBe(201);
		const { document } = (await res.json()) as UploadResponse;
		const file = await h.app.request(`/api/documents/${document.id}/file`);
		expect(file.headers.get("content-type")).toBe("image/png");
	});

	test.each([
		["empty", new Uint8Array()],
		["text", new TextEncoder().encode("just some text")],
		["html", new TextEncoder().encode("<!doctype html><p>hi</p>")],
		["pdf", new TextEncoder().encode("%PDF-1.7\n%\xe2\xe3\n1 0 obj\n")],
		["zip", new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0])],
		["truncated png", pngBytes("truncated").subarray(0, 60)],
	])(
		"answers 415 for %s bytes named .png and stores nothing",
		async (_, bytes) => {
			const before = h.blobs.size;
			const res = await upload(
				h,
				new File([bytes], "r.png", { type: "image/png" }),
			);
			expect(res.status).toBe(415);
			expect(h.blobs.size).toBe(before);
		},
	);

	test("cleans control characters from the filename and caps its length", async () => {
		const res = await upload(
			h,
			new File([pngBytes("named")], `a\u0000b\u0007c${"x".repeat(400)}.png`, {
				type: "image/png",
			}),
		);
		expect(res.status).toBe(201);
		const { document } = (await res.json()) as UploadResponse;
		expect(document.filename).toBe(`abc${"x".repeat(252)}`);
	});

	test.each(["multipart/form-data; boundary=zzz", "multipart/form-data"])(
		"answers 400 for a malformed %s body",
		async (contentType) => {
			const res = await h.app.request("/api/documents", {
				method: "POST",
				headers: { "content-type": contentType },
				body: "x",
			});
			expect(res.status).toBe(400);
		},
	);
});
