-- Documents can be published to the public portal.
ALTER TABLE documents ADD COLUMN public boolean NOT NULL DEFAULT false;
CREATE INDEX documents_public_idx ON documents (tenant_id, created_at DESC)
  WHERE public = true;
