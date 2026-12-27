CREATE TABLE route_schedules (
  route_id uuid NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
  month date NOT NULL,
  permanent boolean NOT NULL,
  original_day integer,
  day integer NOT NULL CONSTRAINT route_schedule_day CHECK (day BETWEEN 1 AND 31),
  generated_through date,
  PRIMARY KEY (route_id, month, permanent)
);
