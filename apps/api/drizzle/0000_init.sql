CREATE TYPE "public"."category" AS ENUM('meals', 'travel', 'lodging', 'vehicle', 'supplies', 'software', 'equipment', 'advertising', 'utilities', 'professional_services', 'other');--> statement-breakpoint
CREATE TYPE "public"."effort" AS ENUM('low', 'medium', 'high', 'xhigh', 'max');--> statement-breakpoint
CREATE TYPE "public"."run_status" AS ENUM('queued', 'running', 'succeeded', 'needs_review', 'failed');--> statement-breakpoint
CREATE TABLE "documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sha256" text NOT NULL,
	"filename" text NOT NULL,
	"mimeType" text NOT NULL,
	"sizeBytes" integer NOT NULL,
	"docType" text DEFAULT 'receipt' NOT NULL,
	"ocr" jsonb,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "documents_sha256_unique" UNIQUE("sha256")
);
--> statement-breakpoint
CREATE TABLE "extraction_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"documentId" uuid NOT NULL,
	"model" text NOT NULL,
	"effort" "effort" NOT NULL,
	"promptVersion" text NOT NULL,
	"status" "run_status" DEFAULT 'queued' NOT NULL,
	"output" jsonb,
	"grounding" jsonb,
	"failedChecks" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"error" text,
	"inputTokens" integer,
	"outputTokens" integer,
	"traceId" text,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"finishedAt" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "receipts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"documentId" uuid NOT NULL,
	"merchant" text,
	"purchasedOn" date,
	"currency" text,
	"subtotal" numeric(12, 2),
	"tax" numeric(12, 2),
	"tip" numeric(12, 2),
	"total" numeric(12, 2),
	"paymentLast4" text,
	"category" "category",
	"lineItems" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"deductiblePct" integer,
	"reviewedAt" timestamp with time zone,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "receipts_documentId_unique" UNIQUE("documentId")
);
--> statement-breakpoint
ALTER TABLE "extraction_runs" ADD CONSTRAINT "extraction_runs_documentId_documents_id_fk" FOREIGN KEY ("documentId") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_documentId_documents_id_fk" FOREIGN KEY ("documentId") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "extraction_runs_identity" ON "extraction_runs" USING btree ("documentId","model","effort","promptVersion");