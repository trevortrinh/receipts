import { cn } from "@/lib/utils";

const OUTLINE =
	"M4 3a1 1 0 0 1 1-1 1.3 1.3 0 0 1 .7.2l.933.6a1.3 1.3 0 0 0 1.4 0l.934-.6a1.3 1.3 0 0 1 1.4 0l.933.6a1.3 1.3 0 0 0 1.4 0l.933-.6a1.3 1.3 0 0 1 1.4 0l.934.6a1.3 1.3 0 0 0 1.4 0l.933-.6A1.3 1.3 0 0 1 19 2a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1 1.3 1.3 0 0 1-.7-.2l-.933-.6a1.3 1.3 0 0 0-1.4 0l-.934.6a1.3 1.3 0 0 1-1.4 0l-.933-.6a1.3 1.3 0 0 0-1.4 0l-.933.6a1.3 1.3 0 0 1-1.4 0l-.934-.6a1.3 1.3 0 0 0-1.4 0l-.933.6a1.3 1.3 0 0 1-.7.2 1 1 0 0 1-1-1z";

const stroke = {
	fill: "none",
	stroke: "currentColor",
	strokeWidth: 1.5,
	strokeLinecap: "round",
	strokeLinejoin: "round",
} as const;

/** Lucide receipt-text whose three lines light in turn. Replaces a spinner. */
export function ReadingIcon({ className }: { className?: string }) {
	return (
		<svg
			viewBox="0 0 24 24"
			aria-hidden="true"
			className={cn("size-3.5 shrink-0", className)}
			{...stroke}
		>
			<path d={OUTLINE} />
			<path className="read-line" d="M14 8H8" />
			<path className="read-line read-line-2" d="M16 12H8" />
			<path className="read-line read-line-3" d="M13 16H8" />
		</svg>
	);
}

/** A check that draws itself when `draw` is set, and sits drawn otherwise. */
export function DrawnCheck({
	draw,
	className,
}: {
	draw: boolean;
	className?: string;
}) {
	return (
		<svg
			viewBox="0 0 24 24"
			aria-hidden="true"
			className={cn("check-draw size-4 shrink-0", draw && "draw", className)}
			{...stroke}
		>
			<circle
				cx="12"
				cy="12"
				r="10"
				pathLength={1}
				transform="rotate(-90 12 12)"
			/>
			<path d="m8.5 12.5 2.5 2.5 4.5-5" pathLength={1} />
		</svg>
	);
}

/** A receipt in a viewfinder with a scan line, for the drag-over overlay. */
export function Viewfinder() {
	return (
		<svg
			width="120"
			height="100"
			viewBox="0 0 120 100"
			aria-hidden="true"
			className="block shrink-0 overflow-visible"
			fill="none"
			strokeLinecap="round"
			strokeLinejoin="round"
			strokeWidth={1.5}
		>
			<path
				className="stroke-highlight"
				d="M28 20V14a6 6 0 0 1 6-6h6M80 8h6a6 6 0 0 1 6 6v6M92 80v6a6 6 0 0 1-6 6h-6M40 92h-6a6 6 0 0 1-6-6v-6"
			/>
			<path
				className="fill-card stroke-muted-foreground"
				d="M44 20h32v62l-4-3-4 3-4-3-4 3-4-3-4 3-4-3-4 3Z"
			/>
			<path className="stroke-input" d="M50 30h14M50 37h20M50 44h10" />
			<rect
				className="fill-accent stroke-highlight"
				x="48.75"
				y="56.75"
				width="22.5"
				height="10.5"
				rx="2"
			/>
			<path className="stroke-accent-foreground" d="M53 62h7M63 62h4" />
			<path className="scan-line stroke-highlight" d="M38 22H82" />
		</svg>
	);
}

const emptyIcon = {
	...stroke,
	className: "size-5 text-muted-foreground",
	viewBox: "0 0 24 24",
} as const;

/** Lucide receipt, printing in from the top once. */
export function PrintingReceipt() {
	return (
		<svg aria-hidden="true" {...emptyIcon}>
			<path
				className="print-in"
				d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1ZM16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8M12 17.5v-11"
			/>
		</svg>
	);
}

/** Lucide chart-column, its columns growing up from the axis once. */
export function GrowingChart() {
	return (
		<svg aria-hidden="true" {...emptyIcon}>
			<path d="M3 3v16a2 2 0 0 0 2 2h16" />
			<path className="grow-in" d="M18 17V9M13 17V5M8 17v-3" />
		</svg>
	);
}
