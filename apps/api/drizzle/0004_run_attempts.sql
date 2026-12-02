ALTER TABLE "extraction_runs" ADD COLUMN "attempt" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "extraction_runs" ADD COLUMN "claimedBy" uuid;--> statement-breakpoint
-- A run that is running when this migration applies has no claiming job, so no job could resume it. Queue it again, and the worker sends it a job when it starts.
UPDATE "extraction_runs" SET "status" = 'queued', "queuedAt" = now() WHERE "status" = 'running';
