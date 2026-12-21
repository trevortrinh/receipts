import { type ImageMimeType, OcrResult } from "@receipts/schemas";

const EXTENSIONS: Record<ImageMimeType, string> = {
	"image/jpeg": "jpg",
	"image/png": "png",
	"image/webp": "webp",
};

const OCR_TIMEOUT_MS = 120_000;

export async function runOcr(
	image: Uint8Array,
	mimeType: ImageMimeType,
	ocrUrl: string,
): Promise<OcrResult> {
	const form = new FormData();
	form.append(
		"file",
		new Blob([image as Uint8Array<ArrayBuffer>], { type: mimeType }),
		`receipt.${EXTENSIONS[mimeType]}`,
	);
	const res = await fetch(`${ocrUrl.replace(/\/$/, "")}/ocr`, {
		method: "POST",
		body: form,
		signal: AbortSignal.timeout(OCR_TIMEOUT_MS),
	});
	if (!res.ok) {
		throw new Error(`OCR service returned ${res.status}: ${await res.text()}`);
	}
	return OcrResult.parse(await res.json());
}
