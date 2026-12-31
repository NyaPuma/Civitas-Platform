-- GTFS static feed: stops, routes, trips and stop times (transit).
CREATE TABLE gtfs_stops (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  stop_id text NOT NULL,
  name text NOT NULL,
  code text,
  lon float8,
  lat float8,
  CONSTRAINT gtfs_stops_unique UNIQUE (tenant_id, stop_id),
  CONSTRAINT gtfs_stops_id_length CHECK (char_length(stop_id) BETWEEN 1 AND 120),
  CONSTRAINT gtfs_stops_name_length CHECK (char_length(name) BETWEEN 1 AND 300),
  CONSTRAINT gtfs_stops_coords_range CHECK (
    (lon IS NULL AND lat IS NULL) OR
    (lon BETWEEN -180 AND 180 AND lat BETWEEN -90 AND 90)
  )
);
CREATE INDEX gtfs_stops_tenant_name_idx ON gtfs_stops (tenant_id, name, stop_id);

ALTER TABLE gtfs_stops ENABLE ROW LEVEL SECURITY;
ALTER TABLE gtfs_stops FORCE ROW LEVEL SECURITY;
CREATE POLICY gtfs_stops_tenant_isolation ON gtfs_stops
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

CREATE TABLE gtfs_routes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  route_id text NOT NULL,
  short_name text,
  long_name text,
  route_type integer,
  CONSTRAINT gtfs_routes_unique UNIQUE (tenant_id, route_id),
  CONSTRAINT gtfs_routes_id_length CHECK (char_length(route_id) BETWEEN 1 AND 120)
);
CREATE INDEX gtfs_routes_tenant_idx ON gtfs_routes (tenant_id, route_id);

ALTER TABLE gtfs_routes ENABLE ROW LEVEL SECURITY;
ALTER TABLE gtfs_routes FORCE ROW LEVEL SECURITY;
CREATE POLICY gtfs_routes_tenant_isolation ON gtfs_routes
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

CREATE TABLE gtfs_trips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  trip_id text NOT NULL,
  route_id text NOT NULL,
  service_id text,
  direction_id integer,
  CONSTRAINT gtfs_trips_unique UNIQUE (tenant_id, trip_id),
  CONSTRAINT gtfs_trips_id_length CHECK (char_length(trip_id) BETWEEN 1 AND 120)
);
CREATE INDEX gtfs_trips_tenant_route_idx ON gtfs_trips (tenant_id, route_id, trip_id);

ALTER TABLE gtfs_trips ENABLE ROW LEVEL SECURITY;
ALTER TABLE gtfs_trips FORCE ROW LEVEL SECURITY;
CREATE POLICY gtfs_trips_tenant_isolation ON gtfs_trips
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

CREATE TABLE gtfs_stop_times (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  trip_id text NOT NULL,
  stop_id text NOT NULL,
  arrival_time text,
  departure_time text NOT NULL,
  stop_sequence integer NOT NULL DEFAULT 0,
  CONSTRAINT gtfs_stop_times_departure_format CHECK (departure_time ~ '^\d{1,3}:[0-5]\d:[0-5]\d$'),
  CONSTRAINT gtfs_stop_times_sequence_nonnegative CHECK (stop_sequence >= 0)
);
CREATE INDEX gtfs_stop_times_stop_departure_idx
  ON gtfs_stop_times (tenant_id, stop_id, departure_time, trip_id);
CREATE INDEX gtfs_stop_times_trip_idx ON gtfs_stop_times (tenant_id, trip_id, stop_sequence);

ALTER TABLE gtfs_stop_times ENABLE ROW LEVEL SECURITY;
ALTER TABLE gtfs_stop_times FORCE ROW LEVEL SECURITY;
CREATE POLICY gtfs_stop_times_tenant_isolation ON gtfs_stop_times
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
