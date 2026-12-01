import type { CheckName, Receipt } from "@receipts/schemas";
import { parseCents } from "./normalize";

type Check = (receipt: Receipt) => boolean;

function cents(value: string | null): number | null {
	return value === null ? null : parseCents(value);
}

// A check that lacks the inputs to run passes. Missing fields are reported by the presence checks.
const CHECKS: Record<CheckName, Check> = {
	total_present: (r) => r.total !== null && cents(r.total) !== null,
	date_present: (r) => r.purchased_on !== null,
	line_items_match_subtotal: (r) => {
		if (r.subtotal === null || r.line_items.length === 0) return true;
		const subtotal = cents(r.subtotal);
		if (subtotal === null) return false;
		let sum = 0;
		for (const item of r.line_items) {
			if (item.amount === null) return true;
			const amount = cents(item.amount);
			if (amount === null) return false;
			sum += amount;
		}
		return sum === subtotal;
	},
	subtotal_tax_tip_match_total: (r) => {
		if (r.subtotal === null || r.total === null) return true;
		const subtotal = cents(r.subtotal);
		const total = cents(r.total);
		const tax = r.tax === null ? 0 : cents(r.tax);
		const tip = r.tip === null ? 0 : cents(r.tip);
		if (subtotal === null || total === null || tax === null || tip === null) {
			return false;
		}
		return subtotal + tax + tip === total;
	},
};

export function runChecks(receipt: Receipt): CheckName[] {
	return (Object.keys(CHECKS) as CheckName[]).filter(
		(name) => !CHECKS[name](receipt),
	);
}
