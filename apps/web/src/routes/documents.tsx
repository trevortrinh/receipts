import type { DocumentSummaryDto } from "@receipts/schemas";
import { SUPPORTED_MIME_TYPES } from "@receipts/schemas";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import {
	createColumnHelper,
	tableFeatures,
	useTable,
} from "@tanstack/react-table";
import { Upload } from "lucide-react";
import { m } from "motion/react";
import {
	type AnimationEvent,
	type MouseEvent,
	useEffect,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import { CategoryIcon } from "@/components/CategoryIcon";
import { EmptyState } from "@/components/EmptyState";
import { PrintingReceipt, Viewfinder } from "@/components/MotionIcons";
import { amountOf, ReceiptPreview } from "@/components/ReceiptPreview";
import { ReceiptThumb } from "@/components/ReceiptThumb";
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
	isHashLike,
	receiptTitle,
} from "@/lib/format";
import {
	QUEUE_ORDER_LABEL,
	type QueueFilter,
	type QueueSearch,
	statusOf,
	useReceiptQueue,
} from "@/lib/queue";
import { fetchSamples } from "@/lib/samples";
import { useShortcuts } from "@/lib/shortcuts";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";

const route = getRouteApi("/");

const features = tableFeatures({});
const helper = createColumnHelper<typeof features, DocumentSummaryDto>();
const dash = <span className="text-faint">–</span>;

const titleOf = (d: DocumentSummaryDto) =>
	receiptTitle(d.receipt) ??
	(isHashLike(d.filename) ? "New receipt" : d.filename);

const THIS_YEAR = new Date().getFullYear();

/** "Nov 28" this year, "Nov 28, 2025" otherwise. */
function shortDate(iso: string | null) {
	if (!iso) return "";
	const d = new Date(`${iso.slice(0, 10)}T00:00:00`);
	if (Number.isNaN(d.getTime())) return iso;
	return d.toLocaleDateString("en-US", {
		month: "short",
		day: "numeric",
		...(d.getFullYear() === THIS_YEAR ? {} : { year: "numeric" }),
	});
}

function Title({ d }: { d: DocumentSummaryDto }) {
	return (
		<span
			className={cn("block truncate font-medium", !d.receipt && "text-faint")}
		>
			{titleOf(d)}
		</span>
	);
}

const Badge = ({ d }: { d: DocumentSummaryDto }) => (
	<StatusBadge status={d.status} approved={Boolean(d.receipt?.reviewedAt)} />
);

const columns = helper.columns([
	helper.accessor((d) => d.receipt?.merchant ?? null, {
		id: "merchant",
		header: "Merchant",
		cell: (c) => {
			const d = c.row.original;
			return (
				<>
					<span className="hidden min-w-0 items-center gap-3 sm:flex">
						<ReceiptThumb id={d.id} />
						<Title d={d} />
					</span>
					<span className="flex min-w-0 items-center gap-3 sm:hidden">
						<ReceiptThumb id={d.id} className="h-[42px] w-8" />
						<span className="flex min-w-0 flex-1 flex-col gap-1">
							<span className="flex items-baseline justify-between gap-3">
								<Title d={d} />
								<span className="shrink-0 font-medium">{amountOf(d)}</span>
							</span>
							<span className="flex items-center justify-between gap-3">
								<span className="truncate text-[14px] text-muted-foreground">
									{shortDate(d.receipt?.purchasedOn ?? null)}
								</span>
								<Badge d={d} />
							</span>
						</span>
					</span>
				</>
			);
		},
	}),
	helper.accessor((d) => d.receipt?.purchasedOn ?? null, {
		id: "date",
		header: "Date",
		cell: (c) => (
			<span className="text-muted-foreground">
				{shortDate(c.getValue()) || dash}
			</span>
		),
	}),
	helper.accessor((d) => d.receipt?.category ?? null, {
		id: "category",
		header: "Category",
		cell: (c) => {
			const category = c.getValue();
			if (category)
				return (
					<span className="flex min-w-0 items-center gap-2 text-muted-foreground">
						<CategoryIcon category={category} />
						<span className="truncate">{categoryLabel(category)}</span>
					</span>
				);
			return statusOf(c.row.original) === "processing" ? null : (
				<span className="text-faint">Not set</span>
			);
		},
	}),
	helper.accessor((d) => d.receipt?.total ?? null, {
		id: "total",
		header: "Amount",
		cell: (c) => (
			<span className="font-medium">{amountOf(c.row.original) || dash}</span>
		),
	}),
	helper.accessor("status", {
		header: "Status",
		cell: (c) => <Badge d={c.row.original} />,
	}),
]);

// Widths follow the mockup's grid. Below sm the merchant cell carries the
// whole two-line row, and Category waits for md so the merchant keeps room.
// Between lg and xl the preview panel takes 364px, so Category steps aside
// again; the panel shows it.
const COLUMN_CLASS: Record<string, string> = {
	merchant: "pl-4 pr-2",
	date: "hidden w-[116px] px-2 sm:table-cell",
	category: "hidden w-[132px] px-2 md:table-cell lg:hidden xl:table-cell",
	total: "hidden w-[104px] px-2 text-right sm:table-cell",
	status: "hidden w-[140px] pr-4 pl-2 sm:table-cell",
};

const MotionRow = m.create(TableRow);

// Only a fresh upload slides in, not every row on each visit or filter change.
const JUST_UPLOADED_MS = 5_000;

/** What the list says when a filter matches nothing. */
const EMPTY_FILTER: Record<DisplayStatus, string> = {
	processing: "Nothing is being read right now.",
	needs_review: "Nothing needs review.",
	failed: "No failed reads.",
	ready: "Nothing is waiting to be approved.",
	approved: "No approved receipts yet.",
};

const FILTER_ORDER: DisplayStatus[] = [
	"needs_review",
	"ready",
	"approved",
	"processing",
	"failed",
];

const WIDE_QUERY = "(min-width: 64rem)";
const subscribeWide = (cb: () => void) => {
	const mq = window.matchMedia(WIDE_QUERY);
	mq.addEventListener("change", cb);
	return () => mq.removeEventListener("change", cb);
};
/** The preview sits beside the list only when both fit (Tailwind's lg). */
const useWide = () =>
	useSyncExternalStore(subscribeWide, () => matchMedia(WIDE_QUERY).matches);

/** Rows whose photo was just read, so each can flash once as it settles. */
function useJustRead(all: DocumentSummaryDto[]) {
	const before = useRef<Map<string, DisplayStatus> | null>(null);
	const [ids, setIds] = useState<ReadonlySet<string>>(new Set());
	useEffect(() => {
		const prev = before.current;
		before.current = new Map(all.map((d) => [d.id, statusOf(d)]));
		if (!prev) return;
		const done = all
			.filter(
				(d) => prev.get(d.id) === "processing" && statusOf(d) !== "processing",
			)
			.map((d) => d.id);
		if (done.length > 0) setIds((s) => new Set([...s, ...done]));
	}, [all]);
	const settle = (id: string) =>
		setIds((s) => new Set([...s].filter((x) => x !== id)));
	return [ids, settle] as const;
}

function DocumentsTable({
	rows,
	selectedId,
	flashing,
	onSettled,
	onActivate,
	search,
}: {
	rows: DocumentSummaryDto[];
	selectedId: string | undefined;
	flashing: ReadonlySet<string>;
	onSettled: (id: string) => void;
	onActivate: (id: string, e: MouseEvent) => void;
	search: QueueSearch;
}) {
	const table = useTable({
		features,
		columns,
		data: rows,
		getRowId: (d) => d.id,
	});

	return (
		<Table className="table-fixed">
			<caption className="sr-only">{QUEUE_ORDER_LABEL}</caption>
			<TableHeader className="max-sm:hidden">
				{table.getHeaderGroups().map((group) => (
					<TableRow key={group.id} className="hover:bg-transparent">
						{group.headers.map((header) => (
							<TableHead
								key={header.id}
								className={cn(
									"h-auto pt-0 pb-2.5 text-[13px] font-normal text-faint",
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
				{table.getRowModel().rows.map((row) => {
					const d = row.original;
					return (
						<MotionRow
							key={row.id}
							initial={
								Date.now() - Date.parse(d.createdAt) < JUST_UPLOADED_MS
									? { opacity: 0, y: -6 }
									: false
							}
							animate={{ opacity: 1, y: 0 }}
							data-state={d.id === selectedId ? "selected" : undefined}
							onClick={(e: MouseEvent) => {
								if ((e.target as Element).closest("a, button")) return;
								onActivate(d.id, e);
							}}
							onAnimationEnd={(e: AnimationEvent) => {
								if (e.animationName === "flash") onSettled(d.id);
							}}
							className={cn(
								// Focus marks the whole row, not just the merchant link inside it.
								"cursor-pointer hover:bg-muted focus-within:bg-muted active:bg-muted data-[state=selected]:bg-accent has-[a:focus-visible]:outline-2 has-[a:focus-visible]:-outline-offset-2 has-[a:focus-visible]:outline-ring",
								flashing.has(d.id) && "flash",
							)}
						>
							{row.getAllCells().map((cell) => (
								<TableCell
									key={cell.id}
									className={cn(
										"truncate py-3 text-[15px]",
										COLUMN_CLASS[cell.column.id],
									)}
								>
									{cell.column.id === "merchant" ? (
										<Link
											to="/documents/$id"
											params={{ id: d.id }}
											search={search}
											onClick={(e) => onActivate(d.id, e)}
											className="block min-w-0 focus-visible:outline-none"
										>
											<table.FlexRender cell={cell} />
										</Link>
									) : (
										<table.FlexRender cell={cell} />
									)}
								</TableCell>
							))}
						</MotionRow>
					);
				})}
			</TableBody>
		</Table>
	);
}

const SKELETON_CHIPS = ["w-[66px]", "w-[128px]", "w-[82px]", "w-[104px]"];

/** Same boxes as the loaded page (chips, rows, preview), so nothing moves when data lands. */
function SkeletonRows({ wide }: { wide: boolean }) {
	return (
		<div
			role="status"
			aria-label="Loading receipts"
			className="flex flex-col gap-[24px]"
		>
			<div className="flex gap-2">
				{SKELETON_CHIPS.map((w) => (
					<div
						key={w}
						className={cn("h-[36px] rounded-md border pointer-coarse:h-tap", w)}
					/>
				))}
			</div>
			<div className="lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-[24px]">
				<div>
					<div className="hidden h-[30px] border-b sm:block" />
					{Array.from({ length: 7 }, (_, i) => (
						<div
							// biome-ignore lint/suspicious/noArrayIndexKey: static placeholders
							key={i}
							className="flex items-center gap-3 border-b py-3 pr-4 pl-4 sm:gap-4"
						>
							<div className="shimmer h-[42px] w-8 shrink-0 rounded-[4px] bg-muted sm:h-[34px] sm:w-[26px]" />
							<div className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
								<div className="shimmer h-4 w-3/5 rounded bg-muted sm:flex-1" />
								<div className="shimmer h-4 w-1/3 rounded bg-muted sm:w-[76px] sm:flex-none" />
							</div>
							<div className="flex flex-col items-end gap-2 sm:hidden">
								<div className="shimmer h-4 w-14 rounded bg-muted" />
								<div className="shimmer h-6 w-20 rounded-md bg-muted" />
							</div>
							<div className="shimmer hidden h-4 w-[100px] rounded bg-muted md:block" />
							<div className="shimmer hidden h-4 w-[72px] rounded bg-muted sm:block" />
							<div className="shimmer hidden h-6 w-[108px] rounded-md bg-muted sm:block" />
						</div>
					))}
				</div>
				{wide && (
					<div className="flex flex-col gap-5 rounded-lg border bg-card p-5">
						<div className="shimmer h-6 w-2/3 rounded bg-muted" />
						<div className="shimmer h-9 w-1/2 rounded bg-muted" />
						<div className="shimmer aspect-[3/4] max-h-[min(40vh,420px)] rounded-lg bg-muted" />
					</div>
				)}
			</div>
		</div>
	);
}

export function DocumentsPage() {
	const queryClient = useQueryClient();
	const navigate = route.useNavigate();
	const search = route.useSearch();
	const filter: QueueFilter = search.filter ?? "all";
	const queueSearch: QueueSearch = search.filter
		? { filter: search.filter }
		: {};
	const input = useRef<HTMLInputElement>(null);
	const [over, setOver] = useState(false);
	const [closed, setClosed] = useState(false);
	const wide = useWide();

	const { data, error, isPending, all, rows } = useReceiptQueue(filter);
	const [flashing, settle] = useJustRead(all);

	const selected =
		wide && !closed
			? (rows.find((d) => d.id === search.selected) ?? rows[0])
			: undefined;

	// Pin the default pick, so the preview stays on its receipt when the order
	// changes under it (approving it, or another finishing being read).
	const selectedId = selected?.id;
	useEffect(() => {
		if (selectedId && selectedId !== search.selected)
			navigate({
				search: (prev) => ({ ...prev, selected: selectedId }),
				replace: true,
				resetScroll: false,
			});
	}, [selectedId, search.selected, navigate]);

	function select(id: string | undefined) {
		setClosed(false);
		navigate({
			search: (prev) => ({ ...prev, selected: id }),
			replace: true,
			resetScroll: false,
		});
	}

	function openReview(id: string) {
		navigate({
			to: "/documents/$id",
			params: { id },
			search: queueSearch,
			viewTransition: true,
		});
	}

	/** Wide: the first click previews, a click on the previewed row opens it. */
	function activate(id: string, e: MouseEvent) {
		if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
		e.preventDefault();
		if (selected && selected.id !== id) select(id);
		else if (!wide || selected) openReview(id);
		else select(id);
	}

	function step(by: 1 | -1) {
		if (!selected) return;
		const next = rows[rows.findIndex((d) => d.id === selected.id) + by];
		if (!next) return;
		select(next.id);
		requestAnimationFrame(() =>
			document
				.querySelector("tr[data-state=selected]")
				?.scrollIntoView({ block: "nearest" }),
		);
	}
	const openSelected = () => selected && openReview(selected.id);
	useShortcuts({
		j: () => step(1),
		k: () => step(-1),
		Enter: openSelected,
		o: openSelected,
		u: () => input.current?.click(),
		Escape: selected ? () => setClosed(true) : undefined,
	});

	function setFilter(value: QueueFilter) {
		navigate({
			search: (prev) => ({
				...prev,
				filter: value === "all" ? undefined : value,
			}),
			replace: true,
			resetScroll: false,
		});
	}

	const upload = useMutation({
		mutationFn: async (files: File[]) => {
			const failed: string[] = [];
			const repeats: DocumentSummaryDto[] = [];
			for (const file of files) {
				try {
					const res = await api.upload(file);
					if (!res.created) repeats.push(res.document);
					else if (files.length === 1) select(res.document.id);
				} catch (e) {
					failed.push(`${file.name} (${e instanceof Error ? e.message : e})`);
				}
				await queryClient.invalidateQueries({ queryKey: ["documents"] });
			}
			const [repeat] = repeats;
			if (repeats.length === 1 && repeat)
				toast(`Already uploaded: ${titleOf(repeat)}`, "ok", {
					action: { label: "Open", onClick: () => openReview(repeat.id) },
				});
			else if (repeats.length > 1)
				toast(`${repeats.length} of these photos were already uploaded.`);
			if (failed.length > 0)
				toast(`Could not upload ${failed.join(", ")}`, "error");
		},
	});

	const loadSamples = useMutation({
		mutationFn: async () => upload.mutateAsync(await fetchSamples()),
		onError: (e) => toast(e.message, "error"),
	});

	function accept(list: FileList | null) {
		if (!list) return;
		const all = [...list];
		const ok = all.filter((f) =>
			(SUPPORTED_MIME_TYPES as readonly string[]).includes(f.type),
		);
		const rejected = all.filter((f) => !ok.includes(f)).map((f) => f.name);
		if (rejected.length > 0)
			toast(
				`Only JPEG, PNG and WebP photos can be added. Skipped ${rejected.join(", ")}.`,
				"error",
			);
		if (ok.length) upload.mutate(ok);
	}

	const counts = new Map<DisplayStatus, number>();
	for (const d of all)
		counts.set(statusOf(d), (counts.get(statusOf(d)) ?? 0) + 1);
	const filters: [QueueFilter, string, number][] = [
		["all", "All", all.length],
		...FILTER_ORDER.filter(
			(f) =>
				counts.has(f) ||
				f === "needs_review" ||
				f === "ready" ||
				f === "approved",
		).map((f): [QueueFilter, string, number] => [
			f,
			DISPLAY_STATUS_LABELS[f],
			counts.get(f) ?? 0,
		]),
	];

	return (
		<section
			aria-label="Receipts. Drop receipt images anywhere here to upload."
			className="relative -m-[12px] flex flex-col gap-[24px] rounded-lg border border-transparent p-[11px]"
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
						<p className="mt-2 font-semibold">Drop to add receipts</p>
						<p className="text-[14px] text-muted-foreground">
							A photo you already added is not added twice.
						</p>
					</div>
				</div>
			)}
			<div className="flex flex-wrap items-end justify-between gap-4">
				<div className="flex flex-col gap-1">
					<h1 className="type-page-title">Receipts</h1>
					<p className="text-muted-foreground">
						Drop photos anywhere on this page to add them.
					</p>
				</div>
				<Button
					onClick={() => input.current?.click()}
					disabled={upload.isPending}
					className="h-10 px-[18px] text-[15px]"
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

			{all.length > 0 && (
				<fieldset className="-m-[4px] flex min-w-0 gap-2 overflow-x-auto p-[4px] [scrollbar-width:none] sm:flex-wrap">
					<legend className="sr-only">Filter receipts</legend>
					{filters.map(([value, label, count]) => (
						<button
							type="button"
							key={value}
							aria-pressed={filter === value}
							onClick={() => setFilter(value)}
							className="group/chip inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-md border px-[14px] text-[14px] hover:bg-muted active:scale-[0.97] aria-pressed:border-highlight/45 aria-pressed:bg-accent aria-pressed:text-accent-foreground pointer-coarse:min-h-tap"
						>
							{label}
							<span className="text-[13px] text-faint tabular-nums group-aria-pressed/chip:text-accent-foreground">
								{count}
							</span>
						</button>
					))}
				</fieldset>
			)}

			{isPending && <SkeletonRows wide={wide} />}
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
						<div className="flex flex-wrap justify-center gap-2">
							<Button onClick={() => input.current?.click()}>
								<Upload strokeWidth={1.5} />
								Upload receipts
							</Button>
							<Button
								variant="outline"
								onClick={() => loadSamples.mutate()}
								disabled={upload.isPending || loadSamples.isPending}
							>
								{loadSamples.isPending
									? "Loading samples..."
									: "Load sample receipts"}
							</Button>
						</div>
					}
				>
					Drop photos of receipts here, or snap them with your phone. Each one
					is read in a few seconds.
				</EmptyState>
			)}
			{all.length > 0 && (
				<div
					className={cn(
						"items-start gap-[24px]",
						selected && "lg:grid lg:grid-cols-[minmax(0,1fr)_340px]",
					)}
				>
					<section aria-label="Receipt list" className="min-w-0">
						{rows.length > 0 ? (
							<DocumentsTable
								rows={rows}
								selectedId={selected?.id}
								flashing={flashing}
								onSettled={settle}
								onActivate={activate}
								search={queueSearch}
							/>
						) : (
							<div className="flex flex-col items-center gap-4 border-t py-16 text-center text-muted-foreground">
								<p>
									{filter === "all" ? "No receipts." : EMPTY_FILTER[filter]}
								</p>
								<Button
									variant="outline"
									className="h-9"
									onClick={() => setFilter("all")}
								>
									Show all receipts
								</Button>
							</div>
						)}
					</section>
					{selected && (
						<m.div
							key={selected.id}
							initial={{ opacity: 0, y: 6 }}
							animate={{ opacity: 1, y: 0 }}
							className="max-lg:hidden lg:sticky lg:top-[calc(var(--header-height)+var(--page-top))]"
						>
							<ReceiptPreview
								doc={selected}
								title={titleOf(selected)}
								search={queueSearch}
								onClose={() => setClosed(true)}
								onDeleted={() => {
									const i = rows.findIndex((d) => d.id === selected.id);
									select((rows[i + 1] ?? rows[i - 1])?.id);
								}}
							/>
						</m.div>
					)}
				</div>
			)}
		</section>
	);
}
