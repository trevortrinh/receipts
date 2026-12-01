import type {
	Box,
	DocumentDetailDto,
	DocumentSummaryDto,
	GroundedField,
	Grounding,
	Receipt,
	ReceiptDto,
	ReceiptPatch,
	ReportDto,
	ReportRowDto,
	RunDto,
	RunStatus,
} from "@receipts/schemas";

/** Dev stand-in for the real API. State is in memory and resets on restart. */

type Doc = {
	id: string;
	filename: string;
	createdAt: string;
	svg: string;
	receipt: ReceiptDto;
	run: RunDto;
};

const W = 400;
const H = 640;
const FS = 15;
const CHAR = FS * 0.6;

function renderReceipt(r: Receipt): { svg: string; grounding: Grounding } {
	const grounding: Grounding = {
		merchant: null,
		purchased_on: null,
		subtotal: null,
		tax: null,
		tip: null,
		total: null,
		payment_last4: null,
	};
	const texts: string[] = [];
	const put = (
		text: string,
		x: number,
		y: number,
		field?: GroundedField,
		size = FS,
	) => {
		const w = text.length * size * 0.6;
		texts.push(
			`<text x="${x}" y="${y}" font-size="${size}" font-family="Courier New, monospace" fill="#222">${text.replace(/&/g, "&amp;")}</text>`,
		);
		if (field) {
			const box: Box = [
				(x - 3) / W,
				(y - size) / H,
				(x + w + 3) / W,
				(y + 4) / H,
			];
			grounding[field] = {
				page: 0,
				box,
				matched_text: text,
				ocr_confidence: 0.93,
			};
		}
	};
	const right = (text: string, y: number, field?: GroundedField) =>
		put(text, W - 30 - text.length * CHAR, y, field);

	if (r.merchant) put(r.merchant, 30, 60, "merchant", 22);
	put("123 Main St, Springfield", 30, 84);
	if (r.purchased_on) put(r.purchased_on, 30, 120, "purchased_on");
	let y = 170;
	for (const li of r.line_items) {
		put(li.description.slice(0, 22), 30, y);
		if (li.amount) right(li.amount, y);
		y += 24;
	}
	y += 20;
	if (r.subtotal) {
		put("Subtotal", 30, y);
		right(r.subtotal, y, "subtotal");
		y += 24;
	}
	if (r.tax) {
		put("Tax", 30, y);
		right(r.tax, y, "tax");
		y += 24;
	}
	// Tip is printed but deliberately left ungrounded, to exercise the marker.
	if (r.tip) {
		put("Tip", 30, y);
		const t = r.tip;
		texts.push(
			`<text x="${W - 30 - t.length * CHAR}" y="${y}" font-size="${FS}" font-family="Courier New, monospace" fill="#222">${t}</text>`,
		);
		grounding.tip = null;
		y += 24;
	}
	if (r.total) {
		put("TOTAL", 30, y + 6);
		right(r.total, y + 6, "total");
		y += 36;
	}
	if (r.payment_last4)
		put(`VISA ****${r.payment_last4}`, 30, y + 20, "payment_last4");

	const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="#fcfcf8"/>${texts.join("")}</svg>`;
	return { svg, grounding };
}

const EMPTY_GROUNDING = (g: Grounding): Grounding => g;

function makeDoc(
	filename: string,
	out: Receipt,
	status: RunStatus,
	opts: { deductiblePct?: number | null; reviewed?: boolean } = {},
): Doc {
	const { svg, grounding } = renderReceipt(out);
	const id = crypto.randomUUID().slice(0, 8);
	const done = status === "succeeded" || status === "needs_review";
	const now = new Date().toISOString();
	return {
		id,
		filename,
		createdAt: now,
		svg,
		receipt: {
			merchant: out.merchant,
			purchasedOn: out.purchased_on,
			currency: out.currency,
			subtotal: out.subtotal,
			tax: out.tax,
			tip: out.tip,
			total: out.total,
			paymentLast4: out.payment_last4,
			category: out.category,
			lineItems: out.line_items,
			deductiblePct: opts.deductiblePct ?? null,
			reviewedAt: opts.reviewed ? now : null,
		},
		run: {
			id: crypto.randomUUID(),
			model: "claude-sonnet-4-5",
			effort: "medium",
			promptVersion: "v1",
			status,
			output: done ? out : null,
			grounding: done ? EMPTY_GROUNDING(grounding) : null,
			failedChecks:
				status === "needs_review" ? ["subtotal_tax_tip_match_total"] : [],
			error: null,
			inputTokens: done ? 1840 : null,
			outputTokens: done ? 312 : null,
			costUsd: done ? 0.0087 : null,
			traceId: null,
			createdAt: now,
			finishedAt: done ? now : null,
		},
	};
}

const SAMPLES: Receipt[] = [
	{
		merchant: "Harbor Lumber & Supply",
		purchased_on: "2026-03-14",
		currency: "USD",
		subtotal: "84.50",
		tax: "6.97",
		tip: null,
		total: "91.47",
		payment_last4: "4417",
		category: "supplies",
		line_items: [
			{ description: "2x4 stud 8ft", quantity: 6, amount: "27.00" },
			{ description: "Deck screws 5lb", quantity: 1, amount: "32.50" },
			{ description: "Wood glue", quantity: 2, amount: "25.00" },
		],
	},
	{
		merchant: "Blue Door Cafe",
		purchased_on: "2026-04-02",
		currency: "USD",
		subtotal: "31.00",
		tax: "2.55",
		tip: "6.00",
		total: "39.55",
		payment_last4: "9902",
		category: "meals",
		line_items: [
			{ description: "Club sandwich", quantity: 2, amount: "24.00" },
			{ description: "Iced tea", quantity: 2, amount: "7.00" },
		],
	},
	{
		merchant: "Route 9 Fuel",
		purchased_on: "2025-12-19",
		currency: "USD",
		subtotal: "62.10",
		tax: "0.00",
		tip: null,
		total: "62.10",
		payment_last4: "4417",
		category: "vehicle",
		line_items: [
			{ description: "Diesel 14.2 gal", quantity: 1, amount: "62.10" },
		],
	},
];

const docs = new Map<string, Doc>();
const seed = [
	makeDoc("harbor-lumber.jpg", SAMPLES[0] as Receipt, "succeeded", {
		deductiblePct: 100,
		reviewed: true,
	}),
	makeDoc("blue-door.png", SAMPLES[1] as Receipt, "needs_review", {
		deductiblePct: 50,
	}),
	makeDoc("route9-fuel.webp", SAMPLES[2] as Receipt, "succeeded"),
];
for (const d of seed) docs.set(d.id, d);

function advance(doc: Doc, out: Receipt) {
	const { svg, grounding } = renderReceipt(out);
	setTimeout(() => {
		doc.run.status = "running";
	}, 1200);
	setTimeout(() => {
		doc.svg = svg;
		doc.receipt = {
			...doc.receipt,
			merchant: out.merchant,
			purchasedOn: out.purchased_on,
			currency: out.currency,
			subtotal: out.subtotal,
			tax: out.tax,
			tip: out.tip,
			total: out.total,
			paymentLast4: out.payment_last4,
			category: out.category,
			lineItems: out.line_items,
		};
		Object.assign(doc.run, {
			status: "succeeded",
			output: out,
			grounding,
			inputTokens: 1790,
			outputTokens: 305,
			costUsd: 0.0081,
			finishedAt: new Date().toISOString(),
		});
	}, 3600);
}

function queue(doc: Doc, out: Receipt) {
	doc.run = {
		...doc.run,
		id: crypto.randomUUID(),
		status: "queued",
		output: null,
		grounding: null,
		failedChecks: [],
		inputTokens: null,
		outputTokens: null,
		costUsd: null,
		finishedAt: null,
	};
	advance(doc, out);
}

const summary = (d: Doc): DocumentSummaryDto => ({
	id: d.id,
	filename: d.filename,
	createdAt: d.createdAt,
	status: d.run.status,
	receipt: {
		merchant: d.receipt.merchant,
		purchasedOn: d.receipt.purchasedOn,
		total: d.receipt.total,
		category: d.receipt.category,
		reviewedAt: d.receipt.reviewedAt,
	},
});

const detail = (d: Doc): DocumentDetailDto => ({
	id: d.id,
	filename: d.filename,
	mimeType: "image/svg+xml",
	createdAt: d.createdAt,
	fileUrl: `/api/documents/${d.id}/file`,
	ocr: null,
	latestRun: d.run,
	receipt: d.receipt,
});

const cents = (s: string | null) =>
	s === null ? 0 : Math.round(Number(s) * 100);
const money = (c: number) => (c / 100).toFixed(2);

function report(year: number): ReportDto {
	const rows = new Map<string, ReportRowDto & { t: number; w: number }>();
	for (const d of docs.values()) {
		const r = d.receipt;
		if (!r.purchasedOn?.startsWith(String(year))) continue;
		const key = r.category ?? "uncategorized";
		const row = rows.get(key) ?? {
			category: key as ReportRowDto["category"],
			count: 0,
			total: "0.00",
			writeOff: "0.00",
			undecidedCount: 0,
			t: 0,
			w: 0,
		};
		row.count++;
		row.t += cents(r.total);
		if (r.deductiblePct === null) row.undecidedCount++;
		else row.w += Math.round((cents(r.total) * r.deductiblePct) / 100);
		rows.set(key, row);
	}
	const list = [...rows.values()].map(({ t, w, ...row }) => ({
		...row,
		total: money(t),
		writeOff: money(w),
	}));
	return {
		year,
		rows: list,
		totalWriteOff: money(list.reduce((n, r) => n + cents(r.writeOff), 0)),
	};
}

const json = (body: unknown, status = 200) => Response.json(body, { status });

Bun.serve({
	port: 3000,
	async fetch(req) {
		const url = new URL(req.url);
		const path = url.pathname.replace(/^\/api/, "");
		const m = path.match(/^\/documents\/([^/]+)(\/[a-z]+)?$/);
		const doc = m?.[1] ? docs.get(m[1]) : undefined;
		const sub = m?.[2];

		if (path === "/health") return json({ ok: true });

		if (path === "/documents" && req.method === "GET")
			return json(
				[...docs.values()]
					.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
					.map(summary),
			);

		if (path === "/documents" && req.method === "POST") {
			const file = (await req.formData()).get("file");
			if (!(file instanceof File)) return json({ error: "missing file" }, 400);
			const sample = SAMPLES[docs.size % SAMPLES.length] as Receipt;
			const d = makeDoc(file.name, sample, "queued");
			d.run.status = "queued";
			d.run.output = null;
			d.run.grounding = null;
			d.receipt = {
				...d.receipt,
				merchant: null,
				purchasedOn: null,
				total: null,
				category: null,
				lineItems: [],
			};
			docs.set(d.id, d);
			advance(d, sample);
			return json({ document: summary(d), created: true }, 201);
		}

		if (doc && !sub && req.method === "GET") return json(detail(doc));
		if (doc && sub === "/file")
			return new Response(doc.svg, {
				headers: { "content-type": "image/svg+xml" },
			});

		if (doc && sub === "/rerun" && req.method === "POST") {
			queue(doc, doc.run.output ?? (SAMPLES[0] as Receipt));
			return json(doc.run, 202);
		}

		if (doc && sub === "/receipt" && req.method === "PATCH") {
			const { approve, ...patch } = (await req.json()) as ReceiptPatch;
			Object.assign(doc.receipt, patch);
			if (approve) doc.receipt.reviewedAt = new Date().toISOString();
			return json(doc.receipt);
		}

		if (path === "/report")
			return json(report(Number(url.searchParams.get("year")) || 2026));

		return json({ error: "not found" }, 404);
	},
});

console.log("mock api on http://localhost:3000");
