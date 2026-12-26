-- Timestamp re-issued 26 Dec 2026: another project had recorded a newer migration on the shared database, so the original was skipped.
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "nic" text;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "customers_nic_key" ON "customers" USING btree ("nic") WHERE "customers"."nic" is not null;
