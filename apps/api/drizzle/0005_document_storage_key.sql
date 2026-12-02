-- Each document gets its own object key. Photos uploaded before this are stored
-- under their hash, so existing rows take the hash as their key and no object
-- moves. Running this again changes nothing.
ALTER TABLE "documents" ADD COLUMN IF NOT EXISTS "storageKey" text;--> statement-breakpoint
UPDATE "documents" SET "storageKey" = "sha256" WHERE "storageKey" IS NULL;--> statement-breakpoint
ALTER TABLE "documents" ALTER COLUMN "storageKey" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "documents" DROP CONSTRAINT IF EXISTS "documents_storageKey_unique";--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_storageKey_unique" UNIQUE("storageKey");
