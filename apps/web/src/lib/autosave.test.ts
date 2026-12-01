import { expect, test } from "bun:test";
import type { ReceiptDto, ReceiptPatch } from "@receipts/schemas";
import { createAutosave, type SaveStatus } from "./autosave";

/** A server holding one merchant, and a form the test types into. */
function harness() {
	const server = { merchant: "Cafe" };
	const form = { merchant: "Cafe" };
	const sent: ReceiptPatch[] = [];
	const statuses: SaveStatus["kind"][] = [];
	const gates: (() => void)[] = [];
	let fail = false;
	const saver = createAutosave(() => ({
		diff: () =>
			form.merchant === server.merchant ? {} : { merchant: form.merchant },
		send: (patch) => {
			sent.push(patch);
			return new Promise<ReceiptDto>((resolve, reject) =>
				gates.push(() => {
					if (fail) return reject(new Error("offline"));
					Object.assign(server, patch);
					resolve({ merchant: server.merchant } as ReceiptDto);
				}),
			);
		},
		onSaved: (r) => {
			server.merchant = r.merchant ?? "";
		},
		onStatus: (s) => statuses.push(s.kind),
	}));
	const tick = () => new Promise((r) => setTimeout(r, 0));
	const release = async () => {
		for (let i = 0; gates.length === 0 && i < 50; i++) await tick();
		const gate = gates.shift();
		if (!gate) throw new Error("no request went out");
		gate();
		await tick();
	};
	return {
		server,
		form,
		sent,
		statuses,
		saver,
		release,
		failNext: () => {
			fail = true;
		},
		recover: () => {
			fail = false;
		},
	};
}

test("typing during a save goes out in the next request and is never replaced", async () => {
	const h = harness();
	h.form.merchant = "Blue";
	const first = h.saver.save();
	await new Promise((r) => setTimeout(r, 0));
	h.form.merchant = "Blue Door";
	const second = h.saver.save();
	expect(h.saver.pending()).toBe(true);
	await h.release();
	await h.release();
	expect(await first).toBe(true);
	expect(await second).toBe(true);
	expect(h.sent).toEqual([{ merchant: "Blue" }, { merchant: "Blue Door" }]);
	expect(h.form.merchant).toBe("Blue Door");
	expect(h.saver.pending()).toBe(false);
});

test("commits made before a request goes out share one request", async () => {
	const h = harness();
	h.form.merchant = "Blue";
	const first = h.saver.save();
	h.form.merchant = "Blue Door";
	const second = h.saver.save();
	await h.release();
	expect([await first, await second]).toEqual([true, true]);
	expect(h.sent).toEqual([{ merchant: "Blue Door" }]);
});

test("a commit with nothing changed sends nothing", async () => {
	const h = harness();
	expect(await h.saver.save()).toBe(true);
	expect(h.sent).toEqual([]);
	expect(h.statuses).toEqual([]);
});

test("a failed save leaves the edit to send on the next commit", async () => {
	const h = harness();
	h.failNext();
	h.form.merchant = "Blue";
	const first = h.saver.save();
	await h.release();
	expect(await first).toBe(false);
	expect(h.statuses).toEqual(["saving", "error"]);
	h.recover();
	const retry = h.saver.save();
	await h.release();
	expect(await retry).toBe(true);
	expect(h.server.merchant).toBe("Blue");
});

test("extra fields such as approve ride with the pending edits", async () => {
	const h = harness();
	h.form.merchant = "Blue";
	const done = h.saver.save({ approve: true });
	await h.release();
	expect(await done).toBe(true);
	expect(h.sent).toEqual([{ merchant: "Blue", approve: true }]);
});
