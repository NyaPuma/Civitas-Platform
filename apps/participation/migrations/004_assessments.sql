-- Technical evaluation of citizen proposals. Assessments, revisions and
-- document links are append-only audit rows: the citizen's original text is
-- never overwritten in place without a superseded snapshot beside it, and
-- assessor identities never leave the staff projection.

-- Composite foreign keys need a unique target on (id, tenant_id).
ALTER TABLE proposals
  ADD CONSTRAINT proposals_id_tenant_unique UNIQUE (id, tenant_id);

-- Set when the proposal crosses the public boundary; status stays the source
-- of truth for visibility.
ALTER TABLE proposals ADD COLUMN published_at timestamptz;

CREATE TABLE proposal_assessments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  proposal_id uuid NOT NULL,
  feasibility text NOT NULL,
  eligibility text NOT NULL,
  estimated_cost_cents bigint,
  internal_notes text,
  decision text NOT NULL,
  assessor_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT proposal_assessments_proposal_tenant_fk
    FOREIGN KEY (proposal_id, tenant_id) REFERENCES proposals (id, tenant_id),
  CONSTRAINT proposal_assessments_feasibility_valid CHECK (
    feasibility IN ('feasible', 'conditional', 'infeasible')
  ),
  CONSTRAINT proposal_assessments_eligibility_valid CHECK (
    eligibility IN ('eligible', 'ineligible')
  ),
  CONSTRAINT proposal_assessments_decision_valid CHECK (
    decision IN ('approve', 'reject', 'request_info')
  ),
  CONSTRAINT proposal_assessments_cost_positive CHECK (
    estimated_cost_cents IS NULL OR estimated_cost_cents > 0
  ),
  CONSTRAINT proposal_assessments_notes_length CHECK (
    internal_notes IS NULL OR char_length(internal_notes) <= 10000
  )
);
CREATE INDEX proposal_assessments_proposal_idx
  ON proposal_assessments (tenant_id, proposal_id, created_at DESC, id);

ALTER TABLE proposal_assessments ENABLE ROW LEVEL SECURITY;
ALTER TABLE proposal_assessments FORCE ROW LEVEL SECURITY;
CREATE POLICY proposal_assessments_tenant_isolation ON proposal_assessments
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

-- Each row is the state a staff edit superseded, so the first row always holds
-- the citizen's original text and nothing older than the current row is lost.
CREATE TABLE proposal_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  proposal_id uuid NOT NULL,
  title text NOT NULL,
  description text NOT NULL,
  category text NOT NULL,
  estimated_cost_cents bigint,
  editor_id uuid NOT NULL,
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT proposal_revisions_proposal_tenant_fk
    FOREIGN KEY (proposal_id, tenant_id) REFERENCES proposals (id, tenant_id),
  CONSTRAINT proposal_revisions_category_valid CHECK (
    category IN ('mobility', 'environment', 'education', 'culture',
                 'social', 'urbanism', 'health', 'other')
  ),
  CONSTRAINT proposal_revisions_cost_positive CHECK (
    estimated_cost_cents IS NULL OR estimated_cost_cents > 0
  ),
  CONSTRAINT proposal_revisions_reason_length CHECK (
    char_length(reason) BETWEEN 3 AND 2000
  )
);
CREATE INDEX proposal_revisions_proposal_idx
  ON proposal_revisions (tenant_id, proposal_id, created_at DESC, id);

ALTER TABLE proposal_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE proposal_revisions FORCE ROW LEVEL SECURITY;
CREATE POLICY proposal_revisions_tenant_isolation ON proposal_revisions
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

-- Documents live in another database, so only the id is stored; the web app
-- resolves it through the documents service with the staff token.
CREATE TABLE proposal_documents (
  tenant_id uuid NOT NULL,
  proposal_id uuid NOT NULL,
  document_id uuid NOT NULL,
  linked_by uuid NOT NULL,
  linked_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (proposal_id, document_id),
  CONSTRAINT proposal_documents_proposal_tenant_fk
    FOREIGN KEY (proposal_id, tenant_id) REFERENCES proposals (id, tenant_id)
);
CREATE INDEX proposal_documents_tenant_idx
  ON proposal_documents (tenant_id, proposal_id, linked_at DESC);

ALTER TABLE proposal_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE proposal_documents FORCE ROW LEVEL SECURITY;
CREATE POLICY proposal_documents_tenant_isolation ON proposal_documents
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

-- The audit trail is append-only at the database level, not only by
-- convention in the service: an UPDATE or DELETE aborts the transaction.
CREATE FUNCTION reject_append_only_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END;
$$;

CREATE TRIGGER proposal_assessments_append_only
  BEFORE UPDATE OR DELETE ON proposal_assessments
  FOR EACH ROW EXECUTE FUNCTION reject_append_only_mutation();
CREATE TRIGGER proposal_revisions_append_only
  BEFORE UPDATE OR DELETE ON proposal_revisions
  FOR EACH ROW EXECUTE FUNCTION reject_append_only_mutation();
CREATE TRIGGER proposal_documents_append_only
  BEFORE UPDATE OR DELETE ON proposal_documents
  FOR EACH ROW EXECUTE FUNCTION reject_append_only_mutation();
