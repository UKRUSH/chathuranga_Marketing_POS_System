-- Hand-written (27 Dec 2026): vehicle loadings, end-of-day returns and discrepancy checks are no
-- longer used — crews deliver straight from the warehouse. Close what was still open, once.

-- 1. Loading requests still waiting are cancelled (nothing was taken out of the warehouse yet).
UPDATE "stock_transfers"
SET "status" = 'cancelled', "decided_by_name" = 'System', "decided_at" = now(),
    "decision_note" = 'Closed automatically: vehicle loading is no longer used'
WHERE "status" = 'pending';--> statement-breakpoint

-- 2. Stock still on a vehicle goes back to the warehouse (ledger rows on both sides), and any
--    reservation held on the vehicle for an order moves back to the warehouse.
DO $$
DECLARE
  vs record;
  wh_on_hand numeric;
  wh_damaged numeric;
BEGIN
  FOR vs IN
    SELECT s.vehicle_id, s.product_id, s.on_hand, s.reserved, v.registration_no
    FROM vehicle_stock s JOIN vehicles v ON v.id = s.vehicle_id
    WHERE s.on_hand > 0 OR s.reserved > 0
    ORDER BY s.product_id, s.vehicle_id
  LOOP
    INSERT INTO warehouse_stock (product_id) VALUES (vs.product_id) ON CONFLICT DO NOTHING;
    UPDATE warehouse_stock
       SET on_hand = on_hand + vs.on_hand, reserved = reserved + vs.reserved, last_movement_at = now()
     WHERE product_id = vs.product_id
     RETURNING on_hand, damaged INTO wh_on_hand, wh_damaged;
    IF vs.on_hand > 0 THEN
      INSERT INTO stock_movements (product_id, type, quantity, damaged_quantity, balance_after, damaged_after, reference_type, note, created_by_name)
      VALUES (vs.product_id, 'transfer_in', vs.on_hand, 0, wh_on_hand, wh_damaged, 'vehicle_retire', 'Returned from ' || vs.registration_no || ' — vehicle stock closed', 'System');
      INSERT INTO vehicle_stock_movements (vehicle_id, product_id, type, quantity, balance_after, reference_type, note, created_by_name)
      VALUES (vs.vehicle_id, vs.product_id, 'return', -vs.on_hand, 0, 'vehicle_retire', 'Back to the warehouse — vehicle stock closed', 'System');
    END IF;
    UPDATE vehicle_stock SET on_hand = 0, reserved = 0 WHERE vehicle_id = vs.vehicle_id AND product_id = vs.product_id;
  END LOOP;
END $$;--> statement-breakpoint
UPDATE "deliveries" SET "on_vehicle" = false WHERE "on_vehicle";--> statement-breakpoint

-- 3. Returns still waiting to be checked are cancelled (their stock was handled above).
UPDATE "vehicle_returns" SET "status" = 'cancelled', "checked_by_name" = 'System', "checked_at" = now()
WHERE "status" = 'pending';--> statement-breakpoint

-- 4. Open discrepancies are closed as written off.
UPDATE "stock_discrepancies"
SET "resolution" = 'write_off', "resolution_note" = 'Closed automatically: vehicle stock checks are no longer used',
    "resolved_by_name" = 'System', "resolved_at" = now()
WHERE "resolved_at" IS NULL;--> statement-breakpoint

INSERT INTO "audit_logs" ("action", "entity_type", "summary", "actor_name")
VALUES ('system.retire_vehicle_stock', 'system', 'Vehicle loadings, returns and discrepancy checks retired: open loadings and returns cancelled, vehicle stock returned to the warehouse, open discrepancies written off', 'System');
