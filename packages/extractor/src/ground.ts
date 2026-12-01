import {
	type FieldGrounding,
	GROUNDED_FIELDS,
	type GroundedField,
	type Grounding,
	type OcrLine,
	type OcrResult,
	type Receipt,
} from "@receipts/schemas";
import {
	amountsInText,
	datesInText,
	merchantTokens,
	parseCents,
} from "./normalize";

type Located = { page: number; line: OcrLine };
type Matcher = (value: string, lines: Located[]) => Located | null;

const AMOUNT_LABELS: Record<"subtotal" | "tax" | "tip" | "total", RegExp> = {
	subtotal: /sub\s*-?\s*total/i,
	tax: /\b(tax|vat|gst|hst)\b/i,
	tip: /\b(tip|gratuity)\b/i,
	total: /\b(total|amount\s+due|balance\s+due)\b/i,
};

const CARD_CONTEXT =
	/[*x•.]{2,}\s*\d{4}|\b(card|visa|mastercard|mc|amex|debit|credit|ending|acct)\b/i;

function centerY(line: OcrLine): number {
	return (line.box[1] + line.box[3]) / 2;
}

function sameRow(a: OcrLine, b: OcrLine): boolean {
	const halfHeight = Math.max(a.box[3] - a.box[1], b.box[3] - b.box[1]) / 2;
	return Math.abs(centerY(a) - centerY(b)) <= halfHeight;
}

function hasLabel(
	field: keyof typeof AMOUNT_LABELS,
	target: Located,
	lines: Located[],
): boolean {
	const labelled = (text: string) => {
		if (!AMOUNT_LABELS[field].test(text)) return false;
		// "total" must not claim a SUBTOTAL line.
		return field !== "total" || !AMOUNT_LABELS.subtotal.test(text);
	};
	if (labelled(target.line.text)) return true;
	// OCR often splits "TOTAL" and "$17.11" into separate boxes on one row.
	return lines.some(
		(other) =>
			other !== target &&
			other.page === target.page &&
			sameRow(other.line, target.line) &&
			labelled(other.line.text),
	);
}

function amountMatcher(field: keyof typeof AMOUNT_LABELS): Matcher {
	return (value, lines) => {
		const cents = parseCents(value);
		if (cents === null) return null;
		const candidates = lines.filter((l) =>
			amountsInText(l.line.text).includes(cents),
		);
		const labelled = candidates.filter((l) => hasLabel(field, l, lines));
		if (labelled.length > 0) {
			// The final TOTAL is the last one printed; other labels appear once.
			return field === "total"
				? (labelled[labelled.length - 1] ?? null)
				: (labelled[0] ?? null);
		}
		return field === "total" ? null : (candidates[0] ?? null);
	};
}

const matchDate: Matcher = (value, lines) =>
	lines.find((l) => datesInText(l.line.text).includes(value)) ?? null;

const matchLast4: Matcher = (value, lines) => {
	const token = new RegExp(`(?<!\\d)${value}(?!\\d)`);
	return (
		lines.find(
			(l) => token.test(l.line.text) && CARD_CONTEXT.test(l.line.text),
		) ?? null
	);
};

function editDistanceAtMostOne(a: string, b: string): boolean {
	if (a === b) return true;
	if (Math.abs(a.length - b.length) > 1) return false;
	let i = 0;
	while (i < a.length && i < b.length && a[i] === b[i]) i++;
	if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1);
	return a.length > b.length
		? a.slice(i + 1) === b.slice(i)
		: a.slice(i) === b.slice(i + 1);
}

function tokenMatches(token: string, lineTokens: string[]): boolean {
	return lineTokens.some(
		(t) =>
			t === token || (token.length >= 5 && editDistanceAtMostOne(t, token)),
	);
}

const MIN_MERCHANT_OVERLAP = 0.6;

const matchMerchant: Matcher = (value, lines) => {
	const wanted = merchantTokens(value);
	if (wanted.length === 0) return null;
	let best: { located: Located; overlap: number } | null = null;
	for (const located of lines) {
		const lineTokens = merchantTokens(located.line.text);
		const hits = wanted.filter((t) => tokenMatches(t, lineTokens)).length;
		const overlap = hits / wanted.length;
		// Strict > keeps the earliest line on ties; merchants print at the top.
		if (overlap >= MIN_MERCHANT_OVERLAP && overlap > (best?.overlap ?? 0)) {
			best = { located, overlap };
		}
	}
	return best?.located ?? null;
};

const MATCHERS: Record<GroundedField, Matcher> = {
	merchant: matchMerchant,
	purchased_on: matchDate,
	subtotal: amountMatcher("subtotal"),
	tax: amountMatcher("tax"),
	tip: amountMatcher("tip"),
	total: amountMatcher("total"),
	payment_last4: matchLast4,
};

export function groundReceipt(
	receipt: Receipt,
	ocr: OcrResult | null,
): Grounding {
	const lines: Located[] =
		ocr?.pages.flatMap((page, pageIndex) =>
			page.lines.map((line) => ({ page: pageIndex, line })),
		) ?? [];
	const grounding = {} as Grounding;
	for (const field of GROUNDED_FIELDS) {
		const value = receipt[field];
		const hit =
			value === null || lines.length === 0
				? null
				: MATCHERS[field](value, lines);
		grounding[field] = hit ? toGrounding(hit) : null;
	}
	return grounding;
}

function toGrounding({ page, line }: Located): FieldGrounding {
	return {
		page,
		box: line.box,
		matched_text: line.text,
		ocr_confidence: line.confidence,
	};
}
