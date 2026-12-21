import {
	type Attributes,
	DiagConsoleLogger,
	DiagLogLevel,
	diag,
	type Span,
	SpanStatusCode,
	trace,
} from "@opentelemetry/api";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-proto";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { BatchSpanProcessor } from "@opentelemetry/sdk-trace-base";
import { NodeTracerProvider } from "@opentelemetry/sdk-trace-node";
import { isHttpUrl } from "./config";

export const OI_SPAN_KIND = "openinference.span.kind";

/**
 * An empty endpoint keeps trace ids on runs but exports nothing. A Phoenix with
 * auth on answers 401 to an export without `apiKey`.
 */
export function initTelemetry(otlpEndpoint: string, apiKey = "") {
	// Export failures only surface through diag; without a logger a rejected
	// export (Phoenix answers 415 to OTLP JSON) drops every span silently.
	diag.setLogger(new DiagConsoleLogger(), DiagLogLevel.WARN);
	const endpoint = isHttpUrl(otlpEndpoint) ? otlpEndpoint : "";
	if (otlpEndpoint && !endpoint) {
		console.warn(
			`ignoring invalid OTEL_EXPORTER_OTLP_ENDPOINT: ${otlpEndpoint}`,
		);
	}
	const provider = new NodeTracerProvider({
		resource: resourceFromAttributes({
			"service.name": "receipts-api",
			"openinference.project.name": "receipts",
		}),
		spanProcessors: endpoint
			? [
					new BatchSpanProcessor(
						new OTLPTraceExporter({
							url: `${endpoint.replace(/\/$/, "")}/v1/traces`,
							headers: apiKey ? { authorization: `Bearer ${apiKey}` } : {},
						}),
					),
				]
			: [],
	});
	provider.register();
	return { shutdown: () => provider.shutdown() };
}

export function currentTraceId(): string | null {
	const ctx = trace.getActiveSpan()?.spanContext();
	return ctx && trace.isSpanContextValid(ctx) ? ctx.traceId : null;
}

export async function withSpan<T>(
	name: string,
	attributes: Attributes,
	fn: (span: Span) => Promise<T>,
): Promise<T> {
	return trace
		.getTracer("receipts-api")
		.startActiveSpan(name, { attributes }, async (span) => {
			try {
				return await fn(span);
			} catch (err) {
				span.recordException(err as Error);
				span.setStatus({
					code: SpanStatusCode.ERROR,
					message: err instanceof Error ? err.message : String(err),
				});
				throw err;
			} finally {
				span.end();
			}
		});
}

/** Larger values make a span too heavy to export and to open. */
const MAX_VALUE_BYTES = 200_000;

function capValue(text: string) {
	const bytes = Buffer.byteLength(text);
	if (bytes <= MAX_VALUE_BYTES) return text;
	return `${Buffer.from(text).subarray(0, MAX_VALUE_BYTES).toString()}… [truncated, ${bytes} bytes]`;
}

/** What an LLM span sent, as OpenInference reads it. */
export function llmInput(request: {
	system: string;
	user: string;
}): Attributes {
	const user = capValue(request.user);
	return {
		"input.value": user,
		"input.mime_type": "text/plain",
		"llm.input_messages.0.message.role": "system",
		"llm.input_messages.0.message.content": capValue(request.system),
		"llm.input_messages.1.message.role": "user",
		"llm.input_messages.1.message.content": user,
	};
}

/** What an LLM span got back, as JSON. */
export function llmOutput(output: unknown): Attributes {
	const json = capValue(JSON.stringify(output));
	return {
		"output.value": json,
		"output.mime_type": "application/json",
		"llm.output_messages.0.message.role": "assistant",
		"llm.output_messages.0.message.content": json,
	};
}
