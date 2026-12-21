-- Located incidents: PostGIS point, origin, citizen-report category.
-- Requires the postgis extension to already exist in this database
-- (provisioned by infra/postgres/init on new volumes; one-time CREATE
-- EXTENSION on existing volumes - the migrator role cannot install it).

ALTER TABLE incidents DROP CONSTRAINT incidents_type_valid;
ALTER TABLE incidents ADD CONSTRAINT incidents_type_valid
  CHECK (type IN ('fire', 'flood', 'road_accident', 'road_closure', 'medical', 'hazmat', 'other'));

ALTER TABLE incidents
  ADD COLUMN geometry geometry(Point, 4326),
  ADD COLUMN source text NOT NULL DEFAULT 'staff'
    CHECK (source IN ('staff', 'public_report')),
  ADD COLUMN report_category text;

CREATE INDEX incidents_geometry_gist_idx ON incidents USING gist (geometry);
