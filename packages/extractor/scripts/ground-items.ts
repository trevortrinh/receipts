import { OcrResult, Receipt } from "@receipts/schemas";
import { groundItems } from "../src/ground-items";

const url =
	process.env.DATABASE_URL ??
	"postgres://receipts:receipts@localhost:5432/receipts";
const json = (v: unknown) => (typeof v === "string" ? JSON.parse(v) : v);
const verbose = process.argv.includes("--verbose");
const sql = new Bun.SQL(url);

const rows = await sql`
	select distinct on (d.id) d.id, d.ocr, r.output
	from documents d
	join extraction_runs r on r."documentId" = d.id
	where r.output is not null and d.ocr is not null
	order by d.id, r."createdAt" desc`;

let itemTotal = 0;
let groundedTotal = 0;
for (const [i, row] of rows.entries()) {
	const ocr = OcrResult.parse(json(row.ocr));
	const receipt = Receipt.parse(json(row.output));
	const grounding = groundItems(receipt.line_items, ocr);
	const grounded = grounding.filter((g) => g !== null).length;
	itemTotal += receipt.line_items.length;
	groundedTotal += grounded;
	console.log(
		`#${i + 1} ${receipt.merchant ?? "(null merchant)"}: ${grounded}/${receipt.line_items.length}`,
	);
	for (const [n, item] of receipt.line_items.entries()) {
		const hit = grounding[n];
		if (verbose || !hit)
			console.log(
				`    ${hit ? "ok  " : "MISS"} ${JSON.stringify(item.description)} ${item.amount ?? ""} -> ${hit ? JSON.stringify(hit.matched_text) : "null"}`,
			);
	}
}
console.log(
	`TOTAL ${groundedTotal}/${itemTotal} (${itemTotal === 0 ? 0 : ((100 * groundedTotal) / itemTotal).toFixed(0)}%)`,
);
await sql.close();
