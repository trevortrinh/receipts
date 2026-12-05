import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { chromium, type Locator, type Page } from "@playwright/test";
import { startStack } from "./stack";

/**
 * Records the README's demo video and screenshots. Run it with `just demo`.
 *
 * It starts a scratch stack with the real OCR service and Claude, seeds it
 * with the synthetic receipts from `evals/cases`, then drives the app the way
 * a person would, then shows the traces those receipts left in Phoenix. Only
 * synthetic receipts appear, never a real photo.
 */

const ROOT = path.resolve(import.meta.dirname, "..");
const CASES = path.join(ROOT, "evals/cases");
const OUT = path.join(ROOT, "docs/media");
const VIEWPORT = { width: 1280, height: 800 };
/** A clip recorded elsewhere, such as the Railway deploy. When it exists, the video ends with it. */
const APPENDED = path.join(OUT, "railway-deploy.mp4");

/** Receipts already in the list when the video starts. `pct` approves the receipt at that share. */
const SEEDED: { name: string; pct?: number }[] = [
	{ name: "harbor_inn", pct: 100 },
	{ name: "cloudbase_hosting", pct: 100 },
	{ name: "hartley_hardware", pct: 100 },
	{ name: "copper_kettle_bistro", pct: 50 },
	{ name: "saltgrass_grill", pct: 50 },
	{ name: "pacific_fuel_stop" },
	{ name: "green_valley_market" },
	{ name: "lantern_noodle_house" },
];
/** The receipt the video uploads and reviews. */
const STAR = { name: "blue_door_cafe", title: "BLUE DOOR CAFE" };

const photo = (name: string) => ({
	name: `${name}.png`,
	mimeType: "image/png",
	buffer: readFileSync(path.join(CASES, name, "image.png")),
});

async function seed(apiUrl: string) {
	const call = async (url: string, init?: RequestInit) => {
		const res = await fetch(`${apiUrl}${url}`, init);
		if (!res.ok) throw new Error(`${url}: ${res.status} ${await res.text()}`);
		return res.json();
	};
	const ids = await Promise.all(
		SEEDED.map(async ({ name }) => {
			const body = new FormData();
			const { buffer, mimeType } = photo(name);
			body.append(
				"file",
				new Blob([buffer], { type: mimeType }),
				`${name}.png`,
			);
			const { document } = await call("/api/documents", {
				method: "POST",
				body,
			});
			return document.id as string;
		}),
	);
	for (const [i, id] of ids.entries()) {
		const deadline = Date.now() + 120_000;
		for (;;) {
			const doc = await call(`/api/documents/${id}`);
			const status = doc.latestRun?.status;
			if (status === "succeeded" || status === "needs_review") break;
			if (status === "failed" || Date.now() > deadline)
				throw new Error(`${SEEDED[i]?.name} was not read: ${status}`);
			await new Promise((r) => setTimeout(r, 500));
		}
		const pct = SEEDED[i]?.pct;
		if (pct !== undefined)
			await call(`/api/documents/${id}/receipt`, {
				method: "PATCH",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ deductiblePct: pct, approve: true }),
			});
	}
}

const pause = (page: Page, ms: number) => page.waitForTimeout(ms);

async function shot(page: Page, name: string) {
	await page.screenshot({ path: path.join(OUT, `${name}.png`) });
}

/** Hovers so the cursor rests on the element long enough to read what it lit. */
async function look(page: Page, target: Locator, ms = 900) {
	await target.hover();
	await pause(page, ms);
}

async function walkthrough(page: Page) {
	const row = page.getByRole("row").filter({ hasText: STAR.title });
	const field = (name: string) =>
		page.getByRole("textbox", { name, exact: true });

	await pause(page, 1500);

	// Upload a photo and watch it get read.
	const chooser = page.waitForEvent("filechooser");
	await page.getByRole("button", { name: "Upload receipts" }).click();
	await (await chooser).setFiles(photo(STAR.name));
	await row.waitFor({ timeout: 120_000 });
	await pause(page, 800);

	// Preview it beside the list, then open the review page.
	await row.getByRole("link").click();
	const preview = page.getByRole("complementary", { name: "Receipt details" });
	await preview.getByRole("heading", { name: STAR.title }).waitFor();
	await pause(page, 1800);
	await shot(page, "list");
	await row.getByRole("link").click();
	await page.getByRole("heading", { level: 1, name: STAR.title }).waitFor();
	await pause(page, 1500);

	// Each value lights the place on the photo it was read from.
	await look(page, field("Merchant"));
	await look(page, field("Item 1 description"));
	await look(page, field("Tax"));
	await look(page, field("Total"), 1200);
	await shot(page, "review");

	// Set the deductible share, then approve.
	await page.getByRole("button", { name: "50%", exact: true }).click();
	await pause(page, 1400);
	await page.getByRole("button", { name: "Approve", exact: true }).click();
	await page.getByText("Approved. It now counts").waitFor();
	await pause(page, 1800);

	await page.getByRole("link", { name: "Write-offs" }).click();
	await page.getByRole("heading", { level: 1 }).waitFor();
	await pause(page, 2500);
	await shot(page, "write-offs");

	await page.getByRole("link", { name: "Insights" }).click();
	await page.getByRole("heading", { level: 1 }).waitFor();
	await pause(page, 2500);
	await shot(page, "insights");

	// End on the review page in dark mode.
	await page.getByRole("button", { name: "Settings" }).click();
	await page.getByRole("menuitemradio", { name: "Dark" }).click();
	await page.keyboard.press("Escape");
	await pause(page, 1200);
	await page
		.getByRole("link", { name: "Receipts", exact: true })
		.first()
		.click();
	await row.getByRole("link").click();
	await row.getByRole("link").click();
	await page.getByRole("heading", { level: 1, name: STAR.title }).waitFor();
	await look(page, field("Total"), 1500);
	await shot(page, "review-dark");

	await traces(page);
}

/**
 * Follows the Settings menu's Traces link into Phoenix and opens the model call
 * that read the newest receipt. The local Phoenix runs with auth off, so there
 * is no login to handle. The link opens a tab, so the recording drops its
 * target to stay on one page.
 */
async function traces(page: Page) {
	await page.getByRole("button", { name: "Settings" }).click();
	const link = page.getByRole("menuitem", { name: "Traces" });
	await link.evaluate((a) => a.removeAttribute("target"));
	await pause(page, 900);
	await link.click();
	await page.getByRole("link", { name: /^receipts/ }).click();
	await pause(page, 1800);

	const filter = page.locator(".cm-content").first();
	await filter.click();
	await page.keyboard.press("ControlOrMeta+a");
	await page.keyboard.type("name == 'extract_receipt'", { delay: 60 });
	await page.keyboard.press("Enter");
	await page.getByRole("row").nth(1).getByRole("link").waitFor();
	await pause(page, 2200);

	await page.getByRole("row").nth(1).getByRole("link").click();
	await page.getByText("Total Cost").first().waitFor();
	await pause(page, 2500);
	await shot(page, "traces");

	// Scroll from the input down to the extracted fields it returned.
	await page.mouse.move(900, 500);
	for (let i = 0; i < 8; i++) {
		await page.mouse.wheel(0, 120);
		await pause(page, 120);
	}
	await pause(page, 3500);
}

if (!process.env.ANTHROPIC_API_KEY)
	throw new Error("ANTHROPIC_API_KEY is not set. Run this with `just demo`.");

const phoenix =
	process.env.OTEL_EXPORTER_OTLP_ENDPOINT ?? "http://localhost:6006";
const stack = await startStack({
	ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
	OCR_URL: process.env.OCR_URL ?? "http://localhost:8866",
	OTEL_EXPORTER_OTLP_ENDPOINT: phoenix,
	PHOENIX_URL: process.env.PHOENIX_URL ?? phoenix,
});
const browser = await chromium.launch();
try {
	mkdirSync(OUT, { recursive: true });
	await seed(stack.apiUrl);
	const context = await browser.newContext({
		baseURL: stack.webUrl,
		viewport: VIEWPORT,
		deviceScaleFactor: 2,
		colorScheme: "light",
	});
	const page = await context.newPage();
	// GitHub shows the video's first frame as its thumbnail, so the recording
	// starts on a loaded page.
	await page.goto("/");
	await page.getByRole("heading", { name: "Receipts", exact: true }).waitFor();
	await page.waitForLoadState("networkidle");
	const webm = path.join(OUT, "demo.webm");
	await page.screencast.start({ path: webm, size: VIEWPORT, quality: 100 });
	await page.screencast.showActions({
		cursor: "pointer",
		duration: 500,
		style: { title: "display: none" },
	});
	await walkthrough(page);
	await page.screencast.stop();
	await context.close();
	const clips = [webm, ...(existsSync(APPENDED) ? [APPENDED] : [])];
	const fit = `fps=30,scale=${VIEWPORT.width}:${VIEWPORT.height}:force_original_aspect_ratio=decrease,pad=${VIEWPORT.width}:${VIEWPORT.height}:(ow-iw)/2:(oh-ih)/2,setsar=1`;
	const filter = `${clips.map((_, i) => `[${i}:v]${fit}[v${i}];`).join("")}${clips.map((_, i) => `[v${i}]`).join("")}concat=n=${clips.length}:v=1:a=0[out]`;
	execFileSync(
		"ffmpeg",
		[
			"-y",
			"-loglevel",
			"error",
			...clips.flatMap((clip) => ["-i", clip]),
			"-filter_complex",
			filter,
			"-map",
			"[out]",
			"-c:v",
			"libx264",
			"-crf",
			"20",
			"-pix_fmt",
			"yuv420p",
			"-movflags",
			"+faststart",
			path.join(OUT, "demo.mp4"),
		],
		{ stdio: "inherit" },
	);
	rmSync(webm);
} finally {
	await browser.close();
	await stack.teardown();
}
