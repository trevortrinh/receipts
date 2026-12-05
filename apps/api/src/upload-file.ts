import type { ImageMimeType } from "@receipts/schemas";
import { imageTypeOf } from "./image-type";
import type { PdfRenderer } from "./pdf-image";

export type UploadedImage =
	| { kind: "image"; bytes: Uint8Array; mimeType: ImageMimeType }
	| { kind: "rejected"; status: 415 | 422 | 503; message: string };

const PDF_MAGIC = Buffer.from("%PDF-");

// A PDF reader accepts the header anywhere in the first 1024 bytes.
const isPdf = (bytes: Uint8Array) =>
	Buffer.from(bytes.subarray(0, 1024)).includes(PDF_MAGIC);

/**
 * What an upload is stored as. A photo is stored as it came. A PDF becomes
 * one image of its pages, so nothing past the upload route sees a PDF.
 */
export async function readUpload(
	bytes: Uint8Array,
	pdfToImage: PdfRenderer,
): Promise<UploadedImage> {
	const mimeType = await imageTypeOf(bytes);
	if (mimeType) return { kind: "image", bytes, mimeType };
	if (!isPdf(bytes))
		return {
			kind: "rejected",
			status: 415,
			message: "the file is not a JPEG, PNG, WebP or PDF",
		};
	const pdf = await pdfToImage(bytes);
	return pdf.ok
		? { kind: "image", bytes: pdf.jpeg, mimeType: "image/jpeg" }
		: { kind: "rejected", status: pdf.status, message: pdf.message };
}
