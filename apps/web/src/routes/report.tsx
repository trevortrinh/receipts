import type { ReportCurrencyDto } from "@receipts/schemas";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { EmptyState } from "@/components/EmptyState";
import { GrowingChart } from "@/components/MotionIcons";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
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
	const undecided =
		data?.currencies
			.flatMap((c) => c.rows)
			.reduce((n, r) => n + r.undecidedCount, 0) ?? 0;
	const undated = data?.undatedCount ?? 0;

	return (
		<div className="max-w-3xl space-y-8">
			<div className="flex items-center justify-between gap-4">
				<h1 className="text-2xl font-semibold tracking-tight">Write-offs</h1>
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

			{undecided > 0 && (
				<p className="text-sm text-warn">
					{undecided} {undecided === 1 ? "receipt has" : "receipts have"} no
					deductible percent yet.
				</p>
			)}
			{undated > 0 && (
				<p className="text-sm text-warn">
					<Link to="/" className="underline underline-offset-2">
						{undated} {undated === 1 ? "receipt has" : "receipts have"} no date
					</Link>{" "}
					and {undated === 1 ? "isn't" : "aren't"} counted.
				</p>
			)}
			{data?.currencies.length === 0 && (
				<EmptyState
					icon={<GrowingChart />}
					title={`No write-offs in ${data.year}`}
					action={
						<Link to="/" className={buttonVariants({ variant: "outline" })}>
							Go to receipts
						</Link>
					}
				>
					Receipts you approve with a {data.year} date add up here.
				</EmptyState>
			)}
			{data?.currencies.map((c) => (
				<CurrencySection key={c.currency ?? "none"} year={data.year} {...c} />
			))}
		</div>
	);
}

function currencyMoney(amount: string, currency: string | null) {
	return currency === null
		? Number(amount).toFixed(2)
		: formatMoney(amount, currency);
}

function CurrencySection({
	year,
	currency,
	rows,
	totalWriteOff,
}: ReportCurrencyDto & { year: number }) {
	return (
		<section className="space-y-6">
			<div>
				<p className="text-sm text-muted-foreground">
					Total write-off, {year}, {currency || "receipts with no currency"}
				</p>
				<p className="mt-1 text-6xl font-semibold tracking-tight">
					<AnimatedNumber
						value={Number(totalWriteOff)}
						format={(n) => currencyMoney(n.toFixed(2), currency)}
					/>
				</p>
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
					{rows.map((r) => (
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
								{currencyMoney(r.total, currency)}
							</TableCell>
							<TableCell className="text-right font-medium">
								{currencyMoney(r.writeOff, currency)}
							</TableCell>
						</TableRow>
					))}
				</TableBody>
			</Table>
		</section>
	);
}
