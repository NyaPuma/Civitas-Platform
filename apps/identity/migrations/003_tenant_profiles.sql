-- Public-facing contact profile for each municipality (control plane).
CREATE TABLE tenant_profiles (
  tenant_id uuid PRIMARY KEY REFERENCES tenants (id) ON DELETE CASCADE,
  emergency_phone text,
  email text,
  address text,
  website text,
  notes text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);

INSERT INTO tenant_profiles (tenant_id)
SELECT id FROM tenants
ON CONFLICT (tenant_id) DO NOTHING;
