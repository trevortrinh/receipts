import type { PromptSpec } from "./types";
import { promptV1 } from "./v1";

export const PROMPTS: Record<string, PromptSpec> = {
	v1: promptV1,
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
