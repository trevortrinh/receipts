import type {
	ReportCurrencyDto,
	ReportDto,
	ReportRowDto,
} from "@receipts/schemas";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Download } from "lucide-react";
import { type ReactNode, useState } from "react";
import { CategoryIcon } from "@/components/CategoryIcon";
import { EmptyState } from "@/components/EmptyState";
import { GrowingChart } from "@/components/MotionIcons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
	Table,
	TableBody,
	TableCell,
	TableFooter,
	TableHead,
	TableHeader,
	TableRow,
} from "@/components/ui/table";
import { Stale, THIS_YEAR, YearSelect } from "@/components/YearReport";
import { api } from "@/lib/api";
import {
	categoryLabel,
	type DisplayStatus,
	displayStatus,
	formatAmount,
	plural,
} from "@/lib/format";
import { AnimatedNumber } from "@/lib/motion";
import { deductibleShare, reportCsv } from "@/lib/report-csv";

function downloadCsv(report: ReportDto) {
	const url = URL.createObjectURL(
		new Blob([reportCsv(report)], { type: "text/csv;charset=utf-8" }),
	);
	const a = document.createElement("a");
	a.href = url;
	a.download = `write-offs-${report.year}.csv`;
	a.click();
	URL.revokeObjectURL(url);
}

/** The list chip that shows every waiting receipt, or none when they span several. */
function waitingFilter(report: ReportDto): DisplayStatus | undefined {
	const statuses = new Set(
		report.waiting.map((w) => displayStatus(w.status, false)),
	);
	return statuses.size === 1 ? [...statuses][0] : undefined;
}

export function ReportPage() {
	const [year, setYear] = useState(THIS_YEAR);
	const { data, error, isPending, isPlaceholderData } = useQuery({
		queryKey: ["report", year],
		queryFn: () => api.report(year),
		placeholderData: keepPreviousData,
	});
	const hasData = Boolean(data?.currencies.length);

	return (
		<div className="space-y-8">
			<div className="flex flex-wrap items-end justify-between gap-5">
				<div className="flex min-w-0 flex-col gap-2.5">
					<div className="flex flex-wrap items-center gap-3">
						<h1 className="text-[15px] font-medium text-muted-foreground">
							Write-offs in
							<span className="sr-only"> {year}</span>
						</h1>
						<YearSelect
							year={year}
							years={data?.years ?? []}
							onChange={setYear}
						/>
					</div>
					{isPending && <HeroSkeleton />}
					{data && hasData && (
						<Stale stale={isPlaceholderData} className="space-y-6">
							{data.currencies.map((c) => (
								<Hero
									key={c.currency ?? "none"}
									{...c}
									labelled={data.currencies.length > 1}
								/>
							))}
						</Stale>
					)}
				</div>
				{data && hasData && (
					<Button
						variant="outline"
						size="lg"
						disabled={isPlaceholderData}
						onClick={() => downloadCsv(data)}
					>
						<Download strokeWidth={1.5} />
						Export CSV
					</Button>
				)}
			</div>

			{isPending && <TableSkeleton />}
			{error && (
				<p className="text-destructive" role="alert">
					Could not load write-offs: {error.message}
				</p>
			)}
			{data && (
				<Stale stale={isPlaceholderData} className="space-y-8">
					<Notices report={data} />
					{hasData ? (
						<>
							{data.currencies.map((c) => (
								<CategoryTable
									key={c.currency ?? "none"}
									labelled={data.currencies.length > 1}
									{...c}
								/>
							))}
							<p className="max-w-[70ch] text-[13px] text-faint">
								Each receipt counts its total times its deductible share. Check
								final numbers with your tax preparer.
							</p>
						</>
					) : (
						<div className="border-t">
							<EmptyState
								icon={<GrowingChart />}
								title={`No write-offs in ${data.year}`}
								action={
									<Link
										to="/"
										className="text-sm font-medium text-highlight underline-offset-2 hover:underline pointer-coarse:inline-flex pointer-coarse:min-h-tap pointer-coarse:items-center"
									>
										Go to receipts
									</Link>
								}
							>
								Receipts you approve with a {data.year} date add up here.
							</EmptyState>
						</div>
					)}
				</Stale>
			)}
		</div>
	);
}

function Hero({
	currency,
	count,
	total,
	totalWriteOff,
	labelled,
}: ReportCurrencyDto & { labelled: boolean }) {
	return (
		<div className="flex flex-col gap-2.5">
			{labelled && (
				<span className="text-sm font-medium text-muted-foreground">
					{currency ?? "Currency not read"}
				</span>
			)}
			<span className="type-hero-number">
				<AnimatedNumber
					value={Number(totalWriteOff)}
					format={(n) => formatAmount(n, currency)}
				/>
			</span>
			<span className="text-muted-foreground">
				From {formatAmount(total, currency)} spent on{" "}
				{plural(count, "approved receipt")}.
			</span>
		</div>
	);
}

function Notices({ report }: { report: ReportDto }) {
	const waiting = report.waiting.reduce((n, w) => n + w.count, 0);
	const undecided = report.currencies
		.flatMap((c) => c.rows)
		.reduce((n, r) => n + r.undecidedCount, 0);
	const undated = report.undatedCount;
	const filter = waitingFilter(report);
	if (!waiting && !undecided && !undated) return null;
	return (
		<div className="space-y-2">
			{waiting > 0 && (
				<Notice
					action={
						<Link to="/" search={filter ? { filter } : {}}>
							Review them
						</Link>
					}
				>
					{waiting === 1
						? "1 receipt isn't counted yet. It's waiting for your review."
						: `${plural(waiting, "receipt")} aren't counted yet. They're waiting for your review.`}
				</Notice>
			)}
			{undecided > 0 && (
				<Notice
					action={
						<Link to="/" search={{ filter: "approved" }}>
							Review them
						</Link>
					}
				>
					{undecided === 1
						? "1 approved receipt has no deductible share, so it adds nothing."
						: `${plural(undecided, "approved receipt")} have no deductible share, so they add nothing.`}
				</Notice>
			)}
			{undated > 0 && (
				<Notice action={<Link to="/">Show receipts</Link>}>
					{undated === 1
						? "1 receipt has no date, so no year counts it."
						: `${plural(undated, "receipt")} have no date, so no year counts them.`}
				</Notice>
			)}
		</div>
	);
}

function Notice({
	children,
	action,
}: {
	children: ReactNode;
	action: ReactNode;
}) {
	return (
		<div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg bg-warn-soft px-[18px] py-3.5">
			<span className="text-warn">{children}</span>
			<span className="font-medium text-highlight [&_a]:underline-offset-2 [&_a:hover]:underline pointer-coarse:[&_a]:inline-flex pointer-coarse:[&_a]:min-h-tap pointer-coarse:[&_a]:items-center">
				{action}
			</span>
		</div>
	);
}

function CategoryTable({
	currency,
	rows,
	count,
	total,
	totalWriteOff,
	labelled,
}: ReportCurrencyDto & { labelled: boolean }) {
	const money = (amount: string) => formatAmount(amount, currency);
	return (
		<Table className="text-[15px]">
			{labelled && (
				<caption className="mb-2 text-left text-sm font-medium text-muted-foreground">
					{currency ?? "Currency not read"}
				</caption>
			)}
			<TableHeader>
				<TableRow className="hover:bg-transparent">
					<TableHead className="h-auto px-4 pb-2.5 text-[13px] font-normal text-faint">
						Category
					</TableHead>
					<TableHead className="h-auto px-4 pb-2.5 text-right text-[13px] font-normal text-faint max-sm:hidden">
						Receipts
					</TableHead>
					<TableHead className="h-auto px-4 pb-2.5 text-right text-[13px] font-normal text-faint">
						Spent
					</TableHead>
					<TableHead className="h-auto px-4 pb-2.5 text-right text-[13px] font-normal text-faint">
						Write-off
					</TableHead>
				</TableRow>
			</TableHeader>
			<TableBody className="[&_tr:last-child]:border-b">
				{rows.map((r) => (
					<CategoryRow key={r.category} row={r} money={money} />
				))}
			</TableBody>
			<TableFooter className="border-t-0 bg-transparent font-semibold">
				<TableRow className="border-0 hover:bg-transparent">
					<TableCell className="p-4">Total</TableCell>
					<TableCell className="p-4 text-right max-sm:hidden">
						{count}
					</TableCell>
					<TableCell className="p-4 text-right">{money(total)}</TableCell>
					<TableCell className="p-4 text-right">
						{money(totalWriteOff)}
					</TableCell>
				</TableRow>
			</TableFooter>
		</Table>
	);
}

function CategoryRow({
	row,
	money,
}: {
	row: ReportRowDto;
	money: (amount: string) => string;
}) {
	// A category with undecided receipts has no single share worth showing.
	const share =
		row.undecidedCount === 0 ? deductibleShare(row.total, row.writeOff) : null;
	return (
		<TableRow className="hover:bg-muted">
			<TableCell className="px-4 py-3.5">
				<span className="inline-flex items-center gap-2 font-medium">
					{row.category !== "uncategorized" && (
						<CategoryIcon category={row.category} />
					)}
					{categoryLabel(row.category)}
					{row.undecidedCount > 0 && (
						<Badge className="bg-warn-soft font-medium text-warn">
							{row.undecidedCount} not set
						</Badge>
					)}
				</span>
			</TableCell>
			<TableCell className="px-4 py-3.5 text-right text-muted-foreground max-sm:hidden">
				{row.count}
			</TableCell>
			<TableCell className="px-4 py-3.5 text-right text-muted-foreground">
				{money(row.total)}
			</TableCell>
			<TableCell className="px-4 py-3.5 text-right">
				<span className="inline-flex items-baseline justify-end gap-2.5">
					{share !== null && share !== 100 && (
						<span className="text-[13px] text-faint">{share}%</span>
					)}
					<span className="font-semibold">{money(row.writeOff)}</span>
				</span>
			</TableCell>
		</TableRow>
	);
}

function HeroSkeleton() {
	return (
		<div
			role="status"
			aria-label="Loading write-offs"
			className="flex flex-col gap-2.5"
		>
			<div className="shimmer h-14 w-64 max-w-full rounded-lg bg-muted" />
			<div className="shimmer h-[22px] w-80 max-w-full rounded bg-muted" />
		</div>
	);
}

function TableSkeleton() {
	return (
		<div aria-hidden className="space-y-px">
			<div className="h-[33px] border-b" />
			{[52, 38, 46, 30].map((w) => (
				<div
					key={w}
					className="flex h-[53px] items-center justify-between border-b px-4"
				>
					<div
						className="shimmer h-4 rounded bg-muted"
						style={{ width: `${w}%` }}
					/>
					<div className="shimmer h-4 w-20 rounded bg-muted" />
				</div>
			))}
		</div>
	);
}
