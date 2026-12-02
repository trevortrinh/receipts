import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";
import { ExtractionError } from "@receipts/extractor";
import type {
	DocumentDetailDto,
	Grounding,
	Receipt,
	RunDto,
} from "@receipts/schemas";
import { eq, inArray } from "drizzle-orm";
import sharp from "sharp";
import { documents, extractionRuns, receipts } from "../src/db/schema";
import { extractConfigOf } from "../src/deps";
import { createFakeExtractor, fakeReceipt } from "../src/fake-extractor";
import { queueRun } from "../src/runs";
import { receiptValues, requeueStrandedRuns } from "../src/worker";
import {
	createTestHarness,
	type Harness,
	pngBlob,
	runExtract,
	upload,
} from "./helpers";

let shared: Harness;
beforeAll(async () => {
	shared = await createTestHarness();
});
afterAll(() => shared.close());

async function setup(extractor?: Parameters<Harness["useExtractor"]>[0]) {
	const h = shared;
	h.useExtractor(extractor);
	const res = await upload(h, pngBlob(crypto.randomUUID()));
	const { document } = (await res.json()) as {
		document: { id: string };
	};
	const [run] = await h.db
		.select({ id: extractionRuns.id })
		.from(extractionRuns)
		.where(eq(extractionRuns.documentId, document.id));
	return { h, docId: document.id, runId: (run as { id: string }).id };
}

function reading(output: Partial<Receipt>) {
	const base = createFakeExtractor();
	return {
		extract: async (...args: Parameters<typeof base.extract>) => {
			const result = await base.extract(...args);
			return { ...result, output: { ...result.output, ...output } };
		},
	};
}

function patch(h: Harness, docId: string, body: object) {
	return h.app.request(`/api/documents/${docId}/receipt`, {
		method: "PATCH",
		headers: { "content-type": "application/json" },
		body: JSON.stringify(body),
	});
}

async function rerun(h: Harness, docId: string) {
	const res = await h.app.request(`/api/documents/${docId}/rerun`, {
		method: "POST",
	});
	expect(res.status).toBe(200);
	return (await res.json()) as RunDto;
}

async function detail(h: Harness, docId: string) {
	const res = await h.app.request(`/api/documents/${docId}`);
	return (await res.json()) as DocumentDetailDto;
}

describe("extract job", () => {
	test("happy path saves the run, ocr and receipt", async () => {
		const { h, docId, runId } = await setup();
		await runExtract(h, runId);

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
		await runExtract(h, runId);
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
		await runExtract(failedCheck.h, failedCheck.runId);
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
		await runExtract(ungrounded.h, ungrounded.runId);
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

		const jobId = crypto.randomUUID();
		await expect(runExtract(h, runId, { jobId })).rejects.toThrow(
			"model exploded",
		);
		expect((await detail(h, docId)).latestRun?.status).toBe("running");

		await expect(
			runExtract(h, runId, { jobId, finalAttempt: true }),
		).rejects.toThrow("model exploded");
		const run = (await detail(h, docId)).latestRun;
		expect(run?.status).toBe("failed");
		expect(run?.error).toBe(
			"The reading service is busy or unreachable. Try again in a few minutes.",
		);
		expect(run?.finishedAt).not.toBeNull();

		await runExtract(h, runId, { finalAttempt: true });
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
		await runExtract(h, runId);
		await runExtract(h, runId);
		expect(calls).toBe(1);
	});

	test("never overwrites a reviewed receipt", async () => {
		const { h, docId, runId } = await setup();
		await runExtract(h, runId);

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
		await runExtract(h, runId);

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

describe("value cleaning", () => {
	const clean = (output: Partial<Receipt>) =>
		receiptValues({ ...fakeReceipt, ...output });

	test.each([
		["17.11", "17.11"],
		["$ 17.11", "17.11"],
		["-3.50", "-3.50"],
		["1,234.56", "1234.56"],
		["$12,345,678.90", "12345678.90"],
		["12,50", null],
		["1.234,56", null],
		["1,234", null],
		["12.345", null],
		["99999999999.99", null],
		["9999999999.99", "9999999999.99"],
		["N/A", null],
		[".13", "0.13"],
		["$.88", "0.88"],
		["-.5", "-0.5"],
		[".", null],
	])("amount %p is stored as %p", (raw, stored) => {
		const values = clean({
			total: raw,
			line_items: [
				{ description: "Thing", quantity: 1, amount: raw, kind: "other" },
			],
		});
		expect(values.total).toBe(stored);
		expect(values.lineItems[0]?.amount).toBe(stored);
	});

	test.each([
		["2026-03-14", "2026-03-14"],
		["2024-02-29", "2024-02-29"],
		["2026-02-30", null],
		["2026-13-01", null],
		["03/14/2026", null],
		["1026-07-22", null],
		["2201-01-01", null],
		["1900-01-01", "1900-01-01"],
	])("date %p is stored as %p", (raw, stored) => {
		expect(clean({ purchased_on: raw }).purchasedOn).toBe(stored);
	});

	test.each([
		["4242", "4242"],
		["****4242", "4242"],
		["Visa ending 4242", "4242"],
		["42", null],
		["****", null],
	])("card %p is stored as %p", (raw, stored) => {
		expect(clean({ payment_last4: raw }).paymentLast4).toBe(stored);
	});

	test("an impossible date is stored as null instead of failing the run", async () => {
		const { h, docId, runId } = await setup(
			reading({ purchased_on: "2026-02-30" }),
		);
		await runExtract(h, runId);
		const d = await detail(h, docId);
		expect(d.latestRun?.status).not.toBe("failed");
		expect(d.receipt?.purchasedOn).toBeNull();
	});

	test('a card read as "Visa ending 1234" saves back through PATCH', async () => {
		const { h, docId, runId } = await setup(
			reading({ payment_last4: "Visa ending 1234" }),
		);
		await runExtract(h, runId);
		const { receipt } = await detail(h, docId);
		expect(receipt?.paymentLast4).toBe("1234");
		const res = await patch(h, docId, {
			paymentLast4: receipt?.paymentLast4,
			total: receipt?.total,
			lineItems: receipt?.lineItems,
		});
		expect(res.status).toBe(200);
	});
});

describe("reruns", () => {
	test("the latest run is the one queued last, even when its config ran before", async () => {
		const { h, docId, runId: haiku } = await setup();
		const config = h.deps.config;
		const model = config.EXTRACT_MODEL;
		try {
			await runExtract(h, haiku);
			config.EXTRACT_MODEL = "claude-opus-5-5";
			const opus = await rerun(h, docId);
			await runExtract(h, opus.id);
			expect((await detail(h, docId)).latestRun?.id).toBe(opus.id);

			config.EXTRACT_MODEL = model;
			const again = await rerun(h, docId);
			expect(again.id).toBe(haiku);
			const latest = (await detail(h, docId)).latestRun;
			expect(latest?.id).toBe(haiku);
			expect(latest?.status).toBe("queued");
			expect(latest?.output).toBeNull();
			expect(latest?.grounding).toBeNull();
			expect(latest?.itemGrounding).toBeNull();

			const [summary] = (
				(await (await h.app.request("/api/documents")).json()) as {
					id: string;
					status: string;
				}[]
			).filter((d) => d.id === docId);
			expect(summary?.status).toBe("queued");
		} finally {
			config.EXTRACT_MODEL = model;
		}
	});

	test("a saved edit survives a background rerun", async () => {
		const { h, docId, runId } = await setup();
		await runExtract(h, runId);
		const saved = await patch(h, docId, { merchant: "Lowe's" });
		expect(saved.status).toBe(200);
		expect(
			((await saved.json()) as { editedAt: string }).editedAt,
		).toBeTruthy();

		await h.db.transaction((tx) => queueRun(tx, h.deps, docId));
		await runExtract(h, runId);
		expect((await detail(h, docId)).receipt?.merchant).toBe("Lowe's");
	});

	test("an edit saved before the first read finishes keeps the edit and gets the rest", async () => {
		const { h, docId, runId } = await setup();
		await patch(h, docId, { merchant: "Lowe's" });
		await runExtract(h, runId);
		const { receipt } = await detail(h, docId);
		expect(receipt).toMatchObject({
			merchant: "Lowe's",
			purchasedOn: "2026-03-14",
			total: "108.25",
			category: "supplies",
		});
		expect(receipt?.lineItems).toHaveLength(1);
		expect(receipt?.editedAt).not.toBeNull();
	});

	test("a read fills an edited receipt's empty fields and keeps its line items", async () => {
		const { h, docId, runId } = await setup();
		const mine = [
			{
				description: "Nails",
				quantity: 1,
				amount: "5.00",
				kind: "other" as const,
			},
		];
		await patch(h, docId, { total: "5.00", lineItems: mine });
		await runExtract(h, runId);
		const { receipt } = await detail(h, docId);
		expect(receipt?.total).toBe("5.00");
		expect(receipt?.merchant).toBe("Home Depot");
		expect(receipt?.lineItems).toEqual(mine);
	});

	test("an edit saved while a rerun reads is kept", async () => {
		const { h, docId, runId } = await setup(reading({ merchant: null }));
		await runExtract(h, runId);
		h.useExtractor();
		await rerun(h, docId);
		await patch(h, docId, { total: "99.00" });
		await runExtract(h, runId);
		const { receipt } = await detail(h, docId);
		expect(receipt?.total).toBe("99.00");
		expect(receipt?.merchant).toBe("Home Depot");
	});

	test("rerunning one unapproved document replaces its edits", async () => {
		const { h, docId, runId } = await setup();
		await runExtract(h, runId);
		await patch(h, docId, { merchant: "Lowe's" });

		await rerun(h, docId);
		expect((await detail(h, docId)).receipt?.editedAt).toBeNull();
		await runExtract(h, runId);
		expect((await detail(h, docId)).receipt?.merchant).toBe("Home Depot");
	});

	test("rerunning an approved document keeps its edits", async () => {
		const { h, docId, runId } = await setup();
		await runExtract(h, runId);
		await patch(h, docId, { merchant: "Lowe's", approve: true });

		await rerun(h, docId);
		expect((await detail(h, docId)).receipt?.editedAt).not.toBeNull();
		await runExtract(h, runId);
		expect((await detail(h, docId)).receipt?.merchant).toBe("Lowe's");
	});
});

describe("overlapping attempts", () => {
	/** A reading whose model call waits until the test lets it answer. */
	function held(output: Partial<Receipt>, fault?: Error) {
		const entered = Promise.withResolvers<void>();
		const answer = Promise.withResolvers<void>();
		const inner = reading(output);
		let calls = 0;
		return {
			entered: entered.promise,
			answer: answer.resolve,
			calls: () => calls,
			extract: async (...args: Parameters<typeof inner.extract>) => {
				calls++;
				entered.resolve();
				await answer.promise;
				if (fault) throw fault;
				return inner.extract(...args);
			},
		};
	}

	test("an attempt that finishes after a rerun's attempt leaves the rerun's result", async () => {
		const slow = held({ merchant: "Old read" });
		const { h, docId, runId } = await setup(slow);
		const original = runExtract(h, runId);
		await slow.entered;

		await rerun(h, docId);
		h.useExtractor(reading({ merchant: "New read" }));
		await runExtract(h, runId);
		slow.answer();
		await original;

		const d = await detail(h, docId);
		expect(d.latestRun?.output?.merchant).toBe("New read");
		expect(d.receipt?.merchant).toBe("New read");
	});

	test("an attempt that fails after a rerun's attempt finished leaves the run succeeded", async () => {
		const slow = held({}, new Error("model exploded"));
		const { h, docId, runId } = await setup(slow);
		const original = runExtract(h, runId, { finalAttempt: true });
		await slow.entered;

		await rerun(h, docId);
		h.useExtractor();
		await runExtract(h, runId);
		slow.answer();
		await expect(original).rejects.toThrow("model exploded");

		const run = (await detail(h, docId)).latestRun;
		expect(run?.status).toBe("succeeded");
		expect(run?.error).toBeNull();
	});

	test("a second job for a run that another job is extracting does not call the model", async () => {
		const slow = held({});
		const { h, docId, runId } = await setup(slow);
		const first = runExtract(h, runId);
		await slow.entered;

		await runExtract(h, runId);
		expect(slow.calls()).toBe(1);
		expect((await detail(h, docId)).latestRun?.status).toBe("running");

		slow.answer();
		await first;
		expect((await detail(h, docId)).latestRun?.status).toBe("succeeded");
	});

	test("after a rerun, a job waiting to retry and the rerun's job make one model call", async () => {
		let calls = 0;
		const { h, docId, runId } = await setup({
			extract: async () => {
				calls++;
				throw new Error("model exploded");
			},
		});
		const retrying = crypto.randomUUID();
		await expect(runExtract(h, runId, { jobId: retrying })).rejects.toThrow();

		await rerun(h, docId);
		const slow = held({});
		h.useExtractor(slow);
		const rerunJob = runExtract(h, runId);
		await slow.entered;
		await runExtract(h, runId, { jobId: retrying });
		slow.answer();
		await rerunJob;

		expect(calls + slow.calls()).toBe(2);
		expect((await detail(h, docId)).latestRun?.status).toBe("succeeded");
	});

	test("a job resumes a run that a worker from before the upgrade left running", async () => {
		const { h, docId, runId } = await setup();
		await h.db
			.update(extractionRuns)
			.set({ status: "running", claimedBy: null })
			.where(eq(extractionRuns.id, runId));

		await runExtract(h, runId);

		expect((await detail(h, docId)).latestRun?.status).toBe("succeeded");
	});

	test("an attempt that outlives its job leaves the result of the requeued run", async () => {
		const slow = held({ merchant: "Old read" });
		const { h, docId, runId } = await setup(slow);
		const outlived = runExtract(h, runId);
		await slow.entered;
		await h.db
			.update(extractionRuns)
			.set({ startedAt: new Date(Date.now() - 20 * 60_000) })
			.where(eq(extractionRuns.id, runId));

		await requeueStrandedRuns(h.deps);
		h.useExtractor(reading({ merchant: "New read" }));
		await runExtract(h, runId);
		slow.answer();
		await outlived;

		const d = await detail(h, docId);
		expect(d.latestRun?.output?.merchant).toBe("New read");
		expect(d.receipt?.merchant).toBe("New read");
	});
});

describe("failures", () => {
	test("an extraction error fails the run on the first attempt, without a retry", async () => {
		let calls = 0;
		const { h, docId, runId } = await setup({
			extract: async () => {
				calls++;
				throw new ExtractionError("refusal", "Model refused");
			},
		});
		await runExtract(h, runId);
		const run = (await detail(h, docId)).latestRun;
		expect(run?.status).toBe("failed");
		expect(run?.error).toBe("Claude declined to read this photo.");
		await runExtract(h, runId);
		expect(calls).toBe(1);
	});

	test.each([
		[
			new ExtractionError(
				"rejected",
				'API rejected the request: 400 {"type":"error","request_id":"req_1"}',
			),
			"Claude could not open this file as an image. Upload the photo again as a JPEG, PNG or WebP.",
		],
		[
			new ExtractionError(
				"credentials",
				"Could not resolve authentication method. Expected one of apiKey...",
			),
			"The server's Anthropic API key is missing or was refused. Check ANTHROPIC_API_KEY.",
		],
	])(
		"a failed read stores a sentence and logs the raw error",
		async (err, sentence) => {
			const logged = spyOn(console, "error").mockImplementation(() => {});
			try {
				const { h, docId, runId } = await setup({
					extract: async () => {
						throw err;
					},
				});
				await runExtract(h, runId);
				expect((await detail(h, docId)).latestRun?.error).toBe(sentence);
				expect(logged.mock.calls.flat()).toContain(err);
			} finally {
				logged.mockRestore();
			}
		},
	);

	test("a photo too wide for Claude is sent smaller, while OCR reads the original", async () => {
		const h = shared;
		let ocrBytes: Uint8Array | undefined;
		let sent: { width?: number; mimeType?: string } = {};
		const base = createFakeExtractor();
		h.useExtractor({
			ocr: async (image, mimeType, url) => {
				ocrBytes = image;
				return base.ocr(image, mimeType, url);
			},
			extract: async (input, cfg) => {
				const { width } = await sharp(input.image).metadata();
				sent = { width, mimeType: input.mimeType };
				return base.extract(input, cfg);
			},
		});
		const wide = await sharp({
			create: { width: 9000, height: 600, channels: 3, background: "#fff" },
		})
			.png()
			.toBuffer();
		const res = await upload(
			h,
			new File([new Uint8Array(wide)], "wide.png", { type: "image/png" }),
		);
		const { document } = (await res.json()) as { document: { id: string } };
		const [run] = await h.db
			.select({ id: extractionRuns.id })
			.from(extractionRuns)
			.where(eq(extractionRuns.documentId, document.id));
		await runExtract(h, (run as { id: string }).id);
		expect(sent).toEqual({ width: 2576, mimeType: "image/jpeg" });
		expect(ocrBytes && Buffer.from(ocrBytes).equals(wide)).toBe(true);
	});

	test("worker start requeues a run left running past the job expiry", async () => {
		const h = shared;
		h.useExtractor();
		async function runningSince(minutesAgo: number) {
			const [doc] = await h.db
				.insert(documents)
				.values({
					sha256: crypto.randomUUID(),
					filename: "r.png",
					mimeType: "image/png",
					sizeBytes: 1,
				})
				.returning();
			const [run] = await h.db
				.insert(extractionRuns)
				.values({
					documentId: (doc as { id: string }).id,
					...extractConfigOf(h.deps.config),
					status: "running",
					startedAt: new Date(Date.now() - minutesAgo * 60_000),
				})
				.returning();
			return (run as { id: string }).id;
		}
		const stale = await runningSince(20);
		const live = await runningSince(1);

		await requeueStrandedRuns(h.deps);

		const statuses = await h.db
			.select({ id: extractionRuns.id, status: extractionRuns.status })
			.from(extractionRuns)
			.where(inArray(extractionRuns.id, [stale, live]));
		const statusOf = (id: string) => statuses.find((r) => r.id === id)?.status;
		expect(statusOf(stale)).toBe("queued");
		expect(statusOf(live)).toBe("running");
		const queued = await h.queuedRunIds();
		expect(queued).toContain(stale);
		expect(queued).not.toContain(live);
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
