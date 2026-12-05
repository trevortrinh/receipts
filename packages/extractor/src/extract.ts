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

// The SDK already retries these statuses; any other 4xx fails the same way every time.
const TRANSIENT_STATUSES = new Set([408, 409, 429]);

/** A failure that recurs on retry with the same image, prompt and credentials. */
export class ExtractionError extends Error {
	constructor(
		readonly reason:
			| "refusal"
			| "max_tokens"
			| "no_output"
			| "invalid_output"
			| "rejected"
			| "credentials",
		message: string,
	) {
		super(message);
		this.name = "ExtractionError";
	}
}

// The SDK raises a plain Error, not one of its typed errors, when it finds no
// API key or other credentials before sending the request.
const NO_CREDENTIALS = "Could not resolve authentication method";

function classify(err: unknown): unknown {
	if (
		err instanceof Anthropic.AuthenticationError ||
		err instanceof Anthropic.PermissionDeniedError
	)
		return new ExtractionError(
			"credentials",
			`API refused the credentials: ${err.message}`,
		);
	if (
		err instanceof Anthropic.APIError &&
		err.status !== undefined &&
		err.status >= 400 &&
		err.status < 500 &&
		!TRANSIENT_STATUSES.has(err.status)
	)
		return new ExtractionError(
			"rejected",
			`API rejected the request: ${err.message}`,
		);
	if (err instanceof Error && err.message.startsWith(NO_CREDENTIALS))
		return new ExtractionError("credentials", err.message);
	return err;
}

/**
 * The text of the request extractReceipt sends, for a trace. The photo is
 * shown as "[image/jpeg, N bytes]" so its bytes never leave the call.
 */
export function renderRequest(input: ExtractInput, promptVersion: string) {
	const prompt = getPrompt(promptVersion);
	const user = prompt
		.buildUserContent(input)
		.map((block) =>
			block.type === "text"
				? block.text
				: block.type === "image"
					? `[${input.mimeType}, ${input.image.byteLength} bytes]`
					: `[${block.type}]`,
		)
		.join("\n\n");
	return { system: prompt.system, user };
}

export async function extractReceipt(
	input: ExtractInput,
	config: ExtractConfig,
	// The caller's extract_receipt span is the LLM span. The SDK's own span
	// under it would count every token and cent twice in Phoenix's totals.
	client: Anthropic = new Anthropic({ openTelemetry: false }),
): Promise<ExtractResult> {
	const prompt = getPrompt(config.promptVersion);

	const response = await client.messages
		.create({
			model: config.model,
			max_tokens: MAX_TOKENS,
			system: prompt.system,
			output_config: {
				effort: config.effort,
				format: zodOutputFormat(Receipt),
			},
			messages: [{ role: "user", content: prompt.buildUserContent(input) }],
		})
		.catch((err: unknown) => {
			throw classify(err);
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
