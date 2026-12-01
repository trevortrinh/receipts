import type { ReportDto } from "@receipts/schemas";
import { categoryLabel } from "./format";

/** Write-off as a whole percent of the amount spent, or null when nothing was spent. */
export function deductibleShare(total: string, writeOff: string) {
	const spent = Number(total);
	return spent === 0 ? null : Math.round((Number(writeOff) / spent) * 100);
}

const HEADER = [
	"Year",
	"Currency",
	"Category",
	"Receipts",
	"Spent",
	"Deductible share",
	"Write-off",
];

const cell = (value: string | number) => {
	const s = String(value);
	return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};

const share = (total: string, writeOff: string) => {
	const pct = deductibleShare(total, writeOff);
	return pct === null ? "" : `${pct}%`;
};

/** One line per category and a total line per currency, approved receipts only. */
export function reportCsv(report: ReportDto): string {
	const lines: (string | number)[][] = [HEADER];
	for (const c of report.currencies) {
		const currency = c.currency ?? "";
		for (const r of c.rows) {
			lines.push([
				report.year,
				currency,
				categoryLabel(r.category),
				r.count,
				r.total,
				share(r.total, r.writeOff),
				r.writeOff,
			]);
		}
		lines.push([
			report.year,
			currency,
			"Total",
			c.count,
			c.total,
			share(c.total, c.totalWriteOff),
			c.totalWriteOff,
		]);
	}
	return lines.map((line) => `${line.map(cell).join(",")}\r\n`).join("");
}
