import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { UploadResponse } from "@receipts/schemas";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { documents } from "../src/db/schema";
import { createTestHarness, type Harness, upload } from "./helpers";

let h: Harness;
beforeAll(async () => {
	h = await createTestHarness();
});
afterAll(() => h.close());

/** A 300x200 JPEG whose EXIF says to turn it a quarter, so it shows 200x300. */
async function sidewaysPhoto() {
	const bytes = await sharp({
		create: {
			width: 300,
			height: 200,
			channels: 3,
			background: `rgb(${crypto.getRandomValues(new Uint8Array(3)).join(",")})`,
		},
	})
		.jpeg()
		.withMetadata({ orientation: 6 })
		.toBuffer();
	const res = await upload(
		h,
		new File([bytes], "r.jpg", { type: "image/jpeg" }),
	);
	return ((await res.json()) as UploadResponse).document.id;
}

const thumb = (id: string, w: string) =>
	h.app.request(`/api/documents/${id}/thumb?w=${w}`);

async function sizeOf(res: Response) {
	const meta = await sharp(new Uint8Array(await res.arrayBuffer())).metadata();
	return { format: meta.format, width: meta.width, height: meta.height };
}

const storedKeysFor = (id: string) =>
	[...h.blobs.keys()].filter((k) => k.includes(id));

describe("GET /documents/:id/thumb", () => {
	test("returns an upright WebP at the requested width, cached like the file", async () => {
		const id = await sidewaysPhoto();
		const res = await thumb(id, "96");
		expect(res.status).toBe(200);
		expect(res.headers.get("content-type")).toBe("image/webp");
		expect(res.headers.get("cache-control")).toBe(
			"private, max-age=31536000, immutable",
		);
		expect(await sizeOf(res)).toEqual({
			format: "webp",
			width: 96,
			height: 144,
		});
	});

	test("never enlarges a photo narrower than the requested width", async () => {
		const id = await sidewaysPhoto();
		expect(await sizeOf(await thumb(id, "720"))).toEqual({
			format: "webp",
			width: 200,
			height: 300,
		});
	});

	test("answers 400 for a width outside the allowlist", async () => {
		const id = await sidewaysPhoto();
		for (const w of ["100", "", "96.0", "abc"])
			expect((await thumb(id, w)).status).toBe(400);
		expect((await h.app.request(`/api/documents/${id}/thumb`)).status).toBe(
			400,
		);
	});

	test("answers 404 for an unknown or malformed id", async () => {
		expect((await thumb(crypto.randomUUID(), "96")).status).toBe(404);
		expect((await thumb("not-a-uuid", "96")).status).toBe(404);
	});

	test("answers 422 for a photo that is not a readable image", async () => {
		const id = await sidewaysPhoto();
		const [doc] = await h.db
			.select({ storageKey: documents.storageKey })
			.from(documents)
			.where(eq(documents.id, id));
		h.blobs.set(
			(doc as { storageKey: string }).storageKey,
			new Uint8Array(70).fill(7),
		);
		expect((await thumb(id, "96")).status).toBe(422);
		expect(storedKeysFor(id)).toEqual([]);
	});

	test("serves later requests from storage without the original", async () => {
		const id = await sidewaysPhoto();
		const first = new Uint8Array(await (await thumb(id, "96")).arrayBuffer());
		const [doc] = await h.db
			.select({ storageKey: documents.storageKey })
			.from(documents)
			.where(eq(documents.id, id));
		h.blobs.delete((doc as { storageKey: string }).storageKey);

		const again = await thumb(id, "96");
		expect(again.status).toBe(200);
		expect(new Uint8Array(await again.arrayBuffer())).toEqual(first);
	});

	test("deleting the receipt deletes its thumbnails", async () => {
		const id = await sidewaysPhoto();
		await thumb(id, "96");
		await thumb(id, "720");
		expect(storedKeysFor(id)).toHaveLength(2);

		const res = await h.app.request(`/api/documents/${id}`, {
			method: "DELETE",
		});
		expect(res.status).toBe(204);
		await h.finishCleanup();
		expect(storedKeysFor(id)).toEqual([]);
	});

	test("a thumbnail made while its receipt is deleted is not left in storage", async () => {
		const id = await sidewaysPhoto();
		const storage = h.deps.storage;
		const putObject = storage.put;
		storage.put = async (key, bytes, mimeType) => {
			storage.put = putObject;
			const res = await h.app.request(`/api/documents/${id}`, {
				method: "DELETE",
			});
			expect(res.status).toBe(204);
			await h.finishCleanup();
			return putObject(key, bytes, mimeType);
		};
		try {
			expect((await thumb(id, "96")).status).toBe(404);
		} finally {
			storage.put = putObject;
		}

		await h.finishCleanup();
		expect(storedKeysFor(id)).toEqual([]);
	});
});
