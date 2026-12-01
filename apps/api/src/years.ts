import { isNotNull, type SQL, sql } from "drizzle-orm";
import type { Db } from "./db/client";
import { receipts } from "./db/schema";

export const inYear = (year: number): SQL =>
	sql`extract(year from ${receipts.purchasedOn}) = ${year}`;

/** Years with at least one dated receipt, newest first. */
export async function receiptYears(db: Db): Promise<number[]> {
	const year = sql<number>`extract(year from ${receipts.purchasedOn})::int`;
	const rows = await db
		.selectDistinct({ year })
		.from(receipts)
		.where(isNotNull(receipts.purchasedOn))
		.orderBy(sql`1 desc`);
	return rows.map((r) => r.year);
}
