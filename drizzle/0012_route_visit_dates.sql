CREATE TABLE "route_visits" (
	"route_id" uuid NOT NULL,
	"visit_date" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "route_visits_route_id_visit_date_pk" PRIMARY KEY("route_id","visit_date")
);
--> statement-breakpoint
ALTER TABLE "route_visits" ADD CONSTRAINT "route_visits_route_id_routes_id_fk" FOREIGN KEY ("route_id") REFERENCES "public"."routes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "route_visits_date_idx" ON "route_visits" USING btree ("visit_date");--> statement-breakpoint
-- Hand-written: keep what routes already had — each weekday becomes real dates for the next 8 weeks (Colombo time).
INSERT INTO "route_visits" ("route_id", "visit_date")
SELECT r."id", d::date
FROM "routes" r
CROSS JOIN generate_series((now() AT TIME ZONE 'Asia/Colombo')::date, (now() AT TIME ZONE 'Asia/Colombo')::date + 55, interval '1 day') AS d
WHERE (ARRAY['sun','mon','tue','wed','thu','fri','sat'])[extract(dow FROM d)::int + 1] = ANY(r."visit_days")
ON CONFLICT DO NOTHING;--> statement-breakpoint
ALTER TABLE "routes" DROP COLUMN "visit_days";