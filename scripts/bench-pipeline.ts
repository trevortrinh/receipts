// End-to-end throughput: upload every photo at once, then wait until every run is terminal.
//
//   bun scripts/bench-pipeline.ts --api http://localhost:3000 --images .bench/images
//
// Run the API with FAKE_EXTRACTOR=1 so Claude latency does not hide OCR and queue limits.
// Uploads deduplicate by hash, so start from an empty database or use new photos.
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";

const { values: args } = parseArgs({
	options: {
		api: { type: "string", default: "http://localhost:3000" },
		images: { type: "string", default: ".bench/images" },
		uploads: { type: "string", default: "8" },
		json: { type: "boolean", default: false },
	},
});

type Upload = { document: { id: string }; created: boolean };
type Summary = { id: string; status: string };
type Detail = { ocr: { pages: { lines: unknown[] }[] } | null };

const TERMINAL = new Set(["succeeded", "needs_review", "failed"]);
const files = (await readdir(args.images))
	.filter((f) => f.endsWith(".jpg"))
	.sort();
if (files.length === 0) throw new Error(`no .jpg files in ${args.images}`);

const started = performance.now();
const uploadedAt = new Map<string, number>();
let next = 0;
await Promise.all(
	Array.from({ length: Number(args.uploads) }, async () => {
		while (next < files.length) {
			const name = files[next++];
			const form = new FormData();
			form.append(
				"file",
				Bun.file(join(args.images, name), { type: "image/jpeg" }),
				name,
			);
			const res = await fetch(`${args.api}/api/documents`, {
				method: "POST",
				body: form,
			});
			const body = (await res.json()) as Upload;
			if (res.status !== 201)
				throw new Error(
					`upload ${name}: ${res.status}, created=${body.created}`,
				);
			uploadedAt.set(body.document.id, performance.now());
		}
	}),
);
const uploadS = (performance.now() - started) / 1000;

const doneAt = new Map<string, number>();
const statuses = new Map<string, string>();
while (doneAt.size < uploadedAt.size) {
	const docs = (await (
		await fetch(`${args.api}/api/documents`)
	).json()) as Summary[];
	for (const d of docs) {
		if (!uploadedAt.has(d.id) || doneAt.has(d.id) || !TERMINAL.has(d.status))
			continue;
		doneAt.set(d.id, performance.now());
		statuses.set(d.id, d.status);
	}
	await Bun.sleep(100);
}
const totalS = (performance.now() - started) / 1000;

const details = await Promise.all(
	[...uploadedAt.keys()].map(
		async (id) =>
			(await (await fetch(`${args.api}/api/documents/${id}`)).json()) as Detail,
	),
);
const withOcr = details.filter(
	(d) => (d.ocr?.pages[0]?.lines.length ?? 0) > 0,
).length;
const latencies = [...doneAt]
	.map(([id, t]) => t - (uploadedAt.get(id) ?? t))
	.sort((a, b) => a - b);
const counts: Record<string, number> = {};
for (const s of statuses.values()) counts[s] = (counts[s] ?? 0) + 1;

const report = {
	documents: uploadedAt.size,
	uploadS: +uploadS.toFixed(2),
	totalS: +totalS.toFixed(2),
	imagesPerS: +(uploadedAt.size / totalS).toFixed(3),
	p50Ms: Math.round(latencies[Math.floor(latencies.length / 2)]),
	maxMs: Math.round(latencies.at(-1) ?? 0),
	withOcr,
	statuses: counts,
};
console.log(
	args.json
		? JSON.stringify(report)
		: `${report.documents} documents in ${report.totalS} s (${report.imagesPerS} images/s, uploads took ${report.uploadS} s)  ` +
				`upload-to-done p50 ${report.p50Ms} ms max ${report.maxMs} ms  OCR on ${withOcr}/${report.documents}  ${JSON.stringify(counts)}`,
);
