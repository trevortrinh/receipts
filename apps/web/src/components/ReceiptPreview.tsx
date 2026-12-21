import type { DocumentSummaryDto } from "@receipts/schemas";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowRight, Ellipsis, TriangleAlert, X } from "lucide-react";
import { useEffect, useState } from "react";
import { CategoryIcon } from "@/components/CategoryIcon";
import { DeleteReceiptDialog } from "@/components/DeleteReceiptDialog";
import { DrawnCheck, ReadingIcon } from "@/components/MotionIcons";
import { StatusBadge } from "@/components/StatusBadge";
import { Button } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { api } from "@/lib/api";
import { reviewIssues, toFormValues, usualDeductiblePct } from "@/lib/fields";
import {
	categoryLabel,
	centsToString,
	formatAmount,
	formatDate,
	writeOffCents,
} from "@/lib/format";
import { documentQuery } from "@/lib/query";
import { type QueueSearch, statusOf } from "@/lib/queue";
import { toast } from "@/lib/toast";

export const amountOf = (d: DocumentSummaryDto) =>
	d.receipt?.total ? formatAmount(d.receipt.total, d.receipt.currency) : "";

/** The selected receipt beside the list: its photo, what was read, and the next step. */
export function ReceiptPreview({
	doc,
	title,
	search,
	onClose,
	onDeleted,
}: {
	doc: DocumentSummaryDto;
	title: string;
	search: QueueSearch;
	onClose: () => void;
	onDeleted: () => void;
}) {
	const queryClient = useQueryClient();
	const [deleting, setDeleting] = useState(false);
	const [approvedHere, setApprovedHere] = useState<string | null>(null);
	const status = statusOf(doc);
	const detail = useQuery(documentQuery(doc.id));
	const receipt = detail.data?.receipt;
	const category = doc.receipt?.category ?? null;
	const pct = receipt?.deductiblePct ?? null;
	const canApprove = Boolean(doc.receipt?.purchasedOn && doc.receipt?.total);
	const suggested = category ? usualDeductiblePct(category) : null;
	const approve = useMutation({
		mutationFn: () =>
			api.patchReceipt(doc.id, {
				approve: true,
				...(pct === null && suggested !== null
					? { deductiblePct: suggested }
					: {}),
			}),
		onSuccess: () => {
			setApprovedHere(doc.id);
			queryClient.invalidateQueries({ queryKey: ["documents"] });
			queryClient.invalidateQueries({ queryKey: ["document", doc.id] });
			queryClient.invalidateQueries({ queryKey: ["report"] });
			queryClient.invalidateQueries({ queryKey: ["insights"] });
		},
		onError: (e) => toast(`Could not approve: ${e.message}`, "error"),
	});

	const writeOff = writeOffCents(doc.receipt?.total ?? null, pct);
	const currency = doc.receipt?.currency ?? null;
	// Checked against the values as they stand, as the review page does, so a fix clears its check.
	const issues = detail.data
		? reviewIssues(toFormValues(receipt ?? null), detail.data.latestRun)
		: [];
	const reason =
		status === "needs_review"
			? (issues[0]?.text ?? (category === null ? "No category yet." : null))
			: status === "failed"
				? "Reading this photo failed. Open it to try again."
				: null;
	const purchased = formatDate(doc.receipt?.purchasedOn ?? null);
	const reviewLink = {
		to: "/documents/$id",
		params: { id: doc.id },
		search,
		viewTransition: true,
	} as const;
	// Load the full photo ahead, so it is ready when the preview grows into
	// the review page.
	const fileUrl = detail.data?.fileUrl;
	useEffect(() => {
		if (fileUrl) new Image().src = fileUrl;
	}, [fileUrl]);

	return (
		<aside
			aria-label="Receipt details"
			className="flex min-w-0 flex-col gap-5 rounded-lg border bg-card p-5"
		>
			<div className="flex items-start justify-between gap-3">
				<div className="flex min-w-0 flex-col gap-0.5">
					<h2 className="text-[20px] leading-tight font-semibold [overflow-wrap:anywhere]">
						{title}
					</h2>
					<span className="text-[14px] text-muted-foreground">
						{purchased || `Uploaded ${formatDate(doc.createdAt.slice(0, 10))}`}
					</span>
				</div>
				<div className="flex shrink-0 gap-1">
					<DropdownMenu>
						<DropdownMenuTrigger asChild>
							<Button
								variant="outline"
								size="icon"
								aria-label="More actions"
								className="text-muted-foreground"
							>
								<Ellipsis strokeWidth={1.5} />
							</Button>
						</DropdownMenuTrigger>
						<DropdownMenuContent align="end">
							<DropdownMenuItem asChild>
								<Link {...reviewLink}>Open review</Link>
							</DropdownMenuItem>
							<DropdownMenuItem
								onSelect={() => setDeleting(true)}
								className="text-destructive data-[highlighted]:bg-destructive-soft data-[highlighted]:text-destructive"
							>
								Delete receipt
							</DropdownMenuItem>
						</DropdownMenuContent>
					</DropdownMenu>
					<Button
						variant="outline"
						size="icon"
						aria-label="Close details"
						onClick={onClose}
						className="text-muted-foreground"
					>
						<X strokeWidth={1.5} />
					</Button>
				</div>
			</div>

			<div className="flex flex-wrap items-center justify-between gap-3">
				<span className="text-[36px] leading-none font-semibold tracking-[-0.02em] tabular-nums">
					{amountOf(doc) || <span className="text-faint">–</span>}
				</span>
				<StatusBadge
					status={doc.status}
					approved={Boolean(doc.receipt?.reviewedAt)}
				/>
			</div>

			<Link
				{...reviewLink}
				aria-label={`Open ${title} for review`}
				className="group relative flex justify-center overflow-hidden rounded-lg bg-muted p-5 "
			>
				<span className="flex aspect-[3/4] max-h-[min(40vh,420px)] w-full items-center justify-center transition-transform duration-(--duration-base) ease-out group-hover:scale-[1.02] group-active:scale-[0.99]">
					<PreviewPhoto key={doc.id} id={doc.id} />
				</span>
				<span className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
					<span className="flex translate-y-1 items-center gap-1.5 rounded-md bg-background/95 px-3 py-1.5 text-[13px] font-medium opacity-0 shadow-sm transition-[opacity,translate] duration-(--duration-fast) ease-out group-hover:translate-y-0 group-hover:opacity-100 group-focus-visible:translate-y-0 group-focus-visible:opacity-100 pointer-coarse:translate-y-0 pointer-coarse:opacity-100">
						Open review
						<ArrowRight className="size-3.5" strokeWidth={1.75} />
					</span>
				</span>
			</Link>

			{status === "processing" ? (
				<p className="flex items-start gap-1.5 text-[14px] text-muted-foreground">
					<ReadingIcon className="mt-[3px] size-4" />
					<span>
						Reading {doc.filename}. Fields show up here in a few seconds.
					</span>
				</p>
			) : (
				<dl className="m-0 grid grid-cols-[110px_minmax(0,1fr)] gap-x-3 gap-y-2.5 text-[14px]">
					<dt className="text-faint">Category</dt>
					<dd className="flex items-center gap-1.5">
						{category ? (
							<>
								<CategoryIcon category={category} />
								{categoryLabel(category)}
							</>
						) : (
							<span className="text-faint">Not set</span>
						)}
					</dd>
					<dt className="text-faint">Deductible</dt>
					<dd className="tabular-nums">
						{detail.isPending ? (
							<span className="shimmer inline-block h-3.5 w-10 rounded bg-muted align-middle" />
						) : pct === null ? (
							<span className="text-faint">Not set</span>
						) : (
							`${pct}%`
						)}
					</dd>
					<dt className="text-faint">Write-off</dt>
					<dd className="font-semibold tabular-nums">
						{detail.isPending ? (
							<span className="shimmer inline-block h-3.5 w-16 rounded bg-muted align-middle" />
						) : writeOff === null ? (
							<span className="font-normal text-faint">Not counted yet</span>
						) : (
							formatAmount(centsToString(writeOff), currency)
						)}
					</dd>
				</dl>
			)}

			{reason && (
				<div className="flex items-start gap-2.5 rounded-lg bg-warn-soft px-3.5 py-3 text-[14px] text-warn">
					<TriangleAlert
						aria-hidden
						strokeWidth={1.5}
						className="mt-[3px] size-4 shrink-0"
					/>
					<span>{reason}</span>
				</div>
			)}

			{(status === "needs_review" || status === "failed") && (
				<Button asChild className="h-10 w-full text-[15px]">
					<Link {...reviewLink}>Review receipt</Link>
				</Button>
			)}
			{status === "ready" && canApprove && (
				<div className="flex flex-col gap-2.5">
					<Button
						className="h-10 w-full text-[15px]"
						disabled={approve.isPending || detail.isPending}
						onClick={() => approve.mutate()}
					>
						{approve.isPending ? "Approving..." : "Approve"}
					</Button>
					<Link {...reviewLink} className="self-center text-[14px]">
						Open full review
					</Link>
				</div>
			)}
			{status === "ready" && !canApprove && (
				<Button asChild className="h-10 w-full text-[15px]">
					<Link {...reviewLink}>Review receipt</Link>
				</Button>
			)}
			{status === "approved" && (
				<div className="flex flex-wrap items-center justify-between gap-3 text-[14px] text-muted-foreground">
					<span className="inline-flex items-center gap-2">
						<DrawnCheck
							draw={approvedHere === doc.id}
							className="text-accent-foreground"
						/>
						{approvedHere === doc.id
							? "Approved just now"
							: `Approved ${formatDate(doc.receipt?.reviewedAt ?? null)}`}
					</span>
					<Link {...reviewLink}>Open review</Link>
				</div>
			)}

			<DeleteReceiptDialog
				id={doc.id}
				title={title}
				open={deleting}
				onOpenChange={setDeleting}
				onDeleted={onDeleted}
			/>
		</aside>
	);
}

/** The photo at preview size, or a line saying it can't be shown. */
function PreviewPhoto({ id }: { id: string }) {
	const [failed, setFailed] = useState(false);
	if (failed)
		return (
			<span className="text-[14px] text-muted-foreground">
				This photo can't be shown.
			</span>
		);
	return (
		<img
			src={api.thumbUrl(id, 720)}
			style={{ viewTransitionName: receiptPhotoTransition(id) }}
			alt=""
			decoding="async"
			onError={() => setFailed(true)}
			className="max-h-full max-w-full rounded-[2px] border bg-card object-contain shadow-xs"
		/>
	);
}

/** Pairs the preview photo with the review photo for the page transition. */
export const receiptPhotoTransition = (id: string) => `receipt-${id}`;
