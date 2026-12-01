import type {
	Category,
	DocumentDetailDto,
	GroundedField,
	ReceiptDto,
	RunDto,
} from "@receipts/schemas";
import { useForm, useStore } from "@tanstack/react-form";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getRouteApi, Link, useNavigate } from "@tanstack/react-router";
import {
	Braces,
	ChevronDown,
	ChevronLeft,
	ChevronUp,
	Ellipsis,
	RefreshCw,
	X,
} from "lucide-react";
import { AnimatePresence, m, useIsPresent } from "motion/react";
import {
	type ReactNode,
	useCallback,
	useEffect,
	useEffectEvent,
	useMemo,
	useRef,
	useState,
} from "react";
import { flushSync } from "react-dom";
import { CategoryIcon } from "@/components/CategoryIcon";
import { DrawnCheck, ReadingIcon } from "@/components/MotionIcons";
import { ReceiptImage } from "@/components/ReceiptImage";
import { StatusBadge } from "@/components/StatusBadge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogTitle,
} from "@/components/ui/dialog";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { api } from "@/lib/api";
import {
	buildFieldMap,
	buildItemMap,
	type FieldView,
	type FormValues,
	fieldDomId,
	GROUNDED_ORDER,
	ITEM_ROW_ATTR,
	itemDomId,
	setItemFocus,
	toFormValues,
	toPatch,
	useItemFocus,
} from "@/lib/fields";
import {
	CATEGORY_OPTIONS,
	centsToString,
	currencySymbol,
	formatMoney,
	isActive,
	receiptTitle,
	writeOffCents,
} from "@/lib/format";
import { useMotionTokens } from "@/lib/motion";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";

// The ref holds the defaults useForm sees on every render. reset() alone would
// be undone by the next render, which passes the old defaults back in.
const useReviewForm = (defaults: { current: FormValues }) =>
	useForm({ defaultValues: defaults.current });

type ReviewForm = ReturnType<typeof useReviewForm>;

const route = getRouteApi("/documents/$id");

const NO_CATEGORY = "none";

const FORM_KEYS = Object.keys(toFormValues(null)) as (keyof FormValues)[];

const isTyping = (t: EventTarget | null) =>
	t instanceof HTMLElement &&
	(t.isContentEditable ||
		["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName) ||
		t.getAttribute("role") === "combobox");

function ReviewSkeleton() {
	return (
		<div role="status" aria-label="Loading receipt" className="space-y-6">
			<div className="shimmer h-8 w-64 rounded bg-muted" />
			<div className="grid gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
				<div className="shimmer h-[28rem] rounded-lg bg-muted" />
				<div className="space-y-3">
					{Array.from({ length: 6 }, (_, i) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: static placeholders
						<div key={i} className="shimmer h-9 rounded-md bg-muted" />
					))}
				</div>
			</div>
		</div>
	);
}

export function ReviewPage() {
	const { id } = route.useParams();
	const { data, error, isPending } = useQuery({
		queryKey: ["document", id],
		queryFn: () => api.getDocument(id),
		refetchInterval: (q) =>
			isActive(q.state.data?.latestRun?.status) ? 1500 : false,
	});

	if (isPending) return <ReviewSkeleton />;
	if (error)
		return (
			<p className="text-destructive" role="alert">
				Could not load this receipt: {error.message}
			</p>
		);
	// Keyed by id only: a save or rerun updates the form in place, so the save
	// state and the user's scroll position survive it.
	return <Review key={data.id} doc={data} />;
}

function ReadingOverlay({ show }: { show: boolean }) {
	const { fast } = useMotionTokens();
	return (
		<AnimatePresence>
			{show && (
				<m.div
					className="pointer-events-none absolute inset-0 overflow-hidden rounded-lg bg-background/40"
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

function Review({ doc }: { doc: DocumentDetailDto }) {
	const queryClient = useQueryClient();
	const navigate = useNavigate();
	const [active, setActive] = useState<GroundedField | null>(null);
	const [moreOpen, setMoreOpen] = useState(false);
	const [jsonOpen, setJsonOpen] = useState(false);
	const [confirmOpen, setConfirmOpen] = useState(false);
	const [awaiting, setAwaiting] = useState(false);
	// A rerun reuses the run row, so "finished" means finishedAt moved, not a new id.
	const rerunFrom = useRef<string | null>(null);
	const [changed, setChanged] = useState<ReadonlySet<string>>(new Set());
	const run = doc.latestRun;

	const defaults = useRef(toFormValues(doc.receipt));
	const form = useReviewForm(defaults);
	const resetForm = useCallback(
		(next: FormValues) => {
			defaults.current = next;
			form.reset(next);
		},
		[form],
	);
	const values = useStore(form.store, (s) => s.values);
	const dirty = useStore(form.store, (s) => s.isDirty);
	const fields = useMemo(
		() => buildFieldMap(run?.grounding ?? null, values),
		[run?.grounding, values],
	);

	const itemMap = useMemo(
		() => buildItemMap(run, doc.receipt, values.lineItems),
		[run, doc.receipt, values.lineItems],
	);

	const refresh = () =>
		queryClient.invalidateQueries({ queryKey: ["document", doc.id] });

	const receiptJson = JSON.stringify(doc.receipt);
	const syncedJson = useRef(receiptJson);

	const save = useMutation({
		mutationFn: (approve: boolean) =>
			api.patchReceipt(doc.id, toPatch(form.state.values, approve)),
		onSuccess: (receipt) => {
			syncedJson.current = JSON.stringify(receipt);
			resetForm(toFormValues(receipt));
			queryClient.setQueryData<DocumentDetailDto>(["document", doc.id], (d) =>
				d ? { ...d, receipt } : d,
			);
			queryClient.invalidateQueries({ queryKey: ["documents"] });
			queryClient.invalidateQueries({ queryKey: ["report"] });
			queryClient.invalidateQueries({ queryKey: ["insights"] });
		},
	});
	const rerun = useMutation({
		mutationFn: () => api.rerun(doc.id),
		onSuccess: refresh,
		onError: (e) => {
			setAwaiting(false);
			toast(`Extraction failed: ${e.message}`, "error");
		},
	});

	function startRerun() {
		setConfirmOpen(false);
		rerunFrom.current = run?.finishedAt ?? null;
		setAwaiting(true);
		rerun.mutate();
	}

	// Puts the server's receipt in the form. Fields whose values differ flash once.
	const applyReceipt = useCallback(
		(receipt: ReceiptDto | null) => {
			const next = toFormValues(receipt);
			const before = form.state.values;
			setChanged(
				new Set(
					FORM_KEYS.filter(
						(k) => JSON.stringify(before[k]) !== JSON.stringify(next[k]),
					),
				),
			);
			resetForm(next);
		},
		[form, resetForm],
	);

	useEffect(() => {
		if (receiptJson === syncedJson.current) return;
		syncedJson.current = receiptJson;
		applyReceipt(doc.receipt);
	}, [receiptJson, doc.receipt, applyReceipt]);

	useEffect(() => {
		if (changed.size === 0) return;
		const t = setTimeout(() => setChanged(new Set()), 1600);
		return () => clearTimeout(t);
	}, [changed]);

	useEffect(() => {
		if (!awaiting || !run || isActive(run.status)) return;
		if (!run.finishedAt || run.finishedAt === rerunFrom.current) return;
		setAwaiting(false);
		// The user confirmed that a rerun replaces unsaved edits, even when the
		// server's receipt came back unchanged.
		if (form.state.isDirty) applyReceipt(doc.receipt);
		if (run.status === "failed")
			toast(`Extraction failed: ${run.error ?? "unknown error"}`, "error");
		else toast("Extraction updated");
	}, [awaiting, run, form, applyReceipt, doc.receipt]);

	const documents = useQuery({
		queryKey: ["documents"],
		queryFn: api.listDocuments,
	});
	const list = documents.data ?? [];
	const index = list.findIndex((d) => d.id === doc.id);
	const prevId = index > 0 ? list[index - 1]?.id : undefined;
	const nextId = index >= 0 ? list[index + 1]?.id : undefined;

	const go = useEffectEvent((to: string | undefined) => {
		if (!to) return;
		if (dirty && !window.confirm("Discard your unsaved changes?")) return;
		navigate({ to: "/documents/$id", params: { id: to } });
	});

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return;
			if (document.querySelector("[role=dialog], [role=menu]")) return;
			if (e.key === "j") go(nextId);
			if (e.key === "k") go(prevId);
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [nextId, prevId]);

	const writeOff = writeOffCents(values.total, values.deductiblePct);
	const currency = values.currency || "USD";
	const busy = awaiting || isActive(run?.status);
	const reviewedAt = doc.receipt?.reviewedAt ?? null;
	const approvedNow = reviewedAt !== null && !dirty;
	// The check draws only when this session approves, never for a receipt that
	// was already approved when the page loaded.
	const [wasApproved, setWasApproved] = useState(approvedNow);
	const [drawCheck, setDrawCheck] = useState(false);
	if (approvedNow !== wasApproved) {
		setWasApproved(approvedNow);
		setDrawCheck(approvedNow);
	}

	function pick(name: GroundedField) {
		if (!fields[name].primary) flushSync(() => setMoreOpen(true));
		document.getElementById(fieldDomId(name))?.focus();
	}

	const row = (name: GroundedField) => (
		<GroundedRow
			currency={currency}
			key={name}
			field={fields[name]}
			hasGrounding={run?.grounding != null}
			active={active === name}
			flash={changed.has(fields[name].key)}
			onActive={(on) => setActive(on ? name : null)}
			form={form}
		/>
	);
	const primary = GROUNDED_ORDER.filter((n) => fields[n].primary);
	const secondary = GROUNDED_ORDER.filter((n) => !fields[n].primary);
	const saveError = save.error ?? rerun.error;

	return (
		<div className="space-y-6">
			<div className="sticky top-(--header-height) z-20 -mt-8">
				<div
					aria-hidden
					className="absolute inset-y-0 left-1/2 w-screen -translate-x-1/2 border-b bg-background/85 backdrop-blur-md"
				/>
				<div className="relative flex h-[52px] items-center gap-3">
					<Link
						to="/"
						className="inline-flex shrink-0 items-center gap-1 text-sm text-muted-foreground transition-colors duration-(--duration-fast) hover:text-foreground"
					>
						<ChevronLeft className="size-4" strokeWidth={1.5} />
						<span className="max-sm:sr-only">Receipts</span>
					</Link>
					<div className="h-5 w-px shrink-0 bg-border" />
					<h1 className="min-w-0 truncate text-[15px] font-semibold">
						{receiptTitle({
							merchant: values.merchant || null,
							category: values.category || null,
							purchasedOn: values.purchasedOn || null,
						}) ?? doc.filename}
					</h1>
					{run && (
						<StatusBadge
							status={run.status}
							approved={reviewedAt !== null}
							processing={busy}
						/>
					)}
					<div className="ml-auto flex shrink-0 items-center gap-2">
						<div className="flex items-center">
							<Button
								type="button"
								variant="ghost"
								size="icon-sm"
								aria-label="Previous receipt (k)"
								title="Previous receipt (k)"
								disabled={!prevId}
								onClick={() => go(prevId)}
							>
								<ChevronUp strokeWidth={1.5} />
							</Button>
							<Button
								type="button"
								variant="ghost"
								size="icon-sm"
								aria-label="Next receipt (j)"
								title="Next receipt (j)"
								disabled={!nextId}
								onClick={() => go(nextId)}
							>
								<ChevronDown strokeWidth={1.5} />
							</Button>
						</div>
						<span
							role="status"
							className={cn(
								"hidden min-w-[7.5rem] text-right text-sm sm:block",
								dirty ? "text-warn" : "text-faint",
							)}
						>
							{save.isPending ? "Saving" : dirty ? "Unsaved changes" : "Saved"}
						</span>
						{dirty && (
							<Button
								type="submit"
								form="review-form"
								variant="outline"
								size="sm"
								disabled={save.isPending || busy}
							>
								Save
							</Button>
						)}
						<Button
							type="button"
							disabled={busy || save.isPending || approvedNow}
							onClick={() => save.mutate(true)}
						>
							{approvedNow && <DrawnCheck draw={drawCheck} />}
							{approvedNow ? "Approved" : "Approve"}
						</Button>
						<DropdownMenu>
							<DropdownMenuTrigger asChild>
								<Button
									type="button"
									variant="outline"
									size="icon"
									aria-label="More actions"
								>
									<Ellipsis strokeWidth={1.5} />
								</Button>
							</DropdownMenuTrigger>
							<DropdownMenuContent align="end">
								<DropdownMenuItem
									disabled={busy}
									onSelect={() => (dirty ? setConfirmOpen(true) : startRerun())}
								>
									<RefreshCw strokeWidth={1.5} />
									Rerun extraction
								</DropdownMenuItem>
								<DropdownMenuItem
									disabled={!run?.output}
									onSelect={() => setJsonOpen(true)}
								>
									<Braces strokeWidth={1.5} />
									View JSON
								</DropdownMenuItem>
							</DropdownMenuContent>
						</DropdownMenu>
					</div>
				</div>
			</div>

			{saveError && (
				<p className="text-sm text-destructive" role="alert">
					{saveError.message}
				</p>
			)}

			<div className="grid items-start gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
				<div className="relative lg:sticky lg:top-[calc(var(--header-height)+75px)]">
					<ReceiptImage
						src={doc.fileUrl}
						alt={`Photo of ${doc.filename}`}
						fields={fields}
						items={itemMap}
						active={active}
						onActive={setActive}
						onPick={pick}
					/>
					<ReadingOverlay show={busy} />
				</div>

				<form
					id="review-form"
					className="space-y-6"
					onSubmit={(e) => {
						e.preventDefault();
						if (!busy && dirty) save.mutate(false);
					}}
				>
					<fieldset
						disabled={busy}
						className={cn("min-w-0 space-y-6", busy && "rerunning")}
						aria-busy={busy}
					>
						<div className="space-y-1">
							{primary.map(row)}
							<div
								className={cn(
									"grid grid-cols-[7rem_1fr] items-center gap-3 rounded-md px-2 py-1",
									changed.has("category") && "flash",
								)}
							>
								<Label htmlFor="category" className="text-muted-foreground">
									Category
								</Label>
								<form.Field name="category">
									{(f) => (
										<Select
											value={f.state.value || NO_CATEGORY}
											onValueChange={(v) =>
												f.handleChange(v === NO_CATEGORY ? "" : (v as Category))
											}
										>
											<SelectTrigger id="category" className="w-full">
												<SelectValue />
											</SelectTrigger>
											<SelectContent>
												<SelectItem value={NO_CATEGORY}>Not set</SelectItem>
												{CATEGORY_OPTIONS.map(([value, label]) => (
													<SelectItem key={value} value={value}>
														<span className="flex items-center gap-2">
															<CategoryIcon category={value} />
															{label}
														</span>
													</SelectItem>
												))}
											</SelectContent>
										</Select>
									)}
								</form.Field>
							</div>
						</div>

						<div className="rounded-lg bg-muted p-5">
							<div className="flex items-end justify-between gap-4">
								<div>
									<p className="text-sm text-muted-foreground">Write-off</p>
									<p className="mt-1 text-4xl font-semibold tracking-tight">
										{writeOff === null ? (
											<span className="text-base font-normal text-faint">
												Set a total and a deductible percent
											</span>
										) : (
											formatMoney(centsToString(writeOff), currency)
										)}
									</p>
								</div>
								<form.Field name="deductiblePct">
									{(f) => (
										<div className="space-y-1.5">
											<Label
												htmlFor="deductiblePct"
												className="text-muted-foreground"
											>
												Deductible percent
											</Label>
											<div className="flex items-center gap-2">
												<Input
													id="deductiblePct"
													className="w-24 bg-background text-right"
													inputMode="decimal"
													value={f.state.value}
													onChange={(e) => f.handleChange(e.target.value)}
													onBlur={f.handleBlur}
												/>
												<span className="text-muted-foreground">%</span>
											</div>
										</div>
									)}
								</form.Field>
							</div>
						</div>

						<Disclosure
							label="More fields"
							open={moreOpen}
							onOpenChange={setMoreOpen}
						>
							<div className="space-y-1 pt-2">
								{secondary.map(row)}
								<div
									className={cn(
										"grid grid-cols-[7rem_1fr] items-center gap-3 rounded-md px-2 py-1",
										changed.has("currency") && "flash",
									)}
								>
									<Label htmlFor="currency" className="text-muted-foreground">
										Currency
									</Label>
									<form.Field name="currency">
										{(f) => (
											<Input
												id="currency"
												className="w-24 uppercase"
												maxLength={3}
												value={f.state.value}
												onChange={(e) => f.handleChange(e.target.value)}
												onBlur={f.handleBlur}
											/>
										)}
									</form.Field>
								</div>
							</div>
						</Disclosure>

						<LineItems form={form} />
					</fieldset>

					<RunDetails run={run} />
				</form>
			</div>

			<Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
				<DialogContent>
					<DialogTitle>Rerun extraction?</DialogTitle>
					<DialogDescription>
						You have unsaved changes. A rerun replaces the extracted values, so
						those changes will be lost.
					</DialogDescription>
					<div className="flex justify-end gap-2">
						<Button variant="outline" onClick={() => setConfirmOpen(false)}>
							Cancel
						</Button>
						<Button onClick={startRerun}>Rerun and replace</Button>
					</div>
				</DialogContent>
			</Dialog>

			<Dialog open={jsonOpen} onOpenChange={setJsonOpen}>
				<DialogContent className="max-w-2xl">
					<DialogTitle>Extraction JSON</DialogTitle>
					<DialogDescription>
						What the model returned for this run.
					</DialogDescription>
					<pre className="max-h-[60vh] overflow-auto rounded-lg bg-muted p-3 text-xs">
						{JSON.stringify(run?.output, null, 2)}
					</pre>
				</DialogContent>
			</Dialog>
		</div>
	);
}

function Disclosure({
	label,
	open: controlled,
	onOpenChange,
	children,
}: {
	label: ReactNode;
	open?: boolean;
	onOpenChange?: (open: boolean) => void;
	children: ReactNode;
}) {
	const [inner, setInner] = useState(false);
	const open = controlled ?? inner;
	const { fast, base } = useMotionTokens();
	return (
		<Collapsible
			open={open}
			onOpenChange={onOpenChange ?? setInner}
			className="border-t pt-3"
		>
			<CollapsibleTrigger className="group flex w-full items-center justify-between rounded-md text-sm font-medium text-muted-foreground transition-colors duration-(--duration-fast) ease-out outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50">
				{label}
				<ChevronDown className="size-4 transition-transform duration-(--duration-base) ease-out group-data-[state=open]:rotate-180" />
			</CollapsibleTrigger>
			<AnimatePresence initial={false}>
				{open && (
					<CollapsibleContent forceMount asChild>
						<m.div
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
							{children}
						</m.div>
					</CollapsibleContent>
				)}
			</AnimatePresence>
		</Collapsible>
	);
}

function GroundedRow({
	field,
	hasGrounding,
	active,
	flash = false,
	onActive,
	form,
	currency,
}: {
	field: FieldView;
	flash?: boolean;
	currency: string;
	hasGrounding: boolean;
	active: boolean;
	onActive: (on: boolean) => void;
	form: ReviewForm;
}) {
	const notFound = hasGrounding && field.value.trim() !== "" && !field.box;
	const id = fieldDomId(field.name);
	return (
		<fieldset
			aria-labelledby={`${id}-label`}
			className={cn(
				"grid min-w-0 grid-cols-[7rem_1fr] items-center gap-3 rounded-md px-2 py-1 transition-colors",
				active && "bg-accent",
				flash && "flash",
			)}
			onMouseEnter={() => onActive(true)}
			onMouseLeave={() => onActive(false)}
			onFocus={() => onActive(true)}
			onBlur={() => onActive(false)}
		>
			<Label id={`${id}-label`} htmlFor={id} className="text-muted-foreground">
				{field.label}
			</Label>
			<div className="flex items-center gap-2">
				<form.Field name={field.key}>
					{(f) => (
						<div
							className={cn(
								"relative",
								field.input === "money" && "w-36",
								field.input === "date" && "w-44",
								field.input === "last4" && "w-24",
								field.input === "text" && "flex-1",
							)}
						>
							{field.input === "money" && (
								<span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-muted-foreground">
									{currencySymbol(currency)}
								</span>
							)}
							<Input
								id={id}
								type={field.input === "date" ? "date" : "text"}
								inputMode={field.input === "money" ? "decimal" : undefined}
								maxLength={field.input === "last4" ? 4 : undefined}
								className={cn(
									"bg-background tabular-nums",
									field.input === "money" && "pl-8",
								)}
								value={f.state.value}
								onChange={(e) => f.handleChange(e.target.value)}
								onBlur={f.handleBlur}
							/>
						</div>
					)}
				</form.Field>
				{notFound && (
					<Badge className="shrink-0 bg-warn-soft font-medium text-warn">
						Not found on receipt
					</Badge>
				)}
			</div>
		</fieldset>
	);
}

type LineItem = ReviewForm["state"]["values"]["lineItems"][number];

function LineItemRow({
	form,
	item,
	index: i,
	onRemove,
}: {
	form: ReviewForm;
	item: LineItem;
	index: number;
	onRemove: () => void;
}) {
	const present = useIsPresent();
	const label = (what: string) => `Item ${i + 1} ${what}`;
	// An exiting row keeps its old index, which now points at a different item,
	// so it shows the values it had when removed instead of reading the form.
	if (!present)
		return (
			<div className="flex items-center gap-2 pb-2">
				<Input
					aria-label={label("description")}
					value={item.description}
					readOnly
				/>
				<Input className="w-16 text-right" value={item.quantity} readOnly />
				<Input className="w-28 text-right" value={item.amount} readOnly />
				<Button type="button" variant="ghost" size="icon-sm" disabled>
					<X />
				</Button>
			</div>
		);
	return (
		<div className="flex items-center gap-2 pb-2">
			<form.Field name={`lineItems[${i}].description`}>
				{(f) => (
					<Input
						aria-label={label("description")}
						value={f.state.value}
						onChange={(e) => f.handleChange(e.target.value)}
					/>
				)}
			</form.Field>
			<form.Field name={`lineItems[${i}].quantity`}>
				{(f) => (
					<Input
						aria-label={label("quantity")}
						className="w-16 text-right"
						inputMode="decimal"
						value={f.state.value}
						onChange={(e) => f.handleChange(e.target.value)}
					/>
				)}
			</form.Field>
			<form.Field name={`lineItems[${i}].amount`}>
				{(f) => (
					<Input
						aria-label={label("amount")}
						className="w-28 text-right"
						inputMode="decimal"
						value={f.state.value}
						onChange={(e) => f.handleChange(e.target.value)}
					/>
				)}
			</form.Field>
			<Button
				type="button"
				variant="ghost"
				size="icon-sm"
				aria-label={`Remove item ${i + 1}`}
				onClick={onRemove}
			>
				<X />
			</Button>
		</div>
	);
}

function LineItems({ form }: { form: ReviewForm }) {
	const { fast, base } = useMotionTokens();
	const [open, setOpen] = useState(false);
	const focus = useItemFocus();
	useEffect(() => {
		if (focus?.from === "box") setOpen(true);
	}, [focus]);
	return (
		<form.Field name="lineItems" mode="array">
			{(items) => (
				<Disclosure
					label={`Line items (${items.state.value.length})`}
					open={open}
					onOpenChange={setOpen}
				>
					<div className="pt-3">
						{items.state.value.length === 0 && (
							<p className="pb-2 text-sm text-muted-foreground">
								No line items.
							</p>
						)}
						<AnimatePresence initial={false}>
							{items.state.value.map((item, i) => (
								<m.div
									key={item.rowId}
									id={itemDomId(item.rowId)}
									{...{ [ITEM_ROW_ATTR]: item.rowId }}
									className={cn(
										"rounded-md transition-colors",
										focus?.rowId === item.rowId && "bg-accent",
									)}
									onMouseEnter={() =>
										setItemFocus({ rowId: item.rowId, from: "row" })
									}
									onMouseLeave={() => setItemFocus(null)}
									onFocus={() =>
										setItemFocus({ rowId: item.rowId, from: "row" })
									}
									onBlur={() => setItemFocus(null)}
									initial={{ opacity: 0, y: -4 }}
									animate={{
										opacity: 1,
										y: 0,
										transition: { duration: base },
									}}
									exit={{
										opacity: 0,
										height: 0,
										overflow: "hidden",
										transition: { duration: fast },
									}}
								>
									<LineItemRow
										form={form}
										item={item}
										index={i}
										onRemove={() => items.removeValue(i)}
									/>
								</m.div>
							))}
						</AnimatePresence>
						<Button
							type="button"
							variant="outline"
							size="sm"
							onClick={() =>
								items.pushValue({
									rowId: crypto.randomUUID(),
									description: "",
									quantity: "",
									amount: "",
									kind: null,
								})
							}
						>
							Add item
						</Button>
					</div>
				</Disclosure>
			)}
		</form.Field>
	);
}

function RunDetails({ run }: { run: RunDto | null }) {
	if (!run)
		return (
			<p className="text-sm text-muted-foreground">
				No extraction has run for this receipt.
			</p>
		);
	const tokens =
		run.inputTokens === null && run.outputTokens === null
			? null
			: `${run.inputTokens ?? 0} in, ${run.outputTokens ?? 0} out`;
	const rows: [string, ReactNode][] = [
		["Model", run.model],
		["Effort", run.effort],
		["Tokens", tokens ?? "Pending"],
		["Cost", run.costUsd === null ? "Pending" : `$${run.costUsd.toFixed(4)}`],
		[
			"Failed checks",
			run.failedChecks.map((c) => c.replaceAll("_", " ")).join(", ") || "None",
		],
	];
	return (
		<Disclosure label="Details">
			<div className="space-y-4 pt-3">
				<dl className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-1.5 text-sm">
					{rows.map(([k, v]) => (
						<div key={k} className="contents">
							<dt className="text-muted-foreground">{k}</dt>
							<dd>{v}</dd>
						</div>
					))}
				</dl>
				{run.error && <p className="text-sm text-destructive">{run.error}</p>}
			</div>
		</Disclosure>
	);
}
