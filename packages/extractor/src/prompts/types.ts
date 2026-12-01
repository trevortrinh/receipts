import type Anthropic from "@anthropic-ai/sdk";
import type { ExtractInput } from "@receipts/schemas";

export type PromptSpec = {
	system: string;
	buildUserContent: (input: ExtractInput) => Anthropic.ContentBlockParam[];
};
