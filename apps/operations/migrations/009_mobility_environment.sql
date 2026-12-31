-- Mobility & environment registers: parking permits, school transport,
-- public-works coordination, space-occupancy licences, lighting inventory,
-- waste calendar + bulky pickups, water quality, CRO animals, energy
-- readings, environmental sensors and burning requests.

CREATE TABLE parking_permits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  holder_name text NOT NULL,
  plate text NOT NULL,
  zone_label text NOT NULL,
  valid_from date NOT NULL,
  valid_to date NOT NULL,
  status text NOT NULL DEFAULT 'active',
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT parking_permits_holder_length CHECK (char_length(holder_name) BETWEEN 2 AND 160),
  CONSTRAINT parking_permits_plate_length CHECK (char_length(plate) BETWEEN 4 AND 12),
  CONSTRAINT parking_permits_zone_length CHECK (char_length(zone_label) BETWEEN 1 AND 120),
  CONSTRAINT parking_permits_window_valid CHECK (valid_to >= valid_from),
  CONSTRAINT parking_permits_status_valid CHECK (status IN ('active', 'expired', 'revoked'))
);
CREATE INDEX parking_permits_tenant_zone_idx ON parking_permits (tenant_id, zone_label, valid_to);

ALTER TABLE parking_permits ENABLE ROW LEVEL SECURITY;
ALTER TABLE parking_permits FORCE ROW LEVEL SECURITY;
CREATE POLICY parking_permits_tenant_isolation ON parking_permits
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

CREATE TABLE school_routes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  label text NOT NULL,
  stops_note text NOT NULL DEFAULT '',
  accessible boolean NOT NULL DEFAULT false,
  operator_label text,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT school_routes_label_length CHECK (char_length(label) BETWEEN 2 AND 200),
  CONSTRAINT school_routes_stops_length CHECK (char_length(stops_note) <= 3000),
  CONSTRAINT school_routes_operator_length CHECK (operator_label IS NULL OR char_length(operator_label) BETWEEN 1 AND 200)
);
CREATE INDEX school_routes_tenant_label_idx ON school_routes (tenant_id, label);

ALTER TABLE school_routes ENABLE ROW LEVEL SECURITY;
ALTER TABLE school_routes FORCE ROW LEVEL SECURITY;
CREATE POLICY school_routes_tenant_isolation ON school_routes
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

CREATE TABLE public_works (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  title text NOT NULL,
  street_label text NOT NULL,
  utility text NOT NULL DEFAULT 'municipal',
  promoter text,
  starts_on date NOT NULL,
  ends_on date NOT NULL,
  status text NOT NULL DEFAULT 'planned',
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT public_works_title_length CHECK (char_length(title) BETWEEN 3 AND 200),
  CONSTRAINT public_works_street_length CHECK (char_length(street_label) BETWEEN 2 AND 300),
  CONSTRAINT public_works_utility_valid CHECK (utility IN ('municipal', 'water', 'gas', 'telecom', 'electricity', 'other')),
  CONSTRAINT public_works_promoter_length CHECK (promoter IS NULL OR char_length(promoter) BETWEEN 1 AND 200),
  CONSTRAINT public_works_window_valid CHECK (ends_on >= starts_on),
  CONSTRAINT public_works_status_valid CHECK (status IN ('planned', 'active', 'completed', 'cancelled'))
);
CREATE INDEX public_works_tenant_street_idx ON public_works (tenant_id, lower(street_label), starts_on);

ALTER TABLE public_works ENABLE ROW LEVEL SECURITY;
ALTER TABLE public_works FORCE ROW LEVEL SECURITY;
CREATE POLICY public_works_tenant_isolation ON public_works
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

CREATE TABLE space_licences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  code text NOT NULL,
  holder_name text NOT NULL,
  kind text NOT NULL DEFAULT 'terrace',
  location_label text NOT NULL,
  valid_from date NOT NULL,
  valid_to date NOT NULL,
  status text NOT NULL DEFAULT 'active',
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT space_licences_code_length CHECK (char_length(code) BETWEEN 4 AND 40),
  CONSTRAINT space_licences_holder_length CHECK (char_length(holder_name) BETWEEN 2 AND 200),
  CONSTRAINT space_licences_kind_valid CHECK (kind IN ('terrace', 'stall', 'scaffold', 'fair', 'other')),
  CONSTRAINT space_licences_location_length CHECK (char_length(location_label) BETWEEN 2 AND 300),
  CONSTRAINT space_licences_window_valid CHECK (valid_to >= valid_from),
  CONSTRAINT space_licences_status_valid CHECK (status IN ('active', 'expired', 'revoked')),
  CONSTRAINT space_licences_tenant_code_unique UNIQUE (tenant_id, code)
);
CREATE INDEX space_licences_tenant_status_idx ON space_licences (tenant_id, status, valid_to);

ALTER TABLE space_licences ENABLE ROW LEVEL SECURITY;
ALTER TABLE space_licences FORCE ROW LEVEL SECURITY;
CREATE POLICY space_licences_tenant_isolation ON space_licences
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

CREATE TABLE lighting_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  kind text NOT NULL DEFAULT 'luminaire',
  label text NOT NULL,
  parish text,
  geometry geometry(Point, 4326),
  status text NOT NULL DEFAULT 'working',
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT lighting_assets_kind_valid CHECK (kind IN ('luminaire', 'signal', 'bollard')),
  CONSTRAINT lighting_assets_label_length CHECK (char_length(label) BETWEEN 2 AND 200),
  CONSTRAINT lighting_assets_parish_length CHECK (parish IS NULL OR char_length(parish) BETWEEN 1 AND 120),
  CONSTRAINT lighting_assets_status_valid CHECK (status IN ('working', 'faulty', 'out', 'maintenance'))
);
CREATE INDEX lighting_assets_tenant_status_idx ON lighting_assets (tenant_id, status, label);
CREATE INDEX lighting_assets_geometry_idx ON lighting_assets USING GIST (geometry);

ALTER TABLE lighting_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE lighting_assets FORCE ROW LEVEL SECURITY;
CREATE POLICY lighting_assets_tenant_isolation ON lighting_assets
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

CREATE TABLE waste_schedules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  zone_label text NOT NULL,
  waste_type text NOT NULL,
  weekdays integer[] NOT NULL DEFAULT '{}',
  notes text,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT waste_schedules_zone_length CHECK (char_length(zone_label) BETWEEN 1 AND 200),
  CONSTRAINT waste_schedules_type_valid CHECK (waste_type IN ('residual', 'recycling', 'organic', 'bulky', 'green')),
  CONSTRAINT waste_schedules_weekdays_range CHECK (
    weekdays <@ ARRAY[0,1,2,3,4,5,6]::integer[]
  ),
  CONSTRAINT waste_schedules_notes_length CHECK (notes IS NULL OR char_length(notes) BETWEEN 1 AND 1000)
);
CREATE INDEX waste_schedules_tenant_zone_idx ON waste_schedules (tenant_id, zone_label, waste_type);

ALTER TABLE waste_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE waste_schedules FORCE ROW LEVEL SECURITY;
CREATE POLICY waste_schedules_tenant_isolation ON waste_schedules
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

CREATE TABLE bulky_pickups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  tracking_code text NOT NULL,
  contact_name text NOT NULL,
  contact text NOT NULL,
  address_label text NOT NULL,
  items_note text NOT NULL,
  preferred_window text,
  scheduled_on date,
  status text NOT NULL DEFAULT 'requested',
  created_by uuid NOT NULL DEFAULT '00000000-0000-4000-8000-000000000000',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bulky_pickups_code_unique UNIQUE (tenant_id, tracking_code),
  CONSTRAINT bulky_pickups_name_length CHECK (char_length(contact_name) BETWEEN 2 AND 160),
  CONSTRAINT bulky_pickups_contact_length CHECK (char_length(contact) BETWEEN 3 AND 250),
  CONSTRAINT bulky_pickups_address_length CHECK (char_length(address_label) BETWEEN 3 AND 300),
  CONSTRAINT bulky_pickups_items_length CHECK (char_length(items_note) BETWEEN 3 AND 2000),
  CONSTRAINT bulky_pickups_window_length CHECK (preferred_window IS NULL OR char_length(preferred_window) BETWEEN 1 AND 200),
  CONSTRAINT bulky_pickups_status_valid CHECK (status IN ('requested', 'scheduled', 'collected', 'cancelled'))
);
CREATE INDEX bulky_pickups_tenant_status_idx ON bulky_pickups (tenant_id, status, created_at DESC);

ALTER TABLE bulky_pickups ENABLE ROW LEVEL SECURITY;
ALTER TABLE bulky_pickups FORCE ROW LEVEL SECURITY;
CREATE POLICY bulky_pickups_tenant_isolation ON bulky_pickups
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

CREATE TABLE water_quality_readings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  parameter text NOT NULL,
  value numeric NOT NULL,
  unit text NOT NULL,
  location_label text,
  measured_at timestamptz NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT water_readings_parameter_length CHECK (char_length(parameter) BETWEEN 1 AND 120),
  CONSTRAINT water_readings_unit_length CHECK (char_length(unit) BETWEEN 1 AND 40),
  CONSTRAINT water_readings_location_length CHECK (location_label IS NULL OR char_length(location_label) BETWEEN 1 AND 200)
);
CREATE INDEX water_readings_tenant_measured_idx ON water_quality_readings (tenant_id, measured_at DESC, id DESC);

ALTER TABLE water_quality_readings ENABLE ROW LEVEL SECURITY;
ALTER TABLE water_quality_readings FORCE ROW LEVEL SECURITY;
CREATE POLICY water_readings_tenant_isolation ON water_quality_readings
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

CREATE TABLE animals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  species text NOT NULL,
  name text,
  status text NOT NULL DEFAULT 'available',
  sex text,
  sterilized boolean NOT NULL DEFAULT false,
  description text NOT NULL DEFAULT '',
  found_location text,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT animals_species_valid CHECK (species IN ('dog', 'cat', 'other')),
  CONSTRAINT animals_name_length CHECK (name IS NULL OR char_length(name) BETWEEN 1 AND 120),
  CONSTRAINT animals_status_valid CHECK (status IN ('available', 'adopted', 'lost', 'found', 'in_care')),
  CONSTRAINT animals_sex_valid CHECK (sex IS NULL OR sex IN ('male', 'female', 'unknown')),
  CONSTRAINT animals_description_length CHECK (char_length(description) <= 3000),
  CONSTRAINT animals_found_length CHECK (found_location IS NULL OR char_length(found_location) BETWEEN 1 AND 300)
);
CREATE INDEX animals_tenant_status_idx ON animals (tenant_id, status, species);

ALTER TABLE animals ENABLE ROW LEVEL SECURITY;
ALTER TABLE animals FORCE ROW LEVEL SECURITY;
CREATE POLICY animals_tenant_isolation ON animals
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

CREATE TABLE energy_readings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  building_label text NOT NULL,
  period_month date NOT NULL,
  consumption_kwh numeric NOT NULL DEFAULT 0,
  solar_kwh numeric NOT NULL DEFAULT 0,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT energy_building_length CHECK (char_length(building_label) BETWEEN 2 AND 200),
  CONSTRAINT energy_consumption_nonnegative CHECK (consumption_kwh >= 0),
  CONSTRAINT energy_solar_nonnegative CHECK (solar_kwh >= 0),
  CONSTRAINT energy_tenant_building_period_unique UNIQUE (tenant_id, building_label, period_month)
);
CREATE INDEX energy_tenant_period_idx ON energy_readings (tenant_id, period_month DESC);

ALTER TABLE energy_readings ENABLE ROW LEVEL SECURITY;
ALTER TABLE energy_readings FORCE ROW LEVEL SECURITY;
CREATE POLICY energy_readings_tenant_isolation ON energy_readings
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

CREATE TABLE environmental_sensors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  code text NOT NULL,
  kind text NOT NULL DEFAULT 'air_quality',
  label text NOT NULL,
  access_token_hash text NOT NULL,
  threshold_value numeric,
  threshold_unit text,
  active boolean NOT NULL DEFAULT true,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sensors_code_unique UNIQUE (tenant_id, code),
  CONSTRAINT sensors_code_length CHECK (char_length(code) BETWEEN 2 AND 60),
  CONSTRAINT sensors_kind_valid CHECK (kind IN ('air_quality', 'noise', 'temperature', 'humidity')),
  CONSTRAINT sensors_label_length CHECK (char_length(label) BETWEEN 2 AND 200),
  CONSTRAINT sensors_threshold_unit_length CHECK (threshold_unit IS NULL OR char_length(threshold_unit) BETWEEN 1 AND 40)
);
CREATE INDEX sensors_tenant_kind_idx ON environmental_sensors (tenant_id, kind, code);

ALTER TABLE environmental_sensors ENABLE ROW LEVEL SECURITY;
ALTER TABLE environmental_sensors FORCE ROW LEVEL SECURITY;
CREATE POLICY environmental_sensors_tenant_isolation ON environmental_sensors
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

CREATE TABLE sensor_readings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  sensor_id uuid NOT NULL REFERENCES environmental_sensors (id) ON DELETE CASCADE,
  value numeric NOT NULL,
  measured_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sensor_readings_sensor_measured_idx ON sensor_readings (tenant_id, sensor_id, measured_at DESC, id DESC);

ALTER TABLE sensor_readings ENABLE ROW LEVEL SECURITY;
ALTER TABLE sensor_readings FORCE ROW LEVEL SECURITY;
CREATE POLICY sensor_readings_tenant_isolation ON sensor_readings
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

CREATE TABLE burning_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  tracking_code text NOT NULL,
  requester_name text NOT NULL,
  contact text NOT NULL,
  location_label text NOT NULL,
  kind text NOT NULL DEFAULT 'burning',
  requested_on date NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  created_by uuid NOT NULL DEFAULT '00000000-0000-4000-8000-000000000000',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT burning_code_unique UNIQUE (tenant_id, tracking_code),
  CONSTRAINT burning_name_length CHECK (char_length(requester_name) BETWEEN 2 AND 160),
  CONSTRAINT burning_contact_length CHECK (char_length(contact) BETWEEN 3 AND 250),
  CONSTRAINT burning_location_length CHECK (char_length(location_label) BETWEEN 3 AND 300),
  CONSTRAINT burning_kind_valid CHECK (kind IN ('burning', 'burn_off')),
  CONSTRAINT burning_status_valid CHECK (status IN ('pending', 'authorized', 'denied', 'completed'))
);
CREATE INDEX burning_tenant_status_idx ON burning_requests (tenant_id, status, requested_on);

ALTER TABLE burning_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE burning_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY burning_requests_tenant_isolation ON burning_requests
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
