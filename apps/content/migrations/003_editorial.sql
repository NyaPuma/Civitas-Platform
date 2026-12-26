-- Editorial articles: municipal news and comunicados with review workflow.
CREATE TABLE editorial_articles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  status text NOT NULL DEFAULT 'draft',
  publish_at timestamptz,
  version integer NOT NULL DEFAULT 1,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT editorial_articles_title_length CHECK (char_length(title) BETWEEN 3 AND 200),
  CONSTRAINT editorial_articles_body_length CHECK (char_length(body) BETWEEN 3 AND 20000),
  CONSTRAINT editorial_articles_status_valid CHECK (
    status IN ('draft', 'in_review', 'approved', 'archived')
  ),
  CONSTRAINT editorial_articles_version_positive CHECK (version > 0),
  CONSTRAINT editorial_articles_publish_at_required_when_approved CHECK (
    status <> 'approved' OR publish_at IS NOT NULL
  ),
  CONSTRAINT editorial_articles_tenant_id_unique UNIQUE (tenant_id, id)
);
CREATE INDEX editorial_articles_tenant_created_idx
  ON editorial_articles (tenant_id, created_at DESC, id DESC);
CREATE INDEX editorial_articles_public_idx
  ON editorial_articles (tenant_id, publish_at DESC, id)
  WHERE status = 'approved';

ALTER TABLE editorial_articles ENABLE ROW LEVEL SECURITY;
ALTER TABLE editorial_articles FORCE ROW LEVEL SECURITY;
CREATE POLICY editorial_articles_tenant_isolation ON editorial_articles
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

-- Append-only revision log for editorial articles.
CREATE TABLE editorial_article_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  article_id uuid NOT NULL,
  version integer NOT NULL,
  action text NOT NULL,
  actor_id uuid NOT NULL,
  note text,
  changed_fields text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT editorial_article_revisions_action_valid CHECK (
    action IN ('created', 'updated', 'submitted', 'approved', 'requested_changes', 'archived')
  ),
  CONSTRAINT editorial_article_revisions_version_positive CHECK (version > 0),
  CONSTRAINT editorial_article_revisions_note_length CHECK (
    note IS NULL OR char_length(note) <= 2000
  ),
  UNIQUE (tenant_id, article_id, version),
  FOREIGN KEY (tenant_id, article_id)
    REFERENCES editorial_articles (tenant_id, id)
    ON DELETE RESTRICT
);
CREATE INDEX editorial_article_revisions_article_idx
  ON editorial_article_revisions (tenant_id, article_id, version DESC);

ALTER TABLE editorial_article_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE editorial_article_revisions FORCE ROW LEVEL SECURITY;
CREATE POLICY editorial_article_revisions_tenant_isolation ON editorial_article_revisions
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

-- Append-only trigger: reject UPDATE and DELETE on revisions.
CREATE OR REPLACE FUNCTION prevent_revision_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Revision log is append-only';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER editorial_article_revisions_append_only
  BEFORE UPDATE OR DELETE ON editorial_article_revisions
  FOR EACH ROW EXECUTE FUNCTION prevent_revision_mutation();
