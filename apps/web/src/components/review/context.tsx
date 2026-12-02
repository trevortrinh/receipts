import { useForm } from "@tanstack/react-form";
import { ChevronDown } from "lucide-react";
import { AnimatePresence, m } from "motion/react";
import { createContext, type ReactNode, useContext } from "react";
import type { FieldErrors, FormValues } from "@/lib/fields";
import { useMotionTokens } from "@/lib/motion";
import { cn } from "@/lib/utils";

// The ref holds the defaults useForm sees on every render. reset() alone would
// be undone by the next render, which passes the old defaults back in.
export const useReviewForm = (defaults: { current: FormValues }) =>
	useForm({ defaultValues: defaults.current });

export type ReviewForm = ReturnType<typeof useReviewForm>;

type Review = {
	form: ReviewForm;
	/** Saves whatever differs from the server. Fields call it when an edit is done. */
	commit: () => void;
	errors: FieldErrors;
	currency: string;
	/** Form keys whose value just changed under the person, e.g. after a read. */
	changed: ReadonlySet<string>;
};

const ReviewContext = createContext<Review | null>(null);

export const ReviewProvider = ReviewContext.Provider;

export function useReview(): Review {
	const review = useContext(ReviewContext);
	if (!review) throw new Error("useReview outside ReviewProvider");
	return review;
}

/** Field controls on the review page: 40px, 44px and 16px text on touch so iOS does not zoom. */
export const CONTROL =
	"h-10 bg-card text-base md:text-base pointer-coarse:h-11 pointer-coarse:text-[16px]";

export const LABEL = "text-[13px] font-medium text-muted-foreground";

/**
 * A ledger value: reads as plain text, tints on hover, and becomes a field
 * with a border on focus. Keeps 16px text on touch so iOS does not zoom.
 */
export const LEDGER_INPUT =
	"h-9 border-transparent bg-transparent px-2 text-right text-[15px] tabular-nums md:text-[15px] placeholder:text-faint hover:not-read-only:not-focus:border-transparent hover:not-read-only:not-focus:bg-muted focus:bg-card pointer-coarse:h-11 pointer-coarse:text-[16px]";

/** The dotted line between a ledger label and its value. */
export function Leader({ className }: { className?: string }) {
	return (
		<span
			aria-hidden
			className={cn(
				"min-w-3 flex-1 translate-y-1 self-center border-b border-dotted border-faint/70",
				className,
			)}
		/>
	);
}

/** A titled section that opens and closes, as on the mockup's Items and Details. */
export function Section({
	title,
	summary,
	open,
	onOpenChange,
	children,
}: {
	title: string;
	summary?: ReactNode;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	children: ReactNode;
}) {
	const { fast, base } = useMotionTokens();
	return (
		<section aria-label={title} className="flex flex-col border-t pt-5">
			<button
				type="button"
				aria-expanded={open}
				onClick={() => onOpenChange(!open)}
				className="group flex min-h-8 w-full items-center justify-between gap-3 rounded-md text-left pointer-coarse:min-h-11"
			>
				<span className="flex flex-wrap items-baseline gap-x-2.5">
					<span className="text-[15px] font-semibold">{title}</span>
					{summary && (
						<span className="text-sm text-faint tabular-nums">{summary}</span>
					)}
				</span>
				<ChevronDown
					strokeWidth={1.5}
					className={cn(
						"size-4 text-muted-foreground transition-transform duration-(--duration-base) ease-out",
						open && "rotate-180",
					)}
				/>
			</button>
			<AnimatePresence initial={false}>
				{open && (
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
						<div className="pt-3.5">{children}</div>
					</m.div>
				)}
			</AnimatePresence>
		</section>
	);
}

const TONES = {
	warn: "bg-warn-soft text-warn",
	accent: "bg-accent text-accent-foreground",
	error: "bg-destructive-soft text-destructive",
	muted: "bg-muted text-foreground",
} as const;

export function Notice({
	tone,
	role = "status",
	id,
	icon,
	actions,
	children,
}: {
	tone: keyof typeof TONES;
	role?: "status" | "alert";
	id?: string;
	icon?: ReactNode;
	actions?: ReactNode;
	children: ReactNode;
}) {
	return (
		<div
			id={id}
			role={role}
			className={cn(
				"flex flex-wrap items-center gap-x-3 gap-y-2.5 rounded-lg px-4 py-3 text-sm",
				TONES[tone],
			)}
		>
			{icon}
			<div className="min-w-0 flex-[1_1_18rem]">{children}</div>
			{actions && <div className="flex flex-wrap gap-2">{actions}</div>}
		</div>
	);
}

/** Smaller button for notices and sections, 34px as on the mockup, 44px on touch. */
export const SMALL_BUTTON = "h-[34px] px-3.5 pointer-coarse:h-11";
