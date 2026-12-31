-- Urban accessibility barriers: ramps, crossings, obstacles and planned
-- removals, published on the public accessible-routes map.
CREATE TABLE accessibility_barriers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  kind text NOT NULL DEFAULT 'obstacle',
  label text NOT NULL,
  parish text,
  geometry geometry(Point, 4326) NOT NULL,
  status text NOT NULL DEFAULT 'reported',
  notes text,
  version integer NOT NULL DEFAULT 1,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT barriers_kind_valid CHECK (kind IN ('missing_ramp', 'crossing', 'obstacle', 'narrow_path', 'broken_lift', 'other')),
  CONSTRAINT barriers_label_length CHECK (char_length(label) BETWEEN 2 AND 300),
  CONSTRAINT barriers_parish_length CHECK (parish IS NULL OR char_length(parish) BETWEEN 1 AND 120),
  CONSTRAINT barriers_status_valid CHECK (status IN ('reported', 'planned', 'in_progress', 'removed')),
  CONSTRAINT barriers_notes_length CHECK (notes IS NULL OR char_length(notes) BETWEEN 1 AND 2000),
  CONSTRAINT barriers_version_positive CHECK (version > 0)
);
CREATE INDEX barriers_tenant_status_idx ON accessibility_barriers (tenant_id, status, label);
CREATE INDEX barriers_geometry_idx ON accessibility_barriers USING GIST (geometry);

ALTER TABLE accessibility_barriers ENABLE ROW LEVEL SECURITY;
ALTER TABLE accessibility_barriers FORCE ROW LEVEL SECURITY;
CREATE POLICY accessibility_barriers_tenant_isolation ON accessibility_barriers
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
