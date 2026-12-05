import { createHash } from "node:crypto";
import { crc32, deflateSync } from "node:zlib";
import { SQL } from "bun";
import { sql } from "drizzle-orm";
import { PgBoss } from "pg-boss";
import { type AppOptions, createApp } from "../src/app";
import {
	CLEANUP_QUEUE,
	type CleanupJob,
	createCleanupQueue,
	runCleanupJob,
	sendCleanupJob,
} from "../src/cleanup";
import { loadConfig } from "../src/config";
import { createDb, runMigrations } from "../src/db/client";
import type { Deps, Extractor } from "../src/deps";
import { createFakeExtractor } from "../src/fake-extractor";
import type { Storage } from "../src/storage";
import {
	createExtractQueue,
	EXTRACT_QUEUE,
	processExtract,
	sendExtractJob,
} from "../src/worker";
import { takeSuiteLock } from "./suite-lock";

export const TEST_DATABASE_URL =
	process.env.TEST_DATABASE_URL ??
	"postgres://receipts:receipts@localhost:5432/receipts_test";

// Every test file truncates the tables and empties the job queue of this one
// database. A second test process doing the same mid-run fails tests in both,
// so each process holds this lock from import until it exits, and a second
// process waits here. Postgres frees the lock when the connection closes.
const suiteLock = new SQL(TEST_DATABASE_URL, { max: 1, idleTimeout: 0 });
await takeSuiteLock(suiteLock);

export async function createTestHarness(
	extractor?: Partial<Extractor>,
	appOptions: AppOptions = {},
) {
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
		async delete(sha) {
			blobs.delete(sha);
		},
	};

	const boss = new PgBoss({
		connectionString: TEST_DATABASE_URL,
		max: 2,
		supervise: false,
		schedule: false,
	});
	boss.on("error", (err) => console.error("pg-boss error:", err));
	await boss.start();
	await createExtractQueue(boss);
	await boss.deleteAllJobs(EXTRACT_QUEUE);
	await createCleanupQueue(boss);
	await boss.deleteAllJobs(CLEANUP_QUEUE);

	let enqueueFault: Error | undefined;
	const deps: Deps = {
		config: loadConfig({}),
		db,
		storage,
		extractor: createFakeExtractor(extractor),
		async enqueueExtract(tx, runId) {
			const fault = enqueueFault;
			enqueueFault = undefined;
			if (fault) throw fault;
			await sendExtractJob(boss, tx, runId);
		},
		enqueueCleanup: (tx, job, startAfterSeconds) =>
			sendCleanupJob(boss, tx, job, startAfterSeconds),
	};
	const app = createApp(deps, appOptions);

	async function queuedRunIds() {
		const jobs = await boss.findJobs<{ runId: string }>(EXTRACT_QUEUE, {
			queued: true,
		});
		return jobs.map((j) => j.data.runId);
	}

	return {
		deps,
		db,
		app,
		boss,
		blobs,
		queuedRunIds,
		/** Swaps the fake extractor the worker calls, so one harness serves every case. */
		useExtractor(overrides?: Partial<Extractor>) {
			deps.extractor = createFakeExtractor(overrides);
		},
		/**
		 * Runs every waiting cleanup job once, as a worker would, without
		 * waiting out a retry delay. Rejects when storage fails, and the
		 * failed job stays for the next call.
		 */
		async finishCleanup() {
			const jobs = await boss.fetch<CleanupJob>(CLEANUP_QUEUE, {
				batchSize: 100,
				ignoreStartAfter: true,
			});
			const failures: unknown[] = [];
			for (const job of jobs) {
				try {
					await runCleanupJob(deps, job);
					await boss.complete(CLEANUP_QUEUE, job.id);
				} catch (err) {
					await boss.fail(CLEANUP_QUEUE, job.id, { message: String(err) });
					failures.push(err);
				}
			}
			if (failures.length > 0) throw failures[0];
		},
		failNextEnqueue(err = new Error("queue unavailable")) {
			enqueueFault = err;
		},
		async close() {
			await boss.stop({ graceful: false });
			await close();
		},
	};
}

export type Harness = Awaited<ReturnType<typeof createTestHarness>>;

function pngChunk(type: string, data: Uint8Array) {
	const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
	const length = Buffer.alloc(4);
	length.writeUInt32BE(data.byteLength);
	const crc = Buffer.alloc(4);
	crc.writeUInt32BE(crc32(body));
	return Buffer.concat([length, body, crc]);
}

/** A real 16x1 PNG whose pixels come from `seed`, so each seed is a different photo. */
export function pngBytes(seed: string) {
	const hash = createHash("sha256").update(seed).digest();
	const header = Buffer.alloc(13);
	header.writeUInt32BE(16, 0);
	header.writeUInt32BE(1, 4);
	header.set([8, 2, 0, 0, 0], 8);
	const row = Buffer.concat([Buffer.from([0]), hash, hash.subarray(0, 16)]);
	return new Uint8Array(
		Buffer.concat([
			Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
			pngChunk("IHDR", header),
			pngChunk("IDAT", deflateSync(row)),
			pngChunk("IEND", new Uint8Array()),
		]),
	);
}

export function pngBlob(seed: string) {
	return new File([pngBytes(seed)], "r.png", { type: "image/png" });
}

export async function upload(h: Harness, file: File) {
	const form = new FormData();
	form.set("file", file);
	return h.app.request("/api/documents", { method: "POST", body: form });
}

/** Runs one attempt of a run's extract job, as a new job unless `jobId` names one. */
export function runExtract(
	h: Harness,
	runId: string,
	{ jobId = crypto.randomUUID(), finalAttempt = false } = {},
) {
	return processExtract(h.deps, runId, { jobId, finalAttempt });
}
