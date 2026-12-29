-- Custom-domain verification, privacy (GDPR) request register, and OAuth2
-- client_credentials API clients for the public API.
ALTER TABLE tenant_domains ADD COLUMN verification_token text;
ALTER TABLE tenant_domains ADD COLUMN verified_at timestamptz;

CREATE TABLE privacy_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  kind text NOT NULL,
  subject_email text NOT NULL,
  status text NOT NULL DEFAULT 'received',
  notes text,
  requested_by uuid REFERENCES users (id) ON DELETE SET NULL,
  due_at timestamptz NOT NULL DEFAULT now() + interval '30 days',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT privacy_requests_kind_valid CHECK (
    kind IN ('export', 'erasure', 'access', 'rectification', 'restriction')
  ),
  CONSTRAINT privacy_requests_status_valid CHECK (
    status IN ('received', 'in_progress', 'completed', 'rejected')
  ),
  CONSTRAINT privacy_requests_email_length CHECK (char_length(subject_email) BETWEEN 5 AND 254),
  CONSTRAINT privacy_requests_notes_length
    CHECK (notes IS NULL OR char_length(notes) BETWEEN 1 AND 5000)
);
CREATE INDEX privacy_requests_tenant_status_idx ON privacy_requests (tenant_id, status, created_at DESC);

CREATE TABLE api_clients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  name text NOT NULL,
  client_id text NOT NULL UNIQUE,
  client_secret_hash text NOT NULL,
  scopes jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'active',
  last_used_at timestamptz,
  created_by uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT api_clients_name_length CHECK (char_length(name) BETWEEN 2 AND 120),
  CONSTRAINT api_clients_status_valid CHECK (status IN ('active', 'disabled')),
  CONSTRAINT api_clients_scopes_array CHECK (jsonb_typeof(scopes) = 'array')
);
CREATE INDEX api_clients_tenant_idx ON api_clients (tenant_id, created_at DESC);
