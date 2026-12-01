import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { type FormValues, tidy } from "@/lib/fields";
import { currencySymbol } from "@/lib/format";
import { cn } from "@/lib/utils";
import { CONTROL, LABEL, useReview } from "./context";

type Kind = "text" | "date" | "money" | "last4" | "currency";

type TextKey = Exclude<keyof FormValues, "lineItems" | "category">;

const TIDY: Partial<Record<Kind, (raw: string) => string>> = {
	money: tidy.amount,
	currency: tidy.currency,
};

/**
 * One labelled field, as on the mockup: label over input, tinted while its
 * box on the photo is hovered. It saves when the person leaves it.
 */
export function FieldCell({
	name,
	id,
	label,
	kind,
	active = false,
	hardToRead = false,
	onActive,
	className,
}: {
	name: TextKey;
	id: string;
	label: string;
	kind: Kind;
	active?: boolean;
	hardToRead?: boolean;
	onActive?: (on: boolean) => void;
	className?: string;
}) {
	const { form, commit, errors, currency, changed } = useReview();
	const noteId = `${id}-note`;
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: hover and focus only light the field's box on the photo; the input is the control
		<div
			className={cn(
				"flex min-w-0 flex-col gap-1.5 rounded-md px-2.5 pt-2 pb-2.5 transition-colors duration-(--duration-fast) ease-out",
				active && "bg-accent duration-0",
				changed.has(name) && "flash",
				className,
			)}
			onMouseEnter={() => onActive?.(true)}
			onMouseLeave={() => onActive?.(false)}
			onFocus={() => onActive?.(true)}
			onBlur={() => onActive?.(false)}
		>
			<Label
				htmlFor={id}
				className={cn(LABEL, active && "text-accent-foreground")}
			>
				{label}
			</Label>
			<form.Field name={name}>
				{(f) => {
					const error = f.state.meta.isBlurred ? errors[name] : undefined;
					return (
						<>
							<div className="relative">
								{kind === "money" && (
									<span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-muted-foreground">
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
									aria-invalid={error ? true : undefined}
									aria-describedby={error || hardToRead ? noteId : undefined}
									className={cn(
										CONTROL,
										"tabular-nums",
										kind === "money" && "pl-8",
										kind === "currency" && "uppercase",
										hardToRead && !error && "border-warn/45 bg-warn-soft/40",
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
							{error ? (
								<p id={noteId} className="text-[12.5px] text-destructive">
									{error}
								</p>
							) : hardToRead ? (
								<p id={noteId} className="text-[12.5px] text-warn">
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
