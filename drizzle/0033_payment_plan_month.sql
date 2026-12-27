ALTER TABLE payments ADD COLUMN IF NOT EXISTS plan_month date;
--> statement-breakpoint
ALTER TABLE payments ADD CONSTRAINT payments_plan_month CHECK (plan_month IS NULL OR extract(day from plan_month) = 1);
