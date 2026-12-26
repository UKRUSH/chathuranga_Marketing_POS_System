CREATE TABLE "outlet_assets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"outlet_id" uuid NOT NULL,
	"name" text NOT NULL,
	"balance" integer NOT NULL,
	CONSTRAINT "asset_nonnegative" CHECK ("outlet_assets"."balance" >= 0)
);
--> statement-breakpoint
CREATE TABLE "outlet_assignments" (
	"employee_id" uuid PRIMARY KEY NOT NULL,
	"outlet_id" uuid NOT NULL
);
--> statement-breakpoint
CREATE TABLE "outlet_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" bigserial NOT NULL,
	"outlet_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"actor_id" uuid NOT NULL,
	"actor" text NOT NULL,
	"created" timestamp with time zone DEFAULT now() NOT NULL,
	"dispatch_id" uuid,
	"lines" jsonb NOT NULL,
	"discount" numeric(14, 2) DEFAULT 0 NOT NULL,
	"total" numeric(14, 2) DEFAULT 0 NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	CONSTRAINT "outlet_events_number_unique" UNIQUE("number"),
	CONSTRAINT "outlet_events_dispatch_id_unique" UNIQUE("dispatch_id")
);
--> statement-breakpoint
CREATE TABLE "outlet_stock" (
	"outlet_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"balance" numeric(14, 3) DEFAULT 0 NOT NULL,
	CONSTRAINT "outlet_stock_outlet_id_product_id_pk" PRIMARY KEY("outlet_id","product_id"),
	CONSTRAINT "outlet_nonnegative" CHECK ("outlet_stock"."balance" >= 0)
);
--> statement-breakpoint
CREATE TABLE "outlets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"address" text NOT NULL,
	CONSTRAINT "outlets_name_unique" UNIQUE("name")
);
--> statement-breakpoint
ALTER TABLE "outlet_assets" ADD CONSTRAINT "outlet_assets_outlet_id_outlets_id_fk" FOREIGN KEY ("outlet_id") REFERENCES "public"."outlets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outlet_assignments" ADD CONSTRAINT "outlet_assignments_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outlet_assignments" ADD CONSTRAINT "outlet_assignments_outlet_id_outlets_id_fk" FOREIGN KEY ("outlet_id") REFERENCES "public"."outlets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outlet_events" ADD CONSTRAINT "outlet_events_outlet_id_outlets_id_fk" FOREIGN KEY ("outlet_id") REFERENCES "public"."outlets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outlet_events" ADD CONSTRAINT "outlet_events_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outlet_events" ADD CONSTRAINT "outlet_events_dispatch_id_outlet_events_id_fk" FOREIGN KEY ("dispatch_id") REFERENCES "public"."outlet_events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outlet_stock" ADD CONSTRAINT "outlet_stock_outlet_id_outlets_id_fk" FOREIGN KEY ("outlet_id") REFERENCES "public"."outlets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outlet_stock" ADD CONSTRAINT "outlet_stock_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "outlet_asset_name" ON "outlet_assets" USING btree ("outlet_id","name");--> statement-breakpoint
CREATE INDEX "outlet_history" ON "outlet_events" USING btree ("outlet_id","created");