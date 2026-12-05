import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { UploadResponse } from "@receipts/schemas";
import sharp from "sharp";
import { createTestHarness, type Harness, pngBlob, upload } from "./helpers";
import { pdfBytes, pdfFile, slowPdf } from "./pdf";

let h: Harness;
beforeAll(async () => {
	h = await createTestHarness(undefined, {
		pdfLimits: { renderMs: 1500, waiting: 1 },
	});
});
afterAll(() => h.close());

const invoice = pdfBytes([["Quillstack Software, Inc.", "Total: $25.98"]]);

async function rejection(file: File) {
	const res = await upload(h, file);
	return { status: res.status, body: (await res.json()) as { error: string } };
}

describe("PDF upload", () => {
	test("a one-page PDF is accepted and stored as an image", async () => {
		const res = await upload(h, pdfFile(invoice, "inv.pdf"));
		expect(res.status).toBe(201);
		const body = (await res.json()) as UploadResponse;
		expect(body.created).toBe(true);
		expect(body.document.filename).toBe("inv.pdf");

		const file = await h.app.request(`/api/documents/${body.document.id}/file`);
		expect(file.headers.get("content-type")).toBe("image/jpeg");
		const meta = await sharp(
			new Uint8Array(await file.arrayBuffer()),
		).metadata();
		expect(meta.format).toBe("jpeg");
		expect(meta.height).toBeGreaterThanOrEqual(1999);
		expect(meta.height).toBeLessThanOrEqual(2000);

		const detail = await h.app.request(`/api/documents/${body.document.id}`);
		expect(((await detail.json()) as { mimeType: string }).mimeType).toBe(
			"image/jpeg",
		);
		expect(await h.queuedRunIds()).toHaveLength(1);
	});

	test("the same PDF twice is a duplicate", async () => {
		const first = (await (
			await upload(h, pdfFile(invoice, "a.pdf"))
		).json()) as UploadResponse;
		const second = await upload(h, pdfFile(invoice, "b.pdf"));
		expect(second.status).toBe(200);
		const body = (await second.json()) as UploadResponse;
		expect(body.created).toBe(false);
		expect(body.document.id).toBe(first.document.id);
	});

	test("three pages stack into one image, a fourth is rejected", async () => {
		const page = (n: number) => [`Page ${n}`, "Total: $5.00"];
		const three = await upload(
			h,
			pdfFile(pdfBytes([page(1), page(2), page(3)])),
		);
		expect(three.status).toBe(201);
		const id = ((await three.json()) as UploadResponse).document.id;
		const image = await h.app.request(`/api/documents/${id}/file`);
		const meta = await sharp(
			new Uint8Array(await image.arrayBuffer()),
		).metadata();
		expect(meta.height).toBeGreaterThan(3 * 1990);

		const { status, body } = await rejection(
			pdfFile(pdfBytes([page(1), page(2), page(3), page(4)])),
		);
		expect(status).toBe(422);
		expect(body.error).toBe("the PDF has 4 pages and at most 3 are accepted");
	});

	test("a password-protected PDF is rejected", async () => {
		const { status, body } = await rejection(
			pdfFile(pdfBytes([["secret"]], { encrypted: true })),
		);
		expect(status).toBe(422);
		expect(body.error).toBe("the PDF is password protected");
	});

	test.each([
		[14_400, 1],
		[14_400, 7],
		[0.5, 0.5],
	])("a %p by %p point page is rejected", async (width, height) => {
		const { status, body } = await rejection(
			pdfFile(pdfBytes([["Total: $1.00"]], { size: [width, height] })),
		);
		expect(status).toBe(422);
		expect(body.error).toBe("the PDF has a page of an unusable size");
	});

	test("a PDF that renders too long is refused without holding up other uploads", async () => {
		const file = pdfFile(slowPdf({ tag: "alone" }));
		const sentAt = performance.now();
		const slow = rejection(file);
		await Bun.sleep(300);
		const photo = await upload(h, pngBlob("sent during a slow PDF"));
		expect(photo.status).toBe(201);
		expect(performance.now() - sentAt).toBeLessThan(1000);

		const { status, body } = await slow;
		expect(status).toBe(422);
		expect(body.error).toBe("the PDF took too long to render");

		const after = await upload(
			h,
			pdfFile(pdfBytes([["Rendered after a slow PDF", "Total: $3.00"]])),
		);
		expect(after.status).toBe(201);
		const { document } = (await after.json()) as UploadResponse;
		const image = await h.app.request(`/api/documents/${document.id}/file`);
		const meta = await sharp(
			new Uint8Array(await image.arrayBuffer()),
		).metadata();
		expect(meta.height).toBeGreaterThanOrEqual(1999);
	});

	test("a PDF that finds the renderer and its queue full is refused as busy, unless it is a duplicate", async () => {
		const stored = pdfFile(
			pdfBytes([["Stored before the rush", "Total: $9.00"]]),
		);
		const first = (await (await upload(h, stored)).json()) as UploadResponse;

		const sent = ["one", "two", "three"].map((tag) =>
			rejection(pdfFile(slowPdf({ tag }))),
		);
		const turnedAway = await Promise.race(sent);
		expect(turnedAway).toEqual({
			status: 503,
			body: { error: "too many PDFs are being read, try again in a moment" },
		});

		const again = await upload(h, stored);
		expect(again.status).toBe(200);
		expect(((await again.json()) as UploadResponse).document.id).toBe(
			first.document.id,
		);

		const outcomes = (await Promise.all(sent)).map(
			({ status, body }) => `${status} ${body.error}`,
		);
		expect(outcomes.sort()).toEqual([
			"422 the PDF took too long to render",
			"422 the PDF took too long to render",
			"503 too many PDFs are being read, try again in a moment",
		]);
	});

	test("a corrupt PDF is rejected and stores nothing", async () => {
		const before = h.blobs.size;
		const { status, body } = await rejection(
			pdfFile(new TextEncoder().encode("%PDF-1.4\nthis is not a pdf at all\n")),
		);
		expect(status).toBe(422);
		expect(body.error).toBe("the PDF could not be read");
		expect(h.blobs.size).toBe(before);
	});

	test("a photo whose metadata mentions %PDF- is stored as the photo", async () => {
		const photo = await sharp({
			create: { width: 64, height: 64, channels: 3, background: "#fff" },
		})
			.jpeg()
			.toBuffer();
		const comment = Buffer.concat([
			Buffer.from([0xff, 0xfe, 0x00, 0x0a]),
			Buffer.from("x %PDF-1"),
		]);
		const bytes = Buffer.concat([
			photo.subarray(0, 2),
			comment,
			photo.subarray(2),
		]);
		const res = await upload(
			h,
			new File([bytes], "scan.jpg", { type: "image/jpeg" }),
		);
		expect(res.status).toBe(201);
		const { document } = (await res.json()) as UploadResponse;
		const file = await h.app.request(`/api/documents/${document.id}/file`);
		expect(new Uint8Array(await file.arrayBuffer())).toEqual(
			new Uint8Array(bytes),
		);
	});

	test("other files are still rejected as an unsupported type", async () => {
		const { status, body } = await rejection(
			new File(["hello"], "a.txt", { type: "text/plain" }),
		);
		expect(status).toBe(415);
		expect(body.error).toBe("the file is not a JPEG, PNG, WebP or PDF");
	});
});
