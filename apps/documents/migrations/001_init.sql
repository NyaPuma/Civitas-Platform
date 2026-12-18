-- Documents and media metadata. Bytes live in object storage under
-- tenants/<tenantId>/... and are only reachable through scoped signed URLs.
CREATE TABLE documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  title text NOT NULL,
  category text NOT NULL DEFAULT 'other',
  filename text NOT NULL,
  content_type text NOT NULL,
  size_bytes bigint NOT NULL,
  checksum_sha256 text NOT NULL,
  object_key text NOT NULL,
  uploaded_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT documents_title_length CHECK (char_length(title) BETWEEN 1 AND 200),
  CONSTRAINT documents_category_valid CHECK (category IN ('notice', 'plan', 'report', 'map', 'media', 'other')),
  CONSTRAINT documents_size_positive CHECK (size_bytes > 0),
  CONSTRAINT documents_tenant_object_key_unique UNIQUE (tenant_id, object_key),
  CONSTRAINT documents_tenant_id_unique UNIQUE (tenant_id, id)
);
CREATE INDEX documents_tenant_created_idx ON documents (tenant_id, created_at DESC, id DESC);

ALTER TABLE documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE documents FORCE ROW LEVEL SECURITY;
CREATE POLICY documents_tenant_isolation ON documents
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
