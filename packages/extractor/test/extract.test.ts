import { describe, expect, test } from "bun:test";
import Anthropic from "@anthropic-ai/sdk";
import { OcrResult, type Receipt } from "@receipts/schemas";
import { ExtractionError, extractReceipt, renderRequest } from "../src";
import fixture from "./fixtures/cafe.ocr.json";

const receipt: Receipt = {
	merchant: "Blue Door Cafe",
	purchased_on: "2026-03-14",
	currency: "USD",
	subtotal: "13.00",
	tax: "1.11",
	tip: null,
	total: "14.11",
	payment_last4: "4242",
	category: "meals",
	line_items: [],
};

const config = {
	model: "claude-haiku-5-5",
	effort: "low",
	promptVersion: "v1",
} as const;

function stubClient(response: object) {
	const calls: Record<string, unknown>[] = [];
	const client = {
		messages: {
			create: async (params: Record<string, unknown>) => {
				calls.push(params);
				return response;
			},
		},
	} as unknown as Anthropic;
	return { client, calls };
}

const input = {
	image: new Uint8Array([1, 2, 3]),
	mimeType: "image/png",
	ocr: OcrResult.parse(fixture),
} as const;

describe("extractReceipt", () => {
	test("returns the parsed receipt with grounding, checks and usage", async () => {
		const { client, calls } = stubClient({
			stop_reason: "end_turn",
			content: [{ type: "text", text: JSON.stringify(receipt) }],
			usage: { input_tokens: 1500, output_tokens: 120 },
		});
		const result = await extractReceipt(input, config, client);
		expect(result.output).toEqual(receipt);
		expect(result.grounding.total?.matched_text).toBe("$14.11");
		expect(result.failedChecks).toEqual([]);
		expect(result.usage).toEqual({ inputTokens: 1500, outputTokens: 120 });

		const params = calls[0] as {
			model: string;
			output_config: { effort: string };
			messages: { content: { type: string }[] }[];
		};
		expect(params.model).toBe("claude-haiku-5-5");
		expect(params.output_config.effort).toBe("low");
		expect(params.messages[0]?.content.map((b) => b.type)).toEqual([
			"image",
			"text",
			"text",
		]);
	});

	test("sends no OCR block and grounds nothing when ocr is null", async () => {
		const { client, calls } = stubClient({
			stop_reason: "end_turn",
			content: [{ type: "text", text: JSON.stringify(receipt) }],
			usage: { input_tokens: 1, output_tokens: 1 },
		});
		const result = await extractReceipt(
			{ ...input, ocr: null },
			config,
			client,
		);
		expect(Object.values(result.grounding).every((v) => v === null)).toBe(true);
		const params = calls[0] as { messages: { content: { type: string }[] }[] };
		expect(params.messages[0]?.content.map((b) => b.type)).toEqual([
			"image",
			"text",
		]);
	});

	test.each(["refusal", "max_tokens"] as const)(
		"%s is an error",
		async (stop_reason) => {
			const { client } = stubClient({
				stop_reason,
				content: [{ type: "text", text: "{}" }],
				usage: { input_tokens: 1, output_tokens: 1 },
			});
			const err = await extractReceipt(input, config, client).catch((e) => e);
			expect(err).toBeInstanceOf(ExtractionError);
			expect(err.reason).toBe(stop_reason);
		},
	);

	test("rejects output that does not match the schema", async () => {
		const { client } = stubClient({
			stop_reason: "end_turn",
			content: [{ type: "text", text: JSON.stringify({ merchant: 5 }) }],
			usage: { input_tokens: 1, output_tokens: 1 },
		});
		const err = await extractReceipt(input, config, client).catch((e) => e);
		expect(err.reason).toBe("invalid_output");
	});

	function failingClient(status: number) {
		return {
			messages: {
				create: async () => {
					throw Anthropic.APIError.generate(
						status,
						{ error: { type: "error", message: `status ${status}` } },
						undefined,
						new Headers(),
					);
				},
			},
		} as unknown as Anthropic;
	}

	test.each([
		[400, "rejected"],
		[401, "credentials"],
		[403, "credentials"],
		[404, "rejected"],
		[413, "rejected"],
		[422, "rejected"],
	])(
		"a %i response is a %s error that will not change on retry",
		async (status, reason) => {
			const err = await extractReceipt(
				input,
				config,
				failingClient(status),
			).catch((e) => e);
			expect(err).toBeInstanceOf(ExtractionError);
			expect(err.reason).toBe(reason);
		},
	);

	test("a client with no API key is a credentials error", async () => {
		const client = {
			messages: {
				create: async () => {
					throw new Error(
						"Could not resolve authentication method. Expected one of apiKey, authToken, credentials, config, or profile to be set.",
					);
				},
			},
		} as unknown as Anthropic;
		const err = await extractReceipt(input, config, client).catch((e) => e);
		expect(err).toBeInstanceOf(ExtractionError);
		expect(err.reason).toBe("credentials");
		expect(err.message).toContain("Could not resolve authentication method");
	});

	test.each([408, 409, 429, 500, 529])(
		"a %i response stays a transient API error",
		async (status) => {
			const err = await extractReceipt(
				input,
				config,
				failingClient(status),
			).catch((e) => e);
			expect(err).toBeInstanceOf(Anthropic.APIError);
			expect(err).not.toBeInstanceOf(ExtractionError);
		},
	);

	test("unknown prompt version fails before any API call", async () => {
		const { client, calls } = stubClient({});
		await expect(
			extractReceipt(input, { ...config, promptVersion: "v999" }, client),
		).rejects.toThrow("Unknown prompt version");
		expect(calls).toHaveLength(0);
	});
});

test("renderRequest shows the prompt and OCR text, and the photo only by type and size", () => {
	const { system, user } = renderRequest(
		{ ...input, image: new Uint8Array(2048).fill(7) },
		"v1",
	);
	expect(system).toContain("receipt");
	expect(user).toStartWith("[image/png, 2048 bytes]");
	expect(user).toContain(`[p1] ${input.ocr.pages[0]?.lines[0]?.text}`);
	expect(user).toEndWith("Extract the receipt.");
	expect(user).not.toContain(
		Buffer.from(new Uint8Array(2048).fill(7)).toString("base64").slice(0, 40),
	);
});
