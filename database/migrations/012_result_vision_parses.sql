-- Machine-read rows for each verified original screenshot (leader 2026-11-30).
-- PRIVATE and advisory only: a parse is NOT an accepted result, never touches the
-- public ledger, and is always re-checked against the original-byte SHA-256.
CREATE TABLE IF NOT EXISTS avengers_results_private.source_parses (
  channel_key   text        NOT NULL,
  attachment_id text        NOT NULL,
  image_sha256  text        NOT NULL CHECK (image_sha256 ~ '^[a-f0-9]{64}$'),
  model         text        NOT NULL,
  status        text        NOT NULL CHECK (status IN ('parsed','failed')),
  parsed        jsonb,
  error_code    text,
  attempts      integer     NOT NULL DEFAULT 1,
  parsed_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (channel_key, attachment_id)
);
CREATE INDEX IF NOT EXISTS source_parses_sha_idx
  ON avengers_results_private.source_parses (image_sha256);
GRANT SELECT, INSERT, UPDATE ON avengers_results_private.source_parses
  TO avengers_results_collector_runtime;
