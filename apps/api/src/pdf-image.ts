import { fileURLToPath } from "node:url";

export type PdfImage =
	| { ok: true; jpeg: Uint8Array }
	| { ok: false; status: 422 | 503; message: string };

export const unreadable = (message: string): PdfImage => ({
	ok: false,
	status: 422,
	message,
});

const TOO_SLOW = unreadable("the PDF took too long to render");
const BUSY: PdfImage = {
	ok: false,
	status: 503,
	message: "too many PDFs are being read, try again in a moment",
};

export type PdfLimits = {
	/** How long one PDF may render before its renderer is killed. */
	renderMs: number;
	/** How many PDFs may wait behind the one rendering before more are refused. */
	waiting: number;
};

// A one-page invoice renders in about 70 ms and a three-page 300 dpi scan in
// about 0.8 s, so 5 s leaves room for a slower server CPU. The web app uploads
// one file at a time, so two waiting covers a few tabs, and the last in line
// waits at most 15 s.
export const PDF_LIMITS: PdfLimits = { renderMs: 5000, waiting: 2 };

const RENDERER = fileURLToPath(new URL("./pdf-render.ts", import.meta.url));

/**
 * Renders in a child process because a PDF can hold one synchronous WASM call
 * that runs for minutes. A Bun Worker cannot be stopped inside that call.
 */
async function renderInChild(
	bytes: Uint8Array,
	renderMs: number,
): Promise<PdfImage> {
	let result: PdfImage | undefined;
	const child = Bun.spawn([process.execPath, RENDERER], {
		serialization: "advanced",
		stdio: ["ignore", "inherit", "inherit"],
		ipc: (message: PdfImage) => {
			result = message;
		},
	});
	const timer = setTimeout(() => {
		result ??= TOO_SLOW;
		child.kill("SIGKILL");
	}, renderMs);
	child.send(bytes);
	await child.exited;
	clearTimeout(timer);
	return result ?? unreadable("the PDF could not be read");
}

/**
 * Turns a PDF into one JPEG of its pages, one PDF at a time. A PDF that
 * renders past `renderMs` is refused, and so is one that finds `waiting` PDFs
 * already queued.
 */
export function createPdfRenderer({ renderMs, waiting }: PdfLimits) {
	let queued = 0;
	let last: Promise<unknown> = Promise.resolve();
	return (bytes: Uint8Array): Promise<PdfImage> => {
		if (queued > waiting) return Promise.resolve(BUSY);
		queued++;
		const turn = last.then(() => renderInChild(bytes, renderMs));
		last = turn.catch(() => {});
		return turn.finally(() => {
			queued--;
		});
	};
}

export type PdfRenderer = ReturnType<typeof createPdfRenderer>;
