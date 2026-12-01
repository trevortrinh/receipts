import { SQL } from "bun";
import { drizzle } from "drizzle-orm/bun-sql";
import { migrate } from "drizzle-orm/bun-sql/migrator";
import * as schema from "./schema";

export function createDb(url: string) {
	const client = new SQL(url);
	return { db: drizzle({ client, schema }), close: () => client.close() };
}

export type Db = ReturnType<typeof createDb>["db"];
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export async function runMigrations(db: Db) {
	await migrate(db, {
		migrationsFolder: new URL("../../drizzle", import.meta.url).pathname,
	});
}
