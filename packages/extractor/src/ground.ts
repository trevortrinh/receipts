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
	cardLast4,
	datesInText,
	merchantTokens,
	parseCents,
	wholeAmountsInText,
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

function centerX(line: OcrLine): number {
	return (line.box[0] + line.box[2]) / 2;
}

export function sameRow(a: OcrLine, b: OcrLine, tilt: number): boolean {
	const halfHeight = Math.max(a.box[3] - a.box[1], b.box[3] - b.box[1]) / 2;
	const drift = tilt * (centerX(b) - centerX(a));
	return Math.abs(centerY(b) - centerY(a) - drift) <= halfHeight;
}

const MAX_TILT = 0.1;
const TILT_STEP = 0.005;

export function estimateTilt(lines: OcrLine[]): number {
	const labels = lines.filter(
		(l) =>
			Object.values(AMOUNT_LABELS).some((re) => re.test(l.text)) &&
			amountsInText(l.text).length === 0,
	);
	const amounts = lines.filter((l) => amountsInText(l.text).length > 0);
	const score = (tilt: number) =>
		labels.filter((label) =>
			amounts.some((amount) => {
				const dx = centerX(amount) - centerX(label);
				const height = label.box[3] - label.box[1];
				return (
					dx > 0 &&
					Math.abs(centerY(amount) - centerY(label) - tilt * dx) <=
						height * 0.25
				);
			}),
		).length;
	let best = { tilt: 0, score: score(0) };
	for (let step = 1; step <= MAX_TILT / TILT_STEP; step++) {
		for (const tilt of [step * TILT_STEP, -step * TILT_STEP]) {
			const s = score(tilt);
			if (s > best.score) best = { tilt, score: s };
		}
	}
	return best.tilt;
}

function tiltByPage(lines: Located[]): Map<number, number> {
	const pages = new Set(lines.map((l) => l.page));
	return new Map(
		[...pages].map((page) => [
			page,
			estimateTilt(lines.filter((l) => l.page === page).map((l) => l.line)),
		]),
	);
}

function hasLabel(
	isLabel: (text: string) => boolean,
	target: Located,
	lines: Located[],
	tilts: Map<number, number>,
): boolean {
	if (isLabel(target.line.text)) return true;
	// OCR often splits "TOTAL" and "$17.11" into separate boxes on one row.
	return lines.some(
		(other) =>
			other !== target &&
			other.page === target.page &&
			sameRow(other.line, target.line, tilts.get(target.page) ?? 0) &&
			isLabel(other.line.text),
	);
}

const WEAK_TOTAL_LABEL = /\bamount\b/i;
const NOT_THE_TOTAL =
	/\b(tip|gratuity|tax|vat|gst|hst|tender(ed)?|cash|change)\b|sub\s*-?\s*total/i;

function amountMatcher(field: keyof typeof AMOUNT_LABELS): Matcher {
	const isLabel = (text: string) => {
		if (!AMOUNT_LABELS[field].test(text)) return false;
		return field !== "total" || !AMOUNT_LABELS.subtotal.test(text);
	};
	const isWeakLabel = (text: string) =>
		WEAK_TOTAL_LABEL.test(text) && !NOT_THE_TOTAL.test(text);
	return (value, lines) => {
		const cents = parseCents(value);
		if (cents === null) return null;
		// A currency without minor units prints a whole number, as in "¥4,480".
		// Only a value read without a decimal point looks for one, so a total
		// such as "12.00" never lands on a count or a table number.
		const whole = !/[.\u00B7]/.test(value);
		const candidates = lines.filter(
			(l) =>
				amountsInText(l.line.text).includes(cents) ||
				(whole && wholeAmountsInText(l.line.text).includes(cents)),
		);
		const tilts = tiltByPage(lines);
		const labelled = candidates.filter((l) =>
			hasLabel(isLabel, l, lines, tilts),
		);
		if (labelled.length > 0) {
			return field === "total"
				? (labelled[labelled.length - 1] ?? null)
				: (labelled[0] ?? null);
		}
		if (field !== "total") return null;
		const [only] = candidates;
		return candidates.length === 1 &&
			only &&
			hasLabel(isWeakLabel, only, lines, tilts)
			? only
			: null;
	};
}

const matchDate: Matcher = (value, lines) =>
	lines.find((l) => datesInText(l.line.text).includes(value)) ?? null;

const matchLast4: Matcher = (value, lines) => {
	const last4 = cardLast4(value);
	if (last4 === null) return null;
	const token = new RegExp(`(?<!\\d)${last4}(?!\\d)`);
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

export function tokenMatches(token: string, lineTokens: string[]): boolean {
	return lineTokens.some(
		(t) =>
			t === token || (token.length >= 5 && editDistanceAtMostOne(t, token)),
	);
}

const MIN_MERCHANT_OVERLAP = 0.6;
const MIN_RUN_TOGETHER_TOKEN = 4;

const matchMerchant: Matcher = (value, lines) => {
	const wanted = merchantTokens(value);
	if (wanted.length === 0) return null;
	let best: { located: Located; overlap: number } | null = null;
	for (const located of lines) {
		const lineTokens = merchantTokens(located.line.text);
		// OCR often drops the space between words, as in "BLUE DOORCAFE".
		const runTogether = lineTokens.join("");
		const hits = wanted.filter(
			(t) =>
				tokenMatches(t, lineTokens) ||
				(t.length >= MIN_RUN_TOGETHER_TOKEN && runTogether.includes(t)),
		).length;
		const overlap = hits / wanted.length;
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

function locate(ocr: OcrResult | null): Located[] {
	return (
		ocr?.pages.flatMap((page, pageIndex) =>
			page.lines.map((line) => ({ page: pageIndex, line })),
		) ?? []
	);
}

export function showsTipAmount(ocr: OcrResult | null): boolean {
	const lines = locate(ocr);
	const tilts = tiltByPage(lines);
	const isTipLabel = (text: string) => AMOUNT_LABELS.tip.test(text);
	return lines.some(
		(l) =>
			amountsInText(l.line.text).some((cents) => cents > 0) &&
			hasLabel(isTipLabel, l, lines, tilts),
	);
}

export function groundReceipt(
	receipt: Receipt,
	ocr: OcrResult | null,
): Grounding {
	const lines = locate(ocr);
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
