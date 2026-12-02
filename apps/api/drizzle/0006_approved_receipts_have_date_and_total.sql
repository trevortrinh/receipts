-- An approved receipt has a date and a total. Edits that raced an approval
-- left some approved rows without one, so those go back to review first and
-- the constraint can be added. Running this again changes nothing.
-- To roll back to code from before this migration, drop the constraint first:
-- that code approves with an upsert, which the constraint rejects.
-- Two processes that start at once would otherwise deadlock: one holds row
-- locks from the UPDATE while the other waits to alter the table.
LOCK TABLE "receipts" IN ACCESS EXCLUSIVE MODE;--> statement-breakpoint
UPDATE "receipts" SET "reviewedAt" = NULL WHERE "reviewedAt" IS NOT NULL AND ("purchasedOn" IS NULL OR "total" IS NULL);--> statement-breakpoint
ALTER TABLE "receipts" DROP CONSTRAINT IF EXISTS "receipts_approved_has_date_and_total";--> statement-breakpoint
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_approved_has_date_and_total" CHECK ("receipts"."reviewedAt" is null or ("receipts"."purchasedOn" is not null and "receipts"."total" is not null));
