ALTER TABLE samples ADD COLUMN IF NOT EXISTS free_order_id uuid REFERENCES orders(id);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS samples_free_order_id_unique ON samples (free_order_id) WHERE free_order_id IS NOT NULL;
--> statement-breakpoint
ALTER TABLE samples DROP CONSTRAINT IF EXISTS sample_status;
--> statement-breakpoint
ALTER TABLE samples ADD CONSTRAINT sample_status CHECK (status IN ('issued','returned','first','free','used') AND (status <> 'free' OR plan_id IS NOT NULL OR order_id IS NOT NULL));
