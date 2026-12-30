-- Toponymy and police numbering registry (street naming history).
CREATE TABLE toponyms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  street_name text NOT NULL,
  parish text NOT NULL,
  postal_code text,
  previous_names jsonb NOT NULL DEFAULT '[]'::jsonb,
  notes text,
  version integer NOT NULL DEFAULT 1,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT toponyms_name_length CHECK (char_length(street_name) BETWEEN 2 AND 200),
  CONSTRAINT toponyms_parish_length CHECK (char_length(parish) BETWEEN 1 AND 120),
  CONSTRAINT toponyms_postal_format CHECK (postal_code IS NULL OR postal_code ~ '^\d{4}-\d{3}$'),
  CONSTRAINT toponyms_previous_array CHECK (jsonb_typeof(previous_names) = 'array'),
  CONSTRAINT toponyms_notes_length CHECK (notes IS NULL OR char_length(notes) BETWEEN 1 AND 2000),
  CONSTRAINT toponyms_version_positive CHECK (version > 0)
);
CREATE INDEX toponyms_tenant_name_idx ON toponyms (tenant_id, lower(street_name), id);

ALTER TABLE toponyms ENABLE ROW LEVEL SECURITY;
ALTER TABLE toponyms FORCE ROW LEVEL SECURITY;
CREATE POLICY toponyms_tenant_isolation ON toponyms
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
