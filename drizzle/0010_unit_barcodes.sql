CREATE TYPE "public"."unit_barcode_source" AS ENUM('receipt', 'existing_stock');--> statement-breakpoint
CREATE TABLE "unit_barcode_batches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"product_id" uuid NOT NULL,
	"first_serial" bigint NOT NULL,
	"last_serial" bigint NOT NULL,
	"quantity" integer NOT NULL,
	"source" "unit_barcode_source" NOT NULL,
	"receipt_id" uuid,
	"receipt_item_id" uuid,
	"reference_number" text,
	"note" text,
	"created_by_id" uuid,
	"created_by_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "unit_barcode_batches_range" CHECK ("unit_barcode_batches"."first_serial" >= 1 and "unit_barcode_batches"."last_serial" >= "unit_barcode_batches"."first_serial"),
	CONSTRAINT "unit_barcode_batches_quantity" CHECK ("unit_barcode_batches"."quantity" = "unit_barcode_batches"."last_serial" - "unit_barcode_batches"."first_serial" + 1)
);
--> statement-breakpoint
ALTER TABLE "unit_barcode_batches" ADD CONSTRAINT "unit_barcode_batches_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "unit_barcode_batches" ADD CONSTRAINT "unit_barcode_batches_receipt_id_stock_receipts_id_fk" FOREIGN KEY ("receipt_id") REFERENCES "public"."stock_receipts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "unit_barcode_batches" ADD CONSTRAINT "unit_barcode_batches_receipt_item_id_stock_receipt_items_id_fk" FOREIGN KEY ("receipt_item_id") REFERENCES "public"."stock_receipt_items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "unit_barcode_batches" ADD CONSTRAINT "unit_barcode_batches_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "unit_barcode_batches_first_key" ON "unit_barcode_batches" USING btree ("first_serial");--> statement-breakpoint
CREATE UNIQUE INDEX "unit_barcode_batches_receipt_item_key" ON "unit_barcode_batches" USING btree ("receipt_item_id") WHERE "unit_barcode_batches"."receipt_item_id" is not null;--> statement-breakpoint
CREATE INDEX "unit_barcode_batches_product_idx" ON "unit_barcode_batches" USING btree ("product_id","created_at");--> statement-breakpoint
CREATE INDEX "unit_barcode_batches_receipt_idx" ON "unit_barcode_batches" USING btree ("receipt_id");--> statement-breakpoint
-- Hand-written (drizzle-kit has no exclusion constraints): no two blocks of serials may overlap.
ALTER TABLE "unit_barcode_batches" ADD CONSTRAINT "unit_barcode_batches_no_overlap" EXCLUDE USING gist (int8range("first_serial", "last_serial", '[]') WITH &&);
