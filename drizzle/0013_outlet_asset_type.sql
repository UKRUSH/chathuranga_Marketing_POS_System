ALTER TABLE "outlet_assets" ADD COLUMN "fixed" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
UPDATE "outlet_assets" SET "fixed" = true WHERE lower(trim("name")) = 'thermal printer';
