-- Append-only domain history for incidents (who changed what, when).
ALTER TABLE incidents
  ADD CONSTRAINT incidents_tenant_id_unique UNIQUE (tenant_id, id);

CREATE TABLE incident_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  incident_id uuid NOT NULL,
  action text NOT NULL,
  from_status text,
  to_status text,
  actor_user_id uuid NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT incident_history_action_valid CHECK (action IN ('created', 'status_changed')),
  CONSTRAINT incident_history_tenant_incident_fk FOREIGN KEY (tenant_id, incident_id)
    REFERENCES incidents (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX incident_history_tenant_incident_idx
  ON incident_history (tenant_id, incident_id, occurred_at, id);

ALTER TABLE incident_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE incident_history FORCE ROW LEVEL SECURITY;
CREATE POLICY incident_history_tenant_isolation ON incident_history
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
