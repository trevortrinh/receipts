import type {
	DocumentDetailDto,
	GroundedField,
	ReceiptDto,
	RunDto,
} from "@receipts/schemas";
import { useForm, useStore } from "@tanstack/react-form";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { ReceiptImage } from "../components/ReceiptImage";
import { StatusBadge } from "../components/StatusBadge";
import { api } from "../lib/api";
import {
	buildFieldMap,
	type FieldView,
	fieldDomId,
	GROUNDED_ORDER,
	toFormValues,
	toPatch,
} from "../lib/fields";
import {
	CATEGORY_OPTIONS,
	centsToString,
	formatDate,
	formatMoney,
	isActive,
	writeOffCents,
} from "../lib/format";

const useReviewForm = (receipt: ReceiptDto | null) =>
	useForm({ defaultValues: toFormValues(receipt) });

const route = getRouteApi("/documents/$id");

export function ReviewPage() {
	const { id } = route.useParams();
	const { data, error, isPending } = useQuery({
		queryKey: ["document", id],
		queryFn: () => api.getDocument(id),
		refetchInterval: (q) =>
			isActive(q.state.data?.latestRun?.status) ? 1500 : false,
	});

	if (isPending) return <p className="text-muted">Loading receipt...</p>;
	if (error)
		return (
			<p className="text-bad" role="alert">
				Could not load this receipt: {error.message}
			</p>
		);
	// Remounting on server changes resets the form to what was actually saved.
	return <Review key={JSON.stringify(data.receipt)} doc={data} />;
}

function Review({ doc }: { doc: DocumentDetailDto }) {
	const queryClient = useQueryClient();
	const [active, setActive] = useState<GroundedField | null>(null);
	const [showJson, setShowJson] = useState(false);
	const run = doc.latestRun;

	const form = useReviewForm(doc.receipt);
	const values = useStore(form.store, (s) => s.values);
	const dirty = useStore(form.store, (s) => s.isDirty);
	const fields = useMemo(
		() => buildFieldMap(run?.grounding ?? null, values),
		[run?.grounding, values],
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

	return (
		<div className="space-y-4">
			<div className="flex flex-wrap items-center gap-3">
				<Link to="/" className="text-muted hover:text-ink">
					Documents
				</Link>
				<span className="text-muted">/</span>
				<h1 className="font-semibold">{doc.filename}</h1>
				{run && <StatusBadge status={run.status} />}
				{reviewedAt && (
					<span className="text-accent">Approved {formatDate(reviewedAt)}</span>
				)}
			</div>

			<div className="grid items-start gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
				<div className="lg:sticky lg:top-4">
					<ReceiptImage
						src={doc.fileUrl}
						alt={`Photo of ${doc.filename}`}
						fields={fields}
						active={active}
						onActive={setActive}
						onPick={(name) =>
							document.getElementById(fieldDomId(name))?.focus()
						}
					/>
				</div>

				<form
					className="space-y-4"
					onSubmit={(e) => {
						e.preventDefault();
						save.mutate(false);
					}}
				>
					<section className="space-y-1 rounded-sm border border-rule bg-surface p-3">
						{GROUNDED_ORDER.map((name) => (
							<GroundedRow
								key={name}
								field={fields[name]}
								hasGrounding={run?.grounding != null}
								active={active === name}
								onActive={(on) => setActive(on ? name : null)}
								form={form}
							/>
						))}
						<div className="grid grid-cols-[9rem_1fr] items-center gap-3 pt-1">
							<span className="text-muted">Currency</span>
							<form.Field name="currency">
								{(f) => (
									<input
										className="field-input !w-24 uppercase"
										maxLength={3}
										value={f.state.value}
										onChange={(e) => f.handleChange(e.target.value)}
										onBlur={f.handleBlur}
									/>
								)}
							</form.Field>
						</div>
						<div className="grid grid-cols-[9rem_1fr] items-center gap-3">
							<span className="text-muted">Category</span>
							<form.Field name="category">
								{(f) => (
									<select
										className="field-input"
										value={f.state.value}
										onChange={(e) =>
											f.handleChange(e.target.value as typeof f.state.value)
										}
									>
										<option value="">Not set</option>
										{CATEGORY_OPTIONS.map(([value, label]) => (
											<option key={value} value={value}>
												{label}
											</option>
										))}
									</select>
								)}
							</form.Field>
						</div>
					</section>

					<LineItems form={form} />

					<section className="rounded-sm border border-rule bg-surface p-3">
						<div className="grid grid-cols-[9rem_1fr] items-center gap-3">
							<label htmlFor="deductiblePct" className="text-muted">
								Deductible percent
							</label>
							<form.Field name="deductiblePct">
								{(f) => (
									<div className="flex items-center gap-2">
										<input
											id="deductiblePct"
											className="field-input !w-24 text-right"
											inputMode="decimal"
											value={f.state.value}
											onChange={(e) => f.handleChange(e.target.value)}
											onBlur={f.handleBlur}
										/>
										<span className="text-muted">%</span>
									</div>
								)}
							</form.Field>
							<span className="text-muted">Write-off</span>
							<span className="text-base font-semibold">
								{writeOff === null ? (
									<span className="text-sm font-normal text-muted">
										Set a total and a deductible percent
									</span>
								) : (
									formatMoney(centsToString(writeOff), currency)
								)}
							</span>
						</div>
					</section>

					<div className="flex flex-wrap items-center gap-2">
						<button
							type="submit"
							className="btn"
							disabled={!dirty || save.isPending}
						>
							Save
						</button>
						<button
							type="button"
							className="btn btn-primary"
							disabled={save.isPending}
							onClick={() => save.mutate(true)}
						>
							{reviewedAt ? "Save and approve again" : "Approve"}
						</button>
						<button
							type="button"
							className="btn"
							disabled={running || rerun.isPending}
							onClick={() => rerun.mutate()}
						>
							Rerun extraction
						</button>
						{save.isSuccess && !dirty && !save.isPending && (
							<span className="text-accent" role="status">
								Saved
							</span>
						)}
						{(save.error || rerun.error) && (
							<span className="text-bad" role="alert">
								{(save.error ?? rerun.error)?.message}
							</span>
						)}
					</div>

					<RunInfo
						run={run}
						showJson={showJson}
						onToggleJson={() => setShowJson((v) => !v)}
					/>
				</form>
			</div>
		</div>
	);
}

type ReviewForm = ReturnType<typeof useReviewForm>;

function GroundedRow({
	field,
	hasGrounding,
	active,
	onActive,
	form,
}: {
	field: FieldView;
	hasGrounding: boolean;
	active: boolean;
	onActive: (on: boolean) => void;
	form: ReviewForm;
}) {
	const notFound = hasGrounding && field.value.trim() !== "" && !field.box;
	const id = fieldDomId(field.name);
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: hover and focus only mirror state onto the image; the input inside is the interactive element
		<div
			className={`grid grid-cols-[9rem_1fr] items-center gap-3 rounded-sm px-1 py-0.5 ${active ? "bg-mark-soft" : ""}`}
			onMouseEnter={() => onActive(true)}
			onMouseLeave={() => onActive(false)}
			onFocus={() => onActive(true)}
			onBlur={() => onActive(false)}
		>
			<label htmlFor={id} className="text-muted">
				{field.label}
			</label>
			<div className="flex items-center gap-2">
				<form.Field name={field.key}>
					{(f) => (
						<input
							id={id}
							type={field.input === "date" ? "date" : "text"}
							inputMode={field.input === "money" ? "decimal" : undefined}
							maxLength={field.input === "last4" ? 4 : undefined}
							className={`field-input ${field.input === "money" ? "!max-w-44 text-right" : ""} ${field.input === "last4" ? "!w-24" : ""}`}
							value={f.state.value}
							onChange={(e) => f.handleChange(e.target.value)}
							onBlur={f.handleBlur}
						/>
					)}
				</form.Field>
				{notFound && (
					<span className="shrink-0 rounded-sm bg-warn-soft px-1.5 py-0.5 text-xs font-medium text-warn">
						Not found on receipt
					</span>
				)}
			</div>
		</div>
	);
}

function LineItems({ form }: { form: ReviewForm }) {
	return (
		<section className="rounded-sm border border-rule bg-surface">
			<form.Field name="lineItems" mode="array">
				{(items) => (
					<>
						<div className="flex items-center justify-between border-b border-rule px-3 py-2">
							<h2 className="font-semibold">Line items</h2>
							<button
								type="button"
								className="btn !py-0.5"
								onClick={() =>
									items.pushValue({ description: "", quantity: "", amount: "" })
								}
							>
								Add item
							</button>
						</div>
						{items.state.value.length === 0 ? (
							<p className="px-3 py-3 text-muted">No line items.</p>
						) : (
							<table className="w-full border-collapse text-left">
								<thead>
									<tr className="text-muted">
										<th className="px-3 py-1.5 font-medium">Description</th>
										<th className="w-16 px-1 py-1.5 text-right font-medium">
											Qty
										</th>
										<th className="w-28 px-1 py-1.5 text-right font-medium">
											Amount
										</th>
										<th className="w-8" />
									</tr>
								</thead>
								<tbody>
									{items.state.value.map((_, i) => (
										// biome-ignore lint/suspicious/noArrayIndexKey: rows have no stable id
										<tr key={i} className="border-t border-rule-soft">
											<td className="px-3 py-1">
												<form.Field name={`lineItems[${i}].description`}>
													{(f) => (
														<input
															aria-label={`Item ${i + 1} description`}
															className="field-input"
															value={f.state.value}
															onChange={(e) => f.handleChange(e.target.value)}
														/>
													)}
												</form.Field>
											</td>
											<td className="px-1 py-1">
												<form.Field name={`lineItems[${i}].quantity`}>
													{(f) => (
														<input
															aria-label={`Item ${i + 1} quantity`}
															className="field-input text-right"
															inputMode="decimal"
															value={f.state.value}
															onChange={(e) => f.handleChange(e.target.value)}
														/>
													)}
												</form.Field>
											</td>
											<td className="px-1 py-1">
												<form.Field name={`lineItems[${i}].amount`}>
													{(f) => (
														<input
															aria-label={`Item ${i + 1} amount`}
															className="field-input text-right"
															inputMode="decimal"
															value={f.state.value}
															onChange={(e) => f.handleChange(e.target.value)}
														/>
													)}
												</form.Field>
											</td>
											<td className="pr-2">
												<button
													type="button"
													className="px-1 text-muted hover:text-bad"
													aria-label={`Remove item ${i + 1}`}
													onClick={() => items.removeValue(i)}
												>
													x
												</button>
											</td>
										</tr>
									))}
								</tbody>
							</table>
						)}
					</>
				)}
			</form.Field>
		</section>
	);
}

function RunInfo({
	run,
	showJson,
	onToggleJson,
}: {
	run: RunDto | null;
	showJson: boolean;
	onToggleJson: () => void;
}) {
	if (!run)
		return (
			<p className="text-muted">No extraction has run for this receipt.</p>
		);
	const tokens =
		run.inputTokens === null && run.outputTokens === null
			? null
			: `${run.inputTokens ?? 0} in, ${run.outputTokens ?? 0} out`;
	const rows: [string, React.ReactNode][] = [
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
		<section className="rounded-sm border border-rule bg-surface p-3">
			<div className="flex items-center justify-between">
				<h2 className="font-semibold">Extraction run</h2>
				<button type="button" className="btn !py-0.5" onClick={onToggleJson}>
					{showJson ? "Hide JSON" : "Show JSON"}
				</button>
			</div>
			<dl className="mt-2 grid grid-cols-[9rem_1fr] gap-x-3 gap-y-1">
				{rows.map(([k, v]) => (
					<div key={k} className="contents">
						<dt className="text-muted">{k}</dt>
						<dd>{v}</dd>
					</div>
				))}
			</dl>
			{run.error && <p className="mt-2 text-bad">{run.error}</p>}
			{showJson && (
				<pre className="mt-3 max-h-96 overflow-auto rounded-sm bg-paper p-3 text-xs">
					{JSON.stringify(run.output, null, 2)}
				</pre>
			)}
		</section>
	);
}
