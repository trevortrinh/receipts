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
	formatDate,
	formatMoney,
	isActive,
	receiptTitle,
} from "@/lib/format";
import { cn } from "@/lib/utils";

const features = tableFeatures({});
const helper = createColumnHelper<typeof features, DocumentSummaryDto>();
const dash = <span className="text-faint">–</span>;

const columns = helper.columns([
	helper.accessor((d) => d.receipt?.merchant ?? null, {
		id: "merchant",
		header: "Merchant",
		cell: (c) => (
			<Link
				to="/documents/$id"
				params={{ id: c.row.original.id }}
				className="block font-medium hover:text-primary"
			>
				{receiptTitle(c.row.original.receipt) ?? c.row.original.filename}
				{c.row.original.receipt && (
					<span className="block text-xs font-normal text-faint">
						{c.row.original.filename}
					</span>
				)}
			</Link>
		),
	}),
	helper.accessor((d) => d.receipt?.purchasedOn ?? null, {
		id: "date",
		header: "Date",
		cell: (c) => formatDate(c.getValue()) || dash,
	}),
	helper.accessor((d) => d.receipt?.category ?? null, {
		id: "category",
		header: "Category",
		cell: (c) => (c.getValue() ? categoryLabel(c.getValue()) : dash),
	}),
	helper.accessor((d) => d.receipt?.total ?? null, {
		id: "total",
		header: "Total",
		cell: (c) => (
			<span className="block text-right font-medium">
				{formatMoney(c.getValue()) || dash}
			</span>
		),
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

const MotionRow = m.create(TableRow);

// Only a fresh upload slides in, not every row on each visit or filter change.
const JUST_UPLOADED_MS = 5_000;

const NO_ROWS: DocumentSummaryDto[] = [];

type Filter = "all" | "review" | "approved";

const FILTERS: [Filter, string][] = [
	["all", "All"],
	["review", "To review"],
	["approved", "Approved"],
];

const matches = (d: DocumentSummaryDto, f: Filter) =>
	f === "all" || (f === "approved") === Boolean(d.receipt?.reviewedAt);

function DocumentsTable({ rows }: { rows: DocumentSummaryDto[] }) {
	const table = useTable({ features, columns, data: rows });
	const navigate = useNavigate();

	return (
		<Table>
			<TableHeader>
				{table.getHeaderGroups().map((group) => (
					<TableRow key={group.id} className="hover:bg-transparent">
						{group.headers.map((header) => (
							<TableHead
								key={header.id}
								className={cn(
									"h-10 font-medium text-muted-foreground",
									header.id === "total" && "text-right",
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
						className="cursor-pointer hover:bg-accent/50 focus-within:bg-accent/50"
					>
						{row.getAllCells().map((cell) => (
							<TableCell key={cell.id} className="h-14">
								<table.FlexRender cell={cell} />
							</TableCell>
						))}
					</MotionRow>
				))}
			</TableBody>
		</Table>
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

	const rows = (data ?? NO_ROWS).filter((d) => matches(d, filter));

	return (
		<section
			aria-label="Receipts. Drop receipt images anywhere here to upload."
			className={cn(
				"relative -m-3 space-y-6 rounded-lg border border-transparent p-3",
				over && "border-primary border-dashed bg-accent/40",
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
				<div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 rounded-lg bg-background/90">
					<Upload className="size-5 text-highlight" />
					<p className="font-medium">Drop to upload</p>
					<p className="text-sm text-muted-foreground">
						JPEG, PNG or WebP photos of receipts
					</p>
				</div>
			)}
			<div className="flex items-center justify-between gap-4">
				<h1 className="text-2xl font-semibold tracking-tight">Receipts</h1>
				<Button
					onClick={() => input.current?.click()}
					disabled={upload.isPending}
				>
					<Upload />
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

			<fieldset className="flex gap-2">
				<legend className="sr-only">Filter documents</legend>
				{FILTERS.map(([value, label]) => (
					<Button
						key={value}
						size="sm"
						variant="outline"
						aria-pressed={filter === value}
						onClick={() => setFilter(value)}
						className="aria-pressed:border-primary aria-pressed:bg-accent aria-pressed:text-accent-foreground"
					>
						{label}
					</Button>
				))}
			</fieldset>

			{isPending && (
				<p className="text-muted-foreground">Loading documents...</p>
			)}
			{error && (
				<p className="text-destructive" role="alert">
					Could not load documents: {error.message}
				</p>
			)}
			{data && data.length === 0 && (
				<p className="py-16 text-center text-muted-foreground">
					No receipts yet. Drop photos here or choose Upload receipts.
				</p>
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
