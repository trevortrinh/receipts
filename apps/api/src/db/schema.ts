import type {
	CheckName,
	Effort,
	Grounding,
	ItemGrounding,
	LineItem,
	OcrResult,
	Receipt,
	RunStatus,
} from "@receipts/schemas";
import { CATEGORIES, EFFORTS, RUN_STATUSES } from "@receipts/schemas";
import { sql } from "drizzle-orm";
import {
	check,
	date,
	integer,
	jsonb,
	numeric,
	pgEnum,
	pgTable,
	text,
	timestamp,
	uniqueIndex,
	uuid,
} from "drizzle-orm/pg-core";

export const runStatus = pgEnum("run_status", RUN_STATUSES);
export const effort = pgEnum("effort", EFFORTS);
export const category = pgEnum("category", CATEGORIES);

/** A fresh object key for one document's photo. */
export const newStorageKey = () => `doc/${crypto.randomUUID()}`;

export const documents = pgTable("documents", {
	id: uuid().primaryKey().defaultRandom(),
	/** Finds a duplicate upload. It does not name the stored object. */
	sha256: text().notNull().unique(),
	/** The photo's object key. No two documents share one, so removing a deleted document's object cannot remove another document's photo. Rows from before this column keep their hash as the key. */
	storageKey: text().notNull().unique().$defaultFn(newStorageKey),
	filename: text().notNull(),
	mimeType: text().notNull(),
	sizeBytes: integer().notNull(),
	docType: text().notNull().default("receipt"),
	ocr: jsonb().$type<OcrResult>(),
	createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

export const extractionRuns = pgTable(
	"extraction_runs",
	{
		id: uuid().primaryKey().defaultRandom(),
		documentId: uuid()
			.notNull()
			.references(() => documents.id, { onDelete: "cascade" }),
		model: text().notNull(),
		effort: effort().notNull().$type<Effort>(),
		promptVersion: text().notNull(),
		status: runStatus().notNull().default("queued").$type<RunStatus>(),
		output: jsonb().$type<Receipt>(),
		grounding: jsonb().$type<Grounding>(),
		itemGrounding: jsonb().$type<ItemGrounding>(),
		failedChecks: jsonb()
			.$type<CheckName[]>()
			.notNull()
			.default(sql`'[]'::jsonb`),
		error: text(),
		inputTokens: integer(),
		outputTokens: integer(),
		traceId: text(),
		createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
		/** When the run was last queued. A rerun of the same config moves it, so the latest run orders by it. */
		queuedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
		/** When the latest attempt began. */
		startedAt: timestamp({ withTimezone: true }),
		/** Counts claims and requeues. An attempt writes only while this still holds the value it claimed. */
		attempt: integer().notNull().default(0),
		/** The pg-boss job that holds the run while it is running. A retry of that job resumes the run. */
		claimedBy: uuid(),
		finishedAt: timestamp({ withTimezone: true }),
	},
	(t) => [
		uniqueIndex("extraction_runs_identity").on(
			t.documentId,
			t.model,
			t.effort,
			t.promptVersion,
		),
	],
);

export const receipts = pgTable(
	"receipts",
	{
		id: uuid().primaryKey().defaultRandom(),
		documentId: uuid()
			.notNull()
			.unique()
			.references(() => documents.id, { onDelete: "cascade" }),
		merchant: text(),
		purchasedOn: date(),
		currency: text(),
		subtotal: numeric({ precision: 12, scale: 2 }),
		tax: numeric({ precision: 12, scale: 2 }),
		tip: numeric({ precision: 12, scale: 2 }),
		total: numeric({ precision: 12, scale: 2 }),
		paymentLast4: text(),
		category: category(),
		lineItems: jsonb().$type<LineItem[]>().notNull().default(sql`'[]'::jsonb`),
		deductiblePct: integer(),
		/** Set when a person saves a change. Extraction fills only empty fields after that, except on an explicit rerun before approval. */
		editedAt: timestamp({ withTimezone: true }),
		reviewedAt: timestamp({ withTimezone: true }),
		updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
	},
	(t) => [
		check(
			"receipts_approved_has_date_and_total",
			sql`${t.reviewedAt} is null or (${t.purchasedOn} is not null and ${t.total} is not null)`,
		),
	],
);
