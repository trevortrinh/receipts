import type { RunStatus } from "@receipts/schemas";
import { m } from "motion/react";
import { useEffect, useRef } from "react";
import { Badge } from "@/components/ui/badge";
import { isActive, STATUS_LABELS } from "@/lib/format";
import { useMotionTokens } from "@/lib/motion";
import { cn } from "@/lib/utils";

const TONE: Record<RunStatus | "approved", string> = {
	queued: "bg-muted text-muted-foreground",
	running: "bg-muted text-foreground",
	succeeded: "bg-muted text-muted-foreground",
	needs_review: "bg-warn-soft text-warn",
	failed: "bg-destructive-soft text-destructive",
	approved: "bg-accent text-accent-foreground",
};

export function StatusBadge({
	status,
	approved = false,
}: {
	status: RunStatus;
	approved?: boolean;
}) {
	const { fast } = useMotionTokens();
	// A badge fades in only when its status changes, not when it first mounts.
	const settled = useRef(false);
	useEffect(() => {
		settled.current = true;
	}, []);
	const done = approved && !isActive(status);
	const tone = done ? "approved" : status;
	return (
		<Badge
			className={cn(
				"font-medium transition-[color,background-color,box-shadow] duration-(--duration-fast)",
				TONE[tone],
			)}
		>
			<m.span
				key={tone}
				className="inline-flex items-center gap-1"
				initial={settled.current ? { opacity: 0 } : false}
				animate={{ opacity: 1, transition: { duration: fast } }}
			>
				<span
					className={cn(
						"size-1.5 rounded-full bg-current",
						status === "running" && "animate-pulse",
					)}
				/>
				{done ? "Approved" : STATUS_LABELS[status]}
			</m.span>
		</Badge>
	);
}
