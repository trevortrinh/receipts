import { Effort } from "@receipts/schemas";
import { z } from "zod";

const ConfigSchema = z.object({
	DATABASE_URL: z
		.string()
		.default("postgres://receipts:receipts@localhost:5432/receipts"),
	S3_ENDPOINT: z.string().default("http://localhost:9000"),
	S3_REGION: z.string().default("us-east-1"),
	S3_BUCKET: z.string().default("receipts"),
	S3_ACCESS_KEY_ID: z.string().default("receipts"),
	S3_SECRET_ACCESS_KEY: z.string().default("receipts-secret"),
	S3_FORCE_PATH_STYLE: z.stringbool().default(true),
	OCR_URL: z.string().default("http://localhost:8866"),
	OTEL_EXPORTER_OTLP_ENDPOINT: z.string().default("http://localhost:6006"),
	PHOENIX_API_KEY: z.string().default(""),
	PHOENIX_URL: z.string().default("http://localhost:6006"),
	EXTRACT_MODEL: z.string().default("claude-haiku-5-5"),
	EXTRACT_EFFORT: Effort.default("low"),
	ROLE: z.enum(["all", "api", "worker"]).default("all"),
	HOST: z.string().default("127.0.0.1"),
	PORT: z.coerce.number().int().positive().default(3000),
	WEB_ORIGIN: z.string().default("http://localhost:5173"),
	WORKER_CONCURRENCY: z.coerce.number().int().positive().default(4),
	FAKE_EXTRACTOR: z.stringbool().default(false),
});

export type Config = z.infer<typeof ConfigSchema>;

export function loadConfig(
	env: Record<string, string | undefined> = process.env,
): Config {
	return ConfigSchema.parse(env);
}

export function isHttpUrl(value: string): boolean {
	const url = URL.parse(value);
	return (
		url !== null && (url.protocol === "http:" || url.protocol === "https:")
	);
}
