import type {
	ReportCurrencyDto,
	ReportDto,
	ReportRowDto,
	RunStatus,
} from "@receipts/schemas";
import { and, isNotNull, isNull, sql } from "drizzle-orm";
import type { Db } from "./db/client";
import { extractionRuns, receipts } from "./db/schema";
import { inYear, receiptYears } from "./years";

const cents = (money: string) => Math.round(Number(money) * 100);
const money = (c: number) => (c / 100).toFixed(2);

// Qualified by hand: drizzle drops table names inside selected fields, which
// would turn the correlation into "documentId" = "documentId".
const latestRunStatus = sql<RunStatus>`(
	select ${extractionRuns.status} from ${extractionRuns}
	where ${extractionRuns.documentId} = ${receipts}.${sql.identifier(receipts.documentId.name)}
	order by ${extractionRuns.queuedAt} desc limit 1
)`;

export async function buildReport(db: Db, year: number): Promise<ReportDto> {
	const [rows, waiting, [undated], years] = await Promise.all([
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
			.where(and(inYear(year), isNotNull(receipts.reviewedAt)))
			.groupBy(receipts.currency, receipts.category)
			.orderBy(sql`${receipts.currency} nulls last`, receipts.category),
		db
			.select({ status: latestRunStatus, count: sql<number>`count(*)::int` })
			.from(receipts)
			.where(and(inYear(year), isNull(receipts.reviewedAt)))
			.groupBy(sql`1`)
			.orderBy(sql`2 desc`, sql`1`),
		db
			.select({ count: sql<number>`count(*)::int` })
			.from(receipts)
			.where(isNull(receipts.purchasedOn)),
		receiptYears(db),
	]);

	const byCurrency = new Map<string | null, ReportRowDto[]>();
	for (const { currency, category, ...r } of rows) {
		const group = byCurrency.get(currency) ?? [];
		group.push({ category: category ?? "uncategorized", ...r });
		byCurrency.set(currency, group);
	}
	const sum = (group: ReportRowDto[], key: "total" | "writeOff") =>
		money(group.reduce((c, r) => c + cents(r[key]), 0));
	const currencies = [...byCurrency].map(
		([currency, group]): ReportCurrencyDto => ({
			currency,
			rows: group,
			count: group.reduce((n, r) => n + r.count, 0),
			total: sum(group, "total"),
			totalWriteOff: sum(group, "writeOff"),
		}),
	);
	return {
		year,
		currencies,
		waiting,
		undatedCount: undated?.count ?? 0,
		years,
	};
}
