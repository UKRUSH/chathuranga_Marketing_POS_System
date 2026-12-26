-- Hand-edited: existing routes get numbers RT-001, RT-002 … (oldest first) before the column becomes required.
ALTER TABLE "routes" ADD COLUMN "code" text;--> statement-breakpoint
UPDATE "routes" r SET "code" = 'RT-' || lpad(n.rn::text, 3, '0')
FROM (SELECT "id", row_number() OVER (ORDER BY "created_at", "id") AS rn FROM "routes") n
WHERE r."id" = n."id";--> statement-breakpoint
ALTER TABLE "routes" ALTER COLUMN "code" SET NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "routes_code_key" ON "routes" USING btree (lower("code"));
