import { afterAll, beforeAll, expect, spyOn, test } from "bun:test";
import { CLEANUP_RETRY_LIMIT, runCleanupJob } from "../src/cleanup";
import type { Storage } from "../src/storage";
import { createTestHarness, type Harness } from "./helpers";

let h: Harness;
beforeAll(async () => {
	h = await createTestHarness();
});
afterAll(() => h.close());

const unavailable: Storage = {
	async put() {},
	async get() {
		throw new Error("storage unavailable");
	},
	async delete() {
		throw new Error("storage unavailable");
	},
};

test("a cleanup job that fails its last retry logs the objects it leaves behind", async () => {
	const data = { storageKey: "doc/left-behind", documentId: "document-left" };
	const errors = spyOn(console, "error").mockImplementation(() => undefined);
	try {
		await expect(
			runCleanupJob(
				{ db: h.db, storage: unavailable },
				{
					data,
					retryCount: CLEANUP_RETRY_LIMIT - 1,
				},
			),
		).rejects.toThrow("storage unavailable");
		expect(errors).not.toHaveBeenCalled();

		await expect(
			runCleanupJob(
				{ db: h.db, storage: unavailable },
				{ data, retryCount: CLEANUP_RETRY_LIMIT },
			),
		).rejects.toThrow("storage unavailable");
		const logged = errors.mock.calls.flat().join(" ");
		expect(logged).toContain(data.storageKey);
		expect(logged).toContain(data.documentId);
	} finally {
		errors.mockRestore();
	}
});
