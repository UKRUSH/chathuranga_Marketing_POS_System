CREATE TABLE "customer_inquiries" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "customer_id" uuid NOT NULL REFERENCES "customers"("id"),
  "subject" text NOT NULL,
  "details" text NOT NULL,
  "created_by" uuid NOT NULL REFERENCES "users"("id"),
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "resolved_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX "inquiries_customer" ON "customer_inquiries" ("customer_id");
--> statement-breakpoint
CREATE INDEX "inquiries_created" ON "customer_inquiries" ("created_at");
