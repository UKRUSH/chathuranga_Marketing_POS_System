CREATE TABLE sample_rewards (
  order_id uuid PRIMARY KEY REFERENCES orders(id),
  sample_id uuid NOT NULL UNIQUE REFERENCES samples(id),
  released_at timestamptz,
  released_by uuid REFERENCES users(id),
  CONSTRAINT sample_reward_release_pair CHECK ((released_at IS NULL) = (released_by IS NULL))
);
