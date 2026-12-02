import { describe, expect, test } from "bun:test";
import { estimateCostUsd } from "../src";

describe("estimateCostUsd", () => {
	const usage = { inputTokens: 1_000_000, outputTokens: 1_000_000 };

	test("prices input and output per million tokens", () => {
		expect(estimateCostUsd("claude-haiku-5-5", usage)).toBeCloseTo(0.6);
		expect(estimateCostUsd("claude-sonnet-5-5", usage)).toBeCloseTo(12);
		expect(estimateCostUsd("claude-opus-5-5", usage)).toBeCloseTo(24);
		expect(estimateCostUsd("claude-fable-5-2", usage)).toBeCloseTo(48);
	});

	test("scales to small usage", () => {
		expect(
			estimateCostUsd("claude-haiku-5-5", {
				inputTokens: 2000,
				outputTokens: 400,
			}),
		).toBeCloseTo(0.0004);
	});

	test("has no floating-point noise", () => {
		expect(
			estimateCostUsd("claude-haiku-5-5", {
				inputTokens: 3967,
				outputTokens: 200,
			}),
		).toBe(0.0004967);
	});

	test("unknown model returns null", () => {
		expect(estimateCostUsd("gpt-whatever", usage)).toBeNull();
	});
});
