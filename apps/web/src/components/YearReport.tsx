import type { ReactNode } from "react";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

export const THIS_YEAR = new Date().getFullYear();

/** Years with receipts, plus this year and the one on screen, newest first. */
export function yearOptions(withData: readonly number[], selected: number) {
	return [...new Set([THIS_YEAR, selected, ...withData])].sort((a, b) => b - a);
}

export function YearSelect({
	year,
	years,
	onChange,
}: {
	year: number;
	years: readonly number[];
	onChange: (year: number) => void;
}) {
	return (
		<Select value={String(year)} onValueChange={(v) => onChange(Number(v))}>
			<SelectTrigger aria-label="Tax year" className="w-28">
				<SelectValue />
			</SelectTrigger>
			<SelectContent>
				{yearOptions(years, year).map((y) => (
					<SelectItem key={y} value={String(y)}>
						{y}
					</SelectItem>
				))}
			</SelectContent>
		</Select>
	);
}

/** Keeps the previous year on screen, dimmed, while the next one loads. */
export function Stale({
	stale,
	className,
	children,
}: {
	stale: boolean;
	className?: string;
	children: ReactNode;
}) {
	return (
		<div
			aria-busy={stale}
			className={cn(
				"transition-opacity duration-(--duration-fast) ease-out",
				stale && "opacity-60",
				className,
			)}
		>
			{children}
		</div>
	);
}
