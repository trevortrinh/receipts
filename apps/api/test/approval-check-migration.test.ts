import { afterAll, beforeAll, expect, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { documents, receipts } from "../src/db/schema";
import { createTestHarness, type Harness } from "./helpers";

let h: Harness;
beforeAll(async () => {
	h = await createTestHarness();
});
afterAll(() => h.close());

async function migrate() {
	const migration = await Bun.file(
		new URL(
			"../drizzle/0006_approved_receipts_have_date_and_total.sql",
			import.meta.url,
		),
	).text();
	// As the migrator does: every statement in one transaction.
	await h.db.transaction(async (tx) => {
		for (const statement of migration.split("--> statement-breakpoint"))
			await tx.execute(sql.raw(statement));
	});
}

async function addReceipt(
	n: number,
	values: Partial<typeof receipts.$inferInsert>,
) {
	const [doc] = await h.db
		.insert(documents)
		.values({
			sha256: `check-${n}`,
			filename: "r.png",
			mimeType: "image/png",
			sizeBytes: 1,
		})
		.returning({ id: documents.id });
	const documentId = (doc as { id: string }).id;
	await h.db
		.insert(receipts)
		.values({ documentId, reviewedAt: new Date(), ...values });
	return documentId;
}

const reviewedAt = async (documentId: string) =>
	(
		await h.db
			.select({ reviewedAt: receipts.reviewedAt })
			.from(receipts)
			.where(eq(receipts.documentId, documentId))
	)[0]?.reviewedAt;

test("the approval check migration sends approved receipts without a date or total back to review, and is idempotent", async () => {
	let ids: string[];
	await h.db.execute(
		sql`alter table receipts drop constraint if exists receipts_approved_has_date_and_total`,
	);
	try {
		ids = [
			await addReceipt(1, { purchasedOn: "2026-01-01", total: "1.00" }),
			await addReceipt(2, { purchasedOn: "2026-01-01", total: null }),
			await addReceipt(3, { purchasedOn: null, total: "1.00" }),
		];
	} finally {
		await migrate();
	}
	await migrate();

	const [kept, noTotal, noDate] = ids;
	expect(await reviewedAt(kept as string)).not.toBeNull();
	expect(await reviewedAt(noTotal as string)).toBeNull();
	expect(await reviewedAt(noDate as string)).toBeNull();
});
