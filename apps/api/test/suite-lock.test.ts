import { expect, test } from "bun:test";
import { SQL } from "bun";
import { TEST_DATABASE_URL } from "./helpers";
import { takeSuiteLock } from "./suite-lock";

test("a test process that cannot get the lock says it is waiting, once, then gives up", async () => {
	const key = `suite-lock-test-${crypto.randomUUID()}`;
	const holder = new SQL(TEST_DATABASE_URL, { max: 1 });
	const waiter = new SQL(TEST_DATABASE_URL, { max: 1 });
	const said: string[] = [];
	const options = { key, pollMs: 20, say: (line: string) => said.push(line) };
	try {
		await takeSuiteLock(holder, options);
		expect(said).toEqual([]);

		await expect(
			takeSuiteLock(waiter, { ...options, timeoutMs: 150 }),
		).rejects.toThrow(/another test process/);
		expect(said).toHaveLength(1);
		expect(said[0]).toContain("waiting for another test process to finish");

		await holder.close();
		await takeSuiteLock(waiter, { ...options, timeoutMs: 2000 });
	} finally {
		await holder.close();
		await waiter.close();
	}
});
