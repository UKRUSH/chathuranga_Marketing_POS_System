CREATE TYPE "public"."installment_frequency" AS ENUM('weekly', 'biweekly', 'monthly');--> statement-breakpoint
CREATE TYPE "public"."installment_plan_status" AS ENUM('active', 'cancelled');--> statement-breakpoint
CREATE SEQUENCE "public"."installment_plan_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1;--> statement-breakpoint
CREATE TABLE "installment_plan_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"plan_id" uuid NOT NULL,
	"seq" integer NOT NULL,
	"due_date" date NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	CONSTRAINT "installment_plan_items_amount_positive" CHECK ("installment_plan_items"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "installment_plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" text NOT NULL,
	"customer_id" uuid NOT NULL,
	"sale_id" uuid,
	"order_id" uuid,
	"plan_amount" numeric(14, 2) NOT NULL,
	"frequency" "installment_frequency" NOT NULL,
	"status" "installment_plan_status" DEFAULT 'active' NOT NULL,
	"notes" text,
	"created_by_id" uuid,
	"created_by_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"cancelled_by_id" uuid,
	"cancelled_by_name" text,
	"cancelled_at" timestamp with time zone,
	"cancel_reason" text,
	CONSTRAINT "installment_plans_one_document" CHECK (("installment_plans"."sale_id" is null) <> ("installment_plans"."order_id" is null)),
	CONSTRAINT "installment_plans_amount_positive" CHECK ("installment_plans"."plan_amount" > 0)
);
--> statement-breakpoint
ALTER TABLE "installment_plan_items" ADD CONSTRAINT "installment_plan_items_plan_id_installment_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."installment_plans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "installment_plans" ADD CONSTRAINT "installment_plans_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "installment_plans" ADD CONSTRAINT "installment_plans_sale_id_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "installment_plans" ADD CONSTRAINT "installment_plans_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "installment_plans" ADD CONSTRAINT "installment_plans_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "installment_plans" ADD CONSTRAINT "installment_plans_cancelled_by_id_users_id_fk" FOREIGN KEY ("cancelled_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "installment_plan_items_plan_seq_key" ON "installment_plan_items" USING btree ("plan_id","seq");--> statement-breakpoint
CREATE INDEX "installment_plan_items_due_idx" ON "installment_plan_items" USING btree ("due_date");--> statement-breakpoint
CREATE UNIQUE INDEX "installment_plans_number_key" ON "installment_plans" USING btree ("number");--> statement-breakpoint
CREATE INDEX "installment_plans_customer_idx" ON "installment_plans" USING btree ("customer_id","created_at");--> statement-breakpoint
CREATE INDEX "installment_plans_status_idx" ON "installment_plans" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "installment_plans_active_sale_key" ON "installment_plans" USING btree ("sale_id") WHERE "installment_plans"."status" = 'active' and "installment_plans"."sale_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "installment_plans_active_order_key" ON "installment_plans" USING btree ("order_id") WHERE "installment_plans"."status" = 'active' and "installment_plans"."order_id" is not null;