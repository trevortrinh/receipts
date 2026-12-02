import type { DocumentSummaryDto } from "@receipts/schemas";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { api } from "./api";
import { type DisplayStatus, displayStatus, isActive } from "./format";

/**
 * The receipts list and the review page walk the same queue: every receipt,
 * or one status, in one order. Both routes carry the status in `?filter=`.
 */
export type QueueFilter = "all" | DisplayStatus;

export type QueueSearch = { filter?: DisplayStatus };

/** Work that needs a person comes first, finished work last. */
const STATUS_ORDER: DisplayStatus[] = [
	"processing",
	"needs_review",
	"failed",
	"ready",
	"approved",
];

export const QUEUE_ORDER_LABEL =
	"In progress and needs review first, then newest purchase first.";

const isStatus = (v: unknown): v is DisplayStatus =>
	STATUS_ORDER.includes(v as DisplayStatus);

export function validateQueueSearch(
	search: Record<string, unknown>,
): QueueSearch {
	return isStatus(search.filter) ? { filter: search.filter } : {};
}

export const statusOf = (d: DocumentSummaryDto) =>
	displayStatus(d.status, Boolean(d.receipt?.reviewedAt));

const dayOf = (d: DocumentSummaryDto) =>
	d.receipt?.purchasedOn ?? d.createdAt.slice(0, 10);

export function orderQueue(
	docs: readonly DocumentSummaryDto[],
	filter: QueueFilter = "all",
): DocumentSummaryDto[] {
	return docs
		.filter((d) => filter === "all" || statusOf(d) === filter)
		.map((d) => ({ d, rank: STATUS_ORDER.indexOf(statusOf(d)) }))
		.sort(
			(a, b) =>
				a.rank - b.rank ||
				dayOf(b.d).localeCompare(dayOf(a.d)) ||
				b.d.createdAt.localeCompare(a.d.createdAt),
		)
		.map(({ d }) => d);
}

export function neighbours(ids: readonly string[], id: string) {
	const i = ids.indexOf(id);
	return {
		prevId: i > 0 ? ids[i - 1] : undefined,
		nextId: i >= 0 ? ids[i + 1] : undefined,
	};
}

const NO_DOCS: DocumentSummaryDto[] = [];

/**
 * Every receipt plus the ordered, filtered queue. Polls fast while any is
 * still being read, and slowly otherwise so uploads from elsewhere show up.
 */
export function useReceiptQueue(filter: QueueFilter = "all") {
	const query = useQuery({
		queryKey: ["documents"],
		queryFn: api.listDocuments,
		refetchInterval: (q) =>
			q.state.data?.some((d) => isActive(d.status)) ? 1500 : 10_000,
	});
	const all = query.data ?? NO_DOCS;
	const rows = useMemo(() => orderQueue(all, filter), [all, filter]);
	const ids = useMemo(() => rows.map((d) => d.id), [rows]);
	return { ...query, all, rows, ids };
}
