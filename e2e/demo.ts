import { spawnSync } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import fsp from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import {
	chromium,
	type FrameLocator,
	type Locator,
	type Page,
} from "@playwright/test";
import { startStack } from "./stack";

/**
 * Records the README's narrated demo video and screenshots. Run with `just demo`.
 *
 * Uses Kokoro offline TTS (`demo/voiceover.py`), a procedural ambient bed
 * (`demo/music.py`), a 2x Retina scaled wrapper around a static Vite build,
 * CDP lossless PNG frames with exact compositor timestamps, and `demo/encode.py`
 * to produce:
 *   - docs/media/demo.srt         (sidecar captions)
 *   - docs/media/demo.mp4         (compact soft-sub, strictly < 10 MB)
 *   - e2e/demo-out/demo-master.mp4   (2880x1800, 60fps, CRF 14, soft-sub)
 *   - e2e/demo-out/demo-captions.mp4 (2880x1800, 60fps, CRF 14, burned-in)
 *   - docs/media/*.png            (clean HUD-free 2x screenshots)
 *
 * Only synthetic receipts from `evals/cases` appear, never a real photo.
 */

const ROOT = path.resolve(import.meta.dirname, "..");
const DEMO_DIR = path.join(ROOT, "e2e/demo");
const CASES = path.join(ROOT, "evals/cases");
const DOCS_MEDIA = path.join(ROOT, "docs/media");
const OUT_DIR = path.resolve(
	process.env.DEMO_OUT_DIR ?? path.join(ROOT, "e2e/demo-out"),
);
const FRAMES_DIR = path.join(OUT_DIR, "frames");
const WEB_DIST = path.join(OUT_DIR, "web-dist");
const MANIFEST_PATH = path.join(OUT_DIR, "voiceover-manifest.json");
const OUTRO_PNG = path.join(OUT_DIR, "outro.png");
const APPENDED = path.join(DOCS_MEDIA, "railway-deploy.mp4");
const REPO_URL = "github.com/trevortrinh/receipts";
const TOTAL_STEPS = 8;

const LOGICAL = { width: 1440, height: 900 };
const CAPTURE = { width: 2880, height: 1800 };

/** Receipts already in the list when the video starts. `pct` approves at that share. */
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
/** The synthetic receipt uploaded and reviewed during the walkthrough. */
const STAR = { name: "blue_door_cafe", title: "BLUE DOOR CAFE" };

type ManifestEntry = {
	segment: string;
	duration: number;
	sampleRate: number;
	path: string;
	speak: string;
	display: string;
};

type Cue = {
	id: string;
	segment: string;
	startSec: number;
	durationSec: number;
	path: string;
	display: string;
};

type ActionMark = {
	id: string;
	event: string;
	atSec: number;
	cueStartSec: number;
	deltaSec: number;
};

const MIME: Record<string, string> = {
	".html": "text/html; charset=utf-8",
	".js": "text/javascript; charset=utf-8",
	".css": "text/css; charset=utf-8",
	".svg": "image/svg+xml",
	".png": "image/png",
	".jpg": "image/jpeg",
	".jpeg": "image/jpeg",
	".webp": "image/webp",
	".woff2": "font/woff2",
	".json": "application/json",
	".webmanifest": "application/manifest+json",
};

const photo = (name: string) => ({
	name: `${name}.png`,
	mimeType: "image/png",
	buffer: readFileSync(path.join(CASES, name, "image.png")),
});

const LOGO_SVG = readFileSync(
	path.join(ROOT, "apps/web/public/favicon.svg"),
	"utf8",
);

const HOST_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<style>
	html, body {
		margin: 0; padding: 0;
		width: ${CAPTURE.width}px; height: ${CAPTURE.height}px;
		overflow: hidden; background: #faf9fd;
	}
	#app {
		position: fixed; top: 0; left: 0;
		width: ${LOGICAL.width}px; height: ${LOGICAL.height}px; border: 0;
		transform: scale(2); transform-origin: 0 0;
		z-index: 1;
	}
	#hud {
		position: fixed; top: 0; left: 0;
		width: ${LOGICAL.width}px; height: ${LOGICAL.height}px;
		transform: scale(2); transform-origin: 0 0;
		pointer-events: none;
		z-index: 10;
		font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", system-ui, sans-serif;
	}
	#demo-progress {
		position: absolute; top: 0; left: 0; height: 3px; width: 0%;
		background: linear-gradient(90deg, #5038c8, #8c7cf0);
		transition: width 550ms cubic-bezier(0.22, 1, 0.36, 1);
	}
	#demo-caption {
		position: absolute; top: 10px; left: 50%;
		transform: translate(-50%, -6px);
		height: 32px;
		display: flex; align-items: center; gap: 9px;
		padding: 0 14px 0 7px; border-radius: 999px;
		background: rgba(15, 23, 42, 0.9); color: #f8fafc;
		font-size: 13px; font-weight: 500; line-height: 1; letter-spacing: -0.01em;
		white-space: nowrap;
		box-shadow: 0 8px 22px -8px rgba(15, 23, 42, 0.4), 0 0 0 1px rgba(255, 255, 255, 0.14);
		opacity: 0;
		transition: opacity 260ms ease, transform 260ms cubic-bezier(0.22, 1, 0.36, 1);
	}
	#demo-caption.show { opacity: 1; transform: translate(-50%, 0); }
	#demo-caption.intro { padding: 0 14px; }
	#demo-caption .step-badge {
		display: inline-flex; align-items: center; justify-content: center;
		height: 20px; padding: 0 8px; border-radius: 999px;
		background: #5038c8; color: #fff;
		font-size: 11px; font-weight: 700; font-variant-numeric: tabular-nums;
		flex-shrink: 0;
	}
	#demo-caption .step-badge:empty { display: none; }
	#demo-cursor {
		position: absolute; left: 720px; top: 450px;
		width: 24px; height: 24px;
		transform: translate(-3px, -2px);
		filter: drop-shadow(0 2px 5px rgba(15, 23, 42, 0.36));
		opacity: 0;
		transition: opacity 180ms ease, transform 90ms ease;
		z-index: 20;
	}
	#demo-cursor.visible { opacity: 1; }
	#demo-cursor.down { transform: translate(-3px, -2px) scale(0.84); }
	.demo-ripple {
		position: absolute; width: 34px; height: 34px;
		margin-left: -17px; margin-top: -17px; border-radius: 999px;
		border: 2.5px solid #5038c8; background: rgba(80, 56, 200, 0.16);
		animation: demo-ripple-anim 540ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
		z-index: 15;
	}
	@keyframes demo-ripple-anim {
		0% { transform: scale(0.35); opacity: 0.95; }
		100% { transform: scale(1.48); opacity: 0; }
	}
	#demo-key {
		position: absolute; padding: 6px 12px; border-radius: 8px;
		background: rgba(15, 23, 42, 0.94); color: #fff;
		font: 600 13px/1.2 ui-monospace, "SF Mono", Menlo, monospace;
		box-shadow: 0 8px 20px -6px rgba(15, 23, 42, 0.5), inset 0 -2px 0 rgba(255, 255, 255, 0.2);
		opacity: 0; transform: translateY(4px);
		transition: opacity 180ms ease, transform 180ms ease;
		z-index: 18;
	}
	#demo-key.show { opacity: 1; transform: translateY(0); }
</style>
</head>
<body>
	<iframe id="app" src="/"></iframe>
	<div id="hud">
		<div id="demo-progress"></div>
		<div id="demo-caption" class="intro show"><span class="step-badge"></span><span class="step-text">Receipts · OCR + Claude</span></div>
		<div id="demo-key"></div>
		<div id="demo-cursor"><svg viewBox="0 0 24 24" width="24" height="24" fill="none"><path d="M5 3L19 12.2L12.1 13.4L15.4 20L12.6 21.4L9.3 14.8L5 19V3Z" fill="#0f172a" stroke="#ffffff" stroke-width="1.8" stroke-linejoin="round"/></svg></div>
	</div>
<script>
	window.__setCursor = (x, y) => {
		const c = document.getElementById("demo-cursor");
		c.style.left = x + "px";
		c.style.top = y + "px";
		c.classList.add("visible");
	};
	window.__cursorDown = (down) => {
		document.getElementById("demo-cursor").classList.toggle("down", down);
	};
	window.__ripple = (x, y) => {
		const r = document.createElement("div");
		r.className = "demo-ripple";
		r.style.left = x + "px";
		r.style.top = y + "px";
		document.getElementById("hud").appendChild(r);
		setTimeout(() => r.remove(), 580);
	};
</script>
</body>
</html>`;

const OUTRO_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<style>
	html, body {
		margin: 0; padding: 0 0 110px 0; box-sizing: border-box;
		width: 1440px; height: 900px; overflow: hidden;
		background: radial-gradient(circle at 18% 12%, #241b4b 0%, #12101c 48%, #0b0a12 100%);
		color: #f8fafc;
		font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", system-ui, sans-serif;
		display: flex; align-items: center; justify-content: center;
	}
	.card {
		max-width: 860px; padding: 48px 56px; text-align: center;
		display: flex; flex-direction: column; align-items: center; gap: 22px;
	}
	.logo-mark {
		width: 68px; height: 68px; border-radius: 18px;
		background: rgba(140, 124, 240, 0.14);
		border: 1px solid rgba(160, 143, 245, 0.28);
		display: grid; place-items: center;
		box-shadow: 0 18px 40px -12px rgba(80, 56, 200, 0.55);
	}
	.logo-mark svg { width: 42px; height: 42px; }
	.logo-mark .t0 { fill: #7a66e8; }
	.logo-mark .t1 { fill: #a08ff5; }
	.logo-mark .t2 { fill: #d2c9fc; }
	.eyebrow {
		display: inline-flex; align-items: center;
		padding: 6px 14px; border-radius: 999px;
		background: rgba(140, 124, 240, 0.16);
		border: 1px solid rgba(160, 143, 245, 0.3);
		color: #d2c9fc;
		font-size: 13px; font-weight: 600; letter-spacing: 0.02em;
	}
	h1 {
		margin: 0; font-size: 52px; font-weight: 700;
		letter-spacing: -0.035em; line-height: 1.08; color: #ffffff;
	}
	.grid {
		display: grid; grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 14px; margin-top: 8px; width: 100%; text-align: left;
	}
	.tile {
		padding: 18px 20px; border-radius: 14px;
		background: rgba(255, 255, 255, 0.05);
		border: 1px solid rgba(255, 255, 255, 0.11);
		box-shadow: 0 10px 26px -12px rgba(0, 0, 0, 0.45);
	}
	.tile strong {
		display: block; font-size: 15.5px; font-weight: 600;
		color: #f8fafc; margin-bottom: 5px;
	}
	.tile span { font-size: 13.5px; line-height: 1.45; color: #cbd5e1; }
	.url-pill {
		margin-top: 10px; padding: 13px 24px; border-radius: 12px;
		background: #5038c8; color: #ffffff;
		font: 600 17px/1.2 ui-monospace, "SF Mono", Menlo, monospace;
		letter-spacing: -0.01em;
		box-shadow: 0 14px 32px -10px rgba(80, 56, 200, 0.72), 0 0 0 1px rgba(255, 255, 255, 0.14);
	}
</style>
</head>
<body>
	<div class="card">
		<div class="logo-mark">${LOGO_SVG}</div>
		<span class="eyebrow">Open source · MIT · Deploy on Railway</span>
		<h1>Receipt photos in,<br/>reviewed write-offs out</h1>
		<div class="grid">
			<div class="tile">
				<strong>Reads the photo twice</strong>
				<span>RapidOCR finds lines and bounding boxes. Claude returns typed JSON.</span>
			</div>
			<div class="tile">
				<strong>Shows its work</strong>
				<span>Hover any value to highlight its box, or click a box to edit.</span>
			</div>
			<div class="tile">
				<strong>Checks math in code</strong>
				<span>Verifies line sums and totals before anything counts on Write-offs.</span>
			</div>
			<div class="tile">
				<strong>Full Phoenix traces</strong>
				<span>Every run records image, OCR text, latency, token cost, and output.</span>
			</div>
		</div>
		<div class="url-pill">${REPO_URL}</div>
	</div>
</body>
</html>`;

function runStep(cmd: string, args: string[], env?: NodeJS.ProcessEnv) {
	const res = spawnSync(cmd, args, {
		cwd: ROOT,
		env: { ...process.env, ...env },
		stdio: "inherit",
	});
	if (res.status !== 0) {
		throw new Error(`${cmd} ${args.join(" ")} exited with ${res.status}`);
	}
}

function probeDuration(file: string): number {
	const res = spawnSync(
		"ffprobe",
		[
			"-v",
			"error",
			"-show_entries",
			"format=duration",
			"-of",
			"default=noprint_wrappers=1:nokey=1",
			file,
		],
		{ encoding: "utf8" },
	);
	if (res.status !== 0) {
		throw new Error(`ffprobe failed for ${file}: ${res.stderr}`);
	}
	return Number(res.stdout.trim());
}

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
			if (status === "failed" || Date.now() > deadline) {
				throw new Error(
					`${SEEDED[i]?.name} was not read: ${status} (${doc.latestRun?.error ?? "unknown"})`,
				);
			}
			await new Promise((r) => setTimeout(r, 500));
		}
		const pct = SEEDED[i]?.pct;
		if (pct !== undefined) {
			await call(`/api/documents/${id}/receipt`, {
				method: "PATCH",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ deductiblePct: pct, approve: true }),
			});
		}
	}
}

function buildWebBundle() {
	console.log("Building static production web bundle...");
	rmSync(WEB_DIST, { recursive: true, force: true });
	const vite = path.join(ROOT, "apps/web/node_modules/.bin/vite");
	const res = spawnSync(
		vite,
		["build", "--outDir", WEB_DIST, "--emptyOutDir"],
		{
			cwd: path.join(ROOT, "apps/web"),
			env: {
				PATH: process.env.PATH,
				HOME: process.env.HOME,
				TMPDIR: process.env.TMPDIR,
			},
			encoding: "utf8",
		},
	);
	if (res.status !== 0) {
		throw new Error(`vite build failed:\n${res.stdout}\n${res.stderr}`);
	}
}

async function startStaticServer(port: number, apiUrl: string) {
	const server = createServer(async (req, res) => {
		try {
			const url = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);
			if (url.pathname === "/__demo_host__") {
				res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
				res.end(HOST_HTML);
				return;
			}
			if (url.pathname === "/__demo_outro__") {
				res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
				res.end(OUTRO_HTML);
				return;
			}
			if (url.pathname.startsWith("/api/") || url.pathname === "/api") {
				const headers = new Headers();
				for (const [k, v] of Object.entries(req.headers)) {
					if (v === undefined || k === "host" || k === "content-length") {
						continue;
					}
					headers.set(k, Array.isArray(v) ? v.join(", ") : v);
				}
				const method = req.method ?? "GET";
				let body: BodyInit | undefined;
				if (method !== "GET" && method !== "HEAD") {
					const chunks: Buffer[] = [];
					for await (const chunk of req) {
						chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
					}
					body = Buffer.concat(chunks);
				}
				const upstream = await fetch(`${apiUrl}${url.pathname}${url.search}`, {
					method,
					headers,
					body,
				});
				const outHeaders: Record<string, string> = {};
				upstream.headers.forEach((v, k) => {
					if (
						k === "content-encoding" ||
						k === "transfer-encoding" ||
						k === "content-length"
					) {
						return;
					}
					outHeaders[k] = v;
				});
				res.writeHead(upstream.status, outHeaders);
				res.end(Buffer.from(await upstream.arrayBuffer()));
				return;
			}
			const safe = path
				.normalize(url.pathname)
				.replace(/^(\.\.(\/|\\|$))+/, "");
			let filePath = path.join(WEB_DIST, safe === "/" ? "index.html" : safe);
			if (!existsSync(filePath) || (await fsp.stat(filePath)).isDirectory()) {
				filePath = path.join(WEB_DIST, "index.html");
			}
			res.writeHead(200, {
				"content-type":
					MIME[path.extname(filePath)] ?? "application/octet-stream",
			});
			res.end(await fsp.readFile(filePath));
		} catch (err) {
			res.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
			res.end(String(err));
		}
	});
	await new Promise<void>((resolve, reject) => {
		server.once("error", reject);
		server.listen(port, "127.0.0.1", () => resolve());
	});
	return server;
}

async function setChapter(
	page: Page,
	step: number,
	label: string,
	progressPct: number,
) {
	await page.evaluate(
		({ step, label, total, progressPct }) => {
			const cap = document.getElementById("demo-caption");
			if (!cap) return;
			cap.classList.remove("intro");
			const badge = cap.querySelector(".step-badge") as HTMLElement;
			const span = cap.querySelector(".step-text") as HTMLElement;
			badge.textContent = step > 0 ? `${step} / ${total}` : "";
			span.textContent = label;
			cap.classList.add("show");
			const bar = document.getElementById("demo-progress");
			if (bar) bar.style.width = `${progressPct}%`;
		},
		{ step, label, total: TOTAL_STEPS, progressPct },
	);
}

async function showKey(page: Page, label: string, x: number, y: number) {
	await page.evaluate(
		({ label, x, y }) => {
			const k = document.getElementById("demo-key");
			if (!k) return;
			k.textContent = label;
			k.style.left = `${x}px`;
			k.style.top = `${y}px`;
			k.classList.add("show");
			setTimeout(() => k.classList.remove("show"), 1100);
		},
		{ label, x, y },
	);
}

let curX = 720;
let curY = 450;

async function moveTo(
	page: Page,
	targetX: number,
	targetY: number,
	steps = 24,
) {
	const startX = curX;
	const startY = curY;
	for (let i = 1; i <= steps; i++) {
		const t = i / steps;
		const ease = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
		const lx = startX + (targetX - startX) * ease;
		const ly = startY + (targetY - startY) * ease;
		await page.mouse.move(lx * 2, ly * 2);
		await page.evaluate(
			({ x, y }) =>
				(
					window as unknown as {
						__setCursor: (a: number, b: number) => void;
					}
				).__setCursor(x, y),
			{ x: lx, y: ly },
		);
		await page.waitForTimeout(10);
	}
	curX = targetX;
	curY = targetY;
}

async function glideHover(page: Page, locator: Locator, holdMs = 650) {
	await locator.scrollIntoViewIfNeeded();
	const box = await locator.boundingBox();
	if (!box) throw new Error("Locator has no bounding box for hover");
	const lx = (box.x + box.width / 2) / 2;
	const ly = (box.y + box.height / 2) / 2;
	await moveTo(page, lx, ly, 20);
	await locator.hover();
	if (holdMs > 0) await page.waitForTimeout(holdMs);
}

async function glideClick(
	page: Page,
	locator: Locator,
	pauseAfter = 250,
	steps = 22,
) {
	await locator.scrollIntoViewIfNeeded();
	const box = await locator.boundingBox();
	if (!box) throw new Error("Locator has no bounding box for click");
	const lx = (box.x + box.width / 2) / 2;
	const ly = (box.y + box.height / 2) / 2;
	await moveTo(page, lx, ly, steps);
	await page.waitForTimeout(70);
	await page.evaluate(
		({ x, y }) => {
			const w = window as unknown as {
				__cursorDown: (d: boolean) => void;
				__ripple: (a: number, b: number) => void;
			};
			w.__cursorDown(true);
			w.__ripple(x, y);
		},
		{ x: lx, y: ly },
	);
	await page.mouse.down();
	await page.waitForTimeout(45);
	await page.mouse.up();
	await page.evaluate(() =>
		(window as unknown as { __cursorDown: (d: boolean) => void }).__cursorDown(
			false,
		),
	);
	if (pauseAfter > 0) await page.waitForTimeout(pauseAfter);
	return { lx, ly };
}

async function humanType(page: Page, text: string, delay = 48) {
	for (const ch of text) {
		await page.keyboard.type(ch, { delay: 0 });
		await page.waitForTimeout(delay);
	}
}

async function captureCleanShot(
	shotPage: Page,
	name: string,
	action?: (p: Page) => Promise<void>,
) {
	if (action) await action(shotPage);
	await shotPage.waitForLoadState("networkidle").catch(() => {});
	await shotPage.waitForTimeout(350);
	await shotPage.screenshot({ path: path.join(DOCS_MEDIA, `${name}.png`) });
	console.log(`  saved docs/media/${name}.png`);
}

if (!process.env.ANTHROPIC_API_KEY) {
	throw new Error("ANTHROPIC_API_KEY is not set. Run this with `just demo`.");
}

mkdirSync(OUT_DIR, { recursive: true });
mkdirSync(DOCS_MEDIA, { recursive: true });

if (process.env.SKIP_TTS !== "1" || !existsSync(MANIFEST_PATH)) {
	console.log("Generating Kokoro voiceover clips...");
	runStep(
		"uv",
		[
			"run",
			"--with",
			"kokoro-onnx",
			"--with",
			"numpy",
			"python3",
			path.join(DEMO_DIR, "voiceover.py"),
		],
		{ DEMO_OUT_DIR: OUT_DIR },
	);
} else {
	console.log("Reusing existing voiceover clips (SKIP_TTS=1).");
}

const MANIFEST = JSON.parse(readFileSync(MANIFEST_PATH, "utf8")) as Record<
	string,
	ManifestEntry
>;

buildWebBundle();

const phoenix =
	process.env.OTEL_EXPORTER_OTLP_ENDPOINT ?? "http://localhost:6006";
const stack = await startStack(
	{
		ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
		OCR_URL: process.env.OCR_URL ?? "http://localhost:8866",
		OTEL_EXPORTER_OTLP_ENDPOINT: phoenix,
		PHOENIX_URL: process.env.PHOENIX_URL ?? phoenix,
	},
	{ skipWeb: true },
);
const staticServer = await startStaticServer(stack.webPort, stack.apiUrl);
const browser = await chromium.launch({ args: ["--disable-dev-shm-usage"] });

try {
	console.log("Seeding 8 synthetic receipts via real OCR + Claude...");
	await seed(stack.apiUrl);

	// Unrecorded clean context for HUD-free 2x screenshots and the outro card PNG.
	const shotContext = await browser.newContext({
		baseURL: stack.webUrl,
		viewport: LOGICAL,
		deviceScaleFactor: 2,
		colorScheme: "light",
	});
	const shotPage = await shotContext.newPage();
	await shotPage.goto("/__demo_outro__", { waitUntil: "domcontentloaded" });
	await shotPage.waitForTimeout(250);
	await shotPage.screenshot({ path: OUTRO_PNG });
	console.log(`  rendered ${OUTRO_PNG}`);

	// Recorded 2880x1800 DPR-1 context with a 2x CSS-scaled 1440x900 iframe + HUD.
	const context = await browser.newContext({
		baseURL: stack.webUrl,
		viewport: CAPTURE,
		deviceScaleFactor: 1,
		colorScheme: "light",
	});
	// Headless Chromium crashes on startViewTransition inside a transform:scale(2) iframe.
	await context.addInitScript(() => {
		Object.defineProperty(Document.prototype, "startViewTransition", {
			value: undefined,
			configurable: true,
			writable: true,
		});
	});

	const page = await context.newPage();
	await page.goto(`${stack.webUrl}/__demo_host__`, {
		waitUntil: "domcontentloaded",
	});
	const frame: FrameLocator = page.frameLocator("#app");
	// GitHub uses frame 1 as the video thumbnail, so start on a loaded Receipts list.
	await frame.getByRole("heading", { name: "Receipts", exact: true }).waitFor();
	await frame.getByRole("row").nth(8).waitFor();
	await page.waitForLoadState("networkidle").catch(() => {});
	await page.waitForTimeout(550);

	rmSync(FRAMES_DIR, { recursive: true, force: true });
	mkdirSync(FRAMES_DIR, { recursive: true });

	const cdp = await context.newCDPSession(page);
	const frames: { file: string; ts: number }[] = [];
	let writeChain: Promise<void> = Promise.resolve();
	let frameIdx = 0;
	let firstDims: [number, number] | null = null;
	let compositorT0: number | null = null;

	cdp.on("Page.screencastFrame", async (ev) => {
		const idx = ++frameIdx;
		const file = path.join(FRAMES_DIR, `f_${String(idx).padStart(5, "0")}.png`);
		const buf = Buffer.from(ev.data, "base64");
		if (!firstDims) {
			firstDims = [buf.readUInt32BE(16), buf.readUInt32BE(20)];
			console.log("First PNG dimensions:", firstDims);
		}
		const ts = ev.metadata.timestamp ?? Date.now() / 1000;
		if (compositorT0 === null) compositorT0 = ts;
		frames.push({ file, ts });
		const p = fsp.writeFile(file, buf).catch(() => {});
		writeChain = writeChain.then(() => p);
		await p;
		cdp
			.send("Page.screencastFrameAck", { sessionId: ev.sessionId })
			.catch(() => {});
	});

	await cdp.send("Page.startScreencast", {
		format: "png",
		maxWidth: CAPTURE.width,
		maxHeight: CAPTURE.height,
		everyNthFrame: 1,
	});
	const wallStart = performance.now() / 1000;
	const nowSec = () => performance.now() / 1000 - wallStart;

	const cues: Cue[] = [];
	const actions: ActionMark[] = [];
	let activeId = "";
	let activeStart = 0;
	let activeEnd = 0;

	const startBeat = (id: string, atOverride?: number) => {
		const entry = MANIFEST[id];
		if (!entry) throw new Error(`Missing voiceover beat: ${id}`);
		const s = atOverride ?? nowSec();
		activeId = id;
		activeStart = s;
		activeEnd = s + entry.duration;
		cues.push({
			id,
			segment: entry.segment,
			startSec: Number(s.toFixed(3)),
			durationSec: entry.duration,
			path: entry.path,
			display: entry.display,
		});
		console.log(
			`[${s.toFixed(2)}s] beat ${id} (${entry.duration.toFixed(2)}s)`,
		);
	};
	const mark = (event: string) => {
		const t = nowSec();
		actions.push({
			id: activeId,
			event,
			atSec: Number(t.toFixed(3)),
			cueStartSec: Number(activeStart.toFixed(3)),
			deltaSec: Number((t - activeStart).toFixed(3)),
		});
	};
	const waitBeat = async (padSec = 0.38) => {
		const rem = activeEnd + padSec - nowSec();
		if (rem > 0) await page.waitForTimeout(Math.ceil(rem * 1000));
	};

	const row = frame.getByRole("row").filter({ hasText: STAR.title });
	const field = (name: string) =>
		frame.getByRole("textbox", { name, exact: true });

	// ── 00_open (loaded Receipts page — clean frame-1 thumbnail) ──
	await page.waitForTimeout(300);
	startBeat("00_open");
	mark("loaded_receipts_visible");
	await waitBeat(0.45);

	// ── 01a_upload ──
	await setChapter(page, 1, "Upload & extract", 12);
	startBeat("01a_upload");
	const chooserPromise = page.waitForEvent("filechooser");
	await glideClick(
		page,
		frame.getByRole("button", { name: "Upload receipts" }),
		100,
	);
	await (await chooserPromise).setFiles(photo(STAR.name));
	mark("file_uploaded");
	await row.waitFor({ timeout: 120_000 });
	mark("star_extracted");
	await waitBeat(0.4);

	// ── 01b_preview ──
	startBeat("01b_preview");
	await glideClick(page, row.getByRole("link"), 450);
	const preview = frame.getByRole("complementary", { name: "Receipt details" });
	await preview.getByRole("heading", { name: STAR.title }).waitFor();
	mark("preview_open");
	// Capture clean HUD-free list.png while BLUE DOOR CAFE is Ready.
	await captureCleanShot(shotPage, "list", async (p) => {
		await p.goto("/", { waitUntil: "domcontentloaded" });
		const r = p.getByRole("row").filter({ hasText: STAR.title });
		await r.waitFor();
		await r.getByRole("link").click();
		await p
			.getByRole("complementary", { name: "Receipt details" })
			.getByRole("heading", { name: STAR.title })
			.waitFor();
	});
	await waitBeat(0.42);

	// ── 02a_review ──
	await setChapter(page, 2, "Grounded review", 28);
	startBeat("02a_review");
	await glideClick(page, row.getByRole("link"), 450);
	await frame.getByRole("heading", { level: 1, name: STAR.title }).waitFor();
	mark("review_open");
	await waitBeat(0.38);

	// ── 02b_hover ──
	startBeat("02b_hover");
	await glideHover(page, field("Merchant"), 650);
	mark("hover_merchant");
	await glideHover(page, field("Item 1 description"), 650);
	mark("hover_item");
	await glideHover(page, field("Tax"), 650);
	mark("hover_tax");
	await glideHover(page, field("Total"), 850);
	mark("hover_total");
	const reviewUrl = new URL(
		await frame.locator("body").evaluate(() => window.location.href),
	).pathname;
	await captureCleanShot(shotPage, "review", async (p) => {
		await p.goto(reviewUrl, { waitUntil: "domcontentloaded" });
		await p.getByRole("heading", { level: 1, name: STAR.title }).waitFor();
		await p.getByRole("textbox", { name: "Total", exact: true }).hover();
	});
	await waitBeat(0.42);

	// ── 03_approve ──
	await setChapter(page, 3, "Write-off & approve", 42);
	startBeat("03_approve");
	await glideClick(
		page,
		frame.getByRole("button", { name: "50%", exact: true }),
		700,
	);
	mark("deductible_50");
	const approveBox = await frame
		.getByRole("button", { name: "Approve", exact: true })
		.boundingBox();
	await showKey(
		page,
		"a",
		approveBox ? approveBox.x / 2 + approveBox.width / 4 - 14 : 1120,
		approveBox ? approveBox.y / 2 + approveBox.height / 2 + 16 : 165,
	);
	await page.waitForTimeout(450);
	await page.keyboard.press("a");
	await frame.getByText("Approved. It now counts").waitFor();
	mark("approved");
	await waitBeat(0.48);

	// ── 04_writeoffs ──
	await setChapter(page, 4, "Write-offs & CSV", 56);
	startBeat("04_writeoffs");
	await glideClick(page, frame.getByRole("link", { name: "Write-offs" }), 450);
	await frame.getByRole("heading", { level: 1 }).waitFor();
	mark("writeoffs_open");
	await captureCleanShot(shotPage, "write-offs", async (p) => {
		await p.getByRole("link", { name: "Write-offs" }).click();
		await p.getByRole("heading", { level: 1 }).waitFor();
	});
	await waitBeat(0.5);

	// ── 05_insights ──
	await setChapter(page, 5, "Line-item insights", 68);
	startBeat("05_insights");
	await glideClick(page, frame.getByRole("link", { name: "Insights" }), 450);
	await frame.getByRole("heading", { level: 1 }).waitFor();
	mark("insights_open");
	await captureCleanShot(shotPage, "insights", async (p) => {
		await p.getByRole("link", { name: "Insights" }).click();
		await p.getByRole("heading", { level: 1 }).waitFor();
	});
	await waitBeat(0.5);

	// ── 06a_theme ──
	await setChapter(page, 6, "Themes & dark mode", 78);
	startBeat("06a_theme");
	await glideClick(
		page,
		frame.getByRole("button", { name: "Settings" }),
		260,
		16,
	);
	await glideClick(
		page,
		frame.getByRole("menuitemradio", { name: "Dark" }),
		320,
		12,
	);
	mark("dark_applied");
	await glideClick(
		page,
		frame.getByRole("button", { name: "Settings" }),
		200,
		10,
	).catch(() => {});
	await glideClick(
		page,
		frame.getByRole("menuitemradio", { name: "Teal" }),
		320,
		10,
	);
	await glideClick(
		page,
		frame.getByRole("menuitemradio", { name: "Rose" }),
		320,
		10,
	);
	await glideClick(
		page,
		frame.getByRole("menuitemradio", { name: "Graphite" }),
		320,
		10,
	);
	await glideClick(
		page,
		frame.getByRole("menuitemradio", { name: "Violet" }),
		220,
		10,
	);
	await page.keyboard.press("Escape");
	mark("palettes_shown");
	await waitBeat(0.35);

	// ── 06b_dark_review ──
	startBeat("06b_dark_review");
	await glideClick(
		page,
		frame.getByRole("link", { name: "Receipts", exact: true }).first(),
		180,
		14,
	);
	await glideClick(page, row.getByRole("link"), 120, 12);
	await glideClick(page, row.getByRole("link"), 220, 10);
	await frame.getByRole("heading", { level: 1, name: STAR.title }).waitFor();
	await glideHover(page, field("Total"), 450);
	mark("dark_review_hover");
	await captureCleanShot(shotPage, "review-dark", async (p) => {
		await p.getByRole("button", { name: "Settings" }).click();
		await p.getByRole("menuitemradio", { name: "Dark" }).click();
		await p.keyboard.press("Escape");
		await p.goto(reviewUrl, { waitUntil: "domcontentloaded" });
		await p.getByRole("heading", { level: 1, name: STAR.title }).waitFor();
		await p.getByRole("textbox", { name: "Total", exact: true }).hover();
	});
	await waitBeat(0.45);

	// ── 07a_traces (Phoenix) ──
	await setChapter(page, 7, "Phoenix traces", 86);
	startBeat("07a_traces");
	await glideClick(page, frame.getByRole("button", { name: "Settings" }), 300);
	const tracesLink = frame.getByRole("menuitem", { name: "Traces" });
	await tracesLink.evaluate((a) => a.removeAttribute("target"));
	await glideClick(page, tracesLink, 400);
	await frame
		.getByRole("link", { name: /^receipts/ })
		.waitFor({ timeout: 20_000 });
	await glideClick(page, frame.getByRole("link", { name: /^receipts/ }), 800);
	const filter = frame.locator(".cm-content").first();
	await filter.waitFor({ timeout: 20_000 });
	await glideClick(page, filter, 150);
	await page.keyboard.press("ControlOrMeta+a");
	await humanType(page, "name == 'extract_receipt'", 25);
	await page.keyboard.press("Enter");
	const extractRow = frame
		.getByRole("row")
		.filter({ hasText: "extract_receipt" })
		.first()
		.getByRole("link");
	await extractRow.waitFor({ timeout: 20_000 });
	mark("phoenix_filtered");
	await waitBeat(0.35);

	// ── 07b_trace_detail ──
	startBeat("07b_trace_detail");
	await glideClick(page, extractRow, 600);
	const traceDetail = frame
		.getByText("OCR text lines in reading order")
		.first();
	await traceDetail.waitFor({ timeout: 20_000 });
	mark("trace_open");
	const traceHref = await frame
		.locator("body")
		.evaluate(() => window.location.href);
	await captureCleanShot(shotPage, "traces", async (p) => {
		await p.goto(traceHref, { waitUntil: "domcontentloaded" });
		const drawer = p.getByText("OCR text lines in reading order").first();
		const hasDrawer = await drawer
			.waitFor({ timeout: 4000 })
			.then(() => true)
			.catch(() => false);
		if (!hasDrawer) {
			const f = p.locator(".cm-content").first();
			await f.waitFor({ timeout: 20_000 });
			await f.click();
			await p.keyboard.press("ControlOrMeta+a");
			await p.keyboard.type("name == 'extract_receipt'");
			await p.keyboard.press("Enter");
			const firstLink = p
				.getByRole("row")
				.filter({ hasText: "extract_receipt" })
				.first()
				.getByRole("link");
			await firstLink.waitFor({ timeout: 20_000 });
			await firstLink.click();
			await drawer.waitFor({ timeout: 20_000 });
		}
		await p.waitForTimeout(700);
	});
	// Smooth scroll from image + OCR text down to the extracted JSON output.
	await moveTo(page, 960, 520, 22);
	for (let i = 0; i < 8; i++) {
		await page.mouse.wheel(0, 120);
		await page.waitForTimeout(140);
	}
	mark("trace_scrolled");
	await waitBeat(0.8);

	const appWallDur = nowSec();
	await page.waitForTimeout(250);
	await cdp.send("Page.stopScreencast");
	await writeChain;

	// Build unclamped ffconcat strictly from compositor timestamps.
	frames.sort((a, b) => a.ts - b.ts);
	const lines: string[] = ["ffconcat version 1.0"];
	const firstTs = frames[0]?.ts ?? 0;
	for (let i = 0; i < frames.length; i++) {
		const f = frames[i];
		if (!f) continue;
		const next = frames[i + 1];
		const dur = next
			? Math.max(0.008, next.ts - f.ts)
			: Math.max(0.08, appWallDur - (f.ts - firstTs));
		lines.push(`file '${f.file}'`);
		lines.push(`duration ${dur.toFixed(6)}`);
	}
	const last = frames[frames.length - 1];
	if (last) lines.push(`file '${last.file}'`);
	const concatPath = path.join(OUT_DIR, "app-frames.ffconcat");
	writeFileSync(concatPath, `${lines.join("\n")}\n`);

	const compositorSpan =
		frames.length > 1 && last ? last.ts - firstTs : appWallDur;
	const appDuration = Number(Math.max(appWallDur, compositorSpan).toFixed(3));

	// Schedule Railway closing clip and Outro card beats right after the app segment.
	const hasRailway = existsSync(APPENDED);
	const railwayDuration = hasRailway
		? Number(probeDuration(APPENDED).toFixed(3))
		: 0;
	let cursor = appDuration;
	if (hasRailway) {
		startBeat("08_railway", Number((cursor + 0.35).toFixed(3)));
		cursor = Number((cursor + railwayDuration).toFixed(3));
	}
	const outroSpeechDur = MANIFEST["09_outro"]?.duration ?? 5.5;
	const outroDuration = Number(Math.max(outroSpeechDur + 1.9, 6.2).toFixed(3));
	startBeat("09_outro", Number((cursor + 0.35).toFixed(3)));
	const totalDuration = Number((cursor + outroDuration).toFixed(3));

	const timeline = {
		appDuration,
		appWallDuration: Number(appWallDur.toFixed(3)),
		compositorSpan: Number(compositorSpan.toFixed(3)),
		railwayPath: hasRailway ? APPENDED : null,
		railwayDuration,
		outroPath: OUTRO_PNG,
		outroDuration,
		totalDuration,
		frameCount: frames.length,
		avgFps: Number((frames.length / Math.max(1, compositorSpan)).toFixed(1)),
		dimensions: firstDims,
		concatPath,
		cues,
		actions,
	};
	writeFileSync(
		path.join(OUT_DIR, "timeline.json"),
		JSON.stringify(timeline, null, 2),
	);
	console.log(
		`Captured ${frames.length} PNG frames (${firstDims?.[0]}x${firstDims?.[1]}, span=${compositorSpan.toFixed(3)}s, wall=${appWallDur.toFixed(3)}s, avg ${timeline.avgFps} fps)`,
	);

	await shotContext.close();
	await context.close();
} finally {
	await browser.close();
	staticServer.close();
	await stack.teardown();
}

console.log("Mastering audio, rendering captions, and encoding MP4 outputs...");
runStep(
	"uv",
	["run", "--with", "numpy", "python3", path.join(DEMO_DIR, "encode.py")],
	{ DEMO_OUT_DIR: OUT_DIR },
);
