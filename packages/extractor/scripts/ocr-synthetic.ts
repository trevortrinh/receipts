// Refreshes test/fixtures/synthetic from the generated eval photos through the
// local OCR service (`just infra`): `bun scripts/ocr-synthetic.ts`, then `just fmt`.
import { mkdir } from "node:fs/promises";
import { runOcr } from "../src/ocr";

const cases = new URL("../../../evals/cases/", import.meta.url);
const out = new URL("../test/fixtures/synthetic/", import.meta.url);
const ocrUrl = process.env.OCR_URL ?? "http://localhost:8866";

await mkdir(out, { recursive: true });
for await (const path of new Bun.Glob("*/image.png").scan(cases.pathname)) {
	const name = path.split("/")[0];
	const image = await Bun.file(new URL(path, cases)).bytes();
	const ocr = await runOcr(image, "image/png", ocrUrl);
	await Bun.write(
		new URL(`${name}.ocr.json`, out),
		`${JSON.stringify(ocr, null, "\t")}\n`,
	);
	console.log(name);
}
