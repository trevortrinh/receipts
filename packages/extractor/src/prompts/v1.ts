import type Anthropic from "@anthropic-ai/sdk";
import { CATEGORIES, type ExtractInput } from "@receipts/schemas";
import type { PromptSpec } from "./types";

const SYSTEM = `You extract structured data from a photo of a purchase receipt for a contractor's tax write-off records.

Rules:
- Copy values as printed. Do not compute, round or correct anything.
- Amounts are decimal strings without currency symbol or thousands separators, such as "17.11".
- purchased_on is the transaction date as ISO YYYY-MM-DD. Read slash dates as month/day/year.
- currency is an ISO 4217 code, inferred from the symbol or locale when not printed.
- payment_last4 is only the last four digits of the card, null for cash or when not shown.
- tip is null when the receipt prints no tip line. Never infer a tip from the total.
- subtotal, tax and total come from their own labelled lines. Do not mistake SUBTOTAL for TOTAL.
- line_items lists each purchased item once, with the quantity when printed and the line amount as printed. Do not list tax, tip or totals as items.
- category is the best fit from: ${CATEGORIES.join(", ")}.
- Use null for any field you cannot read. Never guess.

When OCR text lines accompany the image they are a reading aid. The image is the source of truth where they disagree.`;

export function buildUserContent(
	input: ExtractInput,
): Anthropic.ContentBlockParam[] {
	const blocks: Anthropic.ContentBlockParam[] = [
		{
			type: "image",
			source: {
				type: "base64",
				media_type: input.mimeType,
				data: Buffer.from(input.image).toString("base64"),
			},
		},
	];
	if (input.ocr) {
		const lines = input.ocr.pages.flatMap((page, i) =>
			page.lines.map((line) => `[p${i + 1}] ${line.text}`),
		);
		blocks.push({
			type: "text",
			text: `OCR text lines in reading order:\n${lines.join("\n")}`,
		});
	}
	blocks.push({ type: "text", text: "Extract the receipt." });
	return blocks;
}

export const promptV1: PromptSpec = { system: SYSTEM, buildUserContent };
