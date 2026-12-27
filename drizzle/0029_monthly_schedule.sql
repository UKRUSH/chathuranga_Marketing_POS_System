ALTER TABLE orders ADD COLUMN plan_start date;
--> statement-breakpoint
ALTER TABLE deliveries ADD COLUMN plan_remaining numeric(14,2);
