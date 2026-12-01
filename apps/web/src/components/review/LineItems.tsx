import { X } from "lucide-react";
import { AnimatePresence, m, useIsPresent } from "motion/react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
	type FormValues,
	ITEM_ROW_ATTR,
	itemDomId,
	setItemFocus,
	tidy,
	useItemFocus,
} from "@/lib/fields";
import { centsToString, formatMoney, plural, toCents } from "@/lib/format";
import { useMotionTokens } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { CONTROL, Section, SMALL_BUTTON, useReview } from "./context";

type Row = FormValues["lineItems"][number];

const GRID =
	"grid grid-cols-[minmax(0,1fr)_3.5rem_6rem_2.25rem] items-start gap-2 pointer-coarse:grid-cols-[minmax(0,1fr)_3.5rem_6rem_2.75rem]";

const ITEM_CONTROL = cn(CONTROL, "h-9 md:text-sm");

/** Long lists start closed so the write-off stays in reach. */
const OPEN_UP_TO = 6;

const focusRow = (rowId: string | undefined) =>
	requestAnimationFrame(() => {
		const target = rowId
			? document.getElementById(itemDomId(rowId))?.querySelector("input")
			: document.getElementById("add-item");
		target?.focus();
	});

export function LineItems() {
	const { form, commit } = useReview();
	const { fast, base } = useMotionTokens();
	const [open, setOpen] = useState(
		() => form.state.values.lineItems.length <= OPEN_UP_TO,
	);
	const focus = useItemFocus();
	useEffect(() => {
		if (focus?.from === "box") setOpen(true);
	}, [focus]);

	return (
		<form.Field name="lineItems" mode="array">
			{(items) => {
				const rows = items.state.value;
				const sum = rows.reduce(
					(acc, r) => acc + (toCents(tidy.amount(r.amount)) ?? 0),
					0,
				);
				const currency = form.state.values.currency || "USD";
				return (
					<Section
						title="Items"
						summary={
							rows.length === 0
								? "None"
								: `${plural(rows.length, "item")}, ${formatMoney(centsToString(sum), currency)}`
						}
						open={open}
						onOpenChange={setOpen}
					>
						<div className="flex flex-col gap-2">
							{rows.length > 0 && (
								<div className={cn(GRID, "text-[13px] text-faint")} aria-hidden>
									<span>Description</span>
									<span>Qty</span>
									<span className="text-right">Amount</span>
								</div>
							)}
							<AnimatePresence initial={false}>
								{rows.map((item, i) => (
									<m.div
										key={item.rowId}
										id={itemDomId(item.rowId)}
										{...{ [ITEM_ROW_ATTR]: item.rowId }}
										className={cn(
											"-mx-1 rounded-md px-1 transition-colors duration-(--duration-fast) ease-out",
											focus?.rowId === item.rowId && "bg-accent duration-0",
										)}
										onMouseEnter={() =>
											setItemFocus({ rowId: item.rowId, from: "row" })
										}
										onMouseLeave={() => setItemFocus(null)}
										onFocus={() =>
											setItemFocus({ rowId: item.rowId, from: "row" })
										}
										onBlur={() => setItemFocus(null)}
										initial={{ opacity: 0, height: 0 }}
										animate={{
											opacity: 1,
											height: "auto",
											transition: { duration: base },
											transitionEnd: { overflow: "visible" },
										}}
										exit={{
											opacity: 0,
											height: 0,
											overflow: "hidden",
											transition: { duration: fast },
										}}
										style={{ overflow: "hidden" }}
									>
										<ItemRow
											item={item}
											index={i}
											onRemove={() => {
												const next = rows[i + 1] ?? rows[i - 1];
												items.removeValue(i);
												commit();
												focusRow(next?.rowId);
											}}
										/>
									</m.div>
								))}
							</AnimatePresence>
							<Button
								id="add-item"
								type="button"
								variant="outline"
								className={cn(SMALL_BUTTON, "self-start")}
								onClick={() => {
									const rowId = crypto.randomUUID();
									items.pushValue({
										rowId,
										description: "",
										quantity: "1",
										amount: "",
										kind: null,
									});
									focusRow(rowId);
								}}
							>
								Add item
							</Button>
						</div>
					</Section>
				);
			}}
		</form.Field>
	);
}

function ItemRow({
	item,
	index: i,
	onRemove,
}: {
	item: Row;
	index: number;
	onRemove: () => void;
}) {
	const { form, commit, errors } = useReview();
	const present = useIsPresent();
	const [left, setLeft] = useState(false);
	const done = () => {
		setLeft(true);
		commit();
	};
	const label = (what: string) => `Item ${i + 1} ${what}`;
	// An exiting row keeps its old index, which now points at a different item,
	// so it shows the values it had when removed instead of reading the form.
	if (!present)
		return (
			<div className={cn(GRID, "py-1")}>
				<Input
					className={ITEM_CONTROL}
					value={item.description}
					readOnly
					tabIndex={-1}
				/>
				<Input
					className={cn(ITEM_CONTROL, "text-right")}
					value={item.quantity}
					readOnly
					tabIndex={-1}
				/>
				<Input
					className={cn(ITEM_CONTROL, "text-right")}
					value={item.amount}
					readOnly
					tabIndex={-1}
				/>
				<span />
			</div>
		);
	const qtyError = left ? errors[`lineItems[${i}].quantity`] : undefined;
	const amountError = left ? errors[`lineItems[${i}].amount`] : undefined;
	const message = qtyError ?? amountError;
	return (
		<div className="py-1">
			<div className={GRID}>
				<form.Field name={`lineItems[${i}].description`}>
					{(f) => (
						<Input
							aria-label={label("description")}
							autoComplete="off"
							className={ITEM_CONTROL}
							value={f.state.value}
							onChange={(e) => f.handleChange(e.target.value)}
							onBlur={done}
						/>
					)}
				</form.Field>
				<form.Field name={`lineItems[${i}].quantity`}>
					{(f) => (
						<Input
							aria-label={label("quantity")}
							autoComplete="off"
							aria-invalid={qtyError ? true : undefined}
							className={cn(ITEM_CONTROL, "text-right")}
							inputMode="decimal"
							value={f.state.value}
							onChange={(e) => f.handleChange(e.target.value)}
							onBlur={done}
						/>
					)}
				</form.Field>
				<form.Field name={`lineItems[${i}].amount`}>
					{(f) => (
						<Input
							aria-label={label("amount")}
							autoComplete="off"
							aria-invalid={amountError ? true : undefined}
							className={cn(ITEM_CONTROL, "text-right")}
							inputMode="decimal"
							value={f.state.value}
							onChange={(e) => f.handleChange(e.target.value)}
							onBlur={() => {
								const tidied = tidy.amount(f.state.value);
								if (tidied !== f.state.value) f.setValue(tidied);
								done();
							}}
						/>
					)}
				</form.Field>
				<Button
					type="button"
					variant="ghost"
					size="icon"
					className="text-muted-foreground pointer-coarse:size-11"
					aria-label={`Remove item ${i + 1}`}
					onClick={onRemove}
				>
					<X strokeWidth={1.5} />
				</Button>
			</div>
			{message && (
				<p className="pt-1 text-[12.5px] text-destructive">{message}</p>
			)}
		</div>
	);
}
