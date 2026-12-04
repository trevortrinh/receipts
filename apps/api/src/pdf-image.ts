import { PDFiumLibrary } from "@hyzyla/pdfium";
import sharp from "sharp";

export const MAX_PDF_PAGES = 3;
// The eval photos use the same long edge.
const PAGE_LONG_EDGE = 2000;
const PAGE_GAP = 24;
// PDF page boxes top out at 14400 points a side. A box beyond that is
// malformed or hostile, and the render scale would round it down to nothing.
const MAX_PAGE_POINTS = 14_400;

export type PdfImage =
	| { ok: true; jpeg: Uint8Array }
	| { ok: false; message: string };

const unreadable = (message: string): PdfImage => ({ ok: false, message });

let library: Promise<PDFiumLibrary> | undefined;
const pdfium = () => {
	library ??= PDFiumLibrary.init();
	return library;
};

/**
 * One JPEG with the pages of the PDF stacked top to bottom, each rendered to a
 * long edge of 2000 px. The page count is checked before any page renders, so
 * the pixel count stays under MAX_PDF_PAGES * 2000 * 2000.
 */
export async function pdfToImage(bytes: Uint8Array): Promise<PdfImage> {
	const lib = await pdfium();
	let doc: Awaited<ReturnType<PDFiumLibrary["loadDocument"]>>;
	try {
		doc = await lib.loadDocument(bytes);
	} catch (err) {
		const encrypted = /password/i.test(String(err));
		return unreadable(
			encrypted ? "the PDF is password protected" : "the PDF could not be read",
		);
	}
	try {
		const count = doc.getPageCount();
		if (count < 1) return unreadable("the PDF has no pages");
		if (count > MAX_PDF_PAGES)
			return unreadable(
				`the PDF has ${count} pages and at most ${MAX_PDF_PAGES} are accepted`,
			);
		const pages: { input: Buffer; width: number; height: number }[] = [];
		for (let i = 0; i < count; i++) {
			const page = doc.getPage(i);
			const { originalWidth, originalHeight } = page.getOriginalSize();
			if (
				!(originalWidth > 0 && originalHeight > 0) ||
				Math.max(originalWidth, originalHeight) > MAX_PAGE_POINTS
			)
				return unreadable("the PDF has a page of an unusable size");
			const scale = PAGE_LONG_EDGE / Math.max(originalWidth, originalHeight);
			const { data, width, height } = await page.render({
				scale,
				colorSpace: "RGBA",
				render: "bitmap",
			});
			const input = await sharp(data, {
				raw: { width, height, channels: 4 },
			})
				.removeAlpha()
				.png()
				.toBuffer();
			pages.push({ input, width, height });
		}
		const width = Math.max(...pages.map((p) => p.width));
		let top = 0;
		const overlays = pages.map((p) => {
			const placed = { input: p.input, left: 0, top };
			top += p.height + PAGE_GAP;
			return placed;
		});
		const jpeg = await sharp({
			create: {
				width,
				height: top - PAGE_GAP,
				channels: 3,
				background: "#ffffff",
			},
		})
			.composite(overlays)
			.jpeg({ quality: 92 })
			.toBuffer();
		return { ok: true, jpeg: new Uint8Array(jpeg) };
	} finally {
		doc.destroy();
	}
}
