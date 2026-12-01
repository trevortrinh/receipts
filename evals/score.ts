import type Anthropic from "@anthropic-ai/sdk";
import type { Receipt } from "@receipts/schemas";
import {
	compareDeterministic,
	compareKinds,
	type KindScore,
	lineItemShapeMatches,
	SCORED_FIELDS,
	type ScoredField,
} from "./compare";
import { type JudgeUsage, judge } from "./judge";

export type FieldResult = { match: boolean; reason?: string };
export type CaseScore = {
	fields: Record<ScoredField, FieldResult>;
	kindItems: KindScore;
	judgeUsage: JudgeUsage;
};

export async function scoreCase(
	expected: Receipt,
	actual: Receipt,
	client: Anthropic,
): Promise<CaseScore> {
	const det = compareDeterministic(expected, actual);
	const [merchant, category, descriptions] = await Promise.all([
		judge(client, "merchant", expected.merchant, actual.merchant),
		judge(client, "category", expected.category, actual.category),
		judge(
			client,
			"line_item_descriptions",
			expected.line_items.map((i) => i.description),
			actual.line_items.map((i) => i.description),
		),
	]);
	const shapeOk = lineItemShapeMatches(expected, actual);
	const kindItems = compareKinds(expected, actual);
	const kindsOk =
		kindItems.matched === kindItems.total &&
		expected.line_items.length === actual.line_items.length;

	const fields = {
		...Object.fromEntries(
			Object.entries(det).map(([k, match]) => [k, { match }]),
		),
		merchant: {
			match: merchant.verdict.match,
			reason: merchant.verdict.reason,
		},
		category: {
			match: category.verdict.match,
			reason: category.verdict.reason,
		},
		line_items: {
			match: shapeOk && descriptions.verdict.match,
			reason: shapeOk
				? descriptions.verdict.reason
				: "line item count, quantity or amount differs",
		},
		kind: {
			match: kindsOk,
			reason: `${kindItems.matched}/${kindItems.total} item kinds match`,
		},
	} as Record<ScoredField, FieldResult>;

	const judgeUsage = [merchant, category, descriptions].reduce<JudgeUsage>(
		(sum, j) => ({
			inputTokens: sum.inputTokens + j.usage.inputTokens,
			outputTokens: sum.outputTokens + j.usage.outputTokens,
		}),
		{ inputTokens: 0, outputTokens: 0 },
	);
	return { fields, kindItems, judgeUsage };
}

export function casePassed(fields: Record<ScoredField, FieldResult>): boolean {
	return SCORED_FIELDS.every((f) => fields[f].match);
}
