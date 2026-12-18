-- Risk catalogue: tenant-owned hazards with geometry and a deterministic score.
CREATE TABLE risks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  name text NOT NULL,
  category text NOT NULL,
  description text,
  probability integer NOT NULL,
  severity integer NOT NULL,
  exposure integer NOT NULL,
  mitigation text,
  status text NOT NULL DEFAULT 'draft',
  geometry geometry(Geometry, 4326) NOT NULL,
  version integer NOT NULL DEFAULT 1,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT risks_name_length CHECK (char_length(name) BETWEEN 3 AND 160),
  CONSTRAINT risks_category_valid CHECK (category IN ('flood', 'wildfire', 'earthquake', 'landslide', 'industrial', 'coastal', 'other')),
  CONSTRAINT risks_status_valid CHECK (status IN ('draft', 'published', 'archived')),
  CONSTRAINT risks_probability_range CHECK (probability BETWEEN 1 AND 5),
  CONSTRAINT risks_severity_range CHECK (severity BETWEEN 1 AND 5),
  CONSTRAINT risks_exposure_range CHECK (exposure BETWEEN 1 AND 5),
  CONSTRAINT risks_version_positive CHECK (version > 0),
  CONSTRAINT risks_tenant_id_unique UNIQUE (tenant_id, id),
  CONSTRAINT risks_tenant_name_unique UNIQUE (tenant_id, name)
);
CREATE INDEX risks_geometry_idx ON risks USING GIST (geometry);
CREATE INDEX risks_tenant_status_idx ON risks (tenant_id, status);

ALTER TABLE risks ENABLE ROW LEVEL SECURITY;
ALTER TABLE risks FORCE ROW LEVEL SECURITY;
CREATE POLICY risks_tenant_isolation ON risks
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
