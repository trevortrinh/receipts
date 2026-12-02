import type { ImageMimeType } from "@receipts/schemas";
import sharp, { type FormatEnum, type Metadata } from "sharp";

// Claude takes an image up to 8000 px a side and 10 MB once base64 encoded,
// which is 4/3 of its size in bytes:
// https://platform.claude.com/docs/en/build-with-claude/vision#image-limits-and-costs
const MAX_BYTES = 7_500_000;
const MAX_SIDE = 8000;
// Current Claude models scale a larger image down to 2576 px on the long
// edge before reading it, so a copy this size loses nothing Claude would see.
const LONG_EDGE = 2576;

const MIME_TYPES: Partial<Record<keyof FormatEnum, ImageMimeType>> = {
	jpeg: "image/jpeg",
	png: "image/png",
	webp: "image/webp",
};

/**
 * The photo as Claude accepts it: the stored bytes under their real media
 * type, or a smaller JPEG when the photo is over Claude's limits or in a
 * format it does not take. Bytes sharp cannot read go as they are.
 */
export async function claudeImage(
	image: Uint8Array,
	stored: ImageMimeType,
): Promise<{ image: Uint8Array; mimeType: ImageMimeType }> {
	let meta: Metadata;
	try {
		meta = await sharp(image).metadata();
	} catch {
		return { image, mimeType: stored };
	}
	const real = MIME_TYPES[meta.format];
	if (
		real &&
		image.byteLength <= MAX_BYTES &&
		meta.width <= MAX_SIDE &&
		meta.height <= MAX_SIDE
	)
		return { image, mimeType: real };
	const smaller = await sharp(image)
		.rotate()
		.resize({
			width: LONG_EDGE,
			height: LONG_EDGE,
			fit: "inside",
			withoutEnlargement: true,
		})
		.flatten({ background: "#ffffff" })
		.jpeg({ quality: 90 })
		.toBuffer();
	return { image: new Uint8Array(smaller), mimeType: "image/jpeg" };
}
