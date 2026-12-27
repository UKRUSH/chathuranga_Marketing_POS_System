ALTER TABLE customer_inquiries
  ADD COLUMN IF NOT EXISTS order_id uuid REFERENCES orders(id),
  ADD COLUMN IF NOT EXISTS route_id uuid REFERENCES routes(id),
  ADD COLUMN IF NOT EXISTS action text,
  ADD COLUMN IF NOT EXISTS stage text,
  ADD COLUMN IF NOT EXISTS lines jsonb,
  ADD COLUMN IF NOT EXISTS replacement_order_id uuid REFERENCES orders(id),
  ADD COLUMN IF NOT EXISTS return_after date,
  ADD COLUMN IF NOT EXISTS collected_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS collected_by text,
  ADD COLUMN IF NOT EXISTS repaired_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS repaired_by text,
  ADD COLUMN IF NOT EXISTS returned_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS returned_by text;
--> statement-breakpoint
ALTER TABLE customer_inquiries ADD CONSTRAINT inquiry_action CHECK (action IS NULL OR action IN ('replace','repair'));
--> statement-breakpoint
ALTER TABLE customer_inquiries ADD CONSTRAINT inquiry_stage CHECK (stage IS NULL OR stage IN ('deliver_new','collect','repairing','return','done'));
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS inquiries_replacement_order ON customer_inquiries (replacement_order_id) WHERE replacement_order_id IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS inquiries_route_stage ON customer_inquiries (route_id, stage);
