import type {
	Box,
	Category,
	CheckName,
	GroundedField,
	ItemKind,
	LineItem,
	ReceiptDto,
	ReceiptPatch,
	RunDto,
} from "@receipts/schemas";
import { useSyncExternalStore } from "react";
import { centsToString, formatMoney, toCents } from "./format";

export type FormValues = {
	merchant: string;
	purchasedOn: string;
	currency: string;
	subtotal: string;
	tax: string;
	tip: string;
	total: string;
	paymentLast4: string;
	category: Category | "";
	deductiblePct: string;
	lineItems: {
		rowId: string;
		description: string;
		quantity: string;
		amount: string;
		kind: ItemKind | null;
	}[];
};

type GroundedFormKey = Exclude<
	keyof FormValues,
	"currency" | "category" | "deductiblePct" | "lineItems"
>;

type FieldDef = {
	key: GroundedFormKey;
	label: string;
	input: "text" | "date" | "money" | "last4";
	/** Shown in the main grid; the rest live under Details. */
	primary: boolean;
};

export const GROUNDED_DEFS: Record<GroundedField, FieldDef> = {
	merchant: {
		key: "merchant",
		label: "Merchant",
		input: "text",
		primary: true,
	},
	purchased_on: {
		key: "purchasedOn",
		label: "Date",
		input: "date",
		primary: true,
	},
	subtotal: {
		key: "subtotal",
		label: "Subtotal",
		input: "money",
		primary: true,
	},
	tax: { key: "tax", label: "Tax", input: "money", primary: true },
	tip: { key: "tip", label: "Tip", input: "money", primary: true },
	total: { key: "total", label: "Total", input: "money", primary: true },
	payment_last4: {
		key: "paymentLast4",
		label: "Card last 4",
		input: "last4",
		primary: false,
	},
};

export const GROUNDED_ORDER = Object.keys(GROUNDED_DEFS) as GroundedField[];

/** OCR confidence below this reads as "hard to read". */
export const LOW_CONFIDENCE = 0.8;

export type FieldView = FieldDef & {
	name: GroundedField;
	value: string;
	/** Where the value was read. Null once the value no longer matches the read. */
	box: Box | null;
	matchedText: string | null;
	/** The value is still the model's, but OCR could not find it or read it poorly. */
	hardToRead: boolean;
};

export type FieldMap = Record<GroundedField, FieldView>;

const sameText = (a: string | null | undefined, b: string | null | undefined) =>
	(a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();

const sameAmount = (
	a: string | null | undefined,
	b: string | null | undefined,
) => {
	const x = toCents(a ?? null);
	const y = toCents(b ?? null);
	return x === null || y === null ? sameText(a, b) : x === y;
};

export function buildFieldMap(
	run: RunDto | null,
	values: FormValues,
): FieldMap {
	const entries = GROUNDED_ORDER.map((name) => {
		const def = GROUNDED_DEFS[name];
		const value = values[def.key];
		const read = run?.output?.[name] ?? null;
		const unchanged =
			read !== null &&
			(def.input === "money" ? sameAmount(value, read) : sameText(value, read));
		const g = unchanged ? (run?.grounding?.[name] ?? null) : null;
		const view: FieldView = {
			...def,
			name,
			value,
			box: g?.box ?? null,
			matchedText: g?.matched_text ?? null,
			hardToRead:
				run?.grounding != null &&
				unchanged &&
				value.trim() !== "" &&
				(g === null || g.ocr_confidence < LOW_CONFIDENCE),
		};
		return [name, view] as const;
	});
	return Object.fromEntries(entries) as FieldMap;
}

export const fieldDomId = (name: GroundedField) => `field-${name}`;

export type ItemView = {
	rowId: string;
	label: string;
	box: Box | null;
	matchedText: string | null;
};

export type ItemMap = Record<string, ItemView>;

/**
 * A row keeps the box of the read item it still matches by description and
 * amount, so edits, removals and reorders drop or keep boxes by value rather
 * than by position.
 */
export function buildItemMap(
	run: RunDto | null,
	rows: FormValues["lineItems"],
): ItemMap {
	const read = run?.output?.line_items ?? [];
	const taken = new Set<number>();
	const entries = rows.map((row, n) => {
		const at = read.findIndex(
			(li, j) =>
				!taken.has(j) &&
				li.description === row.description &&
				sameAmount(li.amount, row.amount),
		);
		if (at >= 0) taken.add(at);
		const g = at >= 0 ? (run?.itemGrounding?.[at] ?? null) : null;
		const view: ItemView = {
			rowId: row.rowId,
			label: row.description || `Item ${n + 1}`,
			box: g?.box ?? null,
			matchedText: g?.matched_text ?? null,
		};
		return [row.rowId, view] as const;
	});
	return Object.fromEntries(entries);
}

export const ITEM_ROW_ATTR = "data-item-row";
export const itemDomId = (rowId: string) => `item-${rowId}`;

/** Which line item is hovered or focused, and whether the row or its box said so. */
export type ItemFocus = { rowId: string; from: "row" | "box" } | null;

let itemFocus: ItemFocus = null;
const itemFocusListeners = new Set<() => void>();

export function setItemFocus(next: ItemFocus) {
	if (next?.rowId === itemFocus?.rowId && next?.from === itemFocus?.from)
		return;
	itemFocus = next;
	for (const listener of itemFocusListeners) listener();
}

export function useItemFocus(): ItemFocus {
	return useSyncExternalStore(
		(listener) => {
			itemFocusListeners.add(listener);
			return () => itemFocusListeners.delete(listener);
		},
		() => itemFocus,
	);
}

const str = (v: string | null | undefined) => v ?? "";

export function toFormValues(r: ReceiptDto | null): FormValues {
	return {
		merchant: str(r?.merchant),
		purchasedOn: str(r?.purchasedOn),
		currency: str(r?.currency),
		subtotal: str(r?.subtotal),
		tax: str(r?.tax),
		tip: str(r?.tip),
		total: str(r?.total),
		paymentLast4: str(r?.paymentLast4),
		category: r?.category ?? "",
		deductiblePct:
			r?.deductiblePct === null || r?.deductiblePct === undefined
				? ""
				: String(r.deductiblePct),
		lineItems: (r?.lineItems ?? []).map((li, i) => ({
			rowId: `saved-${i}`,
			description: li.description,
			quantity: li.quantity === null ? "" : String(li.quantity),
			amount: str(li.amount),
			kind: li.kind ?? null,
		})),
	};
}

/** The receipt fields a person can edit, in the shape the API stores them. */
export type ReceiptFields = Required<Omit<ReceiptPatch, "approve">>;
type FieldKey = keyof ReceiptFields;

/** Errors keyed by form field name, e.g. `total` or `lineItems[2].amount`. */
export type FieldErrors = Partial<Record<string, string>>;

type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };
const ok = <T>(value: T): Parsed<T> => ({ ok: true, value });
const bad = (error: string): Parsed<never> => ({ ok: false, error });

/** Mirrors StoredAmount in @receipts/schemas; a test keeps the two in step. */
export const AMOUNT_PATTERN = /^-?\d{1,10}(\.\d{1,2})?$/;

function parseAmount(raw: string): Parsed<string | null> {
	const s = raw
		.trim()
		.replace(/,/g, "")
		.replace(/^\p{Sc}\s*/u, "");
	if (s === "") return ok(null);
	if (!AMOUNT_PATTERN.test(s)) return bad("Enter an amount, like 12.50.");
	return ok(Number(s).toFixed(2));
}

function parsePct(raw: string): Parsed<number | null> {
	const s = raw.trim().replace(/%$/, "").trim();
	if (s === "") return ok(null);
	const n = Number(s);
	if (!Number.isFinite(n)) return bad("Enter a whole number from 0 to 100.");
	return ok(Math.min(100, Math.max(0, Math.round(n))));
}

function parseQuantity(raw: string): Parsed<number | null> {
	const s = raw.trim();
	if (s === "") return ok(null);
	const n = Number(s);
	return Number.isFinite(n) ? ok(n) : bad("Enter a number.");
}

function parsePattern(
	raw: string,
	pattern: RegExp,
	error: string,
	map: (s: string) => string = (s) => s,
): Parsed<string | null> {
	const s = raw.trim();
	if (s === "") return ok(null);
	return pattern.test(s) ? ok(map(s)) : bad(error);
}

const PARSERS: {
	[K in Exclude<FieldKey, "lineItems">]: (
		v: FormValues,
	) => Parsed<ReceiptFields[K]>;
} = {
	merchant: (v) => ok(v.merchant.trim() === "" ? null : v.merchant.trim()),
	purchasedOn: (v) =>
		parsePattern(v.purchasedOn, /^\d{4}-\d{2}-\d{2}$/, "Enter a date."),
	currency: (v) =>
		parsePattern(
			v.currency,
			/^[a-z]{3}$/i,
			"Enter a 3-letter code, like USD.",
			(s) => s.toUpperCase(),
		),
	subtotal: (v) => parseAmount(v.subtotal),
	tax: (v) => parseAmount(v.tax),
	tip: (v) => parseAmount(v.tip),
	total: (v) => parseAmount(v.total),
	paymentLast4: (v) =>
		parsePattern(v.paymentLast4, /^\d{4}$/, "Enter the last 4 digits."),
	category: (v) => ok(v.category === "" ? null : v.category),
	deductiblePct: (v) => parsePct(v.deductiblePct),
};

/**
 * Parses the form into stored values. A field that does not parse is left out
 * and its message goes in `errors`; line items go in only when every row parses.
 */
export function parseForm(v: FormValues): {
	fields: Partial<ReceiptFields>;
	errors: FieldErrors;
} {
	const fields: Partial<Record<FieldKey, unknown>> = {};
	const errors: FieldErrors = {};
	for (const [key, parse] of Object.entries(PARSERS)) {
		const r = parse(v);
		if (r.ok) fields[key as FieldKey] = r.value;
		else errors[key] = r.error;
	}
	const items: LineItem[] = [];
	v.lineItems.forEach((li, i) => {
		const quantity = parseQuantity(li.quantity);
		const amount = parseAmount(li.amount);
		if (!quantity.ok) errors[`lineItems[${i}].quantity`] = quantity.error;
		if (!amount.ok) errors[`lineItems[${i}].amount`] = amount.error;
		if (quantity.ok && amount.ok)
			items.push({
				description: li.description,
				quantity: quantity.value,
				amount: amount.value,
				kind: li.kind,
			});
	});
	if (items.length === v.lineItems.length) fields.lineItems = items;
	return { fields: fields as Partial<ReceiptFields>, errors };
}

/** The stored values that differ between what the server has and the form. */
export function diffForm(saved: FormValues, draft: FormValues): ReceiptPatch {
	const before = parseForm(saved).fields;
	const after = parseForm(draft).fields;
	const patch: Partial<Record<FieldKey, unknown>> = {};
	for (const key of Object.keys(after) as FieldKey[]) {
		if (JSON.stringify(before[key]) !== JSON.stringify(after[key]))
			patch[key] = after[key];
	}
	return patch as ReceiptPatch;
}

const tidied =
	<T>(parse: (raw: string) => Parsed<T | null>) =>
	(raw: string) => {
		const r = parse(raw);
		return r.ok ? (r.value === null ? "" : String(r.value)) : raw;
	};

/** How a committed value reads back once stored: two decimals, upper-case codes, clamped percents. Unparseable input stays as typed. */
export const tidy = {
	amount: tidied(parseAmount),
	pct: tidied(parsePct),
	currency: tidied((raw) =>
		parsePattern(raw, /^[a-z]{3}$/i, "", (s) => s.toUpperCase()),
	),
};

const itemKey = (li: FormValues["lineItems"][number]) =>
	JSON.stringify([li.description, li.quantity, li.amount, li.kind]);

/**
 * Takes the server's values for every field the person has not changed since
 * the last sync, and keeps their unsaved edits. Fields are compared as the
 * values they store, so "2.0" typed and "2" from the server are the same and
 * the form keeps what was typed. A field that does not parse has no stored
 * value and is compared as text.
 */
export function mergeServer(
	synced: FormValues,
	draft: FormValues,
	server: FormValues,
): { values: FormValues; changed: (keyof FormValues)[] } {
	const stored = {
		synced: parseForm(synced).fields,
		draft: parseForm(draft).fields,
		server: parseForm(server).fields,
	};
	const text = (v: FormValues, key: keyof FormValues) =>
		key === "lineItems" ? v.lineItems.map(itemKey).join() : v[key];
	const same = (key: keyof FormValues, other: "synced" | "server") => {
		const [a, b] = [stored.draft, stored[other]];
		const sides = { synced, server };
		return key in a && key in b
			? JSON.stringify(a[key]) === JSON.stringify(b[key])
			: text(draft, key) === text(sides[other], key);
	};
	const values = { ...draft };
	const changed: (keyof FormValues)[] = [];
	for (const key of Object.keys(server) as (keyof FormValues)[]) {
		if (!same(key, "synced") || same(key, "server")) continue;
		(values as Record<string, unknown>)[key] = server[key];
		changed.push(key);
	}
	return { values, changed };
}

const USUAL_PCT: Record<Category, number | null> = {
	meals: 50,
	travel: 100,
	lodging: 100,
	vehicle: null,
	supplies: 100,
	software: 100,
	equipment: 100,
	advertising: 100,
	utilities: 100,
	professional_services: 100,
	other: 100,
};

/** The share usually deductible for a category. Vehicles depend on business miles, so none. */
export const usualDeductiblePct = (category: Category | "") =>
	category === "" ? null : USUAL_PCT[category];

export type Issue = { check: CheckName; text: string };

const CHECK_LABELS: Record<CheckName, string> = {
	line_items_match_subtotal: "Items add up to the subtotal",
	subtotal_tax_tip_match_total: "Subtotal, tax and tip add up to the total",
	tip_shown_but_missing: "Tip read when the slip shows one",
	total_present: "Total found",
	date_present: "Date found",
};

export const CHECK_ORDER = Object.keys(CHECK_LABELS) as CheckName[];
export const checkLabel = (c: CheckName) => CHECK_LABELS[c];

/**
 * The extraction checks, run on the values in the form so a fix clears them
 * as soon as it is typed. Mirrors packages/extractor/src/checks.ts. The tip
 * check needs the OCR text, so it keeps the run's verdict until a tip is set.
 */
export function reviewIssues(v: FormValues, run: RunDto | null): Issue[] {
	const { fields } = parseForm(v);
	const money = (c: number) =>
		formatMoney(centsToString(c), fields.currency ?? "USD");
	const cents = (s: string | null | undefined) => toCents(s ?? null);
	const issues: Issue[] = [];
	const sub = cents(fields.subtotal);
	const total = cents(fields.total);

	if (sub !== null && total !== null) {
		const sum = sub + (cents(fields.tax) ?? 0) + (cents(fields.tip) ?? 0);
		if (sum !== total)
			issues.push({
				check: "subtotal_tax_tip_match_total",
				text: `Subtotal, tax and tip add up to ${money(sum)}, not the ${money(total)} total.`,
			});
	}
	const items = fields.lineItems ?? [];
	if (
		sub !== null &&
		items.length > 0 &&
		items.every((li) => li.amount !== null)
	) {
		const sum = items.reduce((acc, li) => acc + (cents(li.amount) ?? 0), 0);
		if (sum !== sub)
			issues.push({
				check: "line_items_match_subtotal",
				text: `Items add up to ${money(sum)}, not the ${money(sub)} subtotal.`,
			});
	}
	if (
		run?.failedChecks.includes("tip_shown_but_missing") &&
		v.tip.trim() === ""
	)
		issues.push({
			check: "tip_shown_but_missing",
			text: "The slip has tip lines, but no tip was read. Check whether one was written in.",
		});
	if (total === null)
		issues.push({
			check: "total_present",
			text: "There is no total yet. Add it from the photo.",
		});
	if (!fields.purchasedOn)
		issues.push({
			check: "date_present",
			text: "There is no date yet. Add it from the photo.",
		});
	return issues;
}
