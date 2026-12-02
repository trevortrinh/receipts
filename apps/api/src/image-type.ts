import type { ImageMimeType } from "@receipts/schemas";
import sharp from "sharp";

const BY_FORMAT: Record<string, ImageMimeType> = {
	jpeg: "image/jpeg",
	png: "image/png",
	webp: "image/webp",
};

/**
 * The supported image type the bytes hold, or null when they hold something
 * else or an image that does not decode to the end.
 */
export async function imageTypeOf(
	bytes: Uint8Array,
): Promise<ImageMimeType | null> {
	try {
		const { format } = await sharp(bytes).metadata();
		const mimeType = format ? BY_FORMAT[format] : undefined;
		if (!mimeType) return null;
		// The header alone passes for a truncated file, so decode it whole.
		await sharp(bytes).resize(8).toBuffer();
		return mimeType;
	} catch {
		return null;
	}
}
