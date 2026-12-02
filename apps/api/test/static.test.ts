import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../src/app";
import { createTestHarness, type Harness } from "./helpers";

const THEME_SCRIPT = "document.documentElement.dataset.palette = 'violet';";

let h: Harness;
let webDist: string;
let app: ReturnType<typeof createApp>;
beforeAll(async () => {
	h = await createTestHarness();
	webDist = mkdtempSync(join(tmpdir(), "receipts-dist-"));
	mkdirSync(join(webDist, "assets"));
	writeFileSync(
		join(webDist, "index.html"),
		`<!doctype html><html><head><script>${THEME_SCRIPT}</script><script type="module" src="/assets/index-abc.js"></script></head><body></body></html>`,
	);
	writeFileSync(join(webDist, "assets", "index-abc.js"), "console.log(1)");
	writeFileSync(join(webDist, "favicon.svg"), "<svg/>");
	app = createApp(h.deps, { webDist });
});
afterAll(async () => {
	rmSync(webDist, { recursive: true });
	await h.close();
});

describe("static files", () => {
	test("hashed assets are cached for a year", async () => {
		const res = await app.request("/assets/index-abc.js");
		expect(res.status).toBe(200);
		expect(res.headers.get("cache-control")).toBe(
			"public, max-age=31536000, immutable",
		);
	});

	test.each(["/", "/index.html", "/documents/123", "/report"])(
		"%s serves the page revalidated, framed by no one, under a CSP that allows its inline script",
		async (path) => {
			const res = await app.request(path);
			expect(res.status).toBe(200);
			expect(res.headers.get("content-type")).toStartWith("text/html");
			expect(res.headers.get("cache-control")).toBe("no-cache");
			expect(res.headers.get("x-frame-options")).toBe("DENY");
			expect(res.headers.get("referrer-policy")).toBe(
				"strict-origin-when-cross-origin",
			);
			const csp = res.headers.get("content-security-policy") ?? "";
			expect(csp).toContain("frame-ancestors 'none'");
			const hash = createHash("sha256").update(THEME_SCRIPT).digest("base64");
			expect(csp).toContain(`script-src 'self' 'sha256-${hash}'`);
		},
	);

	test.each([
		"/assets/nope.js",
		"/favicon.ico",
		"/robots.txt",
		"/documents/x.json",
	])("%s answers 404 when missing", async (path) => {
		expect((await app.request(path)).status).toBe(404);
	});

	test.each(["/", "/favicon.svg", "/assets/index-abc.js", "/api/health"])(
		"%s is sent with nosniff",
		async (path) => {
			const res = await app.request(path);
			expect(res.headers.get("x-content-type-options")).toBe("nosniff");
		},
	);
});
