ALTER TABLE orders ADD COLUMN plan_route_id uuid REFERENCES routes(id) ON DELETE RESTRICT,
  ADD COLUMN shipment_package text;
--> statement-breakpoint
UPDATE orders o SET plan_route_id = (
 SELECT rv.route_id FROM deliveries d JOIN route_visits rv
 ON d.vehicle_id = rv.vehicle_id AND d.delivery_date = rv.visit_date
 WHERE d.order_id = o.id AND d.status <> 'cancelled'
 ORDER BY d.assigned_at LIMIT 1
) WHERE o.people_count > 1;
--> statement-breakpoint
UPDATE orders child SET plan_route_id = parent.plan_route_id
FROM monthly_orders m JOIN orders parent ON parent.id = m.parent_id
WHERE child.id = m.child_id AND parent.plan_route_id IS NOT NULL;
