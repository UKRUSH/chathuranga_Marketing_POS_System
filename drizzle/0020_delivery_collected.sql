ALTER TABLE "deliveries" ADD COLUMN IF NOT EXISTS "collected_amount" numeric(14, 2) DEFAULT 0 NOT NULL;--> statement-breakpoint
-- Hand-written: deliveries already done get what was collected on them (that payment's notes name the delivery).
UPDATE "deliveries" d SET "collected_amount" = p.total
FROM (
  SELECT substring(notes from 'Collected on delivery ([A-Z]+-[0-9]+)') AS number, sum(amount) AS total
  FROM "payments"
  WHERE source = 'delivery' AND status NOT IN ('rejected', 'voided') AND notes LIKE 'Collected on delivery %'
  GROUP BY 1
) p
WHERE p.number = d."number";
