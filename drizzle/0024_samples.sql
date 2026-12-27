CREATE TABLE samples (
  id uuid PRIMARY KEY,
  number bigserial NOT NULL UNIQUE,
  customer_id uuid NOT NULL REFERENCES customers(id),
  customer jsonb NOT NULL,
  package_id uuid REFERENCES inventory_packages(id) ON DELETE SET NULL,
  package_name text NOT NULL,
  lines jsonb NOT NULL,
  plan_id uuid REFERENCES installment_plans(id),
  sale_id uuid REFERENCES sales(id),
  order_id uuid REFERENCES orders(id),
  status text NOT NULL DEFAULT 'issued',
  issued_at timestamptz NOT NULL DEFAULT now(),
  issued_by uuid NOT NULL REFERENCES users(id),
  issuer text NOT NULL,
  completed_at timestamptz,
  completed_by uuid REFERENCES users(id),
  handler text,
  CONSTRAINT sample_status CHECK (status IN ('issued','returned','first','free') AND (status <> 'free' OR plan_id IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX samples_customer ON samples(customer_id);
--> statement-breakpoint
CREATE INDEX samples_issued ON samples(issued_at);
