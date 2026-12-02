import type { InsightsCurrencyDto, InsightsDto } from "@receipts/schemas";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { m } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { EmptyState } from "@/components/EmptyState";
import { GrowingChart } from "@/components/MotionIcons";
import { Button } from "@/components/ui/button";
import { Stale, THIS_YEAR, YearSelect } from "@/components/YearReport";
import { api } from "@/lib/api";
import { formatAmount, ITEM_KIND_LABELS, plural } from "@/lib/format";
import { AnimatedNumber } from "@/lib/motion";
import { cn } from "@/lib/utils";

type Row = {
	key: string;
	label: string;
	detail: string;
	spend: number;
	amount: string;
};

function BarList({
	rows,
	currency,
	capitalize = false,
}: {
	rows: Row[];
	currency: string | null;
	capitalize?: boolean;
}) {
	const max = Math.max(...rows.map((r) => r.spend), 0.01);
	// The stagger plays on the first view only. Later changes (a year, By count)
	// resize the bars in place, and a new row grows without waiting its turn.
	const entered = useRef(false);
	useEffect(() => {
		entered.current = true;
	}, []);
	return (
		<ul className="space-y-3">
			{rows.map((r, i) => (
				<li
					key={r.key}
					className="grid grid-cols-[minmax(0,11rem)_1fr_5.5rem] items-center gap-x-4 gap-y-1 max-sm:grid-cols-[1fr_5.5rem]"
				>
					<span className="min-w-0">
						<span className={cn("block truncate", capitalize && "capitalize")}>
							{r.label}
						</span>
						<span className="block text-xs text-faint">{r.detail}</span>
					</span>
					<div className="h-2 overflow-hidden rounded-[2px] bg-muted max-sm:order-last max-sm:col-span-2">
						<m.div
							className="h-full origin-left rounded-[2px] bg-highlight"
							initial={{ scaleX: 0 }}
							animate={{
								scaleX: Math.max(r.spend / max, 0.01),
								transition: entered.current
									? undefined
									: { delay: Math.min(i, 8) * 0.03 },
							}}
						/>
					</div>
					<span className="text-right font-medium tabular-nums">
						{formatAmount(r.amount, currency)}
					</span>
				</li>
			))}
		</ul>
	);
}

function Block({
	title,
	children,
	action,
}: {
	title: string;
	children: React.ReactNode;
	action?: React.ReactNode;
}) {
	return (
		<section className="space-y-4">
			<div className="flex items-center justify-between gap-4 border-b pb-2">
				<h2 className="font-semibold">{title}</h2>
				{action}
			</div>
			{children}
		</section>
	);
}

function CurrencySection({
	data,
	showCurrency,
}: {
	data: InsightsCurrencyDto;
	showCurrency: boolean;
}) {
	const [by, setBy] = useState<"spend" | "count">("spend");
	const { currency } = data;
	const kinds: Row[] = data.byKind.map((k) => ({
		key: k.kind,
		label: ITEM_KIND_LABELS[k.kind],
		detail: plural(k.itemCount, "item"),
		spend: Number(k.spend),
		amount: k.spend,
	}));
	const items: Row[] = (
		by === "spend" ? data.topItemsBySpend : data.topItemsByCount
	).map((it) => ({
		key: it.name,
		label: it.name,
		detail: `Bought ${plural(it.count, "time")}`,
		spend: Number(it.spend),
		amount: it.spend,
	}));
	const merchants: Row[] = data.topMerchants.map((mc) => ({
		key: mc.merchant,
		label: mc.merchant,
		detail: plural(mc.receiptCount, "receipt"),
		spend: Number(mc.spend),
		amount: mc.spend,
	}));

	const itemsCoverTotal = data.itemSpend === data.spend;

	return (
		<section
			aria-label={showCurrency ? (currency ?? "Currency not read") : undefined}
			className="space-y-10"
		>
			<div className="flex flex-col gap-2.5">
				{showCurrency && (
					<span className="text-sm font-medium text-muted-foreground">
						{currency ?? "Currency not read"}
					</span>
				)}
				<span className="type-hero-number">
					<AnimatedNumber
						value={Number(data.spend)}
						format={(n) => formatAmount(n, currency)}
					/>
				</span>
				<span className="text-muted-foreground">
					Receipt totals from {plural(data.receiptCount, "approved receipt")}.
				</span>
			</div>

			<Block
				title="What you bought"
				action={
					<span className="text-right text-[13px] text-faint">
						{itemsCoverTotal
							? "From line items"
							: `From line items: ${formatAmount(data.itemSpend, currency)} of ${formatAmount(data.spend, currency)}`}
					</span>
				}
			>
				{kinds.length > 0 ? (
					<BarList rows={kinds} currency={currency} />
				) : (
					<p className="text-sm text-muted-foreground">
						None of these receipts have line items yet.
					</p>
				)}
				{kinds.length > 0 && data.itemizedReceiptCount < data.receiptCount && (
					<p className="text-[13px] text-faint">
						{data.receiptCount - data.itemizedReceiptCount === 1
							? "1 receipt has no line items, so it isn't in these bars."
							: `${plural(data.receiptCount - data.itemizedReceiptCount, "receipt")} have no line items, so they aren't in these bars.`}
					</p>
				)}
			</Block>

			<div className="grid gap-10 md:grid-cols-2">
				<Block
					title="Top items"
					action={
						<fieldset className="flex gap-1">
							<legend className="sr-only">Rank items by</legend>
							{(["spend", "count"] as const).map((v) => (
								<Button
									key={v}
									size="xs"
									variant="ghost"
									aria-pressed={by === v}
									onClick={() => setBy(v)}
									className="text-muted-foreground aria-pressed:bg-accent aria-pressed:text-accent-foreground"
								>
									{v === "spend" ? "By spend" : "By count"}
								</Button>
							))}
						</fieldset>
					}
				>
					<BarList rows={items} currency={currency} capitalize />
				</Block>
				<Block
					title="Top merchants"
					action={
						<span className="text-[13px] text-faint">Receipt totals</span>
					}
				>
					<BarList rows={merchants} currency={currency} />
				</Block>
			</div>
		</section>
	);
}

function BlockSkeleton({ rows }: { rows: number }) {
	return (
		<div className="space-y-4">
			<div className="flex h-[33px] items-center border-b pb-2">
				<div className="shimmer h-4 w-32 rounded bg-muted" />
			</div>
			<div className="space-y-3">
				{Array.from({ length: rows }, (_, i) => (
					<div
						// biome-ignore lint/suspicious/noArrayIndexKey: static placeholders
						key={i}
						className="grid h-10 grid-cols-[minmax(0,11rem)_1fr_5.5rem] items-center gap-x-4 max-sm:grid-cols-[1fr_5.5rem]"
					>
						<div className="shimmer h-4 w-3/4 rounded bg-muted" />
						<div
							className="shimmer h-2 rounded-[2px] bg-muted max-sm:hidden"
							style={{ width: `${90 - i * 16}%` }}
						/>
						<div className="shimmer ml-auto h-4 w-16 rounded bg-muted" />
					</div>
				))}
			</div>
		</div>
	);
}

function Skeleton() {
	return (
		<div role="status" aria-label="Loading insights" className="space-y-10">
			<div className="flex flex-col gap-2.5">
				<div className="shimmer h-14 w-64 max-w-full rounded-lg bg-muted" />
				<div className="shimmer h-[22px] w-72 max-w-full rounded bg-muted" />
			</div>
			<BlockSkeleton rows={5} />
			<div className="grid gap-10 md:grid-cols-2">
				<BlockSkeleton rows={4} />
				<BlockSkeleton rows={4} />
			</div>
		</div>
	);
}

function Body({ data }: { data: InsightsDto }) {
	if (data.currencies.length === 0)
		return (
			<div className="border-t">
				<EmptyState
					icon={<GrowingChart />}
					title={`Nothing to show for ${data.year}`}
					action={
						<Link
							to="/"
							className="text-sm font-medium text-highlight underline-offset-2 hover:underline pointer-coarse:inline-flex pointer-coarse:min-h-tap pointer-coarse:items-center"
						>
							Go to receipts
						</Link>
					}
				>
					What you buy shows up here once you approve receipts with a{" "}
					{data.year} date.
				</EmptyState>
			</div>
		);
	return (
		<div className="space-y-16">
			{data.currencies.map((c) => (
				<CurrencySection
					key={c.currency ?? "unknown"}
					data={c}
					showCurrency={data.currencies.length > 1}
				/>
			))}
		</div>
	);
}

export function InsightsPage() {
	const [year, setYear] = useState(THIS_YEAR);
	const { data, error, isPending, isPlaceholderData } = useQuery({
		queryKey: ["insights", year],
		queryFn: () => api.insights(year),
		placeholderData: keepPreviousData,
	});

	return (
		<div className="space-y-2.5">
			<div className="flex flex-wrap items-center gap-3">
				<h1 className="text-[15px] font-medium text-muted-foreground">
					Insights for
					<span className="sr-only"> {year}</span>
				</h1>
				<YearSelect year={year} years={data?.years ?? []} onChange={setYear} />
			</div>
			{isPending && <Skeleton />}
			{error && (
				<p className="text-destructive" role="alert">
					Could not load insights: {error.message}
				</p>
			)}
			{data && (
				<Stale stale={isPlaceholderData}>
					<Body data={data} />
				</Stale>
			)}
		</div>
	);
}
