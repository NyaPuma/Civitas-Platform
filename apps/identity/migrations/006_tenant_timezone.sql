ALTER TABLE tenant_profiles ADD COLUMN time_zone text NOT NULL DEFAULT 'Europe/Lisbon';
ALTER TABLE tenant_profiles ADD CONSTRAINT tenant_profiles_time_zone_format
  CHECK (time_zone ~ '^[A-Za-z_]+(/[A-Za-z_+-]+){0,2}$');
