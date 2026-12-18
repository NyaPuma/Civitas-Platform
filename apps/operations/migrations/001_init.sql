-- Operational domain data. Every tenant-owned table is RLS-protected and
-- only reachable through the restricted runtime role.

CREATE TABLE incidents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  title text NOT NULL,
  description text,
  type text NOT NULL,
  severity text NOT NULL,
  status text NOT NULL DEFAULT 'reported',
  location text,
  version integer NOT NULL DEFAULT 1,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT incidents_title_length CHECK (char_length(title) BETWEEN 3 AND 200),
  CONSTRAINT incidents_type_valid CHECK (type IN ('fire', 'flood', 'road_accident', 'medical', 'hazmat', 'other')),
  CONSTRAINT incidents_severity_valid CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  CONSTRAINT incidents_status_valid CHECK (status IN ('reported', 'active', 'resolved')),
  CONSTRAINT incidents_version_positive CHECK (version > 0)
);
CREATE INDEX incidents_tenant_created_idx ON incidents (tenant_id, created_at DESC, id DESC);
CREATE INDEX incidents_tenant_updated_idx ON incidents (tenant_id, updated_at, id);

ALTER TABLE incidents ENABLE ROW LEVEL SECURITY;
ALTER TABLE incidents FORCE ROW LEVEL SECURITY;
CREATE POLICY incidents_tenant_isolation ON incidents
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

CREATE TABLE outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  event_type text NOT NULL,
  payload jsonb NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  attempts integer NOT NULL DEFAULT 0,
  last_error text
);
CREATE INDEX outbox_unpublished_idx ON outbox (occurred_at) WHERE published_at IS NULL;

ALTER TABLE outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE outbox FORCE ROW LEVEL SECURITY;
CREATE POLICY outbox_tenant_isolation ON outbox
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

-- The relay is the service-internal publisher. It may read and mark rows for
-- all tenants; it has no access to any other table.
CREATE POLICY outbox_relay_select ON outbox FOR SELECT TO civitas_relay USING (true);
CREATE POLICY outbox_relay_update ON outbox FOR UPDATE TO civitas_relay USING (true) WITH CHECK (true);
GRANT SELECT, UPDATE ON outbox TO civitas_relay;
