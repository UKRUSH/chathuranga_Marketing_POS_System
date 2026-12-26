-- Hand-written: teams are now each vehicle's crew. Every vehicle gets a team (named after its
-- number plate) if it has none, so crews can be set on the vehicle page.
INSERT INTO "teams" ("name", "vehicle_id", "is_active")
SELECT v."registration_no", v."id", v."is_active"
FROM "vehicles" v
WHERE NOT EXISTS (SELECT 1 FROM "teams" t WHERE t."vehicle_id" = v."id")
  AND NOT EXISTS (SELECT 1 FROM "teams" t WHERE lower(t."name") = lower(v."registration_no"));
