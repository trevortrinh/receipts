import type { Category, RunStatus } from "@receipts/schemas";

// Typed as Record so adding a category to the contract fails typecheck here.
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
