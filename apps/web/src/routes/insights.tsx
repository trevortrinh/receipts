import type { InsightsCurrencyDto, InsightsDto } from "@receipts/schemas";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { m } from "motion/react";
import { useState } from "react";
import { EmptyState } from "@/components/EmptyState";
import { GrowingChart } from "@/components/MotionIcons";
import { Button, buttonVariants } from "@/components/ui/button";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { api } from "@/lib/api";
import { formatMoney, ITEM_KIND_LABELS } from "@/lib/format";
import { cn } from "@/lib/utils";

const THIS_YEAR = new Date().getFullYear();
const YEARS = Array.from({ length: 6 }, (_, i) => THIS_YEAR - i);

type Row = {
	key: string;
	label: string;
	detail: string;
	spend: number;
	amount: string;
};

function money(amount: string, currency: string | null) {
	if (currency) return formatMoney(amount, currency);
	return Number(amount).toLocaleString("en-US", {
		minimumFractionDigits: 2,
		maximumFractionDigits: 2,
	});
}

const plural = (n: number, one: string, many = `${one}s`) =>
	`${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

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
								transition: { delay: Math.min(i, 8) * 0.03 },
							}}
						/>
					</div>
					<span className="text-right font-medium tabular-nums">
						{money(r.amount, currency)}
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

	return (
		<div className="space-y-10">
			<div className="space-y-2">
				{showCurrency && (
					<p className="text-sm font-medium text-muted-foreground">
						{currency ?? "Currency not read"}
					</p>
				)}
				<p className="text-6xl leading-none font-semibold tracking-tight tabular-nums">
					{money(data.spend, currency)}
				</p>
				<p className="text-muted-foreground">
					Spent across {plural(data.receiptCount, "receipt")} and{" "}
					{plural(data.itemCount, "item")}.
				</p>
			</div>

			<Block title="What you bought">
				<BarList rows={kinds} currency={currency} />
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
				<Block title="Top merchants">
					<BarList rows={merchants} currency={currency} />
				</Block>
			</div>
		</div>
	);
}

function Skeleton() {
	return (
		<div role="status" aria-label="Loading insights" className="space-y-10">
			<div className="space-y-3">
				<div className="shimmer h-14 w-64 rounded-lg bg-muted" />
				<div className="shimmer h-4 w-72 rounded bg-muted" />
			</div>
			{Array.from({ length: 5 }, (_, i) => (
				<div
					// biome-ignore lint/suspicious/noArrayIndexKey: static placeholders
					key={i}
					className="shimmer h-5 rounded bg-muted"
					style={{ width: `${90 - i * 12}%` }}
				/>
			))}
		</div>
	);
}

function Body({ data }: { data: InsightsDto }) {
	if (data.currencies.length === 0)
		return (
			<EmptyState
				icon={<GrowingChart />}
				title={`Nothing to show for ${data.year}`}
				action={
					<Link to="/" className={buttonVariants({ variant: "outline" })}>
						Go to receipts
					</Link>
				}
			>
				What you buy shows up here once your {data.year} receipts have line
				items.
			</EmptyState>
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
	const { data, error, isPending } = useQuery({
		queryKey: ["insights", year],
		queryFn: () => api.insights(year),
	});

	return (
		<div className="max-w-3xl space-y-10">
			<div className="flex items-start justify-between gap-4">
				<div className="space-y-1">
					<h1 className="text-3xl leading-tight font-semibold tracking-tight">
						Insights
					</h1>
					<p className="text-muted-foreground">
						What you buy, from line items.
					</p>
				</div>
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
			{isPending && <Skeleton />}
			{error && (
				<p className="text-destructive" role="alert">
					Could not load insights: {error.message}
				</p>
			)}
			{data && <Body data={data} />}
		</div>
	);
}
