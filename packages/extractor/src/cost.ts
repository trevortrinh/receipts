import type { ExtractResult } from "@receipts/schemas";

type Price = { inputPerMTok: number; outputPerMTok: number };

export const PRICES: Record<string, Price> = {
	"claude-haiku-5-5": { inputPerMTok: 0.1, outputPerMTok: 0.5 },
	"claude-sonnet-5-5": { inputPerMTok: 2, outputPerMTok: 10 },
	"claude-opus-5-5": { inputPerMTok: 4, outputPerMTok: 20 },
	"claude-fable-5-2": { inputPerMTok: 8, outputPerMTok: 40 },
};

export function estimateCostUsd(
	model: string,
	usage: ExtractResult["usage"],
): number | null {
	const price = PRICES[model];
	if (!price) return null;
	const cost =
		(usage.inputTokens * price.inputPerMTok +
			usage.outputTokens * price.outputPerMTok) /
		1_000_000;
	// Prices are whole cents per million tokens, so a cost is exact to 1e-8.
	return Math.round(cost * 1e8) / 1e8;
}
