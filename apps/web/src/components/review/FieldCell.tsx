import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { type FormValues, tidy } from "@/lib/fields";
import { currencySymbol } from "@/lib/format";
import { cn } from "@/lib/utils";
import { LEDGER_INPUT, useReview } from "./context";

type Kind = "text" | "date" | "money" | "last4" | "currency";

type TextKey = Exclude<keyof FormValues, "lineItems" | "category">;

const TIDY: Partial<Record<Kind, (raw: string) => string>> = {
	money: tidy.amount,
	currency: tidy.currency,
};

const WIDTH: Record<Kind, string> = {
	text: "w-auto max-w-full min-w-[8ch] field-sizing-content",
	// The calendar button sits left of the date and shows on hover or focus, so
	// the date itself lines up with the values above and below it.
	date: "relative w-[9.5rem] [&::-webkit-datetime-edit]:flex [&::-webkit-datetime-edit]:justify-end [&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:left-2 [&::-webkit-calendar-picker-indicator]:opacity-0 hover:[&::-webkit-calendar-picker-indicator]:opacity-60 focus:[&::-webkit-calendar-picker-indicator]:opacity-60",
	money: "w-auto max-w-full min-w-[6ch] field-sizing-content",
	last4: "w-20",
	currency: "w-20 uppercase",
};

/**
 * One line of the receipt ledger: label on the left, value on the right. The value reads
 * as text until hovered or focused, and its row is tinted while its box on the
 * photo is hovered. It saves when the person leaves it.
 */
export function FieldCell({
	name,
	id,
	label,
	kind,
	active = false,
	hardToRead = false,
	strong = false,
	onActive,
}: {
	name: TextKey;
	id: string;
	label: string;
	kind: Kind;
	active?: boolean;
	hardToRead?: boolean;
	/** The total: bold, a size up, and the only amount that shows its currency symbol. */
	strong?: boolean;
	onActive?: (on: boolean) => void;
}) {
	const { form, commit, errors, currency, changed } = useReview();
	const noteId = `${id}-note`;
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: hover and focus only light the field's box on the photo; the input is the control
		<div
			className={cn(
				"flex min-w-0 flex-col rounded-md px-2.5 py-0.5 transition-colors duration-(--duration-fast) ease-out",
				active && "bg-accent duration-0",
				changed.has(name) && "flash",
			)}
			onMouseEnter={() => onActive?.(true)}
			onMouseLeave={() => onActive?.(false)}
			onFocus={() => onActive?.(true)}
			onBlur={() => onActive?.(false)}
		>
			<form.Field name={name}>
				{(f) => {
					const error = f.state.meta.isBlurred ? errors[name] : undefined;
					return (
						<>
							<div className="flex min-w-0 items-center justify-between gap-4">
								<Label
									htmlFor={id}
									className={cn(
										"shrink-0 text-[15px] font-normal text-muted-foreground",
										strong && "font-semibold text-foreground",
										active && "text-accent-foreground",
									)}
								>
									{label}
								</Label>
								<div className="relative flex max-w-[72%] min-w-0 justify-end">
									{strong && kind === "money" && (
										<span className="pointer-events-none absolute inset-y-0 left-2 flex items-center text-muted-foreground">
											{currencySymbol(currency)}
										</span>
									)}
									<Input
										id={id}
										type={kind === "date" ? "date" : "text"}
										inputMode={
											kind === "money"
												? "decimal"
												: kind === "last4"
													? "numeric"
													: undefined
										}
										maxLength={
											kind === "last4" ? 4 : kind === "currency" ? 3 : undefined
										}
										autoComplete="off"
										placeholder="Add"
										aria-invalid={error ? true : undefined}
										aria-describedby={error || hardToRead ? noteId : undefined}
										className={cn(
											LEDGER_INPUT,
											WIDTH[kind],
											strong && "pl-5 text-lg font-semibold md:text-lg",
											hardToRead &&
												!error &&
												"bg-warn-soft text-warn hover:not-read-only:not-focus:bg-warn-soft",
										)}
										value={f.state.value}
										onChange={(e) => f.handleChange(e.target.value)}
										onBlur={() => {
											f.handleBlur();
											const tidied = TIDY[kind]?.(f.state.value);
											if (tidied !== undefined && tidied !== f.state.value)
												f.setValue(tidied);
											commit();
										}}
									/>
								</div>
							</div>
							{error ? (
								<p
									id={noteId}
									className="pb-1 text-right text-[12.5px] text-destructive"
								>
									{error}
								</p>
							) : hardToRead ? (
								<p
									id={noteId}
									className="pb-1 text-right text-[12.5px] text-warn"
								>
									Hard to read. Check it against the photo.
								</p>
							) : null}
						</>
					);
				}}
			</form.Field>
		</div>
	);
}
