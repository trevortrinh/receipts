import { afterAll, beforeEach, expect, test } from "bun:test";
import type { UploadResponse } from "@receipts/schemas";
import { extractionRuns } from "../src/db/schema";
import { EXTRACT_QUEUE } from "../src/worker";
import { createTestHarness, type Harness, pngBlob, upload } from "./helpers";

const open: Harness[] = [];
afterAll(() => Promise.all(open.map((h) => h.close())));

let h: Harness;
beforeEach(async () => {
	h = await createTestHarness();
	open.push(h);
});

test.failing("an upload retried after a failed enqueue still schedules extraction", async () => {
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

test.failing("reruns converge on one queued job per run", async () => {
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
