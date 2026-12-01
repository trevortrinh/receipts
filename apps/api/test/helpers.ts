import { sql } from "drizzle-orm";
import { type AppOptions, createApp } from "../src/app";
import { loadConfig } from "../src/config";
import { createDb, runMigrations } from "../src/db/client";
import type { Deps, Extractor } from "../src/deps";
import { createFakeExtractor } from "../src/fake-extractor";
import type { Storage } from "../src/storage";

const TEST_DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	"postgres://receipts:receipts@localhost:5432/receipts_test";

export async function createTestHarness(extractor?: Partial<Extractor>) {
	const { db, close } = createDb(TEST_DATABASE_URL);
	await runMigrations(db);
	await db.execute(sql`truncate documents cascade`);

	const blobs = new Map<string, Uint8Array>();
	const storage: Storage = {
		async put(sha, bytes) {
			blobs.set(sha, bytes);
		},
		async get(sha) {
			const bytes = blobs.get(sha);
			if (!bytes) throw new Error(`missing blob ${sha}`);
			return bytes;
		},
	};

	const enqueued: string[] = [];
	const deps: Deps = {
		config: loadConfig({}),
		db,
		storage,
		extractor: createFakeExtractor(extractor),
		async enqueueExtract(runId) {
			enqueued.push(runId);
		},
	};
	const app = createApp(deps, {} satisfies AppOptions);
	return { deps, db, app, enqueued, close };
}

export type Harness = Awaited<ReturnType<typeof createTestHarness>>;

export function pngBlob(seed: string) {
	return new File([new TextEncoder().encode(`fake-png-${seed}`)], "r.png", {
		type: "image/png",
	});
}

export async function upload(h: Harness, file: File) {
	const form = new FormData();
	form.set("file", file);
	return h.app.request("/api/documents", { method: "POST", body: form });
}
