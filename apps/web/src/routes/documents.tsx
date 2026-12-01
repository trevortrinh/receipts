import type { DocumentSummaryDto } from "@receipts/schemas";
import { SUPPORTED_MIME_TYPES } from "@receipts/schemas";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import {
	createColumnHelper,
	tableFeatures,
	useTable,
} from "@tanstack/react-table";
import { Upload } from "lucide-react";
import { m } from "motion/react";
import { useRef, useState } from "react";
import { CategoryIcon } from "@/components/CategoryIcon";
import { EmptyState } from "@/components/EmptyState";
import { PrintingReceipt, Viewfinder } from "@/components/MotionIcons";
import { StatusBadge } from "@/components/StatusBadge";
import { Button } from "@/components/ui/button";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/components/ui/table";
import { api } from "@/lib/api";
import {
	categoryLabel,
	DISPLAY_STATUS_LABELS,
	type DisplayStatus,
	displayStatus,
	formatDate,
	formatMoney,
	isActive,
	isHashLike,
	receiptTitle,
} from "@/lib/format";
import { cn } from "@/lib/utils";

const features = tableFeatures({});
const helper = createColumnHelper<typeof features, DocumentSummaryDto>();
const dash = <span className="text-faint">–</span>;

const statusOf = (d: DocumentSummaryDto) =>
	displayStatus(d.status, Boolean(d.receipt?.reviewedAt));

const titleOf = (d: DocumentSummaryDto) =>
	receiptTitle(d.receipt) ??
	(isHashLike(d.filename) ? "New receipt" : d.filename);

const columns = helper.columns([
	helper.accessor((d) => d.receipt?.merchant ?? null, {
		id: "merchant",
		header: "Merchant",
		cell: (c) => {
			const d = c.row.original;
			const subline = d.receipt && !isHashLike(d.filename) ? d.filename : null;
			return (
				<Link
					to="/documents/$id"
					params={{ id: d.id }}
					className="block min-w-0 rounded-sm"
				>
					<span className="block truncate font-medium">{titleOf(d)}</span>
					{subline && (
						<span className="block truncate text-xs font-normal text-faint">
							{subline}
						</span>
					)}
				</Link>
			);
		},
	}),
	helper.accessor((d) => d.receipt?.purchasedOn ?? null, {
		id: "date",
		header: "Date",
		cell: (c) => (
			<span className="text-muted-foreground">
				{formatDate(c.getValue()) || dash}
			</span>
		),
	}),
	helper.accessor((d) => d.receipt?.category ?? null, {
		id: "category",
		header: "Category",
		cell: (c) => {
			const category = c.getValue();
			return category ? (
				<span className="flex items-center gap-2">
					<CategoryIcon category={category} />
					{categoryLabel(category)}
				</span>
			) : (
				dash
			);
		},
	}),
	helper.accessor((d) => d.receipt?.total ?? null, {
		id: "total",
		header: "Amount",
		cell: (c) => {
			const total = c.getValue();
			const currency = c.row.original.receipt?.currency ?? null;
			const shown =
				total === null || currency !== null
					? formatMoney(total, currency ?? undefined)
					: Number(total).toFixed(2);
			return <span className="font-medium">{shown || dash}</span>;
		},
	}),
	helper.accessor("status", {
		header: "Status",
		cell: (c) => (
			<StatusBadge
				status={c.row.original.status}
				approved={Boolean(c.row.original.receipt?.reviewedAt)}
			/>
		),
	}),
]);

// Fixed widths keep the numbers and pills in line from row to row.
const COLUMN_CLASS: Record<string, string> = {
	merchant: "w-auto max-w-0",
	date: "w-36",
	category: "w-48",
	total: "w-32 text-right",
	status: "w-40 pl-6",
};

const MotionRow = m.create(TableRow);

// Only a fresh upload slides in, not every row on each visit or filter change.
const JUST_UPLOADED_MS = 5_000;

const NO_ROWS: DocumentSummaryDto[] = [];

type Filter = "all" | DisplayStatus;

const FILTER_ORDER: DisplayStatus[] = [
	"needs_review",
	"ready",
	"approved",
	"processing",
	"failed",
];

function DocumentsTable({ rows }: { rows: DocumentSummaryDto[] }) {
	const table = useTable({ features, columns, data: rows });
	const navigate = useNavigate();

	return (
		<Table className="table-fixed">
			<TableHeader>
				{table.getHeaderGroups().map((group) => (
					<TableRow key={group.id} className="hover:bg-transparent">
						{group.headers.map((header) => (
							<TableHead
								key={header.id}
								className={cn(
									"h-10 px-4 text-[13px] font-normal text-faint",
									COLUMN_CLASS[header.id],
								)}
							>
								{header.isPlaceholder ? null : (
									<table.FlexRender header={header} />
								)}
							</TableHead>
						))}
					</TableRow>
				))}
			</TableHeader>
			<TableBody>
				{table.getRowModel().rows.map((row) => (
					<MotionRow
						key={row.id}
						initial={
							Date.now() - Date.parse(row.original.createdAt) < JUST_UPLOADED_MS
								? { opacity: 0, y: -6 }
								: false
						}
						animate={{ opacity: 1, y: 0 }}
						onClick={() =>
							navigate({
								to: "/documents/$id",
								params: { id: row.original.id },
							})
						}
						className="cursor-pointer transition-colors duration-(--duration-fast) hover:bg-muted/70 focus-within:bg-muted/70 active:bg-muted"
					>
						{row.getAllCells().map((cell) => (
							<TableCell
								key={cell.id}
								className={cn(
									"h-[52px] truncate px-4 py-2 tabular-nums",
									COLUMN_CLASS[cell.column.id],
								)}
							>
								<table.FlexRender cell={cell} />
							</TableCell>
						))}
					</MotionRow>
				))}
			</TableBody>
		</Table>
	);
}

function SkeletonRows() {
	return (
		<div role="status" aria-label="Loading receipts" className="border-t">
			{Array.from({ length: 6 }, (_, i) => (
				<div
					// biome-ignore lint/suspicious/noArrayIndexKey: static placeholders
					key={i}
					className="flex h-[52px] items-center gap-6 border-b px-4"
				>
					<div className="shimmer h-4 flex-1 rounded bg-muted" />
					<div className="shimmer hidden h-4 w-24 rounded bg-muted sm:block" />
					<div className="shimmer hidden h-4 w-28 rounded bg-muted md:block" />
					<div className="shimmer h-4 w-16 rounded bg-muted" />
					<div className="shimmer h-6 w-24 rounded-md bg-muted" />
				</div>
			))}
		</div>
	);
}

export function DocumentsPage() {
	const queryClient = useQueryClient();
	const input = useRef<HTMLInputElement>(null);
	const [over, setOver] = useState(false);
	const [errors, setErrors] = useState<string[]>([]);
	const [filter, setFilter] = useState<Filter>("all");

	const { data, error, isPending } = useQuery({
		queryKey: ["documents"],
		queryFn: api.listDocuments,
		refetchInterval: (q) =>
			q.state.data?.some((d) => isActive(d.status)) ? 1500 : false,
	});

	const upload = useMutation({
		mutationFn: async (files: File[]) => {
			const failed: string[] = [];
			for (const file of files) {
				try {
					await api.upload(file);
				} catch (e) {
					failed.push(`${file.name}: ${e instanceof Error ? e.message : e}`);
				}
				await queryClient.invalidateQueries({ queryKey: ["documents"] });
			}
			setErrors(failed);
		},
	});

	function accept(list: FileList | null) {
		if (!list) return;
		const all = [...list];
		const ok = all.filter((f) =>
			(SUPPORTED_MIME_TYPES as readonly string[]).includes(f.type),
		);
		const rejected = all
			.filter((f) => !ok.includes(f))
			.map((f) => `${f.name}: only JPEG, PNG and WebP images are supported`);
		setErrors(rejected);
		if (ok.length) upload.mutate(ok);
	}

	const all = data ?? NO_ROWS;
	const counts = new Map<DisplayStatus, number>();
	for (const d of all)
		counts.set(statusOf(d), (counts.get(statusOf(d)) ?? 0) + 1);
	const filters: [Filter, string, number][] = [
		["all", "All", all.length],
		...FILTER_ORDER.filter(
			(f) =>
				counts.has(f) ||
				f === "needs_review" ||
				f === "ready" ||
				f === "approved",
		).map((f): [Filter, string, number] => [
			f,
			DISPLAY_STATUS_LABELS[f],
			counts.get(f) ?? 0,
		]),
	];
	const rows = all.filter((d) => filter === "all" || statusOf(d) === filter);

	return (
		<section
			aria-label="Receipts. Drop receipt images anywhere here to upload."
			className={cn(
				"relative -m-3 space-y-6 rounded-lg border border-transparent p-3",
			)}
			onDragOver={(e) => {
				e.preventDefault();
				setOver(true);
			}}
			onDragLeave={(e) => {
				if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false);
			}}
			onDrop={(e) => {
				e.preventDefault();
				setOver(false);
				accept(e.dataTransfer.files);
			}}
		>
			{over && (
				<div className="pointer-events-none absolute inset-0 z-10 flex min-h-80 rounded-lg bg-background/95 p-3">
					<div className="pop-in flex flex-1 flex-col items-center justify-center gap-1 rounded-lg border-[1.5px] border-dashed border-highlight bg-card text-center">
						<Viewfinder />
						<p className="mt-2 font-semibold">Drop to upload</p>
						<p className="text-sm text-muted-foreground">
							JPEG, PNG or WebP photos of receipts
						</p>
					</div>
				</div>
			)}
			<div className="flex items-start justify-between gap-4">
				<div className="space-y-1">
					<h1 className="text-3xl leading-tight font-semibold tracking-tight">
						Receipts
					</h1>
					<p className="text-muted-foreground">
						Drop photos anywhere on this page to add them.
					</p>
				</div>
				<Button
					onClick={() => input.current?.click()}
					disabled={upload.isPending}
				>
					<Upload strokeWidth={1.5} />
					{upload.isPending ? "Uploading..." : "Upload receipts"}
				</Button>
				<input
					ref={input}
					type="file"
					multiple
					hidden
					accept={SUPPORTED_MIME_TYPES.join(",")}
					onChange={(e) => {
						accept(e.target.files);
						e.target.value = "";
					}}
				/>
			</div>

			{errors.length > 0 && (
				<ul className="space-y-0.5 text-sm text-destructive" role="alert">
					{errors.map((e) => (
						<li key={e}>{e}</li>
					))}
				</ul>
			)}

			<fieldset className="flex flex-wrap gap-2">
				<legend className="sr-only">Filter receipts</legend>
				{filters.map(([value, label, count]) => (
					<Button
						key={value}
						size="sm"
						variant="outline"
						aria-pressed={filter === value}
						onClick={() => setFilter(value)}
						className="aria-pressed:border-primary aria-pressed:bg-accent aria-pressed:text-accent-foreground"
					>
						{label}
						<span className="text-faint tabular-nums">{count}</span>
					</Button>
				))}
			</fieldset>

			{isPending && <SkeletonRows />}
			{error && (
				<p className="text-destructive" role="alert">
					Could not load receipts: {error.message}
				</p>
			)}
			{data && data.length === 0 && (
				<EmptyState
					icon={<PrintingReceipt />}
					title="No receipts yet"
					action={
						<Button onClick={() => input.current?.click()}>
							<Upload strokeWidth={1.5} />
							Upload receipts
						</Button>
					}
				>
					Drop photos of receipts here, or snap them with your phone. Each one
					is read in a few seconds.
				</EmptyState>
			)}
			{data && data.length > 0 && rows.length === 0 && (
				<p className="py-16 text-center text-muted-foreground">
					Nothing in this view.
				</p>
			)}
			{rows.length > 0 && <DocumentsTable rows={rows} />}
		</section>
	);
}
