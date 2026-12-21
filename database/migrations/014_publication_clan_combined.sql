-- Allow the COMBINED virtual clan (leader-requested 2026-12-20: one Discord message, one
-- write-up, multiple poster attachments, covering both AVENGERS and AV-2) in the send-once
-- ledger. Widening only: every existing row still satisfies the new check. Without this, a
-- 'COMBINED' reservation fails the CHECK and the publisher can never send it -- same pattern as
-- 008_publication_kinds_weekly_ratings.sql widening the sibling kind check for 'weekly'/'ratings'.
ALTER TABLE avengers_dispatch_private.publication_slots
  DROP CONSTRAINT publication_slots_event_time_clan_check,
  ADD CONSTRAINT publication_slots_event_time_clan_check
    CHECK (event_time_clan = ANY (ARRAY['AVENGERS','AV-2','COMBINED']));
