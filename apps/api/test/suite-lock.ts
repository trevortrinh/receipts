import type { SQL } from "bun";

type Options = {
	key?: string;
	timeoutMs?: number;
	pollMs?: number;
	say?: (line: string) => void;
};

/**
 * Holds a Postgres advisory lock on `sql`'s connection until it closes. While
 * another process holds the lock this waits, says so once, and gives up after
 * `timeoutMs`.
 */
export async function takeSuiteLock(
	sql: SQL,
	{
		key = "receipts-test-suite",
		timeoutMs = 120_000,
		pollMs = 250,
		say = console.error,
	}: Options = {},
) {
	const deadline = Date.now() + timeoutMs;
	for (let waiting = false; ; waiting = true) {
		const [row] =
			await sql`select pg_try_advisory_lock(hashtext(${key})) as locked`;
		if (row.locked) return;
		if (Date.now() >= deadline)
			throw new Error(
				`another test process still holds the test database after ${Math.round(timeoutMs / 1000)}s. Stop it, or point TEST_DATABASE_URL at another database.`,
			);
		if (!waiting) say("waiting for another test process to finish…");
		await Bun.sleep(pollMs);
	}
}
