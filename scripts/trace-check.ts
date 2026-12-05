// Sends one span through the API's exporter and confirms Phoenix stored it.
// Exits non-zero when tracing is broken, so a silent exporter failure shows up.
import {
	initTelemetry,
	OI_SPAN_KIND,
	withSpan,
} from "../apps/api/src/telemetry";

const endpoint = (
	process.env.OTEL_EXPORTER_OTLP_ENDPOINT ?? "http://localhost:6006"
).replace(/\/$/, "");
const apiKey = process.env.PHOENIX_API_KEY ?? "";
const name = `trace-check-${crypto.randomUUID()}`;

const telemetry = initTelemetry(endpoint, apiKey);
await withSpan(name, { [OI_SPAN_KIND]: "CHAIN" }, async () => {});
await telemetry.shutdown();

for (let attempt = 0; attempt < 10; attempt++) {
	const res = await fetch(`${endpoint}/v1/projects/receipts/spans?limit=100`, {
		headers: apiKey ? { authorization: `Bearer ${apiKey}` } : {},
	});
	if (res.ok) {
		const { data } = (await res.json()) as { data: { name: string }[] };
		if (data.some((s) => s.name === name)) {
			console.log(`tracing ok: ${name} is in Phoenix (${endpoint})`);
			process.exit(0);
		}
	}
	await Bun.sleep(500);
}
console.error(`tracing broken: ${name} never reached Phoenix at ${endpoint}`);
process.exit(1);
