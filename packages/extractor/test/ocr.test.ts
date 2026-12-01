import { afterAll, expect, test } from "bun:test";
import { runOcr } from "../src";
import fixture from "./fixtures/cafe.ocr.json";

let received: { name: string; type: string; size: number } | null = null;
const server = Bun.serve({
	port: 0,
	async fetch(req) {
		const url = new URL(req.url);
		if (req.method !== "POST" || url.pathname !== "/ocr") {
			return new Response("nope", { status: 404 });
		}
		const file = (await req.formData()).get("file");
		if (!(file instanceof File))
			return new Response("no file", { status: 400 });
		if (file.size === 0) return new Response("boom", { status: 500 });
		received = { name: file.name, type: file.type, size: file.size };
		return Response.json(fixture);
	},
});
afterAll(() => server.stop(true));

test("posts the image as multipart field file and parses the OcrResult", async () => {
	const result = await runOcr(
		new Uint8Array([1, 2, 3]),
		"image/png",
		`http://localhost:${server.port}`,
	);
	expect(result.pages[0]?.lines[0]?.text).toBe("BLUE DOOR CAFE");
	expect(received).toEqual({ name: "receipt.png", type: "image/png", size: 3 });
});

test("a non-2xx response is an error", async () => {
	await expect(
		runOcr(new Uint8Array(), "image/png", `http://localhost:${server.port}/`),
	).rejects.toThrow("500");
});
