-- Additive private redemption audit. Never stores invite tokens or raw client IPs.
CREATE TABLE IF NOT EXISTS avengers_guest_private.redemptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pass_hash char(64) NOT NULL,
  creator_id text NOT NULL,
  pass_label text NOT NULL DEFAULT '',
  permanent boolean NOT NULL,
  use_number smallint,
  redeemed_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((permanent AND use_number IS NULL) OR
         (NOT permanent AND use_number BETWEEN 1 AND 10 AND use_number IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS guest_redemptions_pass_time ON avengers_guest_private.redemptions(pass_hash, redeemed_at);
GRANT INSERT ON avengers_guest_private.redemptions TO avengers_guest_runtime;
GRANT SELECT (use_number) ON avengers_guest_private.redemptions TO avengers_guest_runtime;
