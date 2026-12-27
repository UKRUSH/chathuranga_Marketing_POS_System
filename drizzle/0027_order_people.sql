ALTER TABLE orders ADD COLUMN people_count integer NOT NULL DEFAULT 1 CONSTRAINT orders_people_positive CHECK (people_count > 0);
--> statement-breakpoint
CREATE UNIQUE INDEX samples_active_order ON samples(order_id) WHERE order_id IS NOT NULL AND deleted_at IS NULL;
