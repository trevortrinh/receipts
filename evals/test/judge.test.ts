import { describe, expect, test } from "bun:test";
import type Anthropic from "@anthropic-ai/sdk";
import type { Receipt } from "@receipts/schemas";
import { judge } from "../judge";
import { casePassed, scoreCase } from "../score";

function stub(verdict: { match: boolean; reason: string }) {
	let calls = 0;
	const client = {
		messages: {
			create: async () => {
				calls++;
				return {
					stop_reason: "end_turn",
					content: [{ type: "text", text: JSON.stringify(verdict) }],
					usage: { input_tokens: 100, output_tokens: 20 },
				};
			},
		},
	} as unknown as Anthropic;
	return { client, calls: () => calls };
}

describe("judge", () => {
	test("skips the LLM when names are equal after normalization", async () => {
		const { client, calls } = stub({ match: false, reason: "unused" });
		const j = await judge(
			client,
			"merchant",
			"Blue Door Cafe",
			"BLUE DOOR CAFE",
		);
		expect(j.verdict.match).toBe(true);
		expect(j.usage.inputTokens).toBe(0);
		expect(calls()).toBe(0);
	});

	test("asks the LLM when strings differ and returns its verdict and usage", async () => {
		const { client, calls } = stub({ match: true, reason: "same business" });
		const j = await judge(
			client,
			"merchant",
			"Hartley Hardware & Supply",
			"Hartley Hardware",
		);
		expect(j.verdict).toEqual({ match: true, reason: "same business" });
		expect(j.usage).toEqual({ inputTokens: 100, outputTokens: 20 });
		expect(calls()).toBe(1);
	});

	test("null only matches null without calling the LLM", async () => {
		const { client, calls } = stub({ match: true, reason: "unused" });
		expect((await judge(client, "merchant", null, null)).verdict.match).toBe(
			true,
		);
		expect((await judge(client, "merchant", "A", null)).verdict.match).toBe(
			false,
		);
		expect(calls()).toBe(0);
	});

	test("lists of different length never match", async () => {
		const { client, calls } = stub({ match: true, reason: "unused" });
		const j = await judge(client, "line_item_descriptions", ["a"], ["a", "b"]);
		expect(j.verdict.match).toBe(false);
		expect(calls()).toBe(0);
	});
});

describe("scoreCase", () => {
	const receipt: Receipt = {
		merchant: "Cafe",
		purchased_on: "2026-03-14",
		currency: "USD",
		subtotal: "4.00",
		tax: null,
		tip: null,
		total: "4.00",
		payment_last4: null,
		category: "meals",
		line_items: [
			{ description: "Bagel", quantity: null, amount: "4.00", kind: null },
		],
	};

	test("a perfect extraction passes without judge cost", async () => {
		const { client } = stub({ match: false, reason: "unused" });
		const score = await scoreCase(receipt, receipt, client);
		expect(casePassed(score.fields)).toBe(true);
		expect(score.judgeUsage).toEqual({ inputTokens: 0, outputTokens: 0 });
	});

	test("a wrong amount fails the case and only that field", async () => {
		const { client } = stub({ match: false, reason: "unused" });
		const score = await scoreCase(
			receipt,
			{ ...receipt, total: "5.00" },
			client,
		);
		expect(casePassed(score.fields)).toBe(false);
		expect(score.fields.total.match).toBe(false);
		expect(score.fields.subtotal.match).toBe(true);
	});

	test("a wrong kind fails kind and nothing else", async () => {
		const { client } = stub({ match: true, reason: "ok" });
		const score = await scoreCase(
			receipt,
			{
				...receipt,
				line_items: [
					{
						description: "Bagel",
						quantity: null,
						amount: "4.00",
						kind: "snack",
					},
				],
			},
			client,
		);
		expect(score.fields.kind.match).toBe(false);
		expect(score.fields.line_items.match).toBe(true);
		expect(score.kindItems).toEqual({ matched: 0, total: 1 });
	});

	test("wrong line item amounts fail line_items even if descriptions match", async () => {
		const { client } = stub({ match: true, reason: "ok" });
		const score = await scoreCase(
			receipt,
			{
				...receipt,
				line_items: [
					{ description: "Bagel", quantity: null, amount: "3.00", kind: null },
				],
			},
			client,
		);
		expect(score.fields.line_items.match).toBe(false);
	});
});
