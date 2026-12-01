ALTER TABLE "extraction_runs" ADD COLUMN "queuedAt" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "extraction_runs" ADD COLUMN "startedAt" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "receipts" ADD COLUMN "editedAt" timestamp with time zone;--> statement-breakpoint
UPDATE "extraction_runs" SET "queuedAt" = "createdAt";
