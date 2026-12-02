import { eq, sql } from "drizzle-orm";
import { fromDrizzle, type PgBoss } from "pg-boss";
import type { Tx } from "./db/client";
import { documents } from "./db/schema";
import type { Deps } from "./deps";
import type { Storage } from "./storage";
import { deleteThumbs } from "./thumbs";

export const CLEANUP_QUEUE = "storage-cleanup";
// Backoff doubles from one second up to five minutes, so 300 retries keep
// trying through about a day of storage outage before the job fails.
export const CLEANUP_RETRY_LIMIT = 300;
const RETRY_DELAY_MAX_SECONDS = 5 * 60;
// A commit reported as failed can still land on the server. A job sent after
// such a report waits this long, so the row exists by the time the job looks.
export const UNSURE_COMMIT_DELAY_SECONDS = 5 * 60;

/**
 * The objects to remove: one photo, and the thumbnails of the document that
 * owned it. `documentId` is null for a photo that never became a document.
 */
export type CleanupJob = { storageKey: string; documentId: string | null };

type CleanupDeps = { db: Deps["db"]; storage: Storage };

export async function createCleanupQueue(boss: PgBoss) {
	await boss.createQueue(CLEANUP_QUEUE);
}

export async function sendCleanupJob(
	boss: PgBoss,
	tx: Tx,
	job: CleanupJob,
	startAfterSeconds = 0,
) {
	await boss.send(CLEANUP_QUEUE, job, {
		startAfter: startAfterSeconds,
		retryLimit: CLEANUP_RETRY_LIMIT,
		retryBackoff: true,
		retryDelayMax: RETRY_DELAY_MAX_SECONDS,
		db: fromDrizzle(tx, sql),
	});
}

// The photo goes only when no document names its key, so a job can never
// remove a photo in use. After a delete the row is already gone. Deleting a
// missing object succeeds, so a retry after a partial failure and a second job
// for the same document both end with nothing stored.
export async function processCleanup(
	{ db, storage }: CleanupDeps,
	job: CleanupJob,
) {
	const [owner] = await db
		.select({ id: documents.id })
		.from(documents)
		.where(eq(documents.storageKey, job.storageKey));
	await Promise.all([
		!owner && storage.delete(job.storageKey),
		job.documentId && deleteThumbs(storage, job.documentId),
	]);
}

/** Runs one attempt of a cleanup job. The last attempt to fail says what it left in storage. */
export async function runCleanupJob(
	deps: CleanupDeps,
	job: { data: CleanupJob; retryCount: number },
) {
	try {
		await processCleanup(deps, job.data);
	} catch (err) {
		if (job.retryCount >= CLEANUP_RETRY_LIMIT)
			console.error(
				`storage cleanup gave up after ${job.retryCount} retries. Left in storage: photo ${job.data.storageKey}, thumbnails of document ${job.data.documentId ?? "(none)"}:`,
				err,
			);
		throw err;
	}
}
