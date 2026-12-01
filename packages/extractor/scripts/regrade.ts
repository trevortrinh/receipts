// Reruns grounding over every stored document. Read-only against Postgres.
// Usage: bun packages/extractor/scripts/regrade.ts [--verbose]
import { GROUNDED_FIELDS, OcrResult, Receipt } from "@receipts/schemas";
import { groundReceipt } from "../src/ground";

const url =
	process.env.DATABASE_URL ??
	"postgres://receipts:receipts@localhost:5432/receipts";
const json = (v: unknown) => (typeof v === "string" ? JSON.parse(v) : v);
const verbose = process.argv.includes("--verbose");
const sql = new Bun.SQL(url);

const rows = await sql`
	select distinct on (d.id) d.id, d.filename, d.ocr, r.output
	from documents d
	join extraction_runs r on r."documentId" = d.id
	where r.output is not null and d.ocr is not null
	order by d.id, r."createdAt" desc`;

let extractedTotal = 0;
let groundedTotal = 0;
for (const [i, row] of rows.entries()) {
	const ocr = OcrResult.parse(json(row.ocr));
	const receipt = Receipt.parse(json(row.output));
	const grounding = groundReceipt(receipt, ocr);
	let extracted = 0;
	let grounded = 0;
	const lines: string[] = [];
	for (const field of GROUNDED_FIELDS) {
		const value = receipt[field];
		if (value === null) continue;
		extracted++;
		const hit = grounding[field];
		if (hit) grounded++;
		if (verbose || !hit)
			lines.push(
				`    ${hit ? "ok  " : "MISS"} ${field}=${JSON.stringify(value)} -> ${hit ? JSON.stringify(hit.matched_text) : "null"}`,
			);
	}
	extractedTotal += extracted;
	groundedTotal += grounded;
	console.log(
		`#${i + 1} ${receipt.merchant ?? "(null merchant)"}: ${grounded}/${extracted}`,
	);
	for (const l of lines) console.log(l);
}
console.log(
	`TOTAL ${groundedTotal}/${extractedTotal} (${((100 * groundedTotal) / extractedTotal).toFixed(0)}%)`,
);
await sql.close();
