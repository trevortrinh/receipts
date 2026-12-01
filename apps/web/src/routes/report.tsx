import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../lib/api";
import { categoryLabel, formatMoney } from "../lib/format";

const THIS_YEAR = new Date().getFullYear();
const YEARS = Array.from({ length: 6 }, (_, i) => THIS_YEAR - i);

export function ReportPage() {
	const [year, setYear] = useState(THIS_YEAR);
	const { data, error, isPending } = useQuery({
		queryKey: ["report", year],
		queryFn: () => api.report(year),
	});
	const undecided = data?.rows.reduce((n, r) => n + r.undecidedCount, 0) ?? 0;

	return (
		<div className="max-w-4xl space-y-5">
			<div className="flex items-end justify-between">
				<div>
					<h1 className="text-xl font-semibold tracking-tight">Write-offs</h1>
					<p className="text-muted">Deductible amounts by category.</p>
				</div>
				<label className="flex items-center gap-2">
					<span className="text-muted">Year</span>
					<select
						className="field-input !w-auto"
						value={year}
						onChange={(e) => setYear(Number(e.target.value))}
					>
						{YEARS.map((y) => (
							<option key={y} value={y}>
								{y}
							</option>
						))}
					</select>
				</label>
			</div>

			{isPending && <p className="text-muted">Loading report...</p>}
			{error && (
				<p className="text-bad" role="alert">
					Could not load report: {error.message}
				</p>
			)}

			{data && (
				<>
					{undecided > 0 && (
						<p className="rounded-sm border border-mark/40 bg-mark-soft px-3 py-2">
							{undecided} {undecided === 1 ? "receipt has" : "receipts have"} no
							deductible percent set yet. Set one on each receipt to settle its
							write-off.
						</p>
					)}
					<div className="overflow-x-auto rounded-sm border border-rule bg-surface">
						<table className="w-full border-collapse text-left">
							<thead>
								<tr className="border-b border-rule bg-paper text-muted">
									<th className="px-3 py-2 font-medium">Category</th>
									<th className="px-3 py-2 text-right font-medium">Receipts</th>
									<th className="px-3 py-2 text-right font-medium">Total</th>
									<th className="px-3 py-2 text-right font-medium">
										Write-off
									</th>
									<th className="px-3 py-2 text-right font-medium">
										Undecided
									</th>
								</tr>
							</thead>
							<tbody>
								{data.rows.length === 0 && (
									<tr>
										<td
											colSpan={5}
											className="px-3 py-6 text-center text-muted"
										>
											No receipts for {data.year}.
										</td>
									</tr>
								)}
								{data.rows.map((r) => (
									<tr
										key={r.category}
										className="border-b border-rule-soft last:border-0"
									>
										<td className="px-3 py-2">{categoryLabel(r.category)}</td>
										<td className="px-3 py-2 text-right">{r.count}</td>
										<td className="px-3 py-2 text-right">
											{formatMoney(r.total)}
										</td>
										<td className="px-3 py-2 text-right font-medium">
											{formatMoney(r.writeOff)}
										</td>
										<td
											className={`px-3 py-2 text-right ${r.undecidedCount ? "text-warn" : "text-muted"}`}
										>
											{r.undecidedCount || "None"}
										</td>
									</tr>
								))}
							</tbody>
							<tfoot>
								<tr className="border-t-2 border-ink">
									<td className="px-3 py-2 font-semibold" colSpan={3}>
										Total write-off, {data.year}
									</td>
									<td className="px-3 py-2 text-right text-base font-semibold">
										{formatMoney(data.totalWriteOff)}
									</td>
									<td />
								</tr>
							</tfoot>
						</table>
					</div>
				</>
			)}
		</div>
	);
}
