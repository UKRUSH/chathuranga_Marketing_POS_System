ALTER TABLE monthly_orders ADD COLUMN IF NOT EXISTS sample_id uuid REFERENCES samples(id);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS monthly_orders_sample_key ON monthly_orders (sample_id) WHERE sample_id IS NOT NULL;
--> statement-breakpoint
ALTER TABLE monthly_orders ADD CONSTRAINT monthly_order_sample CHECK (sample_id IS NULL OR child_id IS NULL);
--> statement-breakpoint
ALTER TABLE samples DROP CONSTRAINT IF EXISTS sample_status;
--> statement-breakpoint
ALTER TABLE samples ADD CONSTRAINT sample_status CHECK (status IN ('issued','returned','first','free','used') AND (status <> 'free' OR plan_id IS NOT NULL));
