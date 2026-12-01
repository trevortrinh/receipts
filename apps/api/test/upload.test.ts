import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { UploadResponse } from "@receipts/schemas";
import { extractionRuns } from "../src/db/schema";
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
