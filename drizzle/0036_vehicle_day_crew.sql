CREATE TABLE IF NOT EXISTS vehicle_day_crew (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_id uuid NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  work_date date NOT NULL,
  employee_id uuid NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
  role team_member_role NOT NULL,
  added_by_name text,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS vehicle_day_crew_person ON vehicle_day_crew (work_date, employee_id);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS vehicle_day_crew_leader ON vehicle_day_crew (vehicle_id, work_date) WHERE role = 'leader';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS vehicle_day_crew_vehicle ON vehicle_day_crew (vehicle_id, work_date);
