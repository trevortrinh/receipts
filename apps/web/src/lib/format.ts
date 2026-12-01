import type { Category, ItemKind, RunStatus } from "@receipts/schemas";

export const CATEGORY_LABELS: Record<Category, string> = {
	meals: "Meals",
	travel: "Travel",
	lodging: "Lodging",
	vehicle: "Vehicle",
	supplies: "Supplies",
	software: "Software",
	equipment: "Equipment",
	advertising: "Advertising",
	utilities: "Utilities",
	professional_services: "Professional services",
	other: "Other",
};

export const CATEGORY_OPTIONS = Object.entries(CATEGORY_LABELS) as [
	Category,
	string,
][];

export const categoryLabel = (c: Category | "uncategorized" | null) =>
	c === null || c === "uncategorized" ? "Uncategorized" : CATEGORY_LABELS[c];

export type DisplayStatus =
	| "processing"
	| "needs_review"
	| "ready"
	| "approved"
	| "failed";

export const DISPLAY_STATUS_LABELS: Record<DisplayStatus, string> = {
	processing: "Processing",
	needs_review: "Needs review",
	ready: "Ready",
	approved: "Approved",
	failed: "Failed",
};

/** Folds the run status and approval into the one status people see. */
export function displayStatus(
	status: RunStatus,
	approved: boolean,
): DisplayStatus {
	if (status === "queued" || status === "running") return "processing";
	if (approved) return "approved";
	if (status === "failed") return "failed";
	if (status === "needs_review") return "needs_review";
	return "ready";
}

export const ITEM_KIND_LABELS: Record<ItemKind | "unclassified", string> = {
	coffee_tea: "Coffee and tea",
	alcohol: "Alcohol",
	soft_drinks: "Soft drinks",
	breakfast: "Breakfast",
	main_dish: "Main dishes",
	side_appetizer: "Sides and appetizers",
	dessert_bakery: "Dessert and bakery",
	snack: "Snacks",
	produce: "Produce",
	meat_seafood: "Meat and seafood",
	dairy_eggs: "Dairy and eggs",
	pantry: "Pantry",
	household: "Household",
	personal_care: "Personal care",
	clothing: "Clothing",
	electronics: "Electronics",
	tools_materials: "Tools and materials",
	fuel: "Fuel",
	travel_transport: "Travel and transport",
	lodging: "Lodging",
	software_service: "Software and services",
	service_fee: "Service fees",
	tax_tip_discount: "Tax, tip and discounts",
	other: "Other",
	unclassified: "Not classified",
};

/** Uploads are stored under their content hash, which says nothing to a person. */
export const isHashLike = (filename: string) =>
	/^[0-9a-f]{16,}(\.\w+)?$/i.test(filename);

export const isActive = (s: RunStatus | null | undefined) =>
	s === "queued" || s === "running";

export function formatMoney(amount: string | null, currency = "USD"): string {
	if (amount === null || amount === "") return "";
	const n = Number(amount);
	if (!Number.isFinite(n)) return amount;
	try {
		return new Intl.NumberFormat("en-US", {
			style: "currency",
			currency,
		}).format(n);
	} catch {
		return n.toFixed(2);
	}
}

/** Money in a currency, or a plain two-decimal amount when the currency was not read. */
export function formatAmount(amount: string | number, currency: string | null) {
	const value = typeof amount === "number" ? amount.toFixed(2) : amount;
	if (currency) return formatMoney(value, currency);
	return Number(value).toLocaleString("en-US", {
		minimumFractionDigits: 2,
		maximumFractionDigits: 2,
	});
}

export const plural = (n: number, one: string, many = `${one}s`) =>
	`${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

export function formatDate(iso: string | null): string {
	if (!iso) return "";
	const d = new Date(`${iso.slice(0, 10)}T00:00:00`);
	if (Number.isNaN(d.getTime())) return iso;
	return d.toLocaleDateString("en-US", {
		year: "numeric",
		month: "short",
		day: "numeric",
	});
}

export function toCents(amount: string | null | undefined): number | null {
	if (amount === null || amount === undefined || amount.trim() === "")
		return null;
	const n = Number(amount.replace(/,/g, ""));
	return Number.isFinite(n) ? Math.round(n * 100) : null;
}

export const centsToString = (c: number) => (c / 100).toFixed(2);

export function writeOffCents(
	total: string | null,
	pct: string | number | null,
): number | null {
	const cents = toCents(typeof total === "string" ? total : null);
	const p = pct === null || pct === "" ? null : Number(pct);
	if (cents === null || p === null || !Number.isFinite(p)) return null;
	return Math.round((cents * p) / 100);
}

/** The merchant when it was read, else a best guess from category and date. */
export function receiptTitle(
	r: {
		merchant: string | null;
		category: Category | null;
		purchasedOn: string | null;
	} | null,
): string | null {
	if (!r) return null;
	const merchant = r.merchant?.trim();
	if (merchant) return merchant;
	const name = r.category
		? `${CATEGORY_LABELS[r.category]} receipt`
		: "Receipt";
	return r.purchasedOn ? `${name}, ${formatDate(r.purchasedOn)}` : name;
}

export function currencySymbol(code: string): string {
	try {
		const parts = new Intl.NumberFormat("en-US", {
			style: "currency",
			currency: code,
		}).formatToParts(0);
		return parts.find((p) => p.type === "currency")?.value ?? code;
	} catch {
		return code;
	}
}
