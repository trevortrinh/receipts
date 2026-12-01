import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import Anthropic from "@anthropic-ai/sdk";
import { estimateCostUsd, extractReceipt, runOcr } from "@receipts/extractor";
import {
	type ExtractConfig,
	type ImageMimeType,
	type OcrResult,
	OcrResult as OcrResultSchema,
	Receipt,
} from "@receipts/schemas";
import { configs, JUDGE_MODEL } from "./eval.config";
import { type CaseResult, type ConfigResult, formatTable } from "./report";
import { casePassed, scoreCase } from "./score";

const ROOT = dirname(fileURLToPath(import.meta.url));
const CASES_DIR = join(ROOT, "cases");
const OCR_CACHE_DIR = join(ROOT, ".cache", "ocr");
const OCR_URL = process.env.OCR_URL ?? "http://localhost:8866";

type OcrMode = "cached" | "live" | "unavailable" | "disabled";

const IMAGE_FILES: { file: string; mimeType: ImageMimeType }[] = [
	{ file: "image.png", mimeType: "image/png" },
	{ file: "image.jpg", mimeType: "image/jpeg" },
];

async function readCaseImage(
	dir: string,
): Promise<{ image: Uint8Array; mimeType: ImageMimeType }> {
	const found = IMAGE_FILES.find(({ file }) => existsSync(join(dir, file)));
	if (!found) throw new Error(`${dir} has no image.png or image.jpg`);
	const image = new Uint8Array(await readFile(join(dir, found.file)));
	return { image, mimeType: found.mimeType };
}

async function getOcr(
	image: Uint8Array,
	mimeType: ImageMimeType,
	skip: boolean,
): Promise<{ ocr: OcrResult | null; mode: OcrMode }> {
	if (skip) return { ocr: null, mode: "disabled" };
	const sha = createHash("sha256").update(image).digest("hex");
	const cachePath = join(OCR_CACHE_DIR, `${sha}.json`);
	if (existsSync(cachePath)) {
		const cached = OcrResultSchema.parse(
			JSON.parse(await readFile(cachePath, "utf8")),
		);
		return { ocr: cached, mode: "cached" };
	}
	try {
		const ocr = await runOcr(image, mimeType, OCR_URL);
		await mkdir(OCR_CACHE_DIR, { recursive: true });
		await writeFile(cachePath, JSON.stringify(ocr));
		return { ocr, mode: "live" };
	} catch {
		return { ocr: null, mode: "unavailable" };
	}
}

async function runCase(
	name: string,
	config: ExtractConfig,
	client: Anthropic,
	skipOcr: boolean,
): Promise<{ result: CaseResult; ocrMode: OcrMode }> {
	const dir = join(CASES_DIR, name);
	const { image, mimeType } = await readCaseImage(dir);
	const expected = Receipt.parse(
		JSON.parse(await readFile(join(dir, "expected.json"), "utf8")),
	);
	const { ocr, mode } = await getOcr(image, mimeType, skipOcr);

	const base: CaseResult = {
		name,
		error: null,
		passed: false,
		fields: null,
		kindItems: null,
		latencyMs: 0,
		extractCostUsd: null,
		judgeCostUsd: null,
		output: null,
		failedChecks: [],
		groundedFields: 0,
	};
	const started = performance.now();
	try {
		const extracted = await extractReceipt(
			{ image, mimeType, ocr },
			config,
			client,
		);
		const latencyMs = performance.now() - started;
		const score = await scoreCase(expected, extracted.output, client);
		return {
			ocrMode: mode,
			result: {
				...base,
				latencyMs,
				fields: score.fields,
				kindItems: score.kindItems,
				passed: casePassed(score.fields),
				extractCostUsd: estimateCostUsd(config.model, extracted.usage),
				judgeCostUsd: estimateCostUsd(JUDGE_MODEL, score.judgeUsage),
				output: extracted.output,
				failedChecks: extracted.failedChecks,
				groundedFields: Object.values(extracted.grounding).filter(Boolean)
					.length,
			},
		};
	} catch (err) {
		return {
			ocrMode: mode,
			result: {
				...base,
				latencyMs: performance.now() - started,
				error: err instanceof Error ? err.message : String(err),
			},
		};
	}
}

async function main() {
	const args = process.argv.slice(2);
	const skipOcr = args.includes("--no-ocr");
	// Model output varies run to run, so one pass cannot tell a fix from luck.
	const repeat = Number(
		args.find((a) => a.startsWith("--repeat="))?.slice("--repeat=".length) ?? 1,
	);
	const only = args.filter((a) => !a.startsWith("--"));
	const names = (await readdir(CASES_DIR, { withFileTypes: true }))
		.filter(
			(d) => d.isDirectory() && (only.length === 0 || only.includes(d.name)),
		)
		.map((d) => d.name)
		.sort();

	const client = new Anthropic();
	const results: ConfigResult[] = [];
	const modes = new Set<OcrMode>();
	for (const config of configs) {
		const cases: CaseResult[] = [];
		for (const name of names.flatMap((n) =>
			Array.from({ length: repeat }, () => n),
		)) {
			const { result, ocrMode } = await runCase(name, config, client, skipOcr);
			modes.add(ocrMode);
			cases.push(result);
			const status = result.error
				? `ERROR ${result.error}`
				: result.passed
					? "pass"
					: "fail";
			console.log(`  ${name}: ${status}`);
		}
		results.push({ config, cases });
	}

	const ocrNote = modes.has("unavailable")
		? `OCR service at ${OCR_URL} unreachable and not cached: ran WITHOUT ocr (ocr: null) for those cases`
		: modes.has("disabled")
			? "OCR disabled by --no-ocr: ran with ocr: null"
			: `OCR ${[...modes].join("+")}`;
	console.log(`\n${ocrNote}\n`);
	for (const r of results) console.log(`${formatTable(r)}\n`);

	const stamp = new Date().toISOString().replace(/[:.]/g, "-");
	await mkdir(join(ROOT, "results"), { recursive: true });
	const outPath = join(ROOT, "results", `${stamp}.json`);
	await writeFile(
		outPath,
		JSON.stringify({ startedAt: stamp, ocr: ocrNote, results }, null, 2),
	);
	console.log(`results: ${outPath}`);
}

await main();
