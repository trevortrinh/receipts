// Load test for the OCR service: N requests at a fixed concurrency, with real-size photos.
//
//   bun scripts/bench-ocr.ts --url http://localhost:8866 --concurrency 4 --requests 32 \
//     --docker receipts-ocr-1
//
// Make photos first with scripts/bench_images.py. --docker samples CPU and memory of the
// named containers while the timed requests run.
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";

const { values: args } = parseArgs({
	options: {
		url: { type: "string", default: "http://localhost:8866" },
		images: { type: "string", default: ".bench/images" },
		requests: { type: "string", default: "32" },
		concurrency: { type: "string", default: "1" },
		warmup: { type: "string" },
		docker: { type: "string" },
		json: { type: "boolean", default: false },
	},
});

const requests = Number(args.requests);
const concurrency = Number(args.concurrency);
const warmup = Number(args.warmup ?? concurrency);
const containers = args.docker?.split(",").filter(Boolean) ?? [];

const files = (await readdir(args.images))
	.filter((f) => f.endsWith(".jpg"))
	.sort();
if (files.length === 0) throw new Error(`no .jpg files in ${args.images}`);
const images = await Promise.all(
	files.map(
		async (f) =>
			new Uint8Array(await Bun.file(join(args.images, f)).arrayBuffer()),
	),
);

type Result = { ms: number; ok: boolean; lines: number };

async function ocr(i: number): Promise<Result> {
	const form = new FormData();
	form.append(
		"file",
		new Blob([images[i % images.length]], { type: "image/jpeg" }),
		"r.jpg",
	);
	const started = performance.now();
	try {
		const res = await fetch(`${args.url}/ocr`, { method: "POST", body: form });
		const body = (await res.json()) as { pages?: { lines: unknown[] }[] };
		const lines = body.pages?.[0]?.lines.length ?? 0;
		return { ms: performance.now() - started, ok: res.ok && lines > 0, lines };
	} catch {
		return { ms: performance.now() - started, ok: false, lines: 0 };
	}
}

async function run(count: number, offset: number): Promise<Result[]> {
	const results: Result[] = [];
	let next = 0;
	await Promise.all(
		Array.from({ length: concurrency }, async () => {
			while (next < count) {
				const i = next++;
				results.push(await ocr(offset + i));
			}
		}),
	);
	return results;
}

type Sample = { name: string; cpu: number; memMiB: number };

function mebibytes(usage: string): number {
	const m = usage
		.split("/")[0]
		.trim()
		.match(/^([\d.]+)\s*([KMG]i?B|B)$/);
	if (!m) return Number.NaN;
	const scale: Record<string, number> = {
		B: 1 / 2 ** 20,
		KiB: 1 / 1024,
		MiB: 1,
		GiB: 1024,
		kB: 1 / 1024,
		MB: 1,
		GB: 1024,
	};
	return Number(m[1]) * (scale[m[2]] ?? Number.NaN);
}

function sampleDocker(stop: { done: boolean }): Promise<Sample[]> {
	return (async () => {
		const samples: Sample[] = [];
		while (!stop.done) {
			const proc = Bun.spawn([
				"docker",
				"stats",
				"--no-stream",
				"--format",
				"json",
				...containers,
			]);
			for (const line of (await new Response(proc.stdout).text())
				.trim()
				.split("\n")) {
				const s = JSON.parse(line) as {
					Name: string;
					CPUPerc: string;
					MemUsage: string;
				};
				samples.push({
					name: s.Name,
					cpu: Number.parseFloat(s.CPUPerc),
					memMiB: mebibytes(s.MemUsage),
				});
			}
		}
		return samples;
	})();
}

const pct = (sorted: number[], p: number) =>
	sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];

if (warmup > 0) await run(warmup, 0);

const stop = { done: false };
const sampling =
	containers.length > 0 ? sampleDocker(stop) : Promise.resolve([]);
const cpuBefore = process.cpuUsage();
const started = performance.now();
const results = await run(requests, warmup);
const wallS = (performance.now() - started) / 1000;
const cpu = process.cpuUsage(cpuBefore);
stop.done = true;
const samples = await sampling;

const ok = results.filter((r) => r.ok);
const ms = ok.map((r) => r.ms).sort((a, b) => a - b);
const perContainer = containers.map((name) => {
	const mine = samples.filter((s) => s.name === name);
	return {
		name,
		cpuAvgPct: Math.round(
			mine.reduce((a, s) => a + s.cpu, 0) / Math.max(1, mine.length),
		),
		cpuMaxPct: Math.round(Math.max(0, ...mine.map((s) => s.cpu))),
		memMaxMiB: Math.round(Math.max(0, ...mine.map((s) => s.memMiB))),
		samples: mine.length,
	};
});
const report = {
	url: args.url,
	concurrency,
	requests,
	errors: results.length - ok.length,
	wallS: +wallS.toFixed(2),
	imagesPerS: +(ok.length / wallS).toFixed(3),
	p50Ms: Math.round(pct(ms, 50) ?? Number.NaN),
	p95Ms: Math.round(pct(ms, 95) ?? Number.NaN),
	maxMs: Math.round(ms.at(-1) ?? Number.NaN),
	linesPerImage: Math.round(
		ok.reduce((a, r) => a + r.lines, 0) / Math.max(1, ok.length),
	),
	clientCpuPct: Math.round(((cpu.user + cpu.system) / 1e6 / wallS) * 100),
	containers: perContainer,
};

if (args.json) {
	console.log(JSON.stringify(report));
} else {
	console.log(
		`${report.imagesPerS} images/s  p50 ${report.p50Ms} ms  p95 ${report.p95Ms} ms  ` +
			`errors ${report.errors}/${requests}  ${report.linesPerImage} lines/image  client CPU ${report.clientCpuPct}%`,
	);
	for (const c of perContainer) {
		console.log(
			`  ${c.name}: CPU avg ${c.cpuAvgPct}% max ${c.cpuMaxPct}%  mem max ${c.memMaxMiB} MiB`,
		);
	}
}
