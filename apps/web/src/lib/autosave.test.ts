import { expect, test } from "bun:test";
import type { ReceiptDto, ReceiptPatch } from "@receipts/schemas";
import { createAutosave, type SaveStatus } from "./autosave";
import { type FormValues, toFormValues } from "./fields";

const receipt = (fields: Partial<ReceiptDto>) => fields as ReceiptDto;

/** A server holding one receipt, and a form the test types into. */
function harness() {
	const server: Partial<ReceiptDto> = { merchant: "Cafe" };
	const form: FormValues = toFormValues(receipt({ merchant: "Cafe" }));
	const sent: ReceiptPatch[] = [];
	const statuses: SaveStatus["kind"][] = [];
	const gates: (() => void)[] = [];
	let fail = false;
	let changedListener: (keys: string[]) => void = () => {};
	const saver = createAutosave({ ...form }, () => ({
		form: () => form,
		send: (patch) => {
			sent.push(patch);
			return new Promise<ReceiptDto>((resolve, reject) =>
				gates.push(() => {
					if (fail) return reject(new Error("offline"));
					Object.assign(server, patch);
					resolve(receipt({ ...server }));
				}),
			);
		},
		onSaved: (_, merged) => {
			changedListener(merged.changed);
			for (const key of merged.changed)
				Object.assign(form, { [key]: merged.values[key] });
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
		onChanged: (listener: (keys: string[]) => void) => {
			changedListener = listener;
		},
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

test("an edit taken back while its save is in flight is saved as taken back", async () => {
	const h = harness();
	h.form.merchant = "Other Cafe";
	const first = h.saver.save();
	await new Promise((r) => setTimeout(r, 0));
	h.form.merchant = "Cafe";
	const second = h.saver.save();
	await h.release();
	await h.release();
	expect([await first, await second]).toEqual([true, true]);
	expect(h.sent).toEqual([{ merchant: "Other Cafe" }, { merchant: "Cafe" }]);
	expect(h.form.merchant).toBe("Cafe");
	expect(h.server.merchant).toBe("Cafe");
});

test("a value the server changed during a save reaches a field the person left alone", async () => {
	const h = harness();
	h.form.merchant = "Blue";
	const saved = h.saver.save();
	await new Promise((r) => setTimeout(r, 0));
	Object.assign(h.server, { total: "14.00" });
	await h.release();
	expect(await saved).toBe(true);
	expect(h.form.merchant).toBe("Blue");
	expect(h.form.total).toBe("14.00");
});

test("an entry that cannot be saved yet survives a save of another field", async () => {
	const h = harness();
	h.form.total = "twelve";
	h.form.merchant = "Blue";
	const saved = h.saver.save();
	await h.release();
	expect(await saved).toBe(true);
	expect(h.sent).toEqual([{ merchant: "Blue" }]);
	expect(h.form.total).toBe("twelve");
});

test("a save keeps the rows the person typed when the server stores them in another form", async () => {
	const h = harness();
	h.form.lineItems = [
		{
			rowId: "typed-row",
			description: "Latte",
			quantity: "2.0",
			amount: "9",
			kind: null,
		},
	];
	const changed: string[] = [];
	h.onChanged((keys) => changed.push(...keys));
	const saved = h.saver.save();
	await h.release();
	expect(await saved).toBe(true);
	expect(h.form.lineItems.map((li) => li.rowId)).toEqual(["typed-row"]);
	expect(changed).toEqual([]);
});
