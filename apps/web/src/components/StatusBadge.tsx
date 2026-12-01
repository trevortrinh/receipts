import type { RunStatus } from "@receipts/schemas";
import { STATUS_LABELS } from "../lib/format";

const TONE: Record<RunStatus, string> = {
	queued: "bg-rule-soft text-muted",
	running: "bg-rule-soft text-ink",
	succeeded: "bg-accent-soft text-accent",
	needs_review: "bg-warn-soft text-warn",
	failed: "bg-bad-soft text-bad",
};

export function StatusBadge({ status }: { status: RunStatus }) {
	return (
		<span
			className={`inline-flex items-center gap-1.5 rounded-sm px-1.5 py-0.5 text-xs font-medium ${TONE[status]}`}
		>
			<span
				className={`size-1.5 rounded-full bg-current ${status === "running" ? "animate-pulse" : ""}`}
			/>
			{STATUS_LABELS[status]}
		</span>
	);
}
