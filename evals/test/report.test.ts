import { expect, test } from "bun:test";
import { SCORED_FIELDS } from "../compare";
import { type CaseResult, summarize } from "../report";

function result(over: Partial<CaseResult>, wrong: string[] = []): CaseResult {
	const fields = Object.fromEntries(
		SCORED_FIELDS.map((f) => [f, { match: !wrong.includes(f) }]),
	) as NonNullable<CaseResult["fields"]>;
	return {
		name: "c",
		error: null,
		passed: wrong.length === 0,
		fields,
		latencyMs: 1000,
		extractCostUsd: 0.001,
		judgeCostUsd: 0.0005,
		output: null,
		failedChecks: [],
		groundedFields: 0,
		...over,
	};
}

test("summarizes accuracy, pass count, cost and latency", () => {
	const s = summarize([
		result({}),
		result({ latencyMs: 3000 }, ["total"]),
		result({
			error: "boom",
			fields: null,
			passed: false,
			extractCostUsd: null,
			judgeCostUsd: null,
		}),
	]);
	expect(s.casesPassed).toBe(1);
	expect(s.totalCases).toBe(3);
	expect(s.fieldAccuracy.total).toBeCloseTo(1 / 3);
	expect(s.fieldAccuracy.merchant).toBeCloseTo(2 / 3);
	expect(s.totalCostUsd).toBeCloseTo(0.003);
	expect(s.meanLatencyMs).toBeCloseTo((1000 + 3000 + 1000) / 3);
});
