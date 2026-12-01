import type { ReportDto } from "@receipts/schemas";
import { sql } from "drizzle-orm";
import type { Db } from "./db/client";
import { receipts } from "./db/schema";

const cents = (money: string) => Math.round(Number(money) * 100);
const money = (c: number) => (c / 100).toFixed(2);

export async function buildReport(db: Db, year: number): Promise<ReportDto> {
	const rows = await db
		.select({
			category: receipts.category,
			count: sql<number>`count(*)::int`,
			total: sql<string>`coalesce(sum(${receipts.total}), 0)::numeric(14,2)::text`,
			writeOff: sql<string>`coalesce(round(sum(${receipts.total} * ${receipts.deductiblePct} / 100.0), 2), 0)::numeric(14,2)::text`,
			undecidedCount: sql<number>`(count(*) filter (where ${receipts.deductiblePct} is null))::int`,
		})
		.from(receipts)
		.where(sql`extract(year from ${receipts.purchasedOn}) = ${year}`)
		.groupBy(receipts.category)
		.orderBy(receipts.category);

	const out: ReportDto["rows"] = rows.map((r) => ({
		category: r.category ?? "uncategorized",
		count: r.count,
		total: r.total,
		writeOff: r.writeOff,
		undecidedCount: r.undecidedCount,
	}));
	const totalWriteOff = out.reduce((sum, r) => sum + cents(r.writeOff), 0);
	return { year, rows: out, totalWriteOff: money(totalWriteOff) };
}
