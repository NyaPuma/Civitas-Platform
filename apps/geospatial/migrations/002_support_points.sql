-- Support points: shelters, meeting points, health facilities and other
-- public-safety locations. Tenant-owned with the same RLS model as layers.
CREATE TABLE support_points (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  name text NOT NULL,
  kind text NOT NULL,
  address text,
  contact text,
  capacity integer,
  active boolean NOT NULL DEFAULT true,
  geometry geometry(Point, 4326) NOT NULL,
  version integer NOT NULL DEFAULT 1,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT support_points_name_length CHECK (char_length(name) BETWEEN 2 AND 160),
  CONSTRAINT support_points_kind_valid CHECK (kind IN ('shelter', 'meeting_point', 'health_facility', 'fire_station', 'police_station', 'other')),
  CONSTRAINT support_points_capacity_nonnegative CHECK (capacity IS NULL OR capacity >= 0),
  CONSTRAINT support_points_version_positive CHECK (version > 0)
);
CREATE INDEX support_points_geometry_idx ON support_points USING GIST (geometry);
CREATE INDEX support_points_tenant_active_idx ON support_points (tenant_id, active);

ALTER TABLE support_points ENABLE ROW LEVEL SECURITY;
ALTER TABLE support_points FORCE ROW LEVEL SECURITY;
CREATE POLICY support_points_tenant_isolation ON support_points
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
