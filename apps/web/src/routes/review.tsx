import type {
	Category,
	DocumentDetailDto,
	GroundedField,
	ReceiptDto,
	RunDto,
} from "@receipts/schemas";
import { useForm, useStore } from "@tanstack/react-form";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import { ChevronDown, ChevronLeft, X } from "lucide-react";
import { AnimatePresence, m, useIsPresent } from "motion/react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { flushSync } from "react-dom";
import { ReceiptImage } from "@/components/ReceiptImage";
import { StatusBadge } from "@/components/StatusBadge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleTrigger,
} from "@/components/ui/collapsible";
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
	formatDate,
	formatMoney,
	isActive,
	receiptTitle,
	writeOffCents,
} from "@/lib/format";
import { useMotionTokens } from "@/lib/motion";
import { cn } from "@/lib/utils";

const useReviewForm = (receipt: ReceiptDto | null) =>
	useForm({ defaultValues: toFormValues(receipt) });

type ReviewForm = ReturnType<typeof useReviewForm>;

const route = getRouteApi("/documents/$id");

const NO_CATEGORY = "none";

export function ReviewPage() {
	const { id } = route.useParams();
	const { data, error, isPending } = useQuery({
		queryKey: ["document", id],
		queryFn: () => api.getDocument(id),
		refetchInterval: (q) =>
			isActive(q.state.data?.latestRun?.status) ? 1500 : false,
	});

	if (isPending)
		return <p className="text-muted-foreground">Loading receipt...</p>;
	if (error)
		return (
			<p className="text-destructive" role="alert">
				Could not load this receipt: {error.message}
			</p>
		);
	return <Review key={JSON.stringify(data.receipt)} doc={data} />;
}

function Review({ doc }: { doc: DocumentDetailDto }) {
	const queryClient = useQueryClient();
	const [active, setActive] = useState<GroundedField | null>(null);
	const [moreOpen, setMoreOpen] = useState(false);
	const run = doc.latestRun;

	const form = useReviewForm(doc.receipt);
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

	const save = useMutation({
		mutationFn: (approve: boolean) =>
			api.patchReceipt(doc.id, toPatch(form.state.values, approve)),
		onSuccess: (receipt) => {
			queryClient.setQueryData<DocumentDetailDto>(["document", doc.id], (d) =>
				d ? { ...d, receipt } : d,
			);
			queryClient.invalidateQueries({ queryKey: ["documents"] });
			queryClient.invalidateQueries({ queryKey: ["report"] });
		},
	});
	const rerun = useMutation({
		mutationFn: () => api.rerun(doc.id),
		onSuccess: refresh,
	});

	const writeOff = writeOffCents(values.total, values.deductiblePct);
	const currency = values.currency || "USD";
	const running = isActive(run?.status);
	const reviewedAt = doc.receipt?.reviewedAt ?? null;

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
			onActive={(on) => setActive(on ? name : null)}
			form={form}
		/>
	);
	const primary = GROUNDED_ORDER.filter((n) => fields[n].primary);
	const secondary = GROUNDED_ORDER.filter((n) => !fields[n].primary);

	return (
		<div className="space-y-6">
			<div className="space-y-1.5">
				<Link
					to="/"
					className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
				>
					<ChevronLeft className="size-4" />
					Receipts
				</Link>
				<div className="flex flex-wrap items-center gap-3">
					<h1 className="text-2xl font-semibold tracking-tight">
						{receiptTitle({
							merchant: values.merchant || null,
							category: values.category || null,
							purchasedOn: values.purchasedOn || null,
						}) ?? doc.filename}
					</h1>
					{run && (
						<StatusBadge status={run.status} approved={reviewedAt !== null} />
					)}
					{reviewedAt && (
						<span className="text-sm text-muted-foreground">
							Approved {formatDate(reviewedAt)}
						</span>
					)}
				</div>
			</div>

			<div className="grid items-start gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
				<div className="lg:sticky lg:top-6">
					<ReceiptImage
						src={doc.fileUrl}
						alt={`Photo of ${doc.filename}`}
						fields={fields}
						items={itemMap}
						active={active}
						onActive={setActive}
						onPick={pick}
					/>
				</div>

				<form
					className="space-y-6"
					onSubmit={(e) => {
						e.preventDefault();
						save.mutate(false);
					}}
				>
					<div className="space-y-1">
						{primary.map(row)}
						<div className="grid grid-cols-[7rem_1fr] items-center gap-3 px-2 py-1">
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
													{label}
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

					<div className="flex flex-wrap items-center gap-2">
						<Button
							type="button"
							disabled={save.isPending}
							onClick={() => save.mutate(true)}
						>
							{reviewedAt ? "Save and approve again" : "Approve"}
						</Button>
						<Button
							type="submit"
							variant="outline"
							disabled={!dirty || save.isPending}
						>
							Save
						</Button>
						<Button
							type="button"
							variant="ghost"
							disabled={running || rerun.isPending}
							onClick={() => rerun.mutate()}
						>
							Rerun extraction
						</Button>
						{save.isSuccess && !dirty && !save.isPending && (
							<span className="text-sm text-primary" role="status">
								Saved
							</span>
						)}
						{(save.error || rerun.error) && (
							<span className="text-sm text-destructive" role="alert">
								{(save.error ?? rerun.error)?.message}
							</span>
						)}
					</div>

					<Disclosure
						label="More fields"
						open={moreOpen}
						onOpenChange={setMoreOpen}
					>
						<div className="space-y-1 pt-2">
							{secondary.map(row)}
							<div className="grid grid-cols-[7rem_1fr] items-center gap-3 px-2 py-1">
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

					<RunDetails run={run} />
				</form>
			</div>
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
			<CollapsibleTrigger className="group flex w-full items-center justify-between text-sm font-medium text-muted-foreground hover:text-foreground">
				{label}
				<ChevronDown className="size-4 transition-transform group-data-[state=open]:rotate-180" />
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
	onActive,
	form,
	currency,
}: {
	field: FieldView;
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
				"grid min-w-0 grid-cols-[7rem_1fr] items-center gap-3 rounded-lg px-2 py-1 transition-colors",
				active && "bg-accent",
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
										"rounded-lg transition-colors",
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
	const [showJson, setShowJson] = useState(false);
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
				<Button
					type="button"
					variant="outline"
					size="sm"
					onClick={() => setShowJson((v) => !v)}
				>
					{showJson ? "Hide JSON" : "Show JSON"}
				</Button>
				{showJson && (
					<pre className="max-h-96 overflow-auto rounded-lg bg-muted p-3 text-xs">
						{JSON.stringify(run.output, null, 2)}
					</pre>
				)}
			</div>
		</Disclosure>
	);
}
