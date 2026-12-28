-- Private state for the Council server updates (api/discord/council-sync.js).
-- Server and channel ids, member names, questions and replies live only here.
CREATE SCHEMA IF NOT EXISTS avengers_council_private;
CREATE TABLE IF NOT EXISTS avengers_council_private.state (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  enabled boolean NOT NULL DEFAULT false,
  guild_id text NOT NULL CHECK (guild_id ~ '^[0-9]{17,22}$'),
  channel_name text NOT NULL DEFAULT 'stat-center',
  channel_id text CHECK (channel_id ~ '^[0-9]{17,22}$'),
  copy_results_from timestamptz NOT NULL DEFAULT now(),
  last_message_id text CHECK (last_message_id ~ '^[0-9]{17,22}$'),
  seen_version text,
  seen_at timestamptz,
  posted_version text,
  people jsonb,
  asked jsonb NOT NULL DEFAULT '{}'::jsonb,
  lease_until timestamptz NOT NULL DEFAULT now(),
  last_run_at timestamptz,
  last_error text
);
CREATE TABLE IF NOT EXISTS avengers_council_private.outbox (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('roster','checkin','result')),
  dedupe_key text NOT NULL UNIQUE,
  body text CHECK (length(body) BETWEEN 1 AND 2000),
  post_key text,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sending','sent','failed','uncertain')),
  message_id text,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  CHECK ((kind='result')=(post_key IS NOT NULL)),
  CHECK (kind='result' OR body IS NOT NULL)
);
CREATE TABLE IF NOT EXISTS avengers_council_private.inbox (
  message_id text PRIMARY KEY,
  author_id text NOT NULL,
  author_name text NOT NULL,
  reply_to text,
  body text NOT NULL,
  sent_at timestamptz NOT NULL,
  handled_at timestamptz,
  outcome text
);
GRANT USAGE ON SCHEMA avengers_council_private TO avengers_dispatch_runtime;
GRANT SELECT ON avengers_council_private.state TO avengers_dispatch_runtime;
GRANT UPDATE (channel_id,last_message_id,seen_version,seen_at,posted_version,people,asked,lease_until,last_run_at,last_error)
  ON avengers_council_private.state TO avengers_dispatch_runtime;
GRANT SELECT, INSERT, UPDATE ON avengers_council_private.outbox TO avengers_dispatch_runtime;
GRANT SELECT, INSERT ON avengers_council_private.inbox TO avengers_dispatch_runtime;
