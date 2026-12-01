import { expect, test } from "bun:test";
import type { ReportDto } from "@receipts/schemas";
import { deductibleShare, reportCsv } from "./report-csv";

const report: ReportDto = {
	year: 2026,
	currencies: [
		{
			currency: "USD",
			rows: [
				{
					category: "meals",
					count: 3,
					total: "147.63",
					writeOff: "10.64",
					undecidedCount: 2,
				},
				{
					category: "professional_services",
					count: 1,
					total: "1000.00",
					writeOff: "1000.00",
					undecidedCount: 0,
				},
			],
			count: 4,
			total: "1147.63",
			totalWriteOff: "1010.64",
		},
		{
			currency: null,
			rows: [
				{
					category: "uncategorized",
					count: 1,
					total: "0.00",
					writeOff: "0.00",
					undecidedCount: 1,
				},
			],
			count: 1,
			total: "0.00",
			totalWriteOff: "0.00",
		},
	],
	waiting: [],
	undatedCount: 0,
	years: [2026],
};

test("reportCsv writes a line per category and a total per currency", () => {
	expect(reportCsv(report).split("\r\n")).toEqual([
		"Year,Currency,Category,Receipts,Spent,Deductible share,Write-off",
		"2026,USD,Meals,3,147.63,7%,10.64",
		"2026,USD,Professional services,1,1000.00,100%,1000.00",
		"2026,USD,Total,4,1147.63,88%,1010.64",
		"2026,,Uncategorized,1,0.00,,0.00",
		"2026,,Total,1,0.00,,0.00",
		"",
	]);
});

test("deductibleShare is the write-off over the spend, rounded", () => {
	expect(deductibleShare("100.00", "50.00")).toBe(50);
	expect(deductibleShare("3.00", "1.00")).toBe(33);
	expect(deductibleShare("0.00", "0.00")).toBeNull();
});
