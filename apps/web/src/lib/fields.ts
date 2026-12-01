import type {
	Box,
	Category,
	GroundedField,
	Grounding,
	ItemKind,
	LineItem,
	ReceiptDto,
	ReceiptPatch,
	RunDto,
} from "@receipts/schemas";
import { useSyncExternalStore } from "react";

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
		primary: false,
	},
	tax: { key: "tax", label: "Tax", input: "money", primary: false },
	tip: { key: "tip", label: "Tip", input: "money", primary: false },
	total: { key: "total", label: "Total", input: "money", primary: true },
	payment_last4: {
		key: "paymentLast4",
		label: "Card last 4",
		input: "last4",
		primary: false,
	},
};

export const GROUNDED_ORDER = Object.keys(GROUNDED_DEFS) as GroundedField[];

export type FieldView = FieldDef & {
	name: GroundedField;
	value: string;
	box: Box | null;
	matchedText: string | null;
};

export type FieldMap = Record<GroundedField, FieldView>;

export function buildFieldMap(
	grounding: Grounding | null,
	values: FormValues,
): FieldMap {
	const entries = GROUNDED_ORDER.map((name) => {
		const def = GROUNDED_DEFS[name];
		const g = grounding?.[name] ?? null;
		const view: FieldView = {
			...def,
			name,
			value: values[def.key],
			box: g?.box ?? null,
			matchedText: g?.matched_text ?? null,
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
 * Saved rows get the id `saved-<index>` (see toFormValues), and that index is
 * also the item's position in the run's output. A human edit can reshuffle the
 * saved items, so a row keeps its box only while both lists agree on it.
 */
export function buildItemMap(
	run: RunDto | null,
	saved: ReceiptDto | null,
	rows: FormValues["lineItems"],
): ItemMap {
	const entries = rows.map((row, n) => {
		const index = /^saved-(\d+)$/.exec(row.rowId)?.[1];
		const at = index === undefined ? -1 : Number(index);
		const same =
			at >= 0 &&
			run?.output?.line_items[at]?.description ===
				saved?.lineItems[at]?.description;
		const g = same ? (run?.itemGrounding?.[at] ?? null) : null;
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
const orNull = (v: string) => (v.trim() === "" ? null : v.trim());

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

export function toPatch(v: FormValues, approve: boolean): ReceiptPatch {
	const lineItems: LineItem[] = v.lineItems.map((li) => ({
		description: li.description,
		quantity: li.quantity.trim() === "" ? null : Number(li.quantity),
		amount: orNull(li.amount),
		kind: li.kind,
	}));
	const pct = orNull(v.deductiblePct);
	return {
		merchant: orNull(v.merchant),
		purchasedOn: orNull(v.purchasedOn),
		currency: orNull(v.currency)?.toUpperCase() ?? null,
		subtotal: orNull(v.subtotal),
		tax: orNull(v.tax),
		tip: orNull(v.tip),
		total: orNull(v.total),
		paymentLast4: orNull(v.paymentLast4),
		category: v.category === "" ? null : v.category,
		deductiblePct: pct === null ? null : Number(pct),
		lineItems,
		...(approve ? { approve: true } : {}),
	};
}
