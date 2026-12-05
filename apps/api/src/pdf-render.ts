import { PDFiumLibrary } from "@hyzyla/pdfium";
import sharp from "sharp";
import { type PdfImage, unreadable } from "./pdf-image";

const MAX_PDF_PAGES = 3;
// The eval photos use the same long edge.
const PAGE_LONG_EDGE = 2000;
const PAGE_GAP = 24;
// PDF page boxes top out at 14400 points a side. A box beyond that is
// malformed or hostile, and the render scale would round it down to nothing.
const MAX_PAGE_POINTS = 14_400;

type Page = ReturnType<
	Awaited<ReturnType<PDFiumLibrary["loadDocument"]>>["getPage"]
>;

/**
 * The scale that renders the page to a long edge of PAGE_LONG_EDGE, or
 * undefined when the page would render to less than one pixel a side. The
 * library floors the point size and then the scaled size, so this does too.
 */
function pageScale(size: { originalWidth: number; originalHeight: number }) {
	const width = Math.floor(size.originalWidth);
	const height = Math.floor(size.originalHeight);
	if (!(width > 0 && height > 0) || Math.max(width, height) > MAX_PAGE_POINTS)
		return undefined;
	const scale = PAGE_LONG_EDGE / Math.max(width, height);
	const usable =
		Math.floor(width * scale) >= 1 && Math.floor(height * scale) >= 1;
	return usable ? scale : undefined;
}

async function stack(pages: { page: Page; scale: number }[]) {
	const rendered = [];
	for (const { page, scale } of pages) {
		const { data, width, height } = await page.render({
			scale,
			colorSpace: "RGBA",
			render: "bitmap",
		});
		const input = await sharp(data, { raw: { width, height, channels: 4 } })
			.removeAlpha()
			.png()
			.toBuffer();
		rendered.push({ input, width, height });
	}
	const width = Math.max(...rendered.map((p) => p.width));
	let top = 0;
	const overlays = rendered.map((p) => {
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
	return new Uint8Array(jpeg);
}

/**
 * One JPEG with the pages of the PDF stacked top to bottom, each rendered to a
 * long edge of 2000 px. The page count is checked before any page renders, so
 * the pixel count stays under MAX_PDF_PAGES * 2000 * 2000.
 */
async function pdfToImage(
	lib: PDFiumLibrary,
	bytes: Uint8Array,
): Promise<PdfImage> {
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
		const pages = [];
		for (let i = 0; i < count; i++) {
			const page = doc.getPage(i);
			const scale = pageScale(page.getOriginalSize());
			if (!scale) return unreadable("the PDF has a page of an unusable size");
			pages.push({ page, scale });
		}
		return { ok: true, jpeg: await stack(pages) };
	} finally {
		doc.destroy();
	}
}

// Run by pdf-image.ts as a child process, one per PDF, so a slow render can be
// killed without stopping the server.
process.once("message", async (bytes: Uint8Array) => {
	let result: PdfImage;
	try {
		result = await pdfToImage(await PDFiumLibrary.init(), bytes);
	} catch (err) {
		console.error("PDF render failed:", err);
		result = unreadable("the PDF could not be read");
	}
	// Exiting before the send completes drops the message.
	process.send?.(result, () => process.disconnect?.());
});
