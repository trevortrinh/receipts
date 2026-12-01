import type { RunStatus } from "@receipts/schemas";
import { LoaderCircle } from "lucide-react";
import { m } from "motion/react";
import { useEffect, useRef } from "react";
import { Badge } from "@/components/ui/badge";
import {
	DISPLAY_STATUS_LABELS,
	type DisplayStatus,
	displayStatus,
} from "@/lib/format";
import { useMotionTokens } from "@/lib/motion";
import { cn } from "@/lib/utils";

const TONE: Record<DisplayStatus, string> = {
	processing: "bg-muted text-muted-foreground",
	ready: "bg-muted text-muted-foreground",
	needs_review: "bg-warn-soft text-warn",
	failed: "bg-destructive-soft text-destructive",
	approved: "bg-accent text-accent-foreground",
};

export function StatusBadge({
	status,
	approved = false,
	processing = false,
}: {
	status: RunStatus;
	approved?: boolean;
	/** Forces Processing while a rerun is starting and the server still reports the old run. */
	processing?: boolean;
}) {
	const { fast } = useMotionTokens();
	// A badge fades in only when its status changes, not when it first mounts.
	const settled = useRef(false);
	useEffect(() => {
		settled.current = true;
	}, []);
	const tone = processing ? "processing" : displayStatus(status, approved);
	return (
		<Badge
			className={cn(
				"h-6 gap-1.5 px-2.5 font-medium transition-[color,background-color,box-shadow] duration-(--duration-fast)",
				TONE[tone],
			)}
		>
			<m.span
				key={tone}
				className="inline-flex items-center gap-1.5"
				initial={settled.current ? { opacity: 0 } : false}
				animate={{ opacity: 1, transition: { duration: fast } }}
			>
				{tone === "processing" ? (
					<LoaderCircle className="spinner size-3" strokeWidth={1.5} />
				) : (
					<span className="size-1.5 rounded-full bg-current" />
				)}
				{DISPLAY_STATUS_LABELS[tone]}
			</m.span>
		</Badge>
	);
}
