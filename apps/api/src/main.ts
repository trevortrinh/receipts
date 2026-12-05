import { estimateCostUsd, extractReceipt, runOcr } from "@receipts/extractor";
import { PgBoss } from "pg-boss";
import { createApp } from "./app";
import { createCleanupQueue, sendCleanupJob } from "./cleanup";
import { loadConfig } from "./config";
import { createDb, runMigrations } from "./db/client";
import type { Deps, Extractor } from "./deps";
import { createFakeExtractor } from "./fake-extractor";
import { createS3Storage } from "./storage";
import { initTelemetry } from "./telemetry";
import { createExtractQueue, sendExtractJob, startWorker } from "./worker";

const config = loadConfig();
const telemetry = initTelemetry(
	config.OTEL_EXPORTER_OTLP_ENDPOINT,
	config.PHOENIX_API_KEY,
);

const { db, close: closeDb } = createDb(config.DATABASE_URL);
await runMigrations(db);
const storage = await createS3Storage(config);

const boss = new PgBoss(config.DATABASE_URL);
boss.on("error", (err) => console.error("pg-boss error:", err));
await boss.start();
await createExtractQueue(boss);
await createCleanupQueue(boss);

const extractor: Extractor = config.FAKE_EXTRACTOR
	? createFakeExtractor({ ocr: runOcr })
	: {
			extract: (input, cfg) => extractReceipt(input, cfg),
			ocr: runOcr,
			estimateCostUsd,
		};

const deps: Deps = {
	config,
	db,
	storage,
	extractor,
	enqueueExtract: (tx, runId) => sendExtractJob(boss, tx, runId),
	enqueueCleanup: (tx, job, startAfterSeconds) =>
		sendCleanupJob(boss, tx, job, startAfterSeconds),
};

if (config.ROLE !== "api") await startWorker(boss, deps);

let server: ReturnType<typeof Bun.serve> | undefined;
if (config.ROLE !== "worker") {
	const webDist = new URL("../../web/dist", import.meta.url).pathname;
	server = Bun.serve({
		hostname: config.HOST,
		port: config.PORT,
		fetch: createApp(deps, { webDist }).fetch,
	});
	console.log(
		`api listening on ${server.hostname}:${server.port} (role=${config.ROLE})`,
	);
} else {
	console.log("worker started");
}

let stopping = false;
async function shutdown() {
	if (stopping) return;
	stopping = true;
	await server?.stop();
	await boss.stop({ graceful: true });
	await telemetry.shutdown();
	await closeDb();
	process.exit(0);
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
