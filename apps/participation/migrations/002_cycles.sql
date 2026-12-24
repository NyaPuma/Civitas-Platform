-- Participatory budget cycles: one municipal participation round with its
-- configuration, lifecycle state and optimistic-concurrency version.
CREATE TABLE budget_cycles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  name text NOT NULL,
  description text,
  year integer NOT NULL,
  budget_cents bigint NOT NULL,
  min_proposal_cents bigint NOT NULL,
  max_proposal_cents bigint NOT NULL,
  submission_opens_at timestamptz NOT NULL,
  submission_closes_at timestamptz NOT NULL,
  review_closes_at timestamptz NOT NULL,
  voting_opens_at timestamptz NOT NULL,
  voting_closes_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'draft',
  version integer NOT NULL DEFAULT 1,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT budget_cycles_name_length CHECK (char_length(name) BETWEEN 3 AND 200),
  CONSTRAINT budget_cycles_description_length CHECK (
    description IS NULL OR char_length(description) <= 20000
  ),
  CONSTRAINT budget_cycles_year_valid CHECK (year BETWEEN 2000 AND 2100),
  CONSTRAINT budget_cycles_budget_positive CHECK (budget_cents > 0),
  CONSTRAINT budget_cycles_min_proposal_positive CHECK (min_proposal_cents > 0),
  CONSTRAINT budget_cycles_max_proposal_positive CHECK (max_proposal_cents > 0),
  CONSTRAINT budget_cycles_proposal_bounds CHECK (
    min_proposal_cents <= max_proposal_cents
    AND max_proposal_cents <= budget_cents
  ),
  CONSTRAINT budget_cycles_window_ordered CHECK (
    submission_opens_at < submission_closes_at
    AND submission_closes_at <= review_closes_at
    AND review_closes_at < voting_opens_at
    AND voting_opens_at < voting_closes_at
  ),
  CONSTRAINT budget_cycles_status_valid CHECK (
    status IN ('draft', 'submission', 'review', 'voting', 'closed', 'published')
  ),
  CONSTRAINT budget_cycles_version_positive CHECK (version > 0)
);
CREATE INDEX budget_cycles_tenant_created_idx
  ON budget_cycles (tenant_id, created_at DESC, id DESC);
CREATE INDEX budget_cycles_tenant_status_idx ON budget_cycles (tenant_id, status);

ALTER TABLE budget_cycles ENABLE ROW LEVEL SECURITY;
ALTER TABLE budget_cycles FORCE ROW LEVEL SECURITY;
CREATE POLICY budget_cycles_tenant_isolation ON budget_cycles
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
