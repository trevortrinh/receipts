import type Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { JUDGE_EFFORT, JUDGE_MODEL } from "./eval.config";

export const Verdict = z.object({ match: z.boolean(), reason: z.string() });
export type Verdict = z.infer<typeof Verdict>;

export type JudgeUsage = { inputTokens: number; outputTokens: number };
export type Judged = { verdict: Verdict; usage: JudgeUsage };

const NO_USAGE: JudgeUsage = { inputTokens: 0, outputTokens: 0 };

export type JudgeKind = "merchant" | "category" | "line_item_descriptions";

const CRITERIA: Record<JudgeKind, string> = {
	merchant:
		"Two merchant names match when they name the same business. Ignore case, punctuation, a leading 'The', legal suffixes such as Inc or LLC, and accents.",
	category:
		"Two expense categories match when they are the same category or clearly the same kind of expense. A broader or unrelated category does not match.",
	line_item_descriptions:
		"Two lists of purchased items match when each position names the same item. Ignore case, abbreviations, punctuation and a quantity prefix such as '2 x'.",
};

function normalize(value: string): string {
	return value
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, " ")
		.trim();
}

export async function judge(
	client: Anthropic,
	kind: JudgeKind,
	expected: string | string[] | null,
	actual: string | string[] | null,
): Promise<Judged> {
	if (expected === null || actual === null) {
		const match = expected === actual;
		return {
			verdict: { match, reason: match ? "both null" : "one side is null" },
			usage: NO_USAGE,
		};
	}
	const exp = Array.isArray(expected) ? expected : [expected];
	const act = Array.isArray(actual) ? actual : [actual];
	if (exp.length !== act.length) {
		return {
			verdict: {
				match: false,
				reason: `expected ${exp.length} entries, got ${act.length}`,
			},
			usage: NO_USAGE,
		};
	}
	if (exp.every((e, i) => normalize(e) === normalize(act[i] ?? ""))) {
		return {
			verdict: { match: true, reason: "equal after normalization" },
			usage: NO_USAGE,
		};
	}

	const response = await client.messages.create({
		model: JUDGE_MODEL,
		max_tokens: 512,
		system: `You grade one field of a receipt extraction. ${CRITERIA[kind]} Answer with match and a one-sentence reason.`,
		output_config: {
			effort: JUDGE_EFFORT,
			format: zodOutputFormat(Verdict),
		},
		messages: [
			{
				role: "user",
				content: `Expected: ${JSON.stringify(expected)}\nActual: ${JSON.stringify(actual)}`,
			},
		],
	});
	const text = response.content.find((b) => b.type === "text");
	if (response.stop_reason === "refusal" || text?.type !== "text") {
		throw new Error(`Judge returned no verdict (${response.stop_reason})`);
	}
	return {
		verdict: Verdict.parse(JSON.parse(text.text)),
		usage: {
			inputTokens: response.usage.input_tokens,
			outputTokens: response.usage.output_tokens,
		},
	};
}
