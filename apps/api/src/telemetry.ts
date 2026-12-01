import {
	type Attributes,
	type Span,
	SpanStatusCode,
	trace,
} from "@opentelemetry/api";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { BatchSpanProcessor } from "@opentelemetry/sdk-trace-base";
import { NodeTracerProvider } from "@opentelemetry/sdk-trace-node";

export const OI_SPAN_KIND = "openinference.span.kind";

export function initTelemetry(otlpEndpoint: string) {
	const provider = new NodeTracerProvider({
		resource: resourceFromAttributes({
			"service.name": "receipts-api",
			"openinference.project.name": "receipts",
		}),
		spanProcessors: [
			new BatchSpanProcessor(
				new OTLPTraceExporter({
					url: `${otlpEndpoint.replace(/\/$/, "")}/v1/traces`,
				}),
			),
		],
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
