import { describe, expect, test } from "bun:test";
import { OcrResult, Receipt } from "@receipts/schemas";
import { groundReceipt } from "../src/ground";
import { groundItems } from "../src/ground-items";

const fixtures = new URL("./fixtures/synthetic/", import.meta.url);
const cases = new URL("../../../evals/cases/", import.meta.url);
const names = [
	...new Bun.Glob("*.ocr.json").scanSync(fixtures.pathname),
].map((file) => file.replace(".ocr.json", ""));

// The snapshot was taken before whole-number amounts, Unicode merchant tokens
// and looser date separators. Its one change since is harbor_inn's date,
// printed "Jul 22，2026" with a full-width comma.
describe("the expected values of the synthetic eval cases", () => {
	test.each(names.sort())("%s grounds as before", async (name) => {
		const ocr = OcrResult.parse(
			await Bun.file(new URL(`${name}.ocr.json`, fixtures)).json(),
		);
		const receipt = Receipt.parse(
			await Bun.file(new URL(`${name}/expected.json`, cases)).json(),
		);
		const grounding = groundReceipt(receipt, ocr);
		expect({
			fields: Object.fromEntries(
				Object.entries(grounding).map(([field, g]) => [
					field,
					g?.matched_text ?? null,
				]),
			),
			items: groundItems(receipt.line_items, ocr).map(
				(g) => g?.matched_text ?? null,
			),
		}).toMatchSnapshot();
	});
});
