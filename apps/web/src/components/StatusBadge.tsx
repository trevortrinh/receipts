import type { RunStatus } from "@receipts/schemas";
import { Badge } from "@/components/ui/badge";
import { isActive, STATUS_LABELS } from "@/lib/format";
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
	// A rerun in flight matters more than the earlier approval.
	const done = approved && !isActive(status);
	const tone = done ? "approved" : status;
	return (
		<Badge className={cn("font-medium", TONE[tone])}>
			<span
				className={cn(
					"size-1.5 rounded-full bg-current",
					status === "running" && "animate-pulse",
				)}
			/>
			{done ? "Approved" : STATUS_LABELS[status]}
		</Badge>
	);
}
