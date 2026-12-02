import { Trash2 } from "lucide-react";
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
import { LEDGER_INPUT, Section, SMALL_BUTTON, useReview } from "./context";

type Row = FormValues["lineItems"][number];

const ROW = "flex min-w-0 items-center gap-1.5";
const DESCRIPTION = cn(
	LEDGER_INPUT,
	"-ml-2 w-auto max-w-[62%] min-w-[8ch] text-left field-sizing-content",
);
const QUANTITY = cn(
	LEDGER_INPUT,
	"w-11 pr-1.5 pl-3.5 text-muted-foreground pointer-coarse:w-tap",
);
const AMOUNT = cn(LEDGER_INPUT, "w-28");
const SPACER = <span aria-hidden className="min-w-3 flex-1" />;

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
						<div className="flex flex-col">
							<AnimatePresence initial={false}>
								{rows.map((item, i) => (
									<m.div
										key={item.rowId}
										id={itemDomId(item.rowId)}
										{...{ [ITEM_ROW_ATTR]: item.rowId }}
										className={cn(
											"-mx-2.5 rounded-md px-2.5 transition-colors duration-(--duration-fast) ease-out",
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
								variant="ghost"
								className={cn(SMALL_BUTTON, "-ml-2 mt-1 self-start px-2")}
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
			<div className={cn(ROW, "py-0.5")}>
				<Input
					className={DESCRIPTION}
					value={item.description}
					readOnly
					tabIndex={-1}
				/>
				{SPACER}
				<span className="size-8 pointer-coarse:size-tap" />
				<Input
					className={QUANTITY}
					value={item.quantity}
					readOnly
					tabIndex={-1}
				/>
				<Input className={AMOUNT} value={item.amount} readOnly tabIndex={-1} />
			</div>
		);
	const qtyError = left ? errors[`lineItems[${i}].quantity`] : undefined;
	const amountError = left ? errors[`lineItems[${i}].amount`] : undefined;
	const message = qtyError ?? amountError;
	return (
		<div className="group py-0.5">
			<div className={ROW}>
				<form.Field name={`lineItems[${i}].description`}>
					{(f) => (
						<Input
							aria-label={label("description")}
							autoComplete="off"
							placeholder="Item"
							className={DESCRIPTION}
							value={f.state.value}
							onChange={(e) => f.handleChange(e.target.value)}
							onBlur={done}
						/>
					)}
				</form.Field>
				{SPACER}
				<form.Field name={`lineItems[${i}].quantity`}>
					{(f) => (
						<div
							className={cn(
								"relative order-2 transition-opacity duration-(--duration-fast) ease-out",
								// A quantity of one is the usual case, so it stays out of
								// the way until the row is hovered or being edited.
								Number(f.state.value || 1) === 1 &&
									"opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100",
							)}
						>
							<span
								aria-hidden
								className="pointer-events-none absolute inset-y-0 left-1 flex items-center text-faint"
							>
								×
							</span>
							<Input
								aria-label={label("quantity")}
								autoComplete="off"
								aria-invalid={qtyError ? true : undefined}
								title="Quantity"
								placeholder="1"
								className={QUANTITY}
								inputMode="decimal"
								value={f.state.value}
								onChange={(e) => f.handleChange(e.target.value)}
								onBlur={done}
							/>
						</div>
					)}
				</form.Field>
				<form.Field name={`lineItems[${i}].amount`}>
					{(f) => (
						<Input
							aria-label={label("amount")}
							autoComplete="off"
							aria-invalid={amountError ? true : undefined}
							placeholder="0.00"
							className={cn(AMOUNT, "order-2")}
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
					className="order-1 size-8 text-muted-foreground opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:size-tap pointer-coarse:opacity-100"
					aria-label={`Remove item ${i + 1}`}
					onClick={onRemove}
				>
					<Trash2 strokeWidth={1.5} />
				</Button>
			</div>
			{message && (
				<p className="pb-1 text-right text-[12.5px] text-destructive">
					{message}
				</p>
			)}
		</div>
	);
}
