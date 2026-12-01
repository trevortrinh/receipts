import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import {
	type ExtractConfig,
	type ExtractInput,
	type ExtractResult,
	Receipt,
} from "@receipts/schemas";
import { runChecks } from "./checks";
import { groundReceipt } from "./ground";
import { groundItems } from "./ground-items";
import { getPrompt } from "./prompts";

// A long grocery receipt with a kind per line item outgrows 4096 tokens.
const MAX_TOKENS = 16000;

export class ExtractionError extends Error {
	constructor(
		readonly reason: "refusal" | "max_tokens" | "no_output" | "invalid_output",
		message: string,
	) {
		super(message);
		this.name = "ExtractionError";
	}
}

export async function extractReceipt(
	input: ExtractInput,
	config: ExtractConfig,
	client: Anthropic = new Anthropic(),
): Promise<ExtractResult> {
	const prompt = getPrompt(config.promptVersion);

	const response = await client.messages.create({
		model: config.model,
		max_tokens: MAX_TOKENS,
		system: prompt.system,
		output_config: { effort: config.effort, format: zodOutputFormat(Receipt) },
		messages: [{ role: "user", content: prompt.buildUserContent(input) }],
	});

	if (response.stop_reason === "refusal") {
		throw new ExtractionError(
			"refusal",
			"Model refused to extract the receipt",
		);
	}
	if (response.stop_reason === "max_tokens") {
		throw new ExtractionError("max_tokens", "Output was cut off at max_tokens");
	}
	const text = response.content.find((block) => block.type === "text");
	if (text?.type !== "text") {
		throw new ExtractionError("no_output", "Response had no text block");
	}

	let output: Receipt;
	try {
		output = Receipt.parse(JSON.parse(text.text));
	} catch (cause) {
		throw new ExtractionError(
			"invalid_output",
			`Response did not match the Receipt schema: ${String(cause)}`,
		);
	}

	return {
		output,
		grounding: groundReceipt(output, input.ocr),
		itemGrounding: groundItems(output.line_items, input.ocr),
		failedChecks: runChecks(output, input.ocr),
		usage: {
			inputTokens: response.usage.input_tokens,
			outputTokens: response.usage.output_tokens,
		},
	};
}
