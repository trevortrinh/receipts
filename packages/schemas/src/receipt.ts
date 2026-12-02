import { z } from "zod";

export const CATEGORIES = [
	"meals",
	"travel",
	"lodging",
	"vehicle",
	"supplies",
	"software",
	"equipment",
	"advertising",
	"utilities",
	"professional_services",
	"other",
] as const;
export const Category = z.enum(CATEGORIES);
export type Category = z.infer<typeof Category>;

export const ITEM_KINDS = [
	"coffee_tea",
	"alcohol",
	"soft_drinks",
	"breakfast",
	"main_dish",
	"side_appetizer",
	"dessert_bakery",
	"snack",
	"produce",
	"meat_seafood",
	"dairy_eggs",
	"pantry",
	"household",
	"personal_care",
	"clothing",
	"electronics",
	"tools_materials",
	"fuel",
	"travel_transport",
	"lodging",
	"software_service",
	"service_fee",
	"tax_tip_discount",
	"other",
] as const;
export const ItemKind = z.enum(ITEM_KINDS);
export type ItemKind = z.infer<typeof ItemKind>;

const amount = z
	.string()
	.describe("Decimal amount as printed, without currency symbol, e.g. 17.11");

/** The amount format the receipts table stores: numeric(12, 2), so at most 10 integer digits. */
export const StoredAmount = z.string().regex(/^-?\d{1,10}(\.\d{1,2})?$/);

/** The years a receipt can be dated in. The report takes the same range. */
export const MIN_RECEIPT_YEAR = 1900;
export const MAX_RECEIPT_YEAR = 2200;

/** A purchase date the receipts table stores: an ISO date in a year the report can open. */
export const StoredDate = z.iso.date().refine((date) => {
	const year = Number(date.slice(0, 4));
	return year >= MIN_RECEIPT_YEAR && year <= MAX_RECEIPT_YEAR;
}, `the year must be from ${MIN_RECEIPT_YEAR} to ${MAX_RECEIPT_YEAR}`);

export const LineItem = z.object({
	description: z.string(),
	quantity: z.number().nullable(),
	amount: amount.nullable(),
	kind: ItemKind.nullable(),
});
export type LineItem = z.infer<typeof LineItem>;

export const Receipt = z.object({
	merchant: z.string().nullable(),
	purchased_on: z.string().nullable().describe("ISO date YYYY-MM-DD"),
	currency: z.string().nullable().describe("ISO 4217 code, e.g. USD"),
	subtotal: amount.nullable(),
	tax: amount.nullable(),
	tip: amount.nullable(),
	total: amount.nullable(),
	payment_last4: z.string().nullable(),
	category: Category.nullable(),
	line_items: z.array(LineItem),
});
export type Receipt = z.infer<typeof Receipt>;

export const GROUNDED_FIELDS = [
	"merchant",
	"purchased_on",
	"subtotal",
	"tax",
	"tip",
	"total",
	"payment_last4",
] as const satisfies readonly (keyof Receipt)[];
export type GroundedField = (typeof GROUNDED_FIELDS)[number];
