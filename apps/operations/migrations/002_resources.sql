-- Resources and teams owned by the operations context.
CREATE TABLE resources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  name text NOT NULL,
  kind text NOT NULL,
  category text NOT NULL,
  status text NOT NULL DEFAULT 'available',
  quantity integer NOT NULL DEFAULT 1,
  location text,
  notes text,
  version integer NOT NULL DEFAULT 1,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT resources_name_length CHECK (char_length(name) BETWEEN 2 AND 120),
  CONSTRAINT resources_kind_valid CHECK (kind IN ('vehicle', 'team', 'equipment', 'facility')),
  CONSTRAINT resources_status_valid CHECK (status IN ('available', 'assigned', 'out_of_service')),
  CONSTRAINT resources_quantity_positive CHECK (quantity > 0),
  CONSTRAINT resources_version_positive CHECK (version > 0)
);
CREATE INDEX resources_tenant_created_idx ON resources (tenant_id, created_at DESC, id DESC);
CREATE INDEX resources_tenant_status_idx ON resources (tenant_id, status);

ALTER TABLE resources ENABLE ROW LEVEL SECURITY;
ALTER TABLE resources FORCE ROW LEVEL SECURITY;
CREATE POLICY resources_tenant_isolation ON resources
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
