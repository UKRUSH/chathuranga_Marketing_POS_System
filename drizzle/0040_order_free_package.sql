ALTER TABLE orders ADD COLUMN IF NOT EXISTS free_for_order_id uuid REFERENCES orders(id);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS orders_free_for_order_key ON orders (free_for_order_id) WHERE free_for_order_id IS NOT NULL;
--> statement-breakpoint
UPDATE orders AS f SET free_for_order_id = s.order_id FROM samples AS s WHERE s.free_order_id = f.id AND s.order_id IS NOT NULL AND f.free_for_order_id IS NULL;
