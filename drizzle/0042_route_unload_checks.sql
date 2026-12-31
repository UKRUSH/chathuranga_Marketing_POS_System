CREATE TABLE IF NOT EXISTS "route_unload_checks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"route_id" uuid NOT NULL REFERENCES "routes"("id") ON DELETE cascade,
	"visit_date" date NOT NULL,
	"kind" text NOT NULL,
	"product_id" uuid REFERENCES "products"("id") ON DELETE restrict,
	"unit" text,
	"sample_id" uuid REFERENCES "samples"("id") ON DELETE cascade,
	"expected" numeric(14, 3) DEFAULT 0 NOT NULL,
	"counted" numeric(14, 3) DEFAULT 0 NOT NULL,
	"sample_result" text,
	"checked_by_id" uuid REFERENCES "users"("id") ON DELETE set null,
	"checked_by_name" text NOT NULL,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "route_unload_kind" CHECK (("kind" = 'product' and "product_id" is not null and "sample_id" is null)
		or ("kind" = 'sample' and "sample_id" is not null and "sample_result" is not null)),
	CONSTRAINT "route_unload_counted_nonneg" CHECK ("counted" >= 0 and "expected" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "route_unload_product_key" ON "route_unload_checks" ("route_id","visit_date","product_id","unit") WHERE "kind" = 'product';
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "route_unload_sample_key" ON "route_unload_checks" ("route_id","visit_date","sample_id") WHERE "kind" = 'sample';
