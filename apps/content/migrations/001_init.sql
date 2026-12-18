-- Public content bounded context: municipal notices.
CREATE TABLE notices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  severity text NOT NULL DEFAULT 'info',
  visibility text NOT NULL DEFAULT 'public',
  status text NOT NULL DEFAULT 'draft',
  starts_at timestamptz NOT NULL DEFAULT now(),
  ends_at timestamptz,
  published_at timestamptz,
  version integer NOT NULL DEFAULT 1,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT notices_title_length CHECK (char_length(title) BETWEEN 3 AND 200),
  CONSTRAINT notices_severity_valid CHECK (severity IN ('info', 'warning', 'danger')),
  CONSTRAINT notices_visibility_valid CHECK (visibility IN ('public', 'internal')),
  CONSTRAINT notices_status_valid CHECK (status IN ('draft', 'published', 'archived')),
  CONSTRAINT notices_window_valid CHECK (ends_at IS NULL OR ends_at > starts_at),
  CONSTRAINT notices_version_positive CHECK (version > 0)
);
CREATE INDEX notices_tenant_created_idx ON notices (tenant_id, created_at DESC, id DESC);
CREATE INDEX notices_public_idx ON notices (tenant_id, published_at DESC)
  WHERE status = 'published' AND visibility = 'public';

ALTER TABLE notices ENABLE ROW LEVEL SECURITY;
ALTER TABLE notices FORCE ROW LEVEL SECURITY;
CREATE POLICY notices_tenant_isolation ON notices
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
