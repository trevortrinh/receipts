import { sql } from "drizzle-orm";
import { fromDrizzle, type PgBoss } from "pg-boss";
import type { Tx } from "./db/client";
import type { Storage } from "./storage";
import { deleteThumbs } from "./thumbs";

export const CLEANUP_QUEUE = "storage-cleanup";
// Backoff doubles from one second up to five minutes, so 300 retries keep
// trying through about a day of storage outage before the job fails.
const RETRY_LIMIT = 300;
const RETRY_DELAY_MAX_SECONDS = 5 * 60;

/**
 * The objects to remove: one photo, and the thumbnails of the document that
 * owned it. `documentId` is null for a photo that never became a document.
 */
export type CleanupJob = { storageKey: string; documentId: string | null };

export async function createCleanupQueue(boss: PgBoss) {
	await boss.createQueue(CLEANUP_QUEUE);
}

export async function sendCleanupJob(boss: PgBoss, tx: Tx, job: CleanupJob) {
	await boss.send(CLEANUP_QUEUE, job, {
		retryLimit: RETRY_LIMIT,
		retryBackoff: true,
		retryDelayMax: RETRY_DELAY_MAX_SECONDS,
		db: fromDrizzle(tx, sql),
	});
}

// Deleting a missing object succeeds, so a retry after a partial failure and
// a second job for the same document both end with nothing stored.
export async function processCleanup(storage: Storage, job: CleanupJob) {
	await Promise.all([
		storage.delete(job.storageKey),
		job.documentId && deleteThumbs(storage, job.documentId),
	]);
}
