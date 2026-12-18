-- Tenant-fair scheduling state for territorial analysis. The queue is the
-- authoritative scheduler; JetStream messages are durable wake-ups. A
-- dedicated role coordinates claims across replicas with column-limited
-- access to scheduling metadata only (never assessment content).
ALTER TABLE territorial_assessments
  ADD COLUMN analysis_lease_token uuid,
  ADD COLUMN analysis_lease_owner text;

CREATE TABLE territorial_analysis_queue (
  assessment_id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  generation integer NOT NULL,
  correlation_id uuid NOT NULL,
  enqueued_at timestamptz NOT NULL DEFAULT now(),
  lease_token uuid,
  lease_owner text,
  lease_until timestamptz,
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT territorial_analysis_queue_generation_positive CHECK (generation > 0),
  CONSTRAINT territorial_analysis_queue_attempts_nonnegative CHECK (attempts >= 0),
  CONSTRAINT territorial_analysis_queue_tenant_assessment_fk
    FOREIGN KEY (tenant_id, assessment_id)
    REFERENCES territorial_assessments (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX territorial_analysis_queue_ready_idx
  ON territorial_analysis_queue (enqueued_at)
  WHERE lease_until IS NULL;
CREATE INDEX territorial_analysis_queue_tenant_active_idx
  ON territorial_analysis_queue (tenant_id)
  WHERE lease_until IS NOT NULL;

ALTER TABLE territorial_analysis_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE territorial_analysis_queue FORCE ROW LEVEL SECURITY;
CREATE POLICY territorial_analysis_queue_tenant_isolation
  ON territorial_analysis_queue
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
-- The scheduler may only see and lease scheduling metadata. Column grants
-- below exclude assessment content, and policies never expose other tables.
CREATE POLICY territorial_analysis_queue_scheduler_select
  ON territorial_analysis_queue FOR SELECT TO civitas_scheduler
  USING (true);
CREATE POLICY territorial_analysis_queue_scheduler_update
  ON territorial_analysis_queue FOR UPDATE TO civitas_scheduler
  USING (true) WITH CHECK (true);
GRANT SELECT ON territorial_analysis_queue TO civitas_scheduler;
GRANT UPDATE (lease_token, lease_owner, lease_until, attempts,
  next_attempt_at, last_error, updated_at)
  ON territorial_analysis_queue TO civitas_scheduler;
