CREATE TABLE monthly_orders (
  parent_id uuid NOT NULL REFERENCES orders(id),
  month date NOT NULL,
  child_id uuid UNIQUE REFERENCES orders(id),
  called_by text NOT NULL,
  called_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (parent_id, month),
  CONSTRAINT monthly_order_month CHECK (extract(day from month) = 1),
  CONSTRAINT monthly_order_distinct CHECK (child_id <> parent_id)
);
