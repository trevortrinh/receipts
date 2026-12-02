import { sql } from "drizzle-orm";
import type { Tx } from "./db/client";
import { extractionRuns } from "./db/schema";
import { type Deps, extractConfigOf } from "./deps";

export async function queueRun(tx: Tx, deps: Deps, documentId: string) {
	const [run] = await tx
		.insert(extractionRuns)
		.values({ documentId, ...extractConfigOf(deps.config) })
		.onConflictDoUpdate({
			target: [
				extractionRuns.documentId,
				extractionRuns.model,
				extractionRuns.effort,
				extractionRuns.promptVersion,
			],
			set: {
				status: "queued",
				queuedAt: sql`now()`,
				startedAt: null,
				attempt: sql`${extractionRuns.attempt} + 1`,
				claimedBy: null,
				output: null,
				grounding: null,
				itemGrounding: null,
				failedChecks: [],
				error: null,
				inputTokens: null,
				outputTokens: null,
				traceId: null,
				finishedAt: null,
			},
		})
		.returning();
	if (!run) throw new Error("run upsert returned no row");
	await deps.enqueueExtract(tx, run.id);
	return run;
}
