CREATE TABLE "inventory_packages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" bigserial NOT NULL,
	"name" text NOT NULL,
	"customer_id" uuid NOT NULL,
	"lines" jsonb NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"pending_by" uuid,
	"pending_at" timestamp with time zone,
	CONSTRAINT "inventory_packages_number_unique" UNIQUE("number"),
	CONSTRAINT "inventory_package_pending_pair" CHECK (("inventory_packages"."pending_at" is null) = ("inventory_packages"."pending_by" is null))
);
--> statement-breakpoint
ALTER TABLE "inventory_packages" ADD CONSTRAINT "inventory_packages_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_packages" ADD CONSTRAINT "inventory_packages_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_packages" ADD CONSTRAINT "inventory_packages_pending_by_users_id_fk" FOREIGN KEY ("pending_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;