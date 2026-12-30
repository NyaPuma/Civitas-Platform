-- Optional GPS telemetry for resources/teams: last reported point and time.
-- Staff-only reads; visibility is bounded per reporting shift by process.
ALTER TABLE resources ADD COLUMN geometry geometry(Point, 4326);
ALTER TABLE resources ADD COLUMN location_updated_at timestamptz;
CREATE INDEX resources_geometry_idx ON resources USING GIST (geometry);
