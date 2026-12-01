import { parseCents } from "@receipts/extractor";
import type {
	InsightItemDto,
	InsightKindRowDto,
	InsightMerchantDto,
	InsightsCurrencyDto,
	InsightsDto,
	LineItem,
} from "@receipts/schemas";
import { and, isNotNull } from "drizzle-orm";
import type { Db } from "./db/client";
import { receipts } from "./db/schema";
import { inYear, receiptYears } from "./years";

const TOP_N = 10;

export type InsightReceipt = {
	merchant: string | null;
	currency: string | null;
	total: string | null;
	lineItems: LineItem[];
};

const cents = (value: string | null) =>
	value === null ? 0 : (parseCents(value) ?? 0);
const money = (c: number) => (c / 100).toFixed(2);

export function normalizeName(text: string): string {
	return text
		.normalize("NFKD")
		.replace(/\p{M}/gu, "")
		.toLowerCase()
		.replace(/\s+/g, " ")
		.replace(/[\s.,;:!?*#'"-]+$/u, "")
		.trim();
}

type Tally = { label: string; count: number; cents: number };

function bump(map: Map<string, Tally>, key: string, label: string, c: number) {
	const t = map.get(key) ?? { label, count: 0, cents: 0 };
	t.count += 1;
	t.cents += c;
	map.set(key, t);
}

function top<T extends Tally>(map: Map<string, T>, by: "count" | "cents"): T[] {
	return [...map.entries()]
		.sort(
			([ka, a], [kb, b]) =>
				b[by] - a[by] || b.cents - a.cents || ka.localeCompare(kb),
		)
		.slice(0, TOP_N)
		.map(([, t]) => t);
}

function summarizeCurrency(
	currency: string | null,
	rows: InsightReceipt[],
): InsightsCurrencyDto {
	const kinds = new Map<string, Tally>();
	const items = new Map<string, Tally>();
	const merchants = new Map<string, Tally>();
	let itemCount = 0;
	let spend = 0;
	let itemSpend = 0;
	let itemizedReceiptCount = 0;

	for (const r of rows) {
		spend += cents(r.total);
		if (r.lineItems.length > 0) itemizedReceiptCount += 1;
		if (r.merchant !== null) {
			const key = normalizeName(r.merchant);
			if (key !== "") bump(merchants, key, r.merchant.trim(), cents(r.total));
		}
		for (const li of r.lineItems) {
			itemCount += 1;
			const c = cents(li.amount);
			itemSpend += c;
			// Rows extracted before kinds existed have no kind field.
			bump(kinds, li.kind ?? "unclassified", li.kind ?? "unclassified", c);
			const name = normalizeName(li.description);
			if (li.kind !== "tax_tip_discount" && name !== "") {
				bump(items, name, name, c);
			}
		}
	}

	const byKind: InsightKindRowDto[] = [...kinds.entries()]
		.sort(([ka, a], [kb, b]) => b.cents - a.cents || ka.localeCompare(kb))
		.map(([, t]) => ({
			kind: t.label as InsightKindRowDto["kind"],
			itemCount: t.count,
			spend: money(t.cents),
		}));
	const toItem = (t: Tally): InsightItemDto => ({
		name: t.label,
		count: t.count,
		spend: money(t.cents),
	});
	const topMerchants: InsightMerchantDto[] = top(merchants, "cents").map(
		(t) => ({
			merchant: t.label,
			receiptCount: t.count,
			spend: money(t.cents),
		}),
	);

	return {
		currency,
		receiptCount: rows.length,
		itemCount,
		spend: money(spend),
		itemSpend: money(itemSpend),
		itemizedReceiptCount,
		byKind,
		topItemsByCount: top(items, "count").map(toItem),
		topItemsBySpend: top(items, "cents").map(toItem),
		topMerchants,
	};
}

export function buildInsightsFrom(
	year: number,
	rows: InsightReceipt[],
	years: number[],
): InsightsDto {
	const byCurrency = new Map<string | null, InsightReceipt[]>();
	for (const r of rows) {
		byCurrency.set(r.currency, [...(byCurrency.get(r.currency) ?? []), r]);
	}
	const currencies = [...byCurrency.entries()]
		.sort(([a], [b]) => (a ?? "￿").localeCompare(b ?? "￿"))
		.map(([currency, group]) => summarizeCurrency(currency, group));
	return { year, currencies, years };
}

export async function buildInsights(
	db: Db,
	year: number,
): Promise<InsightsDto> {
	const [rows, years] = await Promise.all([
		db
			.select({
				merchant: receipts.merchant,
				currency: receipts.currency,
				total: receipts.total,
				lineItems: receipts.lineItems,
			})
			.from(receipts)
			.where(and(inYear(year), isNotNull(receipts.reviewedAt))),
		receiptYears(db),
	]);
	return buildInsightsFrom(year, rows, years);
}
