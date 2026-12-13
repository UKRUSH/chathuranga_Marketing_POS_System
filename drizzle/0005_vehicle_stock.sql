CREATE TYPE "public"."discrepancy_resolution" AS ENUM('write_off', 'charge_employee', 'found_later', 'accepted');--> statement-breakpoint
CREATE TYPE "public"."vehicle_movement_type" AS ENUM('load', 'return', 'damaged_return', 'discrepancy', 'order_delivery', 'sale', 'sale_void');--> statement-breakpoint
CREATE SEQUENCE "public"."discrepancy_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1;--> statement-breakpoint
CREATE SEQUENCE "public"."loading_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1;--> statement-breakpoint
CREATE SEQUENCE "public"."vehicle_return_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1;--> statement-breakpoint
CREATE TABLE "stock_discrepancies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" text NOT NULL,
	"return_id" uuid NOT NULL,
	"vehicle_id" uuid NOT NULL,
	"team_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"quantity" numeric(14, 3) NOT NULL,
	"unit_cost" numeric(14, 4) NOT NULL,
	"value" numeric(14, 2) NOT NULL,
	"reason" text,
	"responsible_employee_id" uuid,
	"resolution" "discrepancy_resolution",
	"resolution_note" text,
	"resolved_by_id" uuid,
	"resolved_by_name" text,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stock_transfer_deliveries" (
	"transfer_id" uuid NOT NULL,
	"delivery_id" uuid NOT NULL,
	CONSTRAINT "stock_transfer_deliveries_transfer_id_delivery_id_pk" PRIMARY KEY("transfer_id","delivery_id")
);
--> statement-breakpoint
CREATE TABLE "stock_transfer_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"transfer_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"order_quantity" numeric(14, 3) DEFAULT 0 NOT NULL,
	"requested_extra" numeric(14, 3) DEFAULT 0 NOT NULL,
	"approved_extra" numeric(14, 3)
);
--> statement-breakpoint
CREATE TABLE "stock_transfers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" text NOT NULL,
	"vehicle_id" uuid NOT NULL,
	"team_id" uuid NOT NULL,
	"load_date" date NOT NULL,
	"status" "document_status" DEFAULT 'pending' NOT NULL,
	"notes" text,
	"requested_by_id" uuid,
	"requested_by_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_by_id" uuid,
	"decided_by_name" text,
	"decided_at" timestamp with time zone,
	"decision_note" text
);
--> statement-breakpoint
CREATE TABLE "vehicle_return_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"return_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"expected_quantity" numeric(14, 3) DEFAULT 0 NOT NULL,
	"declared_quantity" numeric(14, 3) DEFAULT 0 NOT NULL,
	"declared_damaged" numeric(14, 3) DEFAULT 0 NOT NULL,
	"counted_quantity" numeric(14, 3),
	"counted_damaged" numeric(14, 3)
);
--> statement-breakpoint
CREATE TABLE "vehicle_returns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" text NOT NULL,
	"vehicle_id" uuid NOT NULL,
	"team_id" uuid NOT NULL,
	"return_date" date NOT NULL,
	"status" "document_status" DEFAULT 'pending' NOT NULL,
	"notes" text,
	"declared_by_id" uuid,
	"declared_by_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"checked_by_id" uuid,
	"checked_by_name" text,
	"checked_at" timestamp with time zone,
	"check_note" text
);
--> statement-breakpoint
CREATE TABLE "vehicle_stock" (
	"vehicle_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"on_hand" numeric(14, 3) DEFAULT 0 NOT NULL,
	"reserved" numeric(14, 3) DEFAULT 0 NOT NULL,
	"last_movement_at" timestamp with time zone,
	CONSTRAINT "vehicle_stock_vehicle_id_product_id_pk" PRIMARY KEY("vehicle_id","product_id"),
	CONSTRAINT "vehicle_stock_on_hand_nonneg" CHECK ("vehicle_stock"."on_hand" >= 0),
	CONSTRAINT "vehicle_stock_reserved_nonneg" CHECK ("vehicle_stock"."reserved" >= 0),
	CONSTRAINT "vehicle_stock_reserved_le_on_hand" CHECK ("vehicle_stock"."reserved" <= "vehicle_stock"."on_hand")
);
--> statement-breakpoint
CREATE TABLE "vehicle_stock_movements" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"vehicle_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"type" "vehicle_movement_type" NOT NULL,
	"quantity" numeric(14, 3) NOT NULL,
	"balance_after" numeric(14, 3) NOT NULL,
	"reference_type" text,
	"reference_id" uuid,
	"reference_number" text,
	"note" text,
	"created_by_id" uuid,
	"created_by_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "deliveries" ADD COLUMN "on_vehicle" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "deliveries" ADD COLUMN "loading_id" uuid;--> statement-breakpoint
ALTER TABLE "stock_discrepancies" ADD CONSTRAINT "stock_discrepancies_return_id_vehicle_returns_id_fk" FOREIGN KEY ("return_id") REFERENCES "public"."vehicle_returns"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_discrepancies" ADD CONSTRAINT "stock_discrepancies_vehicle_id_vehicles_id_fk" FOREIGN KEY ("vehicle_id") REFERENCES "public"."vehicles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_discrepancies" ADD CONSTRAINT "stock_discrepancies_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_discrepancies" ADD CONSTRAINT "stock_discrepancies_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_discrepancies" ADD CONSTRAINT "stock_discrepancies_responsible_employee_id_employees_id_fk" FOREIGN KEY ("responsible_employee_id") REFERENCES "public"."employees"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_discrepancies" ADD CONSTRAINT "stock_discrepancies_resolved_by_id_users_id_fk" FOREIGN KEY ("resolved_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_transfer_deliveries" ADD CONSTRAINT "stock_transfer_deliveries_transfer_id_stock_transfers_id_fk" FOREIGN KEY ("transfer_id") REFERENCES "public"."stock_transfers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_transfer_deliveries" ADD CONSTRAINT "stock_transfer_deliveries_delivery_id_deliveries_id_fk" FOREIGN KEY ("delivery_id") REFERENCES "public"."deliveries"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_transfer_items" ADD CONSTRAINT "stock_transfer_items_transfer_id_stock_transfers_id_fk" FOREIGN KEY ("transfer_id") REFERENCES "public"."stock_transfers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_transfer_items" ADD CONSTRAINT "stock_transfer_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_vehicle_id_vehicles_id_fk" FOREIGN KEY ("vehicle_id") REFERENCES "public"."vehicles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_requested_by_id_users_id_fk" FOREIGN KEY ("requested_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_decided_by_id_users_id_fk" FOREIGN KEY ("decided_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_return_items" ADD CONSTRAINT "vehicle_return_items_return_id_vehicle_returns_id_fk" FOREIGN KEY ("return_id") REFERENCES "public"."vehicle_returns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_return_items" ADD CONSTRAINT "vehicle_return_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_returns" ADD CONSTRAINT "vehicle_returns_vehicle_id_vehicles_id_fk" FOREIGN KEY ("vehicle_id") REFERENCES "public"."vehicles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_returns" ADD CONSTRAINT "vehicle_returns_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_returns" ADD CONSTRAINT "vehicle_returns_declared_by_id_users_id_fk" FOREIGN KEY ("declared_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_returns" ADD CONSTRAINT "vehicle_returns_checked_by_id_users_id_fk" FOREIGN KEY ("checked_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_stock" ADD CONSTRAINT "vehicle_stock_vehicle_id_vehicles_id_fk" FOREIGN KEY ("vehicle_id") REFERENCES "public"."vehicles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_stock" ADD CONSTRAINT "vehicle_stock_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_stock_movements" ADD CONSTRAINT "vehicle_stock_movements_vehicle_id_vehicles_id_fk" FOREIGN KEY ("vehicle_id") REFERENCES "public"."vehicles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_stock_movements" ADD CONSTRAINT "vehicle_stock_movements_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_stock_movements" ADD CONSTRAINT "vehicle_stock_movements_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "stock_discrepancies_number_key" ON "stock_discrepancies" USING btree ("number");--> statement-breakpoint
CREATE INDEX "stock_discrepancies_open_idx" ON "stock_discrepancies" USING btree ("resolved_at","created_at");--> statement-breakpoint
CREATE INDEX "stock_discrepancies_return_idx" ON "stock_discrepancies" USING btree ("return_id");--> statement-breakpoint
CREATE INDEX "stock_transfer_deliveries_delivery_idx" ON "stock_transfer_deliveries" USING btree ("delivery_id");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_transfer_items_product_key" ON "stock_transfer_items" USING btree ("transfer_id","product_id");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_transfers_number_key" ON "stock_transfers" USING btree ("number");--> statement-breakpoint
CREATE INDEX "stock_transfers_status_idx" ON "stock_transfers" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "stock_transfers_vehicle_idx" ON "stock_transfers" USING btree ("vehicle_id","load_date");--> statement-breakpoint
CREATE UNIQUE INDEX "vehicle_return_items_product_key" ON "vehicle_return_items" USING btree ("return_id","product_id");--> statement-breakpoint
CREATE UNIQUE INDEX "vehicle_returns_number_key" ON "vehicle_returns" USING btree ("number");--> statement-breakpoint
CREATE UNIQUE INDEX "vehicle_returns_pending_key" ON "vehicle_returns" USING btree ("vehicle_id") WHERE "vehicle_returns"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "vehicle_returns_status_idx" ON "vehicle_returns" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "vehicle_stock_movements_vehicle_idx" ON "vehicle_stock_movements" USING btree ("vehicle_id","created_at");--> statement-breakpoint
CREATE INDEX "vehicle_stock_movements_product_idx" ON "vehicle_stock_movements" USING btree ("vehicle_id","product_id","created_at");--> statement-breakpoint
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_loading_id_stock_transfers_id_fk" FOREIGN KEY ("loading_id") REFERENCES "public"."stock_transfers"("id") ON DELETE restrict ON UPDATE no action;