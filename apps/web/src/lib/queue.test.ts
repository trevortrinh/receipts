import { describe, expect, test } from "bun:test";
import type { DocumentSummaryDto, RunStatus } from "@receipts/schemas";
import { neighbours, orderQueue, validateQueueSearch } from "./queue";

function doc(
	id: string,
	status: RunStatus,
	opts: { on?: string; approved?: boolean; uploaded?: string } = {},
): DocumentSummaryDto {
	return {
		id,
		filename: `${id}.jpg`,
		createdAt: opts.uploaded ?? "2026-11-30T12:00:00.000Z",
		status,
		receipt:
			status === "queued" || status === "running"
				? null
				: {
						merchant: id,
						purchasedOn: opts.on ?? null,
						currency: "USD",
						total: "10.00",
						category: null,
						editedAt: null,
						reviewedAt: opts.approved ? "2026-11-30T13:00:00.000Z" : null,
					},
	};
}

const ids = (docs: DocumentSummaryDto[]) => docs.map((d) => d.id);

describe("orderQueue", () => {
	const docs = [
		doc("approved-new", "succeeded", { on: "2026-11-29", approved: true }),
		doc("ready-old", "succeeded", { on: "2026-10-01" }),
		doc("review-old", "needs_review", { on: "2026-09-01" }),
		doc("failed", "failed"),
		doc("ready-new", "succeeded", { on: "2026-11-20" }),
		doc("reading", "running"),
		doc("review-new", "needs_review", { on: "2026-11-01" }),
	];

	test("puts work that needs a person first, then newest purchase first", () => {
		expect(ids(orderQueue(docs))).toEqual([
			"reading",
			"review-new",
			"review-old",
			"failed",
			"ready-new",
			"ready-old",
			"approved-new",
		]);
	});

	test("keeps the same order inside one status", () => {
		expect(ids(orderQueue(docs, "ready"))).toEqual(["ready-new", "ready-old"]);
		expect(ids(orderQueue(docs, "approved"))).toEqual(["approved-new"]);
	});

	test("orders receipts without a date by upload time", () => {
		const undated = [
			doc("first", "needs_review", { uploaded: "2026-11-01T00:00:00.000Z" }),
			doc("second", "needs_review", { uploaded: "2026-11-02T00:00:00.000Z" }),
		];
		expect(ids(orderQueue(undated))).toEqual(["second", "first"]);
	});
});

test("neighbours walks the queue and stops at the ends", () => {
	const queue = ["a", "b", "c"];
	expect(neighbours(queue, "b")).toEqual({ prevId: "a", nextId: "c" });
	expect(neighbours(queue, "a")).toEqual({ prevId: undefined, nextId: "b" });
	expect(neighbours(queue, "c")).toEqual({ prevId: "b", nextId: undefined });
	expect(neighbours(queue, "gone")).toEqual({
		prevId: undefined,
		nextId: undefined,
	});
});

test("validateQueueSearch keeps only a known status", () => {
	expect(validateQueueSearch({ filter: "needs_review" })).toEqual({
		filter: "needs_review",
	});
	expect(validateQueueSearch({ filter: "all" })).toEqual({});
	expect(validateQueueSearch({ filter: "bogus" })).toEqual({});
	expect(validateQueueSearch({})).toEqual({});
});
