ALTER TABLE customer_inquiries DROP CONSTRAINT IF EXISTS inquiry_stage;
--> statement-breakpoint
ALTER TABLE customer_inquiries ADD CONSTRAINT inquiry_stage CHECK (stage IS NULL OR stage IN ('deliver_new','return_old','collect','repairing','return','done'));
