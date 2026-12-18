-- Queue waiting time must be measured from the last enqueue, not from
-- creation: retries and released attempts re-enter the queue later.
-- A defaulted NOT NULL column backfills existing rows without an UPDATE,
-- which forced RLS would hide from the migration role.
ALTER TABLE territorial_assessments
  ADD COLUMN analysis_queued_at timestamptz NOT NULL DEFAULT now();
