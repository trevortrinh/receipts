import type { GroundedField, RunDto } from "@receipts/schemas";
import { Check, X } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
	CHECK_ORDER,
	checkLabel,
	type FieldMap,
	fieldDomId,
	type Issue,
} from "@/lib/fields";
import { Notice, Section, SMALL_BUTTON } from "./context";
import { FieldCell } from "./FieldCell";

export type ReadAgainProps = {
	/** Approved receipts keep their values when the photo is read again. */
	approved: boolean;
	/** The person has saved edits that a read would replace. */
	edited: boolean;
	disabled: boolean;
	onConfirm: () => void;
};

/** "Read again", which asks first because a read replaces the values on the page. */
export function ReadAgain({
	approved,
	edited,
	disabled,
	onConfirm,
	variant = "outline",
}: ReadAgainProps & { variant?: "outline" | "default" }) {
	const [asking, setAsking] = useState(false);
	const trigger = useRef<HTMLButtonElement>(null);
	if (!asking)
		return (
			<Button
				ref={trigger}
				type="button"
				variant={variant}
				className={SMALL_BUTTON}
				disabled={disabled}
				onClick={() => setAsking(true)}
			>
				Read again
			</Button>
		);
	return (
		<div className="basis-full">
			<Notice
				tone="muted"
				role="alert"
				actions={
					<>
						<Button
							type="button"
							className={SMALL_BUTTON}
							onClick={() => {
								setAsking(false);
								onConfirm();
							}}
						>
							Read again
						</Button>
						<Button
							type="button"
							variant="outline"
							className={SMALL_BUTTON}
							autoFocus
							onClick={() => {
								setAsking(false);
								requestAnimationFrame(() => trigger.current?.focus());
							}}
						>
							Cancel
						</Button>
					</>
				}
			>
				{approved
					? "Read the photo again? This receipt is approved, so the values you approved stay as they are."
					: edited
						? "Read the photo again? Your edits on this receipt are replaced."
						: "Read the photo again? The values below are replaced with the new read."}
			</Notice>
		</div>
	);
}

const dateTime = (iso: string | null) =>
	iso
		? new Date(iso).toLocaleString("en-US", {
				dateStyle: "medium",
				timeStyle: "short",
			})
		: null;

export function Details({
	run,
	fields,
	issues,
	active,
	onActive,
	open,
	onOpenChange,
	readAgain,
}: {
	run: RunDto | null;
	fields: FieldMap;
	issues: Issue[];
	active: GroundedField | null;
	onActive: (name: GroundedField | null) => void;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	readAgain: ReadAgainProps;
}) {
	const [json, setJson] = useState(false);
	const last4 = fields.payment_last4;
	const rows: [string, ReactNode][] = run
		? [
				[
					"Text found by",
					run.grounding
						? "RapidOCR. It finds each line of text and where it sits on the photo."
						: "No text reader ran, so values are not marked on the photo.",
				],
				[
					"Values read by",
					<span key="by" className="font-mono text-[13px]">
						{run.model}, effort {run.effort}, prompt {run.promptVersion}
					</span>,
				],
				[
					"Usage",
					run.inputTokens === null && run.outputTokens === null
						? "Not yet"
						: `${(run.inputTokens ?? 0).toLocaleString("en-US")} in, ${(run.outputTokens ?? 0).toLocaleString("en-US")} out tokens.${run.costUsd === null ? "" : ` $${run.costUsd.toFixed(4)}.`}`,
				],
				["Finished", dateTime(run.finishedAt) ?? "Not yet"],
			]
		: [];
	const failing = new Set(issues.map((i) => i.check));
	return (
		<Section
			title="Details"
			summary="Currency, card, how it was read"
			open={open}
			onOpenChange={onOpenChange}
		>
			<div className="flex flex-col gap-5">
				<div className="-mx-2.5 flex flex-col">
					<FieldCell
						name="currency"
						id="currency"
						label="Currency"
						kind="currency"
					/>
					<FieldCell
						name={last4.key}
						id={fieldDomId(last4.name)}
						label={last4.label}
						kind="last4"
						active={active === last4.name}
						hardToRead={last4.hardToRead}
						onActive={(on) => onActive(on ? last4.name : null)}
					/>
				</div>
				{run ? (
					<dl className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-x-3 gap-y-2 text-sm">
						{rows.map(([k, v]) => (
							<div key={k} className="contents">
								<dt className="text-faint">{k}</dt>
								<dd className="min-w-0 break-words tabular-nums">{v}</dd>
							</div>
						))}
					</dl>
				) : (
					<p className="text-sm text-muted-foreground">
						This photo has not been read yet.
					</p>
				)}
				{run?.output && (
					<div className="flex flex-col gap-2">
						<span className="text-[13px] font-medium text-muted-foreground">
							Checks
						</span>
						<ul className="flex flex-col gap-1.5">
							{CHECK_ORDER.map((c) => {
								const bad = failing.has(c);
								return (
									<li key={c} className="flex items-center gap-2.5 text-sm">
										{bad ? (
											<X
												className="size-4 text-warn"
												strokeWidth={2.4}
												aria-label="Fails"
											/>
										) : (
											<Check
												className="size-4 text-accent-foreground"
												strokeWidth={2.4}
												aria-label="Passes"
											/>
										)}
										{checkLabel(c)}
									</li>
								);
							})}
						</ul>
					</div>
				)}
				<div className="flex flex-col gap-2.5">
					<div className="flex flex-wrap gap-2">
						<ReadAgain {...readAgain} />
						{run?.output && (
							<Button
								type="button"
								variant="outline"
								className={SMALL_BUTTON}
								aria-pressed={json}
								onClick={() => setJson(!json)}
							>
								Raw JSON
							</Button>
						)}
					</div>
					{json && run?.output && (
						<pre className="max-h-[360px] overflow-auto rounded-lg bg-muted p-3.5 font-mono text-xs leading-relaxed">
							{JSON.stringify(run.output, null, 2)}
						</pre>
					)}
				</div>
			</div>
		</Section>
	);
}
