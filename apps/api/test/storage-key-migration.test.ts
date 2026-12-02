import { afterAll, beforeAll, expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import { createTestHarness, type Harness } from "./helpers";

let h: Harness;
beforeAll(async () => {
	h = await createTestHarness();
});
afterAll(() => h.close());

async function migrate() {
	const migration = await Bun.file(
		new URL("../drizzle/0005_document_storage_key.sql", import.meta.url),
	).text();
	for (const statement of migration.split("--> statement-breakpoint"))
		await h.db.execute(sql.raw(statement));
}

test("the storage key migration keeps a photo stored under its hash readable and deletable, and is idempotent", async () => {
	const bytes = new TextEncoder().encode("stored-before-the-migration");
	await h.deps.storage.put("legacy-hash", bytes, "image/png");
	let id: string;
	try {
		await h.db.execute(sql`alter table documents drop column "storageKey"`);
		const [row] = await h.db.execute(
			sql`insert into documents (sha256, filename, "mimeType", "sizeBytes")
				values ('legacy-hash', 'r.png', 'image/png', ${bytes.byteLength})
				returning id`,
		);
		id = (row as { id: string }).id;
	} finally {
		await migrate();
	}
	await migrate();

	const file = await h.app.request(`/api/documents/${id}/file`);
	expect(file.status).toBe(200);
	expect(new Uint8Array(await file.arrayBuffer())).toEqual(bytes);

	const res = await h.app.request(`/api/documents/${id}`, { method: "DELETE" });
	expect(res.status).toBe(204);
	await h.finishCleanup();
	expect(h.blobs.has("legacy-hash")).toBe(false);
});
