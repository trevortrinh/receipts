import type {
	DocumentDetailDto,
	GroundedField,
	RunDto,
} from "@receipts/schemas";
import { useStore } from "@tanstack/react-form";
import {
	keepPreviousData,
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import {
	getRouteApi,
	Link,
	useNavigate,
	useRouter,
} from "@tanstack/react-router";
import { ChevronLeft, Ellipsis, Trash2 } from "lucide-react";
import { AnimatePresence, m } from "motion/react";
import {
	Children,
	isValidElement,
	type ReactNode,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { flushSync } from "react-dom";
import { DeleteReceiptDialog } from "@/components/DeleteReceiptDialog";
import { DrawnCheck, ReadingIcon } from "@/components/MotionIcons";
import { ReceiptImage } from "@/components/ReceiptImage";
import { receiptPhotoTransition } from "@/components/ReceiptPreview";
import {
	Notice,
	ReviewProvider,
	SMALL_BUTTON,
	useReviewForm,
} from "@/components/review/context";
import { Details, ReadAgain } from "@/components/review/Details";
import { FieldCell } from "@/components/review/FieldCell";
import { LineItems } from "@/components/review/LineItems";
import { WriteOff } from "@/components/review/WriteOff";
import { StatusBadge } from "@/components/StatusBadge";
import { Button } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { api } from "@/lib/api";
import { type SaveStatus, useAutosave } from "@/lib/autosave";
import {
	buildFieldMap,
	buildItemMap,
	fieldDomId,
	parseForm,
	reviewIssues,
	tidy,
	toFormValues,
	usualDeductiblePct,
} from "@/lib/fields";
import { isActive, isHashLike, receiptTitle } from "@/lib/format";
import { useMotionTokens } from "@/lib/motion";
import { documentQuery } from "@/lib/query";
import {
	neighbours,
	type QueueFilter,
	type QueueSearch,
	useReceiptQueue,
} from "@/lib/queue";
import { useShortcuts } from "@/lib/shortcuts";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";

const route = getRouteApi("/documents/$id");

/** After this long in queued or running, a read counts as stuck and can be started again. */
const STUCK_AFTER_MS = 90_000;

export const documentTitle = (d: DocumentDetailDto) =>
	receiptTitle(d.receipt) ?? (isHashLike(d.filename) ? "Receipt" : d.filename);

/** How the position reads under each filter, as in "3 of 4 to review". */
const POSITION_SUFFIX: Record<QueueFilter, string> = {
	all: "",
	processing: " being read",
	needs_review: " to review",
	failed: " failed",
	ready: " ready",
	approved: " approved",
};

type QueueNav = {
	prevId: string | undefined;
	nextId: string | undefined;
	position: string | null;
	filter: QueueSearch["filter"];
	go: (id: string | undefined) => void;
};

type Place = Omit<QueueNav, "go" | "filter">;

/**
 * Where this receipt sat in the list's queue when it was opened. Approving
 * re-sorts the queue or drops the receipt from a filtered one, and "Next"
 * should still mean the receipt after it in the list the person came from.
 */
function useQueuePlace(id: string, filter: QueueFilter): Place {
	const { ids } = useReceiptQueue(filter);
	const at = ids.indexOf(id);
	const here: Place | null =
		at >= 0
			? {
					...neighbours(ids, id),
					position: `${at + 1} of ${ids.length}${POSITION_SUFFIX[filter]}`,
				}
			: null;
	const opened = useRef<{ id: string; place: Place } | null>(null);
	if (here && opened.current?.id !== id) opened.current = { id, place: here };
	const first = opened.current?.id === id ? opened.current.place : null;
	if (!first) return { prevId: undefined, nextId: ids[0], position: null };
	const live = (n: string | undefined) =>
		n && ids.includes(n) ? n : undefined;
	return {
		prevId: live(first.prevId) ?? here?.prevId,
		nextId: live(first.nextId) ?? here?.nextId,
		position: here ? first.position : null,
	};
}

function ReviewSkeleton() {
	return (
		<div
			role="status"
			aria-label="Loading receipt"
			className="flex flex-col gap-6"
		>
			<div className="flex flex-col gap-2">
				<div className="shimmer h-4 w-20 rounded bg-muted" />
				<div className="shimmer h-9 w-72 max-w-full rounded bg-muted" />
			</div>
			<div className="grid gap-10 md:grid-cols-[minmax(0,1fr)_minmax(0,300px)] md:gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,440px)] lg:gap-10">
				<div className="shimmer h-[32rem] rounded-lg bg-muted md:order-2" />
				<div className="grid grid-cols-2 content-start gap-3">
					{Array.from({ length: 6 }, (_, i) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: static placeholders
						<div key={i} className="shimmer h-16 rounded-md bg-muted" />
					))}
				</div>
			</div>
		</div>
	);
}

export function ReviewPage() {
	const { id } = route.useParams();
	const { filter } = route.useSearch();
	const navigate = useNavigate();
	const queryClient = useQueryClient();
	const place = useQueuePlace(id, filter ?? "all");
	const { prevId, nextId } = place;
	const query = useQuery({
		...documentQuery(id),
		placeholderData: keepPreviousData,
	});
	// A cold load has no receipt for the tab title yet; reload the head once it arrives.
	const router = useRouter();
	const titled = route.useLoaderData() !== null;
	const loaded = query.data?.id === id;
	useEffect(() => {
		if (loaded && !titled) router.invalidate();
	}, [loaded, titled, router]);
	// Which way the queue moved, so the next receipt slides in from that side.
	// Null for j and k, which repeat often and land instantly, and on arrival,
	// where the page transition from the list already moves the photo.
	const step = useRef<number | null>(null);
	const go = useCallback(
		(to: string | undefined) => {
			step.current = to === nextId ? 1 : to === prevId ? -1 : 0;
			if (to)
				navigate({
					to: "/documents/$id",
					params: { id: to },
					search: { filter },
				});
			else navigate({ to: "/", search: { filter } });
		},
		[navigate, filter, nextId, prevId],
	);

	// The neighbours are fetched ahead, so j and k land on a ready page.
	useEffect(() => {
		for (const n of [prevId, nextId]) {
			if (!n) continue;
			queryClient
				.prefetchQuery({ ...documentQuery(n), staleTime: 30_000 })
				.then(() => {
					const d = queryClient.getQueryData(documentQuery(n).queryKey);
					if (d) new Image().src = d.fileUrl;
				});
		}
	}, [prevId, nextId, queryClient]);

	// Lives on the route, not the receipt, so a key pressed while the next
	// receipt loads still counts.
	const move = (to: string | undefined) => {
		if (!to) return;
		go(to);
		step.current = null;
	};
	useShortcuts({ j: () => move(nextId), k: () => move(prevId) });

	if (query.isPending) return <ReviewSkeleton />;
	if (!query.data)
		return (
			<p className="text-destructive" role="alert">
				Could not load this receipt: {query.error?.message}
			</p>
		);
	const nav: QueueNav = { ...place, filter, go };
	return (
		<div inert={query.isPlaceholderData} aria-busy={query.isPlaceholderData}>
			{/* Keyed by id only: a save or a read updates the form in place. */}
			<m.div
				key={query.data.id}
				initial={
					step.current === null
						? false
						: { opacity: 0, x: step.current * 16, y: step.current ? 0 : 8 }
				}
				animate={{ opacity: 1, x: 0, y: 0 }}
			>
				<Review doc={query.data} nav={nav} />
			</m.div>
		</div>
	);
}

function ReadingOverlay({ show }: { show: boolean }) {
	const { fast } = useMotionTokens();
	return (
		<AnimatePresence>
			{show && (
				<m.div
					className="pointer-events-none absolute inset-0 overflow-hidden bg-background/40"
					initial={{ opacity: 0 }}
					animate={{ opacity: 1 }}
					exit={{ opacity: 0, transition: { duration: fast } }}
				>
					<div className="absolute inset-x-0 top-0 h-0.5 overflow-hidden bg-highlight/15">
						<div className="sweep h-full w-2/5 bg-highlight" />
					</div>
					<span className="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-1.5 rounded-md bg-background/90 px-3 py-1 text-xs text-muted-foreground shadow-sm">
						<ReadingIcon />
						Reading receipt
					</span>
				</m.div>
			)}
		</AnimatePresence>
	);
}

/** True once a read has sat in queued or running for STUCK_AFTER_MS. `attempt` restarts the clock. */
function useStuck(run: RunDto | null, attempt: number) {
	const key =
		run && isActive(run.status) ? `${run.id}:${run.status}:${attempt}` : null;
	const [stuckKey, setStuckKey] = useState<string | null>(null);
	useEffect(() => {
		if (!key) return;
		const t = setTimeout(() => setStuckKey(key), STUCK_AFTER_MS);
		return () => clearTimeout(t);
	}, [key]);
	return key !== null && stuckKey === key;
}

/** The receipt ledger: who and when on top, then items, then the amounts down to the total. */
const HEAD_FIELDS: GroundedField[] = ["merchant", "purchased_on"];
const AMOUNT_FIELDS: GroundedField[] = ["subtotal", "tax", "tip"];

/** A read's error, which older runs stored as a bare phrase, as one sentence. */
const asSentence = (text: string) => {
	const s = text.trim();
	return `${s.charAt(0).toUpperCase()}${s.slice(1)}${/[.!?]$/.test(s) ? "" : "."}`;
};

const SAVE_LABEL: Record<SaveStatus["kind"], string> = {
	idle: "",
	saving: "Saving…",
	saved: "Saved",
	error: "Not saved",
};

function Review({ doc, nav }: { doc: DocumentDetailDto; nav: QueueNav }) {
	const queryClient = useQueryClient();
	const router = useRouter();
	const run = doc.latestRun;
	const [active, setActive] = useState<GroundedField | null>(null);
	const [detailsOpen, setDetailsOpen] = useState(false);
	const [changed, setChanged] = useState<ReadonlySet<string>>(new Set());
	const [confirming, setConfirming] = useState(false);
	const [justApproved, setJustApproved] = useState(false);
	const [attempt, setAttempt] = useState(0);
	const [deleting, setDeleting] = useState(false);
	// The server unapproved the receipt because a save cleared its date or total.
	const [lostApproval, setLostApproval] = useState(false);

	const defaults = useRef(toFormValues(doc.receipt));
	const form = useReviewForm(defaults);
	const values = useStore(form.store, (s) => s.values);
	const syncedJson = useRef(JSON.stringify(doc.receipt));

	const autosave = useAutosave(defaults.current, {
		form: () => form.state.values,
		send: async (patch) => {
			await queryClient.cancelQueries({ queryKey: ["document", doc.id] });
			return api.patchReceipt(doc.id, patch);
		},
		onSaved: (receipt, merged, patch) => {
			const before = receiptTitle(doc.receipt);
			if (patch.approve !== undefined) setLostApproval(false);
			else if (doc.receipt?.reviewedAt != null && receipt.reviewedAt === null)
				setLostApproval(true);
			for (const key of merged.changed)
				form.setFieldValue(key, merged.values[key]);
			if (merged.changed.length > 0) setChanged(new Set(merged.changed));
			syncedJson.current = JSON.stringify(receipt);
			queryClient.cancelQueries({ queryKey: ["document", doc.id] });
			queryClient.setQueryData<DocumentDetailDto>(["document", doc.id], (d) =>
				d ? { ...d, receipt } : d,
			);
			queryClient.invalidateQueries({ queryKey: ["documents"] });
			queryClient.invalidateQueries({ queryKey: ["report"] });
			queryClient.invalidateQueries({ queryKey: ["insights"] });
			if (receiptTitle(receipt) !== before) router.invalidate();
		},
	});
	const { save } = autosave;
	const commit = useCallback(() => {
		save();
	}, [save]);

	// A receipt from the server that this page did not save, e.g. after a
	// read. Fields with unsaved edits keep them; the rest take the server's
	// values and flash.
	const receiptJson = JSON.stringify(doc.receipt);
	useEffect(() => {
		if (receiptJson === syncedJson.current || autosave.pending()) return;
		syncedJson.current = receiptJson;
		const merged = autosave.adopt(doc.receipt);
		defaults.current = merged.values;
		form.reset(merged.values);
		setChanged(new Set(merged.changed));
	}, [receiptJson, doc.receipt, form, autosave.pending, autosave.adopt]);

	useEffect(() => {
		if (changed.size === 0) return;
		const t = setTimeout(() => setChanged(new Set()), 1600);
		return () => clearTimeout(t);
	}, [changed]);

	const rerun = useMutation({
		mutationFn: () => api.rerun(doc.id),
		onSuccess: (queued) => {
			queryClient.setQueryData<DocumentDetailDto>(["document", doc.id], (d) =>
				d ? { ...d, latestRun: queued } : d,
			);
			queryClient.invalidateQueries({ queryKey: ["document", doc.id] });
			queryClient.invalidateQueries({ queryKey: ["documents"] });
		},
		onError: (e) => toast(`Could not start reading: ${e.message}`, "error"),
	});
	function readAgain() {
		setAttempt((n) => n + 1);
		setConfirming(false);
		save().then(() => rerun.mutate());
	}

	const stuck = useStuck(run, attempt);
	const busy = rerun.isPending || (isActive(run?.status) && !stuck);
	const approved = doc.receipt?.reviewedAt != null;
	const currency = tidy.currency(values.currency) || "USD";

	const { errors } = useMemo(() => parseForm(values), [values]);
	const issues = useMemo(() => reviewIssues(values, run), [values, run]);
	const fields = useMemo(() => buildFieldMap(run, values), [run, values]);
	const itemMap = useMemo(
		() => buildItemMap(run, values.lineItems),
		[run, values.lineItems],
	);

	const blocked = issues.some(
		(i) => i.check === "total_present" || i.check === "date_present",
	);
	const pctMissing = tidy.pct(values.deductiblePct) === "";
	const suggested = usualDeductiblePct(values.category);
	const reasons = [
		...issues.map((i) => i.text),
		...(pctMissing && suggested === null
			? [
					"There is no deductible percent, so it adds nothing to your write-offs.",
				]
			: []),
	];

	function approve(force: boolean) {
		if (busy || blocked) return;
		if (!force && reasons.length > 0) {
			setConfirming(true);
			return;
		}
		setConfirming(false);
		if (pctMissing && suggested !== null)
			form.setFieldValue("deductiblePct", String(suggested));
		save({ approve: true }).then((ok) => setJustApproved(ok));
	}

	const navigate = useNavigate();
	const backToList = () =>
		navigate({
			to: "/",
			search: { filter: nav.filter, selected: doc.id },
			viewTransition: true,
		});
	useShortcuts({
		a: approved ? undefined : () => approve(false),
		Escape: backToList,
	});

	function unapprove() {
		setJustApproved(false);
		save({ approve: false });
	}

	const nextRef = useRef<HTMLButtonElement & HTMLAnchorElement>(null);
	const approveRef = useRef<HTMLButtonElement>(null);
	const showApprovedNotice = justApproved && approved;
	useEffect(() => {
		if (showApprovedNotice) nextRef.current?.focus();
	}, [showApprovedNotice]);

	const fieldCell = (name: GroundedField) => {
		const f = fields[name];
		return (
			<FieldCell
				key={name}
				name={f.key}
				id={fieldDomId(name)}
				label={f.label}
				kind={f.input}
				active={active === name}
				hardToRead={f.hardToRead}
				strong={name === "total"}
				onActive={(on) => setActive(on ? name : null)}
			/>
		);
	};

	function pick(name: GroundedField) {
		// Fields under a closed Details are not on the page yet.
		if (!document.getElementById(fieldDomId(name)))
			flushSync(() => setDetailsOpen(true));
		const input = document.getElementById(fieldDomId(name));
		if (input instanceof HTMLInputElement) {
			input.focus();
			input.select();
		}
	}

	const title =
		receiptTitle({
			merchant: values.merchant || null,
			category: values.category || null,
			purchasedOn: values.purchasedOn || null,
		}) ?? (isHashLike(doc.filename) ? "Receipt" : doc.filename);
	const year = values.purchasedOn.slice(0, 4);
	const readAgainProps = {
		approved,
		edited: doc.receipt?.editedAt != null,
		disabled: busy,
		onConfirm: readAgain,
	};

	return (
		<ReviewProvider value={{ form, commit, errors, currency, changed }}>
			<div className="flex flex-col gap-6">
				<div className="flex flex-col">
					<div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-4">
						<div className="flex min-w-0 flex-[1_1_20rem] flex-col gap-1.5">
							<Link
								to="/"
								search={{ filter: nav.filter, selected: doc.id }}
								viewTransition
								className="inline-flex items-center gap-1.5 self-start rounded-sm text-sm text-highlight decoration-2 hover:underline pointer-coarse:min-h-tap"
							>
								<ChevronLeft className="size-3.5" strokeWidth={1.5} />
								Receipts
							</Link>
							<div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
								<h1 className="type-detail-title min-w-0 break-words">
									{title}
								</h1>
								{run && !(approved && !busy) && (
									<StatusBadge
										status={run.status}
										approved={approved}
										processing={busy}
									/>
								)}
								<span
									role="status"
									className={cn(
										"min-w-16 text-sm",
										autosave.status.kind === "error"
											? "text-destructive"
											: "text-faint",
									)}
								>
									{SAVE_LABEL[autosave.status.kind]}
								</span>
							</div>
						</div>
						<div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
							{nav.position && (
								<span className="w-full text-sm text-faint tabular-nums sm:mr-1 sm:w-auto">
									{nav.position}
								</span>
							)}
							<Button
								type="button"
								variant="outline"
								size="icon-lg"
								aria-label="Previous receipt (k)"
								title="Previous receipt (k)"
								disabled={!nav.prevId}
								onClick={() => nav.go(nav.prevId)}
							>
								<ChevronLeft strokeWidth={1.5} />
							</Button>
							<Button
								type="button"
								variant="outline"
								size="lg"
								className="min-w-[5.5rem]"
								title="Next receipt (j)"
								disabled={!nav.nextId}
								onClick={() => nav.go(nav.nextId)}
							>
								{approved ? "Next" : "Skip"}
							</Button>
							{approved ? (
								<Button
									type="button"
									size="lg"
									aria-pressed
									title="Approved. Click to mark it not approved."
									className="min-w-[8.5rem] flex-1 sm:flex-none bg-accent text-accent-foreground hover:bg-accent/70"
									onClick={unapprove}
								>
									<DrawnCheck draw={justApproved} />
									Approved
								</Button>
							) : (
								<Button
									type="button"
									size="lg"
									className="min-w-[8.5rem] flex-1 sm:flex-none"
									disabled={busy || blocked}
									aria-describedby={blocked ? "review-issues" : undefined}
									ref={approveRef}
									onClick={() => approve(false)}
								>
									Approve
								</Button>
							)}
							<DropdownMenu>
								<DropdownMenuTrigger asChild>
									<Button
										type="button"
										variant="outline"
										size="icon-lg"
										aria-label="More actions"
									>
										<Ellipsis strokeWidth={1.5} />
									</Button>
								</DropdownMenuTrigger>
								<DropdownMenuContent align="end">
									<DropdownMenuItem
										className="text-destructive data-[highlighted]:bg-destructive-soft data-[highlighted]:text-destructive [&_svg]:text-destructive"
										onSelect={() => setDeleting(true)}
									>
										<Trash2 strokeWidth={1.5} />
										Delete receipt
									</DropdownMenuItem>
								</DropdownMenuContent>
							</DropdownMenu>
						</div>
					</div>

					<Notices>
						{autosave.status.kind === "error" && (
							<Notice
								key="save"
								tone="error"
								role="alert"
								actions={
									<Button
										type="button"
										variant="outline"
										className={SMALL_BUTTON}
										onClick={commit}
									>
										Try again
									</Button>
								}
							>
								Your last change was not saved. {autosave.status.message}
							</Notice>
						)}
						{run?.status === "failed" && !busy && (
							<Notice
								key="failed"
								tone="error"
								actions={<ReadAgain {...readAgainProps} variant="default" />}
							>
								Could not read this photo.{" "}
								{run.error && `${asSentence(run.error)} `}
								{approved
									? "The values you approved are unchanged."
									: "Fill in the fields from the photo, or read it again."}
							</Notice>
						)}
						{stuck && (
							<Notice
								key="stuck"
								tone="muted"
								actions={<ReadAgain {...readAgainProps} />}
							>
								This read is taking longer than it should. You can start it
								again.
							</Notice>
						)}
						{!approved &&
							!busy &&
							(lostApproval || (confirming ? reasons : issues).length > 0) && (
								<Notice
									key="issues"
									id="review-issues"
									tone="warn"
									role={confirming ? "alert" : "status"}
									actions={
										confirming && (
											<>
												<Button
													type="button"
													className={SMALL_BUTTON}
													autoFocus
													disabled={blocked}
													onClick={() => approve(true)}
												>
													Approve anyway
												</Button>
												<Button
													type="button"
													variant="outline"
													className={SMALL_BUTTON}
													onClick={() => {
														setConfirming(false);
														approveRef.current?.focus();
													}}
												>
													Keep editing
												</Button>
											</>
										)
									}
								>
									{lostApproval &&
										!confirming &&
										"This receipt is no longer approved, so it is out of your write-offs. "}
									{(confirming ? reasons : issues.map((i) => i.text)).join(" ")}
									{confirming && " Approve anyway?"}
									{lostApproval &&
										!confirming &&
										!blocked &&
										" Approve it again to count it."}
								</Notice>
							)}
						{showApprovedNotice && (
							<Notice
								key="approved"
								tone="accent"
								icon={<DrawnCheck draw />}
								actions={
									nav.nextId ? (
										<Button
											ref={nextRef}
											type="button"
											className={SMALL_BUTTON}
											onClick={() => nav.go(nav.nextId)}
										>
											Next receipt
										</Button>
									) : (
										<Button asChild className={SMALL_BUTTON}>
											<Link
												ref={nextRef}
												to="/"
												search={{ filter: nav.filter, selected: doc.id }}
												viewTransition
											>
												Back to receipts
											</Link>
										</Button>
									)
								}
							>
								{tidy.pct(values.deductiblePct) === "0"
									? "Approved. At 0% it adds nothing to your write-offs."
									: `Approved. It now counts toward your ${year ? `${year} ` : ""}write-offs.`}
							</Notice>
						)}
					</Notices>
				</div>

				<div className="grid items-start gap-10 md:grid-cols-[minmax(0,1fr)_minmax(0,300px)] md:gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,440px)] lg:gap-10">
					<div className="md:sticky md:top-[calc(var(--header-height)+var(--page-top))] md:order-2">
						<ReceiptImage
							src={doc.fileUrl}
							alt={`Photo of ${title}`}
							fields={fields}
							items={itemMap}
							active={active}
							onActive={setActive}
							onPick={pick}
							overlay={<ReadingOverlay show={busy} />}
							transitionName={receiptPhotoTransition(doc.id)}
						/>
					</div>

					<form
						className="min-w-0"
						onSubmit={(e) => {
							e.preventDefault();
							commit();
						}}
						onKeyDown={(e) => {
							// Esc leaves the field; a second Esc goes back to the list.
							if (e.key === "Escape" && e.target instanceof HTMLInputElement) {
								e.target.blur();
								return;
							}
							if (e.key === "Enter" && e.target instanceof HTMLInputElement) {
								e.preventDefault();
								commit();
							}
						}}
					>
						<fieldset
							disabled={busy}
							aria-busy={busy}
							className={cn("flex min-w-0 flex-col gap-6", busy && "rerunning")}
						>
							<section aria-label="Receipt" className="-mx-2.5 flex flex-col">
								{HEAD_FIELDS.map(fieldCell)}
							</section>
							<LineItems />
							<section aria-label="Amounts" className="-mx-2.5 flex flex-col">
								{AMOUNT_FIELDS.map(fieldCell)}
								<div className="mx-2.5 my-1.5 border-t" />
								{fieldCell("total")}
							</section>
							<WriteOff />
							<Details
								run={run}
								fields={fields}
								issues={issues}
								active={active}
								onActive={setActive}
								open={detailsOpen}
								onOpenChange={setDetailsOpen}
								readAgain={readAgainProps}
							/>
						</fieldset>
					</form>
				</div>
			</div>
			<DeleteReceiptDialog
				id={doc.id}
				title={title}
				open={deleting}
				onOpenChange={setDeleting}
				onDeleted={() => nav.go(nav.nextId)}
			/>
		</ReviewProvider>
	);
}

/** Notices under the header open their own space instead of pushing the page in one frame. */
function Notices({ children }: { children: ReactNode }) {
	const { fast, base } = useMotionTokens();
	return (
		<div className="flex flex-col">
			<AnimatePresence initial={false}>
				{Children.toArray(children).map((child) => (
					<m.div
						key={isValidElement(child) ? child.key : undefined}
						initial={{ height: 0, opacity: 0 }}
						animate={{
							height: "auto",
							opacity: 1,
							transition: { duration: base },
							transitionEnd: { overflow: "visible" },
						}}
						exit={{
							height: 0,
							opacity: 0,
							overflow: "hidden",
							transition: { duration: fast },
						}}
						style={{ overflow: "hidden" }}
					>
						<div className="pt-3">{child}</div>
					</m.div>
				))}
			</AnimatePresence>
		</div>
	);
}
