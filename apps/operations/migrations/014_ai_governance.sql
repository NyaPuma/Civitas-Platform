-- AI governance: municipal registry of AI systems and audited triage
-- suggestions with mandatory human confirmation.
CREATE TABLE ai_systems (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  name text NOT NULL,
  purpose text NOT NULL,
  risk_level text NOT NULL,
  human_review_required boolean NOT NULL DEFAULT true,
  owner_name text NOT NULL,
  status text NOT NULL DEFAULT 'registered',
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ai_systems_risk_valid CHECK (risk_level IN ('low', 'medium', 'high')),
  CONSTRAINT ai_systems_status_valid CHECK (status IN ('registered', 'active', 'suspended'))
);

CREATE TABLE ai_triage_suggestions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  subject_type text NOT NULL,
  subject_id uuid NOT NULL,
  suggested_unit text NOT NULL,
  rationale text NOT NULL,
  decision text,
  decided_by uuid,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  CONSTRAINT ai_triage_subject_valid CHECK (subject_type IN ('incident', 'service_request')),
  CONSTRAINT ai_triage_decision_valid CHECK (
    decision IS NULL OR decision IN ('accepted', 'rejected')
  )
);
CREATE INDEX ai_triage_subject_idx ON ai_triage_suggestions (tenant_id, subject_type, subject_id, created_at DESC);

ALTER TABLE ai_systems ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_systems FORCE ROW LEVEL SECURITY;
CREATE POLICY ai_systems_tenant_isolation ON ai_systems
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE ai_triage_suggestions ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_triage_suggestions FORCE ROW LEVEL SECURITY;
CREATE POLICY ai_triage_suggestions_tenant_isolation ON ai_triage_suggestions
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
