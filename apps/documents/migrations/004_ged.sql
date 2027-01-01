-- GED: folders, retention, legal hold and document versions.
CREATE TABLE document_folders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  name text NOT NULL,
  parent_id uuid REFERENCES document_folders (id) ON DELETE SET NULL,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT document_folders_name_length CHECK (char_length(name) BETWEEN 1 AND 150)
);
CREATE INDEX document_folders_tenant_idx ON document_folders (tenant_id, name, id);

ALTER TABLE document_folders ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_folders FORCE ROW LEVEL SECURITY;
CREATE POLICY document_folders_tenant_isolation ON document_folders
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE documents
  ADD COLUMN folder_id uuid REFERENCES document_folders (id) ON DELETE SET NULL,
  ADD COLUMN retention_until date,
  ADD COLUMN legal_hold boolean NOT NULL DEFAULT false,
  ADD COLUMN version integer NOT NULL DEFAULT 1,
  ADD COLUMN supersedes_document_id uuid REFERENCES documents (id) ON DELETE SET NULL,
  ADD CONSTRAINT documents_version_positive CHECK (version > 0),
  ADD CONSTRAINT documents_no_self_supersede CHECK (
    supersedes_document_id IS NULL OR supersedes_document_id <> id
  );
CREATE INDEX documents_folder_idx ON documents (tenant_id, folder_id, created_at DESC, id DESC);
CREATE INDEX documents_retention_idx ON documents (tenant_id, retention_until)
  WHERE retention_until IS NOT NULL;
