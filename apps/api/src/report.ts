import type { ReportDto, ReportRowDto } from "@receipts/schemas";
import { isNull, sql } from "drizzle-orm";
import type { Db } from "./db/client";
import { receipts } from "./db/schema";

const cents = (money: string) => Math.round(Number(money) * 100);
const money = (c: number) => (c / 100).toFixed(2);

export async function buildReport(db: Db, year: number): Promise<ReportDto> {
	const [rows, [undated]] = await Promise.all([
		db
			.select({
				currency: receipts.currency,
				category: receipts.category,
				count: sql<number>`count(*)::int`,
				total: sql<string>`coalesce(sum(${receipts.total}), 0)::numeric(14,2)::text`,
				writeOff: sql<string>`coalesce(round(sum(${receipts.total} * ${receipts.deductiblePct} / 100.0), 2), 0)::numeric(14,2)::text`,
				undecidedCount: sql<number>`(count(*) filter (where ${receipts.deductiblePct} is null))::int`,
			})
			.from(receipts)
			.where(sql`extract(year from ${receipts.purchasedOn}) = ${year}`)
			.groupBy(receipts.currency, receipts.category)
			.orderBy(sql`${receipts.currency} nulls last`, receipts.category),
		db
			.select({ count: sql<number>`count(*)::int` })
			.from(receipts)
			.where(isNull(receipts.purchasedOn)),
	]);

	const byCurrency = new Map<string | null, ReportRowDto[]>();
	for (const { currency, category, ...r } of rows) {
		const group = byCurrency.get(currency) ?? [];
		group.push({ category: category ?? "uncategorized", ...r });
		byCurrency.set(currency, group);
	}
	const currencies = [...byCurrency].map(([currency, group]) => ({
		currency,
		rows: group,
		totalWriteOff: money(group.reduce((sum, r) => sum + cents(r.writeOff), 0)),
	}));
	return { year, currencies, undatedCount: undated?.count ?? 0 };
}
