import type {
	FieldGrounding,
	ItemGrounding,
	LineItem,
	OcrLine,
	OcrResult,
} from "@receipts/schemas";
import { estimateTilt, sameRow, tokenMatches } from "./ground";
import { amountsInText, merchantTokens, parseCents } from "./normalize";

type Seg = {
	index: number;
	page: number;
	line: OcrLine;
	tokens: string[];
	joined: string;
	cents: number[];
	rowMates: number[];
};

type Candidate = {
	segs: Seg[];
	hits: number;
	precision: number;
	amount: Seg | "inline" | null;
};

const MIN_COVERAGE = 0.6;
const MIN_RUN_TOGETHER_TOKEN = 4;
// A wrapped description sits on the next row, no further below than this many line heights.
const MAX_WRAP_GAP = 1.5;

function buildSegs(ocr: OcrResult): Seg[] {
	const segs: Seg[] = [];
	for (const [page, p] of ocr.pages.entries()) {
		const tilt = estimateTilt(p.lines);
		const start = segs.length;
		for (const line of p.lines) {
			const tokens = merchantTokens(line.text);
			segs.push({
				index: segs.length,
				page,
				line,
				tokens,
				joined: tokens.join(""),
				cents: amountsInText(line.text),
				rowMates: [],
			});
		}
		const pageSegs = segs.slice(start);
		for (const a of pageSegs) {
			a.rowMates = pageSegs
				.filter((b) => b !== a && sameRow(a.line, b.line, tilt))
				.map((b) => b.index);
		}
	}
	return segs;
}

function matchedTokens(wanted: string[], seg: Seg): Set<string> {
	return new Set(
		wanted.filter(
			(t) =>
				tokenMatches(t, seg.tokens) ||
				// OCR often drops the space between words, as in "BLUE DOORCAFE".
				(t.length >= MIN_RUN_TOGETHER_TOKEN && seg.joined.includes(t)),
		),
	);
}

function centerY(line: OcrLine): number {
	return (line.box[1] + line.box[3]) / 2;
}

function findAmount(
	segs: Seg[],
	all: Seg[],
	cents: number | null,
	used: Set<number>,
): Seg | "inline" | null {
	if (cents === null) return null;
	if (segs.some((s) => s.cents.includes(cents))) return "inline";
	for (const s of segs) {
		for (const i of s.rowMates) {
			const mate = all[i];
			if (mate && !used.has(i) && mate.cents.includes(cents)) return mate;
		}
	}
	return null;
}

function describe(
	segs: Seg[],
	hitSet: Set<string>,
	cents: number | null,
	all: Seg[],
	used: Set<number>,
): Candidate {
	const lineTokens = segs.reduce((n, s) => n + s.tokens.length, 0);
	return {
		segs,
		hits: hitSet.size,
		precision: lineTokens === 0 ? 0 : hitSet.size / lineTokens,
		amount: findAmount(segs, all, cents, used),
	};
}

function candidatesFor(
	wanted: string[],
	cents: number | null,
	all: Seg[],
	used: Set<number>,
): Candidate[] {
	const free = all.filter((s) => !used.has(s.index));
	const hitsBySeg = new Map(free.map((s) => [s, matchedTokens(wanted, s)]));
	const single: Candidate[] = [];
	for (const s of free) {
		const hits = hitsBySeg.get(s);
		if (hits && hits.size / wanted.length >= MIN_COVERAGE) {
			single.push(describe([s], hits, cents, all, used));
		}
	}
	// A long description can wrap onto the next printed row.
	const wrapped: Candidate[] = [];
	for (const upper of free) {
		const upperHits = hitsBySeg.get(upper);
		if (!upperHits || upperHits.size === 0) continue;
		const height = upper.line.box[3] - upper.line.box[1];
		for (const lower of free) {
			if (lower.page !== upper.page || upper.rowMates.includes(lower.index))
				continue;
			if (centerY(lower.line) <= centerY(upper.line)) continue;
			const gap = lower.line.box[1] - upper.line.box[3];
			if (gap > MAX_WRAP_GAP * height) continue;
			const lowerHits = hitsBySeg.get(lower);
			if (!lowerHits) continue;
			if (![...lowerHits].some((t) => !upperHits.has(t))) continue;
			const both = new Set([...upperHits, ...lowerHits]);
			if (both.size / wanted.length >= MIN_COVERAGE) {
				wrapped.push(describe([upper, lower], both, cents, all, used));
			}
		}
	}
	return [...single, ...wrapped];
}

function union(segs: Seg[]): FieldGrounding {
	const ordered = [...segs].sort(
		(a, b) => a.line.box[1] - b.line.box[1] || a.line.box[0] - b.line.box[0],
	);
	const boxes = ordered.map((s) => s.line.box);
	return {
		page: ordered[0]?.page ?? 0,
		box: [
			Math.min(...boxes.map((b) => b[0])),
			Math.min(...boxes.map((b) => b[1])),
			Math.max(...boxes.map((b) => b[2])),
			Math.max(...boxes.map((b) => b[3])),
		],
		matched_text: ordered.map((s) => s.line.text).join(" "),
		ocr_confidence: Math.min(...ordered.map((s) => s.line.confidence)),
	};
}

export function groundItems(
	items: LineItem[],
	ocr: OcrResult | null,
): ItemGrounding {
	if (!ocr) return items.map(() => null);
	const all = buildSegs(ocr);
	const used = new Set<number>();
	let lastY = -Infinity;
	let lastPage = -1;

	return items.map((item) => {
		const wanted = [
			...new Set(merchantTokens(item.description).filter((t) => t.length >= 2)),
		];
		if (wanted.length === 0) return null;
		const cents = item.amount === null ? null : parseCents(item.amount);

		let best: { c: Candidate; score: number } | null = null;
		for (const c of candidatesFor(wanted, cents, all, used)) {
			const top = c.segs[0];
			if (!top) continue;
			const after =
				top.page > lastPage ||
				(top.page === lastPage && centerY(top.line) > lastY);
			// Repeated descriptions resolve in reading order, as items are listed.
			const score =
				c.hits / wanted.length +
				(c.amount ? 1 : 0) +
				0.1 * c.precision +
				(after ? 0.05 : 0) -
				(c.segs.length > 1 ? 0.05 : 0);
			if (!best || score > best.score) best = { c, score };
		}
		if (!best) return null;

		const chosen = [...best.c.segs];
		if (best.c.amount && best.c.amount !== "inline") chosen.push(best.c.amount);
		for (const s of chosen) used.add(s.index);
		const top = best.c.segs[0];
		if (top) {
			lastPage = top.page;
			lastY = centerY(top.line);
		}
		return union(chosen);
	});
}
