import { THUMB_WIDTHS, type ThumbWidth } from "@receipts/schemas";
import sharp from "sharp";
import type { Storage } from "./storage";

const thumbKey = (documentId: string, width: ThumbWidth) =>
	`thumb/${documentId}-${width}.webp`;

export const parseThumbWidth = (raw: string | undefined) =>
	THUMB_WIDTHS.find((w) => String(w) === raw);

/**
 * The photo at `width`, upright, made from the original on first request.
 * `stored` says whether this call wrote the thumbnail.
 */
export async function loadThumb(
	storage: Storage,
	doc: { id: string; storageKey: string },
	width: ThumbWidth,
): Promise<{ bytes: Uint8Array; stored: boolean }> {
	const key = thumbKey(doc.id, width);
	try {
		return { bytes: await storage.get(key), stored: false };
	} catch {
		// Not made yet, or unreadable: rebuild it from the original.
	}
	const bytes = await sharp(await storage.get(doc.storageKey))
		.rotate()
		.resize({ width, withoutEnlargement: true })
		.webp()
		.toBuffer();
	await storage.put(key, bytes, "image/webp");
	return { bytes, stored: true };
}

export async function deleteThumbs(storage: Storage, documentId: string) {
	await Promise.all(
		THUMB_WIDTHS.map((w) => storage.delete(thumbKey(documentId, w))),
	);
}
