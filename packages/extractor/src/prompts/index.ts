import type { PromptSpec } from "./types";
import { promptV1 } from "./v1";
import { promptV2 } from "./v2";
import { promptV3 } from "./v3";

export const PROMPTS: Record<string, PromptSpec> = {
	v1: promptV1,
	v2: promptV2,
	v3: promptV3,
};

/** The prompt the app reads receipts with. Evals name their own versions, to compare them. */
export const CURRENT_PROMPT_VERSION = "v3";

export function getPrompt(version: string): PromptSpec {
	const prompt = PROMPTS[version];
	if (!prompt) {
		throw new Error(
			`Unknown prompt version "${version}". Known: ${Object.keys(PROMPTS).join(", ")}`,
		);
	}
	return prompt;
}
