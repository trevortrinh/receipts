// OCR sometimes reads the decimal point as a middle dot.
const AMOUNT_RE = /-?\$?\s*\d[\d,]*[.\u00B7]\d{1,2}(?!\d)/g;

export function parseCents(value: string): number | null {
	const cleaned = value.replace(/[$,\s]/g, "");
	if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return null;
	return Math.round(Number(cleaned) * 100);
}

/** The last four digits of a card reference such as "****1234" or "Visa ending 1234". */
export function cardLast4(value: string): string | null {
	const digits = value.replace(/\D/g, "");
	return digits.length >= 4 ? digits.slice(-4) : null;
}

export function amountsInText(text: string): number[] {
	const cents: number[] = [];
	for (const match of text.matchAll(AMOUNT_RE)) {
		const parsed = parseCents(match[0].replace("·", "."));
		if (parsed !== null) cents.push(parsed);
	}
	return cents;
}

const MONTHS = [
	"jan",
	"feb",
	"mar",
	"apr",
	"may",
	"jun",
	"jul",
	"aug",
	"sep",
	"oct",
	"nov",
	"dec",
];
const MONTH_PATTERN = MONTHS.join("|");

// A printed time often abuts the year with no space ("10-15-202610:34").
const YEAR_END = "(?=\\d{1,2}:\\d{2}|(?!\\d))";

function iso(year: number, month: number, day: number): string | null {
	if (month < 1 || month > 12 || day < 1 || day > 31) return null;
	const y = year < 100 ? 2000 + year : year;
	return `${y}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function datesInText(text: string): string[] {
	const found: string[] = [];
	const push = (d: string | null) => {
		if (d) found.push(d);
	};
	for (const m of text.matchAll(
		/(?<!\d)(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/g,
	)) {
		push(iso(Number(m[1]), Number(m[2]), Number(m[3])));
	}
	for (const m of text.matchAll(
		new RegExp(
			`(?<![\\d.])(\\d{1,2})[-/.](\\d{1,2})[-/.](\\d{4}|\\d{2})${YEAR_END}`,
			"g",
		),
	)) {
		const a = Number(m[1]);
		const b = Number(m[2]);
		const y = Number(m[3]);
		push(a > 12 ? iso(y, b, a) : iso(y, a, b));
	}
	for (const m of text.matchAll(
		new RegExp(
			`\\b(${MONTH_PATTERN})[a-z]*\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`,
			"gi",
		),
	)) {
		const month = MONTHS.indexOf((m[1] ?? "").toLowerCase()) + 1;
		push(iso(Number(m[3]), month, Number(m[2])));
	}
	// OCR reads the O of "Oct" as a zero; a zero cannot start any other month name.
	for (const m of text.matchAll(
		new RegExp(
			`(?<!\\d)(\\d{1,2})[\\s-]+([a-z0]{3,9})\\.?,?[\\s-]+(\\d{4})${YEAR_END}`,
			"gi",
		),
	)) {
		const word = (m[2] ?? "").toLowerCase().replaceAll("0", "o");
		const month = MONTHS.findIndex((name) => word.startsWith(name)) + 1;
		if (month > 0) push(iso(Number(m[3]), month, Number(m[1])));
	}
	return found;
}

const STOPWORDS = new Set([
	"the",
	"inc",
	"llc",
	"ltd",
	"co",
	"corp",
	"and",
	"of",
]);

export function merchantTokens(text: string): string[] {
	return text
		.normalize("NFD")
		.replace(/\p{M}/gu, "")
		.toLowerCase()
		.split(/[^a-z0-9]+/)
		.filter((t) => t.length > 0 && !STOPWORDS.has(t));
}
