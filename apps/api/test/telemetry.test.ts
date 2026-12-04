import { afterAll, beforeAll, expect, test } from "bun:test";
import {
	InMemorySpanExporter,
	SimpleSpanProcessor,
} from "@opentelemetry/sdk-trace-base";
import { NodeTracerProvider } from "@opentelemetry/sdk-trace-node";
import type { UploadResponse } from "@receipts/schemas";
import { eq } from "drizzle-orm";
import { extractionRuns } from "../src/db/schema";
import { fakeReceipt } from "../src/fake-extractor";
import {
	createTestHarness,
	type Harness,
	pngBlob,
	runExtract,
	upload,
} from "./helpers";

const spans = new InMemorySpanExporter();
const provider = new NodeTracerProvider({
	spanProcessors: [new SimpleSpanProcessor(spans)],
});
provider.register();

let h: Harness;
beforeAll(async () => {
	h = await createTestHarness();
});
afterAll(async () => {
	await h.close();
	await provider.shutdown();
});

test("the extract span carries the request without the photo, the answer, and the cost", async () => {
	const res = await upload(h, pngBlob(crypto.randomUUID()));
	const { document } = (await res.json()) as UploadResponse;
	const [run] = await h.db
		.select({ id: extractionRuns.id })
		.from(extractionRuns)
		.where(eq(extractionRuns.documentId, document.id));
	spans.reset();
	await runExtract(h, (run as { id: string }).id);

	const llm = spans
		.getFinishedSpans()
		.filter((s) => s.name === "extract_receipt");
	expect(llm).toHaveLength(1);
	const attrs = llm[0]?.attributes ?? {};
	expect(attrs).toMatchObject({
		"openinference.span.kind": "LLM",
		"llm.provider": "anthropic",
		"llm.system": "anthropic",
		"llm.token_count.prompt": 1200,
		"llm.token_count.completion": 300,
		"llm.token_count.total": 1500,
		"llm.cost.total": 0.0012,
		"input.mime_type": "text/plain",
		"llm.input_messages.0.message.role": "system",
		"llm.input_messages.1.message.role": "user",
		"output.mime_type": "application/json",
		"llm.output_messages.0.message.role": "assistant",
	});
	expect(attrs["input.value"]).toMatch(/^\[image\/\w+, \d+ bytes\]/);
	expect(attrs["llm.input_messages.1.message.content"]).toBe(
		attrs["input.value"],
	);
	// A base64 run this long could only be image bytes.
	expect(JSON.stringify(attrs)).not.toMatch(/[A-Za-z0-9+/]{200,}/);
	expect(JSON.parse(attrs["output.value"] as string)).toEqual(fakeReceipt);
});
