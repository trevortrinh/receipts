import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/components/ui/table";
import { api } from "@/lib/api";
import { categoryLabel, formatMoney } from "@/lib/format";
import { AnimatedNumber } from "@/lib/motion";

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
		<div className="max-w-3xl space-y-10">
			<div className="flex items-center justify-between gap-4">
				<h1 className="text-3xl font-semibold tracking-tight">Write-offs</h1>
				<Select value={String(year)} onValueChange={(v) => setYear(Number(v))}>
					<SelectTrigger aria-label="Year" className="w-28">
						<SelectValue />
					</SelectTrigger>
					<SelectContent>
						{YEARS.map((y) => (
							<SelectItem key={y} value={String(y)}>
								{y}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
			</div>

			{isPending && <p className="text-muted-foreground">Loading report...</p>}
			{error && (
				<p className="text-destructive" role="alert">
					Could not load report: {error.message}
				</p>
			)}

			{data && (
				<>
					<div>
						<p className="text-sm text-muted-foreground">
							Total write-off, {data.year}
						</p>
						<p className="mt-1 text-6xl font-semibold tracking-tight">
							<AnimatedNumber
								value={Number(data.totalWriteOff)}
								format={(n) => formatMoney(n.toFixed(2))}
							/>
						</p>
						{undecided > 0 && (
							<p className="mt-3 text-sm text-warn">
								{undecided} {undecided === 1 ? "receipt has" : "receipts have"}{" "}
								no deductible percent yet.
							</p>
						)}
					</div>

					<Table>
						<TableHeader>
							<TableRow className="hover:bg-transparent">
								<TableHead className="h-10 font-medium text-muted-foreground">
									Category
								</TableHead>
								<TableHead className="h-10 text-right font-medium text-muted-foreground">
									Receipts
								</TableHead>
								<TableHead className="h-10 text-right font-medium text-muted-foreground">
									Total
								</TableHead>
								<TableHead className="h-10 text-right font-medium text-muted-foreground">
									Write-off
								</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{data.rows.length === 0 && (
								<TableRow className="hover:bg-transparent">
									<TableCell
										colSpan={4}
										className="py-12 text-center text-muted-foreground"
									>
										No receipts for {data.year}.
									</TableCell>
								</TableRow>
							)}
							{data.rows.map((r) => (
								<TableRow key={r.category} className="h-14">
									<TableCell className="font-medium">
										{categoryLabel(r.category)}
										{r.undecidedCount > 0 && (
											<Badge className="ml-2 bg-warn-soft font-medium text-warn">
												{r.undecidedCount} undecided
											</Badge>
										)}
									</TableCell>
									<TableCell className="text-right">{r.count}</TableCell>
									<TableCell className="text-right">
										{formatMoney(r.total)}
									</TableCell>
									<TableCell className="text-right font-medium">
										{formatMoney(r.writeOff)}
									</TableCell>
								</TableRow>
							))}
						</TableBody>
					</Table>
				</>
			)}
		</div>
	);
}
