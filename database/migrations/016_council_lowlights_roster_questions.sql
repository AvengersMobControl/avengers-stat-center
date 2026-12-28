-- Poor-performance posts for the Council, and roster questions sent to the leader by DM.
ALTER TABLE avengers_council_private.outbox DROP CONSTRAINT IF EXISTS outbox_kind_check;
ALTER TABLE avengers_council_private.outbox ADD CONSTRAINT outbox_kind_check CHECK (kind IN ('roster','checkin','result','lowlights'));
ALTER TABLE avengers_council_private.state ADD COLUMN IF NOT EXISTS leader_ids text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS questions_checked text;
GRANT UPDATE (questions_checked) ON avengers_council_private.state TO avengers_dispatch_runtime;
CREATE TABLE IF NOT EXISTS avengers_council_private.questions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('missing','quiet')),
  name text NOT NULL,
  last_seen text NOT NULL,
  about jsonb NOT NULL DEFAULT '{}'::jsonb,
  batch text NOT NULL,
  channel_id text,
  message_id text,
  answer text CHECK (answer ~ '^(noshow|av2|gone|stay|same:.{1,80})$'),
  answered_by text,
  answered_at timestamptz,
  applied_at timestamptz,
  outcome text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (name, last_seen)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON avengers_council_private.questions TO avengers_dispatch_runtime;
-- Names read in AV-2 screenshots, so nobody is asked about who simply raced for AV-2.
GRANT USAGE ON SCHEMA avengers_results_private TO avengers_dispatch_runtime;
GRANT SELECT ON avengers_results_private.source_parses, avengers_results_private.source_attachments,
  avengers_results_private.source_messages TO avengers_dispatch_runtime;
