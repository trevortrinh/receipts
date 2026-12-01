import { afterAll, describe, expect, test } from "bun:test";
import type { DocumentDetailDto, Grounding } from "@receipts/schemas";
import { eq } from "drizzle-orm";
import { extractionRuns, receipts } from "../src/db/schema";
import { fakeReceipt } from "../src/fake-extractor";
import { processExtract } from "../src/worker";
import { createTestHarness, type Harness, pngBlob, upload } from "./helpers";

const open: Harness[] = [];
afterAll(() => Promise.all(open.map((h) => h.close())));

async function setup(extractor?: Parameters<typeof createTestHarness>[0]) {
	const h = await createTestHarness(extractor);
	open.push(h);
	const res = await upload(h, pngBlob(crypto.randomUUID()));
	const { document } = (await res.json()) as {
		document: { id: string };
	};
	const runId = h.enqueued[0] as string;
	return { h, docId: document.id, runId };
}

async function detail(h: Harness, docId: string) {
	const res = await h.app.request(`/api/documents/${docId}`);
	return (await res.json()) as DocumentDetailDto;
}

describe("extract job", () => {
	test("happy path saves the run, ocr and receipt", async () => {
		const { h, docId, runId } = await setup();
		await processExtract(h.deps, runId, { finalAttempt: false });

		const d = await detail(h, docId);
		expect(d.latestRun?.status).toBe("succeeded");
		expect(d.latestRun?.inputTokens).toBe(1200);
		expect(d.latestRun?.costUsd).toBe(0.0012);
		expect(d.ocr?.engine).toBe("fake");
		expect(d.receipt).toMatchObject({
			merchant: "Home Depot",
			purchasedOn: "2026-03-14",
			total: "108.25",
			category: "supplies",
			deductiblePct: null,
			reviewedAt: null,
		});
	});

	test("ocr failure is logged and extraction continues without ocr", async () => {
		let seenOcr: unknown = "unset";
		const base = (await import("../src/fake-extractor")).createFakeExtractor();
		const { h, docId, runId } = await setup({
			ocr: async () => {
				throw new Error("ocr down");
			},
			extract: async (input, cfg) => {
				seenOcr = input.ocr;
				return base.extract(input, cfg);
			},
		});
		await processExtract(h.deps, runId, { finalAttempt: false });
		expect(seenOcr).toBeNull();
		const d = await detail(h, docId);
		expect(d.ocr).toBeNull();
		expect(d.latestRun?.status).toBe("succeeded");
	});

	test("failed checks and ungrounded fields route to needs_review", async () => {
		const failedCheck = await setup({
			extract: async () => ({
				output: fakeReceipt,
				grounding: allGrounded(),
				itemGrounding: [],
				failedChecks: ["subtotal_tax_tip_match_total"],
				usage: { inputTokens: 1, outputTokens: 1 },
			}),
		});
		await processExtract(failedCheck.h.deps, failedCheck.runId, {
			finalAttempt: false,
		});
		expect(
			(await detail(failedCheck.h, failedCheck.docId)).latestRun?.status,
		).toBe("needs_review");

		const ungrounded = await setup({
			extract: async () => ({
				output: fakeReceipt,
				grounding: { ...allGrounded(), total: null },
				itemGrounding: [],
				failedChecks: [],
				usage: { inputTokens: 1, outputTokens: 1 },
			}),
		});
		await processExtract(ungrounded.h.deps, ungrounded.runId, {
			finalAttempt: false,
		});
		expect(
			(await detail(ungrounded.h, ungrounded.docId)).latestRun?.status,
		).toBe("needs_review");
	});

	test("errors retry until the final attempt, then fail", async () => {
		let calls = 0;
		const { h, docId, runId } = await setup({
			extract: async () => {
				calls++;
				throw new Error("model exploded");
			},
		});

		await expect(
			processExtract(h.deps, runId, { finalAttempt: false }),
		).rejects.toThrow("model exploded");
		expect((await detail(h, docId)).latestRun?.status).toBe("running");

		await expect(
			processExtract(h.deps, runId, { finalAttempt: true }),
		).rejects.toThrow("model exploded");
		const run = (await detail(h, docId)).latestRun;
		expect(run?.status).toBe("failed");
		expect(run?.error).toBe("model exploded");
		expect(run?.finishedAt).not.toBeNull();

		await processExtract(h.deps, runId, { finalAttempt: true });
		expect(calls).toBe(2);
	});

	test("a terminal run is a no-op", async () => {
		let calls = 0;
		const base = (await import("../src/fake-extractor")).createFakeExtractor();
		const { h, runId } = await setup({
			extract: async (i, c) => {
				calls++;
				return base.extract(i, c);
			},
		});
		await processExtract(h.deps, runId, { finalAttempt: false });
		await processExtract(h.deps, runId, { finalAttempt: false });
		expect(calls).toBe(1);
	});

	test("never overwrites a reviewed receipt", async () => {
		const { h, docId, runId } = await setup();
		await processExtract(h.deps, runId, { finalAttempt: false });

		const patch = await h.app.request(`/api/documents/${docId}/receipt`, {
			method: "PATCH",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({
				merchant: "Lowe's",
				deductiblePct: 100,
				approve: true,
			}),
		});
		expect(patch.status).toBe(200);
		expect(
			((await patch.json()) as { reviewedAt: string }).reviewedAt,
		).toBeTruthy();

		const rerun = await h.app.request(`/api/documents/${docId}/rerun`, {
			method: "POST",
		});
		expect(rerun.status).toBe(200);
		expect(((await rerun.json()) as { id: string }).id).toBe(runId);
		expect(h.enqueued).toEqual([runId, runId]);
		await processExtract(h.deps, runId, { finalAttempt: false });

		const [row] = await h.db
			.select()
			.from(receipts)
			.where(eq(receipts.documentId, docId));
		expect(row?.merchant).toBe("Lowe's");
		expect(row?.deductiblePct).toBe(100);
		const [run] = await h.db
			.select()
			.from(extractionRuns)
			.where(eq(extractionRuns.id, runId));
		expect(run?.status).toBe("succeeded");
	});
});

function allGrounded(): Grounding {
	const g = {
		page: 0,
		box: [0, 0, 1, 1] as [number, number, number, number],
		matched_text: "x",
		ocr_confidence: 1,
	};
	return {
		merchant: g,
		purchased_on: g,
		subtotal: g,
		tax: g,
		tip: null,
		total: g,
		payment_last4: g,
	};
}
