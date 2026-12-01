import type { ExtractConfig } from "@receipts/schemas";
import type { Db } from "./db/client";
import { extractionRuns } from "./db/schema";

export async function queueRun(
	db: Db,
	documentId: string,
	config: ExtractConfig,
) {
	const [run] = await db
		.insert(extractionRuns)
		.values({ documentId, ...config })
		.onConflictDoUpdate({
			target: [
				extractionRuns.documentId,
				extractionRuns.model,
				extractionRuns.effort,
				extractionRuns.promptVersion,
			],
			set: {
				status: "queued",
				output: null,
				grounding: null,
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
	return run;
}
