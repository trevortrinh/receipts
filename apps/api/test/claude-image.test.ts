import { describe, expect, test } from "bun:test";
import sharp from "sharp";
import { claudeImage } from "../src/claude-image";

const MAX_BASE64 = 10_000_000;

function blank(width: number, height: number) {
	return sharp({
		create: { width, height, channels: 3, background: "#f4f1ea" },
	});
}

async function noisePng(width: number, height: number) {
	const pixels = new Uint8Array(width * height * 3);
	crypto.getRandomValues(pixels);
	return new Uint8Array(
		await sharp(pixels, { raw: { width, height, channels: 3 } })
			.png({ compressionLevel: 0 })
			.toBuffer(),
	);
}

async function sizeOf(image: Uint8Array) {
	const { width, height, format } = await sharp(image).metadata();
	return { width, height, format };
}

describe("claudeImage", () => {
	test("sends a phone-sized photo byte for byte", async () => {
		const jpeg = new Uint8Array(await blank(3024, 4032).jpeg().toBuffer());
		const sent = await claudeImage(jpeg, "image/jpeg");
		expect(sent.image).toBe(jpeg);
		expect(sent.mimeType).toBe("image/jpeg");
	});

	test("names the real type of a PNG stored as a JPEG, bytes unchanged", async () => {
		const png = new Uint8Array(await blank(800, 1200).png().toBuffer());
		const sent = await claudeImage(png, "image/jpeg");
		expect(sent.image).toBe(png);
		expect(sent.mimeType).toBe("image/png");
	});

	test.each([
		[9000, 600],
		[12000, 12000],
	])("shrinks a %ix%i photo below the side limit", async (width, height) => {
		const png = new Uint8Array(await blank(width, height).png().toBuffer());
		const sent = await claudeImage(png, "image/png");
		const size = await sizeOf(sent.image);
		expect(sent.mimeType).toBe("image/jpeg");
		expect(size.format).toBe("jpeg");
		expect(Math.max(size.width ?? 0, size.height ?? 0)).toBe(2576);
		expect(size.width / size.height).toBeCloseTo(width / height, 1);
	});

	test("shrinks a file too large to send", async () => {
		const png = await noisePng(2000, 1500);
		expect(png.byteLength).toBeGreaterThan((MAX_BASE64 * 3) / 4);
		const sent = await claudeImage(png, "image/png");
		expect(sent.mimeType).toBe("image/jpeg");
		expect(Buffer.from(sent.image).toString("base64").length).toBeLessThan(
			MAX_BASE64,
		);
	});

	test("passes on bytes that are not an image, for Claude to refuse", async () => {
		const junk = new TextEncoder().encode("not an image");
		const sent = await claudeImage(junk, "image/png");
		expect(sent.image).toBe(junk);
		expect(sent.mimeType).toBe("image/png");
	});
});
