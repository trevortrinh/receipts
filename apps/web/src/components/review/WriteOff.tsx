import type { Category } from "@receipts/schemas";
import { useStore } from "@tanstack/react-form";
import { useRef, useState } from "react";
import { CategoryIcon } from "@/components/CategoryIcon";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { tidy, usualDeductiblePct } from "@/lib/fields";
import {
	CATEGORY_LABELS,
	CATEGORY_OPTIONS,
	centsToString,
	formatMoney,
	writeOffCents,
} from "@/lib/format";
import { AnimatedNumber } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { CONTROL, LABEL, useReview } from "./context";

const NO_CATEGORY = "none";
const PRESETS = [100, 50, 0];

function suggestion(category: Category | "", usual: number | null) {
	if (category === "") return "Pick a category to see the usual share.";
	if (usual === null) return "Vehicles: use your share of business miles.";
	if (category === "meals") return "Business meals are usually 50% deductible.";
	return `${CATEGORY_LABELS[category]} is usually ${usual}% deductible.`;
}

export function WriteOff() {
	const { form, commit, errors, currency, changed } = useReview();
	const category = useStore(form.store, (s) => s.values.category);
	const pct = useStore(form.store, (s) => s.values.deductiblePct);
	const total = useStore(form.store, (s) => s.values.total);
	const usual = usualDeductiblePct(category);
	const amount =
		errors.deductiblePct || errors.total
			? null
			: writeOffCents(tidy.amount(total), tidy.pct(pct));
	const hasTotal = total.trim() !== "" && !errors.total;
	// A share that does not parse is put back on blur, and its message stays until the next edit.
	const [rejected, setRejected] = useState<string>();
	const kept = useRef("");

	function pick(next: number) {
		setRejected(undefined);
		form.setFieldValue("deductiblePct", String(next));
		commit();
	}

	return (
		<section
			aria-label="Write-off"
			className="flex flex-col gap-3.5 border-t pt-5"
		>
			<h2 className="text-[15px] font-semibold">Write-off</h2>
			<div className="flex flex-wrap gap-5">
				<div
					className={cn(
						"flex min-w-0 flex-[1_1_200px] flex-col gap-1.5 rounded-md",
						changed.has("category") && "flash",
					)}
				>
					<Label htmlFor="category" className={LABEL}>
						Category
					</Label>
					<form.Field name="category">
						{(f) => (
							<Select
								value={f.state.value || NO_CATEGORY}
								onValueChange={(v) => {
									const next = v === NO_CATEGORY ? "" : (v as Category);
									f.handleChange(next);
									const share = usualDeductiblePct(next);
									if (
										form.state.values.deductiblePct.trim() === "" &&
										share !== null
									)
										form.setFieldValue("deductiblePct", String(share));
									commit();
								}}
							>
								<SelectTrigger id="category" className={cn(CONTROL, "w-full")}>
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value={NO_CATEGORY}>Choose a category</SelectItem>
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
				<form.Field name="deductiblePct">
					{(f) => {
						const error = errors.deductiblePct ?? rejected;
						return (
							<div
								className={cn(
									"flex min-w-0 flex-[1_1_260px] flex-col gap-1.5 rounded-md",
									changed.has("deductiblePct") && "flash",
								)}
							>
								<Label htmlFor="deductiblePct" className={LABEL} id="pct-label">
									Deductible
								</Label>
								<div className="flex flex-wrap items-center gap-2">
									<fieldset aria-labelledby="pct-label" className="contents">
										{PRESETS.map((p) => {
											const on = f.state.value.trim() === String(p);
											return (
												<button
													key={p}
													type="button"
													aria-pressed={on}
													onClick={() => pick(p)}
													className={cn(
														"h-9 min-w-[60px] rounded-md border px-3.5 text-sm transition-[color,background-color,border-color,transform] duration-(--duration-fast) ease-out hover:bg-accent/60 active:scale-[0.97] pointer-coarse:h-tap",
														on &&
															"border-highlight/45 bg-accent font-medium text-accent-foreground hover:bg-accent",
														!on &&
															f.state.value.trim() === "" &&
															usual === p &&
															"border-dashed border-faint",
													)}
												>
													{p}%
												</button>
											);
										})}
									</fieldset>
									<div className="relative w-[5.5rem]">
										<Input
											id="deductiblePct"
											inputMode="numeric"
											autoComplete="off"
											aria-invalid={errors.deductiblePct ? true : undefined}
											aria-describedby="pct-note"
											className={cn(CONTROL, "h-9 pr-7 text-right")}
											value={f.state.value}
											onFocus={() => {
												kept.current = f.state.value;
											}}
											onChange={(e) => {
												setRejected(undefined);
												f.handleChange(e.target.value);
											}}
											onBlur={() => {
												f.handleBlur();
												if (errors.deductiblePct) {
													setRejected(errors.deductiblePct);
													f.setValue(kept.current);
													return;
												}
												const tidied = tidy.pct(f.state.value);
												if (tidied !== f.state.value) f.setValue(tidied);
												commit();
											}}
										/>
										<span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-muted-foreground">
											%
										</span>
									</div>
								</div>
								<p
									id="pct-note"
									className={cn(
										"text-[13px]",
										error ? "text-destructive" : "text-faint",
									)}
								>
									{error ?? suggestion(category, usual)}
								</p>
							</div>
						);
					}}
				</form.Field>
			</div>
			<div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg bg-muted px-[18px] py-3.5">
				<span className="text-sm text-muted-foreground">
					{amount !== null
						? `${formatMoney(tidy.amount(total), currency)} total at ${tidy.pct(pct)}%`
						: hasTotal
							? usual === null || pct.trim() !== ""
								? "Set a deductible percent"
								: `Set a deductible percent, or approve at the usual ${usual}%.`
							: "Add a total to count this receipt."}
				</span>
				<span
					className={cn(
						"text-[30px] leading-[1.1] font-semibold tracking-[-0.02em] tabular-nums",
						amount === null && "text-faint",
					)}
				>
					{amount === null ? (
						<span className="text-base font-normal tracking-normal">
							Not set
						</span>
					) : (
						<AnimatedNumber
							value={amount}
							format={(c) =>
								formatMoney(centsToString(Math.round(c)), currency)
							}
						/>
					)}
				</span>
			</div>
		</section>
	);
}
