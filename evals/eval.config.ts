import type { ExtractConfig } from "@receipts/schemas";

export const configs: ExtractConfig[] = [
	{ model: "claude-haiku-5-5", effort: "low", promptVersion: "v1" },
];

export const JUDGE_MODEL = "claude-haiku-5-5";
export const JUDGE_EFFORT = "low";
