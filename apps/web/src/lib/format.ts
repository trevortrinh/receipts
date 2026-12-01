import type { Category, RunStatus } from "@receipts/schemas";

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

export const STATUS_LABELS: Record<RunStatus, string> = {
	queued: "Queued",
	running: "Running",
	succeeded: "Extracted",
	needs_review: "Needs review",
	failed: "Failed",
};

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
