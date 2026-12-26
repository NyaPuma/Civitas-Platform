-- Open311 formalization: per-report tracking code, also-reported count and
-- response SLA deadline. Forward-only: pre-existing incidents keep null
-- code/SLA (no backfill) and stay untrackable.

ALTER TABLE incidents
  ADD COLUMN tracking_code text,
  ADD COLUMN also_seen_count integer NOT NULL DEFAULT 0,
  ADD COLUMN sla_due_at timestamptz,
  ADD CONSTRAINT incidents_also_seen_count_nonnegative
    CHECK (also_seen_count >= 0);

CREATE UNIQUE INDEX incidents_tenant_tracking_code_idx
  ON incidents (tenant_id, tracking_code)
  WHERE tracking_code IS NOT NULL;
