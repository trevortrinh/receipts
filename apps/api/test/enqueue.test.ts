import { afterAll, beforeEach, expect, test } from "bun:test";
import type { RunStatus, UploadResponse } from "@receipts/schemas";
import { eq } from "drizzle-orm";
import { documents, extractionRuns } from "../src/db/schema";
import { extractConfigOf } from "../src/deps";
import { createFakeExtractor } from "../src/fake-extractor";
import {
	EXTRACT_QUEUE,
	LEGACY_EXTRACT_QUEUE,
	requeueStrandedRuns,
	sendExtractJob,
	startWorker,
} from "../src/worker";
import { createTestHarness, type Harness, pngBlob, upload } from "./helpers";

const open: Harness[] = [];
afterAll(() => Promise.all(open.map((h) => h.close())));

let h: Harness;
beforeEach(async () => {
	h = await createTestHarness();
	open.push(h);
});

test("an upload retried after a failed enqueue still schedules extraction", async () => {
	h.failNextEnqueue();
	const first = await upload(h, pngBlob("enqueue-fails"));
	expect(first.status).toBe(500);

	const retry = await upload(h, pngBlob("enqueue-fails"));
	expect(retry.ok).toBe(true);
	const { document } = (await retry.json()) as UploadResponse;
	expect(document.status).toBe("queued");

	const runs = await h.db.select().from(extractionRuns);
	expect(runs.map((r) => r.id)).toHaveLength(1);
	expect(await h.queuedRunIds()).toEqual([runs[0]?.id as string]);
});

test("a job sent in a transaction that rolls back is never queued", async () => {
	const runId = crypto.randomUUID();
	const rolledBack = h.db.transaction(async (tx) => {
		await sendExtractJob(h.boss, tx, runId);
		throw new Error("abort after send");
	});
	await expect(rolledBack).rejects.toThrow("abort after send");

	const jobs = await h.boss.findJobs(EXTRACT_QUEUE, { data: { runId } });
	expect(jobs).toEqual([]);
});

test("reruns converge on one queued job per run", async () => {
	const res = await upload(h, pngBlob("rerun"));
	const { document } = (await res.json()) as UploadResponse;
	const [taken] = await h.boss.fetch(EXTRACT_QUEUE);
	await h.boss.complete(EXTRACT_QUEUE, (taken as { id: string }).id);
	expect(await h.queuedRunIds()).toEqual([]);
	await upload(h, pngBlob("other"));
	const [otherRunId] = await h.queuedRunIds();

	const rerun = () =>
		h.app.request(`/api/documents/${document.id}/rerun`, { method: "POST" });
	const first = (await (await rerun()).json()) as { id: string };
	const second = (await (await rerun()).json()) as { id: string };
	expect(second.id).toBe(first.id);
	expect((await h.queuedRunIds()).sort()).toEqual(
		[first.id, otherRunId as string].sort(),
	);
});

test("a worker runs WORKER_CONCURRENCY jobs at once", async () => {
	const concurrency = 3;
	const base = createFakeExtractor();
	const allStarted = Promise.withResolvers<void>();
	let inFlight = 0;
	let peak = 0;
	h.deps.config = { ...h.deps.config, WORKER_CONCURRENCY: concurrency };
	h.deps.extractor = createFakeExtractor({
		async ocr(...args) {
			peak = Math.max(peak, ++inFlight);
			if (inFlight === concurrency) allStarted.resolve();
			await Promise.race([allStarted.promise, Bun.sleep(1000)]);
			inFlight--;
			return base.ocr(...args);
		},
	});
	const runs = await Promise.all(
		["a", "b", "c"].map((seed) => strandedRun(`concurrent-${seed}`)),
	);
	try {
		await startWorker(h.boss, h.deps);
		for (const run of runs) expect(await settledStatus(run)).toBe("succeeded");
		expect(peak).toBe(concurrency);
	} finally {
		await h.close();
	}
});

async function strandedRun(sha256: string, status: RunStatus = "queued") {
	await h.deps.storage.put(sha256, new Uint8Array([1]), "image/png");
	const [doc] = await h.db
		.insert(documents)
		.values({ sha256, filename: "r.png", mimeType: "image/png", sizeBytes: 1 })
		.returning();
	const [run] = await h.db
		.insert(extractionRuns)
		.values({
			documentId: (doc as { id: string }).id,
			...extractConfigOf(h.deps.config),
			status,
		})
		.returning();
	return (run as { id: string }).id;
}

async function settledStatus(runId: string) {
	const deadline = Date.now() + 4000;
	for (;;) {
		const [run] = await h.db
			.select({ status: extractionRuns.status })
			.from(extractionRuns)
			.where(eq(extractionRuns.id, runId));
		const status = run?.status;
		const active = status === "queued" || status === "running";
		if (!active || Date.now() > deadline) return status;
		await Bun.sleep(25);
	}
}

test("requeueing queued runs sends one job for each run that has none", async () => {
	const res = await upload(h, pngBlob("has-job"));
	const { document } = (await res.json()) as UploadResponse;
	const [withJob] = await h.db
		.select()
		.from(extractionRuns)
		.where(eq(extractionRuns.documentId, document.id));
	const stranded = await strandedRun("stranded");

	await requeueStrandedRuns(h.deps);
	await requeueStrandedRuns(h.deps);

	expect((await h.queuedRunIds()).sort()).toEqual(
		[withJob?.id as string, stranded].sort(),
	);
});

test("worker start extracts a queued run that has no job", async () => {
	const stranded = await strandedRun("stranded-at-start");
	try {
		await startWorker(h.boss, h.deps);
		expect(await settledStatus(stranded)).toBe("succeeded");
	} finally {
		await h.close();
	}
});

test("a job that pg-boss retries after a failure resumes its run", async () => {
	const base = createFakeExtractor();
	let calls = 0;
	h.deps.extractor = createFakeExtractor({
		async extract(...args) {
			if (++calls === 1) throw new Error("model exploded");
			return base.extract(...args);
		},
	});
	const run = await strandedRun("fails-once");
	try {
		await startWorker(h.boss, h.deps);
		expect(await settledStatus(run)).toBe("succeeded");
		expect(calls).toBe(2);
	} finally {
		await h.close();
	}
});

test("worker start extracts a running run whose job is on the old queue", async () => {
	await h.boss.createQueue(LEGACY_EXTRACT_QUEUE);
	await h.boss.deleteAllJobs(LEGACY_EXTRACT_QUEUE);
	const stranded = await strandedRun("stranded-on-old-queue", "running");
	const jobId = await h.boss.send(LEGACY_EXTRACT_QUEUE, { runId: stranded });
	await h.db
		.update(extractionRuns)
		.set({ claimedBy: jobId })
		.where(eq(extractionRuns.id, stranded));
	try {
		await startWorker(h.boss, h.deps);
		expect(await settledStatus(stranded)).toBe("succeeded");
	} finally {
		await h.close();
	}
});
