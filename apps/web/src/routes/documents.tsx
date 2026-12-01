import type { DocumentSummaryDto } from "@receipts/schemas";
import { SUPPORTED_MIME_TYPES } from "@receipts/schemas";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import {
	createColumnHelper,
	tableFeatures,
	useTable,
} from "@tanstack/react-table";
import { useRef, useState } from "react";
import { StatusBadge } from "../components/StatusBadge";
import { api } from "../lib/api";
import {
	categoryLabel,
	formatDate,
	formatMoney,
	isActive,
} from "../lib/format";

const features = tableFeatures({});
const helper = createColumnHelper<typeof features, DocumentSummaryDto>();
const muted = <span className="text-muted">None</span>;

const columns = helper.columns([
	helper.accessor("filename", {
		header: "File",
		cell: (c) => (
			<Link
				to="/documents/$id"
				params={{ id: c.row.original.id }}
				className="font-medium text-accent hover:underline"
			>
				{c.row.original.filename}
			</Link>
		),
	}),
	helper.accessor((d) => d.receipt?.merchant ?? null, {
		id: "merchant",
		header: "Merchant",
		cell: (c) => c.getValue() ?? muted,
	}),
	helper.accessor((d) => d.receipt?.purchasedOn ?? null, {
		id: "date",
		header: "Date",
		cell: (c) => formatDate(c.getValue()) || muted,
	}),
	helper.accessor((d) => d.receipt?.total ?? null, {
		id: "total",
		header: "Total",
		cell: (c) => (
			<span className="block text-right">
				{formatMoney(c.getValue()) || muted}
			</span>
		),
	}),
	helper.accessor((d) => d.receipt?.category ?? null, {
		id: "category",
		header: "Category",
		cell: (c) => categoryLabel(c.getValue()),
	}),
	helper.accessor("status", {
		header: "Status",
		cell: (c) => <StatusBadge status={c.row.original.status} />,
	}),
	helper.accessor((d) => d.receipt?.reviewedAt ?? null, {
		id: "reviewed",
		header: "Reviewed",
		cell: (c) =>
			c.getValue() ? (
				<span className="text-accent">{formatDate(c.getValue())}</span>
			) : (
				<span className="text-muted">Not yet</span>
			),
	}),
]);

const NO_ROWS: DocumentSummaryDto[] = [];

function DropZone() {
	const queryClient = useQueryClient();
	const input = useRef<HTMLInputElement>(null);
	const [over, setOver] = useState(false);
	const [errors, setErrors] = useState<string[]>([]);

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

	return (
		<section>
			<button
				type="button"
				onClick={() => input.current?.click()}
				onDragOver={(e) => {
					e.preventDefault();
					setOver(true);
				}}
				onDragLeave={() => setOver(false)}
				onDrop={(e) => {
					e.preventDefault();
					setOver(false);
					accept(e.dataTransfer.files);
				}}
				className={`flex w-full flex-col items-center gap-1 rounded-sm border border-dashed px-4 py-6 text-center ${over ? "border-accent bg-accent-soft" : "border-[#aab3ae] bg-surface hover:bg-accent-soft/50"}`}
			>
				<span className="font-medium">
					{upload.isPending
						? "Uploading..."
						: "Drop receipt photos here, or click to choose"}
				</span>
				<span className="text-xs text-muted">JPEG, PNG or WebP</span>
			</button>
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
			{errors.length > 0 && (
				<ul className="mt-2 space-y-0.5 text-bad" role="alert">
					{errors.map((e) => (
						<li key={e}>{e}</li>
					))}
				</ul>
			)}
		</section>
	);
}

function DocumentsTable({ rows }: { rows: DocumentSummaryDto[] }) {
	const table = useTable({ features, columns, data: rows });
	const navigate = useNavigate();

	return (
		<div className="overflow-x-auto rounded-sm border border-rule bg-surface">
			<table className="w-full border-collapse text-left">
				<thead>
					{table.getHeaderGroups().map((group) => (
						<tr key={group.id} className="border-b border-rule bg-paper">
							{group.headers.map((header) => (
								<th
									key={header.id}
									className={`px-3 py-2 font-medium text-muted ${header.id === "total" ? "text-right" : ""}`}
								>
									{header.isPlaceholder ? null : (
										<table.FlexRender header={header} />
									)}
								</th>
							))}
						</tr>
					))}
				</thead>
				<tbody>
					{table.getRowModel().rows.map((row) => (
						<tr
							key={row.id}
							onClick={() =>
								navigate({
									to: "/documents/$id",
									params: { id: row.original.id },
								})
							}
							className="cursor-pointer border-b border-rule-soft last:border-0 hover:bg-accent-soft/40"
						>
							{row.getAllCells().map((cell) => (
								<td key={cell.id} className="px-3 py-2">
									<table.FlexRender cell={cell} />
								</td>
							))}
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}

export function DocumentsPage() {
	const { data, error, isPending } = useQuery({
		queryKey: ["documents"],
		queryFn: api.listDocuments,
		refetchInterval: (q) =>
			q.state.data?.some((d) => isActive(d.status)) ? 1500 : false,
	});

	return (
		<div className="space-y-5">
			<DropZone />
			{isPending && <p className="text-muted">Loading documents...</p>}
			{error && (
				<p className="text-bad" role="alert">
					Could not load documents: {error.message}
				</p>
			)}
			{data && data.length === 0 && (
				<p className="py-6 text-center text-muted">
					No receipts yet. Upload a photo to start.
				</p>
			)}
			{data && data.length > 0 && <DocumentsTable rows={data ?? NO_ROWS} />}
		</div>
	);
}
