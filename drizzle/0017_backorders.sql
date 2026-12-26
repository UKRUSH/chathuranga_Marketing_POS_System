ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "reserved_quantity" numeric(14, 3) DEFAULT 0 NOT NULL;--> statement-breakpoint
-- Hand-written: until now a confirmed order always held its full quantity, so existing
-- reserving orders are fully reserved (what the warehouse_stock.reserved totals already count).
UPDATE "order_items" oi SET "reserved_quantity" = oi."quantity"
FROM "orders" o
WHERE o."id" = oi."order_id" AND o."status" IN ('confirmed', 'assigned', 'out_for_delivery', 'failed');
