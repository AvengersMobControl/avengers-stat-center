-- Members-only video clips. Metadata only: video files live in a private Blob store.
-- Provision avengers_clips_runtime as a non-superuser login role first. Additive only.
BEGIN;
CREATE SCHEMA IF NOT EXISTS avengers_clips_private;
REVOKE ALL ON SCHEMA avengers_clips_private FROM PUBLIC;
CREATE TABLE IF NOT EXISTS avengers_clips_private.clips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  status text NOT NULL DEFAULT 'uploading' CHECK (status IN ('uploading','ready','deleted')),
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 100),
  notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 1000),
  category text NOT NULL CHECK (category IN ('run','highlight','heroes','tips')),
  player text CHECK (player IS NULL OR length(player) BETWEEN 1 AND 128),
  -- One exact published result. Its score, rank and Sparks are read from the site, never copied here.
  event_id text CHECK (event_id IS NULL OR length(event_id) <= 80),
  pool_slot smallint CHECK (pool_slot IS NULL OR pool_slot BETWEEN 1 AND 4),
  kind text CHECK (kind IS NULL OR kind IN ('space','piggy','flash','kraken')),
  recorded_on date,
  heroes text[] NOT NULL DEFAULT '{}' CHECK (cardinality(heroes) <= 8),
  tags text[] NOT NULL DEFAULT '{}' CHECK (cardinality(tags) <= 10),
  extension text NOT NULL CHECK (extension IN ('mp4','mov','webm')),
  duration_seconds numeric(6,2) NOT NULL CHECK (duration_seconds > 0 AND duration_seconds <= 121),
  bytes bigint NOT NULL CHECK (bytes > 0 AND bytes <= 209715200),
  has_thumb boolean NOT NULL DEFAULT false,
  uploader_id text NOT NULL CHECK (uploader_id ~ '^[0-9]{17,22}$'),
  uploader_name text NOT NULL CHECK (length(uploader_name) BETWEEN 1 AND 100),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text,
  deleted_at timestamptz,
  deleted_by text,
  files_removed_at timestamptz,
  CHECK (event_id IS NULL OR player IS NOT NULL),
  CHECK (pool_slot IS NULL OR event_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS clips_ready_newest ON avengers_clips_private.clips(created_at DESC) WHERE status = 'ready';
CREATE INDEX IF NOT EXISTS clips_uploader_day ON avengers_clips_private.clips(uploader_id, created_at);
REVOKE ALL ON avengers_clips_private.clips FROM PUBLIC;
GRANT USAGE ON SCHEMA avengers_clips_private TO avengers_clips_runtime;
-- No DELETE: removing a clip erases its files and keeps a tombstone of who removed it.
GRANT SELECT, INSERT, UPDATE ON avengers_clips_private.clips TO avengers_clips_runtime;
COMMIT;
