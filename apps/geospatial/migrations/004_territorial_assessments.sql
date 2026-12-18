-- Territorial assessments: tenant-owned site analyses computed in PostGIS
-- (EPSG:3763) and snapshotted so decisions survive later layer/risk edits.
CREATE TABLE territorial_assessments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  reference text NOT NULL,
  title text NOT NULL,
  notes text,
  status text NOT NULL DEFAULT 'completed',
  area_m2 double precision NOT NULL,
  centroid_easting double precision NOT NULL,
  centroid_northing double precision NOT NULL,
  centroid_lon double precision NOT NULL,
  centroid_lat double precision NOT NULL,
  geometry geometry(Geometry, 4326) NOT NULL,
  analysis jsonb NOT NULL,
  version integer NOT NULL DEFAULT 1,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT territorial_assessments_title_length CHECK (char_length(title) BETWEEN 3 AND 160),
  CONSTRAINT territorial_assessments_status_valid CHECK (status IN ('completed', 'reviewed', 'archived')),
  CONSTRAINT territorial_assessments_area_positive CHECK (area_m2 > 0),
  CONSTRAINT territorial_assessments_geometry_areal CHECK (GeometryType(geometry) IN ('POLYGON', 'MULTIPOLYGON')),
  CONSTRAINT territorial_assessments_version_positive CHECK (version > 0),
  CONSTRAINT territorial_assessments_tenant_reference_unique UNIQUE (tenant_id, reference),
  CONSTRAINT territorial_assessments_tenant_id_unique UNIQUE (tenant_id, id)
);
CREATE INDEX territorial_assessments_tenant_created_idx
  ON territorial_assessments (tenant_id, created_at DESC, id DESC);
CREATE INDEX territorial_assessments_geometry_idx
  ON territorial_assessments USING GIST (geometry);

ALTER TABLE territorial_assessments ENABLE ROW LEVEL SECURITY;
ALTER TABLE territorial_assessments FORCE ROW LEVEL SECURITY;
CREATE POLICY territorial_assessments_tenant_isolation ON territorial_assessments
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
