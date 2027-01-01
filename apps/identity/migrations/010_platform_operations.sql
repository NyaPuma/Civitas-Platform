-- Platform operations registries: national connectors, CIM federation
-- agreements and the NIS2 incident register (platform-admin only surfaces).

CREATE TABLE platform_connectors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL UNIQUE,
  enabled boolean NOT NULL DEFAULT false,
  base_url text,
  notes text,
  updated_by uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT platform_connectors_kind_valid CHECK (
    kind IN ('iap', 'estado_notificacoes', 'gap_sms', 'ppap', 'base', 'dgt', 'icnf', 'anepec_cap', 'snig', 'autenticacao_gov')
  )
);

CREATE TABLE federation_agreements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  grantor_tenant_id uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  grantee_tenant_id uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  resources jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'active',
  expires_on date,
  created_by uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT federation_agreements_status_valid CHECK (
    status IN ('active', 'suspended', 'expired')
  ),
  CONSTRAINT federation_agreements_distinct_tenants CHECK (grantor_tenant_id <> grantee_tenant_id),
  CONSTRAINT federation_agreements_resources_array CHECK (jsonb_typeof(resources) = 'array')
);
CREATE INDEX federation_agreements_pair_idx
  ON federation_agreements (grantor_tenant_id, grantee_tenant_id, status);
CREATE UNIQUE INDEX federation_agreements_active_pair_unique
  ON federation_agreements (grantor_tenant_id, grantee_tenant_id)
  WHERE status = 'active';

CREATE TABLE platform_incidents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  severity text NOT NULL,
  status text NOT NULL DEFAULT 'detected',
  summary text NOT NULL,
  detected_at timestamptz NOT NULL DEFAULT now(),
  notified_at timestamptz,
  created_by uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT platform_incidents_severity_valid CHECK (
    severity IN ('low', 'medium', 'high', 'critical')
  ),
  CONSTRAINT platform_incidents_status_valid CHECK (
    status IN ('detected', 'notified', 'contained', 'resolved')
  )
);
CREATE INDEX platform_incidents_status_idx ON platform_incidents (status, detected_at DESC);
