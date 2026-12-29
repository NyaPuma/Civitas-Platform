-- Per-tenant service directory details (requirements, fees, deadlines, hours)
-- for the municipal services catalogue. Empty until the tenant fills them in:
-- the platform never invents official fees or deadlines.
CREATE TABLE service_directory_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  service_key text NOT NULL,
  requirements text,
  fee_text text,
  deadline_text text,
  hours_text text,
  submission_href text,
  version integer NOT NULL DEFAULT 1,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT service_directory_tenant_key_unique UNIQUE (tenant_id, service_key),
  CONSTRAINT service_directory_key_format CHECK (service_key ~ '^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$'),
  CONSTRAINT service_directory_requirements_length
    CHECK (requirements IS NULL OR char_length(requirements) BETWEEN 1 AND 5000),
  CONSTRAINT service_directory_fee_length
    CHECK (fee_text IS NULL OR char_length(fee_text) BETWEEN 1 AND 500),
  CONSTRAINT service_directory_deadline_length
    CHECK (deadline_text IS NULL OR char_length(deadline_text) BETWEEN 1 AND 500),
  CONSTRAINT service_directory_hours_length
    CHECK (hours_text IS NULL OR char_length(hours_text) BETWEEN 1 AND 500),
  CONSTRAINT service_directory_href_length
    CHECK (submission_href IS NULL OR char_length(submission_href) BETWEEN 1 AND 300),
  CONSTRAINT service_directory_version_positive CHECK (version > 0)
);
CREATE INDEX service_directory_tenant_idx ON service_directory_entries (tenant_id, service_key);

ALTER TABLE service_directory_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE service_directory_entries FORCE ROW LEVEL SECURITY;
CREATE POLICY service_directory_tenant_isolation ON service_directory_entries
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
