-- Incident <-> resource assignments. The incident aggregate owns the link,
-- so changing it bumps the incident version and writes history.
ALTER TABLE resources
  ADD CONSTRAINT resources_tenant_id_unique UNIQUE (tenant_id, id);

ALTER TABLE incident_history
  DROP CONSTRAINT incident_history_action_valid;
ALTER TABLE incident_history
  ADD CONSTRAINT incident_history_action_valid
  CHECK (action IN ('created', 'status_changed', 'resource_assigned', 'resource_removed'));

CREATE TABLE incident_resources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  incident_id uuid NOT NULL,
  resource_id uuid NOT NULL,
  assigned_by uuid NOT NULL,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT incident_resources_tenant_incident_fk FOREIGN KEY (tenant_id, incident_id)
    REFERENCES incidents (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT incident_resources_tenant_resource_fk FOREIGN KEY (tenant_id, resource_id)
    REFERENCES resources (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT incident_resources_unique UNIQUE (tenant_id, incident_id, resource_id)
);
CREATE INDEX incident_resources_tenant_incident_idx
  ON incident_resources (tenant_id, incident_id);
CREATE INDEX incident_resources_tenant_resource_idx
  ON incident_resources (tenant_id, resource_id);

ALTER TABLE incident_resources ENABLE ROW LEVEL SECURITY;
ALTER TABLE incident_resources FORCE ROW LEVEL SECURITY;
CREATE POLICY incident_resources_tenant_isolation ON incident_resources
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
