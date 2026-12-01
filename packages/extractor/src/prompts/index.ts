import type { PromptSpec } from "./types";
import { promptV1 } from "./v1";
import { promptV2 } from "./v2";

export const PROMPTS: Record<string, PromptSpec> = {
	v1: promptV1,
	v2: promptV2,
};

export function getPrompt(version: string): PromptSpec {
	const prompt = PROMPTS[version];
	if (!prompt) {
		throw new Error(
			`Unknown prompt version "${version}". Known: ${Object.keys(PROMPTS).join(", ")}`,
		);
	}
	return prompt;
}
