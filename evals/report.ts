import type { CheckName, ExtractConfig, Receipt } from "@receipts/schemas";
import { type KindScore, SCORED_FIELDS, type ScoredField } from "./compare";
import type { FieldResult } from "./score";

export type CaseResult = {
	name: string;
	error: string | null;
	passed: boolean;
	fields: Record<ScoredField, FieldResult> | null;
	kindItems: KindScore | null;
	latencyMs: number;
	extractCostUsd: number | null;
	judgeCostUsd: number | null;
	output: Receipt | null;
	failedChecks: CheckName[];
	groundedFields: number;
};

export type ConfigResult = { config: ExtractConfig; cases: CaseResult[] };

export type Summary = {
	fieldAccuracy: Record<ScoredField, number>;
	kindItemAccuracy: number;
	casesPassed: number;
	totalCases: number;
	totalCostUsd: number;
	meanLatencyMs: number;
};

export function summarize(cases: CaseResult[]): Summary {
	const total = cases.length;
	const fieldAccuracy = Object.fromEntries(
		SCORED_FIELDS.map((f) => [
			f,
			total === 0 ? 0 : cases.filter((c) => c.fields?.[f].match).length / total,
		]),
	) as Record<ScoredField, number>;
	const kindTotals = cases.reduce(
		(sum, c) => ({
			matched: sum.matched + (c.kindItems?.matched ?? 0),
			total: sum.total + (c.kindItems?.total ?? 0),
		}),
		{ matched: 0, total: 0 },
	);
	return {
		fieldAccuracy,
		kindItemAccuracy:
			kindTotals.total === 0 ? 0 : kindTotals.matched / kindTotals.total,
		casesPassed: cases.filter((c) => c.passed).length,
		totalCases: total,
		totalCostUsd: cases.reduce(
			(sum, c) => sum + (c.extractCostUsd ?? 0) + (c.judgeCostUsd ?? 0),
			0,
		),
		meanLatencyMs:
			total === 0 ? 0 : cases.reduce((s, c) => s + c.latencyMs, 0) / total,
	};
}

export function formatTable(result: ConfigResult): string {
	const s = summarize(result.cases);
	const { model, effort, promptVersion } = result.config;
	const rows = SCORED_FIELDS.map(
		(f) =>
			`  ${f.padEnd(14)}${(s.fieldAccuracy[f] * 100).toFixed(0).padStart(4)}%`,
	);
	return [
		`${model} effort=${effort} prompt=${promptVersion}`,
		"  field          acc",
		...rows,
		`  kind (items)  ${(s.kindItemAccuracy * 100).toFixed(0).padStart(4)}%`,
		`  cases passed  ${s.casesPassed}/${s.totalCases}`,
		`  total cost    $${s.totalCostUsd.toFixed(5)} (extraction + judge)`,
		`  mean latency  ${(s.meanLatencyMs / 1000).toFixed(2)}s`,
	].join("\n");
}
