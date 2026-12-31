-- Transparency portal, consultations, whistleblowing (RGPC), LADA requests
-- and accessibility feedback. All tenant-owned; RLS forced like every table.

CREATE TABLE transparency_contracts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  title text NOT NULL,
  contractor_name text NOT NULL,
  procedure_type text NOT NULL,
  amount_cents bigint NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'planned',
  notice text,
  base_url text,
  start_date date,
  end_date date,
  version integer NOT NULL DEFAULT 1,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT transparency_contracts_status_valid CHECK (
    status IN ('planned', 'open', 'awarded', 'executing', 'concluded', 'cancelled')
  ),
  CONSTRAINT transparency_contracts_amount_nonnegative CHECK (amount_cents >= 0),
  CONSTRAINT transparency_contracts_window CHECK (
    start_date IS NULL OR end_date IS NULL OR end_date >= start_date
  )
);
CREATE INDEX transparency_contracts_tenant_idx
  ON transparency_contracts (tenant_id, created_at DESC, id DESC);

CREATE TABLE kpi_indicators (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  code text NOT NULL,
  name text NOT NULL,
  unit text NOT NULL,
  target_value double precision,
  sdg_goal integer,
  active boolean NOT NULL DEFAULT true,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT kpi_indicators_code_length CHECK (char_length(code) BETWEEN 1 AND 40),
  CONSTRAINT kpi_indicators_sdg_valid CHECK (sdg_goal IS NULL OR sdg_goal BETWEEN 1 AND 17),
  CONSTRAINT kpi_indicators_tenant_code_unique UNIQUE (tenant_id, code)
);

CREATE TABLE kpi_values (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  indicator_id uuid NOT NULL REFERENCES kpi_indicators (id) ON DELETE CASCADE,
  period_label text NOT NULL,
  value double precision NOT NULL,
  recorded_by uuid NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT kpi_values_period_unique UNIQUE (indicator_id, period_label)
);
CREATE INDEX kpi_values_indicator_idx ON kpi_values (indicator_id, recorded_at DESC);

CREATE TABLE programme_projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'planned',
  budget_cents bigint NOT NULL DEFAULT 0,
  executed_cents bigint NOT NULL DEFAULT 0,
  parish text,
  lon double precision,
  lat double precision,
  version integer NOT NULL DEFAULT 1,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT programme_projects_status_valid CHECK (
    status IN ('planned', 'ongoing', 'completed', 'suspended')
  ),
  CONSTRAINT programme_projects_amounts_nonnegative CHECK (
    budget_cents >= 0 AND executed_cents >= 0
  )
);
CREATE INDEX programme_projects_tenant_idx
  ON programme_projects (tenant_id, created_at DESC, id DESC);

CREATE TABLE consultation_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  target_type text NOT NULL,
  target_id text NOT NULL,
  author_name text NOT NULL,
  body text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT consultation_comments_target_valid CHECK (
    target_type IN ('document', 'proposal', 'plan', 'other')
  ),
  CONSTRAINT consultation_comments_status_valid CHECK (
    status IN ('pending', 'published', 'rejected')
  )
);
CREATE INDEX consultation_comments_target_idx
  ON consultation_comments (tenant_id, target_type, target_id, status, created_at DESC);

CREATE TABLE whistleblowing_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  code text NOT NULL,
  pin_hash text NOT NULL,
  category text NOT NULL,
  body_enc text NOT NULL,
  status text NOT NULL DEFAULT 'received',
  feedback_due_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT whistleblowing_reports_status_valid CHECK (
    status IN ('received', 'under_review', 'concluded')
  ),
  CONSTRAINT whistleblowing_reports_tenant_code_unique UNIQUE (tenant_id, code)
);
CREATE INDEX whistleblowing_reports_tenant_idx
  ON whistleblowing_reports (tenant_id, created_at DESC, id DESC);

CREATE TABLE information_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  code text NOT NULL,
  requester_name text NOT NULL,
  email text NOT NULL,
  subject text NOT NULL,
  body text NOT NULL,
  status text NOT NULL DEFAULT 'received',
  legal_deadline_at timestamptz NOT NULL,
  answer text,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT information_requests_status_valid CHECK (
    status IN ('received', 'answered', 'extended', 'refused')
  ),
  CONSTRAINT information_requests_tenant_code_unique UNIQUE (tenant_id, code)
);
CREATE INDEX information_requests_tenant_idx
  ON information_requests (tenant_id, created_at DESC, id DESC);

CREATE TABLE accessibility_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  page_url text NOT NULL,
  description text NOT NULL,
  contact text,
  status text NOT NULL DEFAULT 'open',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT accessibility_feedback_status_valid CHECK (
    status IN ('open', 'in_review', 'resolved')
  )
);
CREATE INDEX accessibility_feedback_tenant_idx
  ON accessibility_feedback (tenant_id, created_at DESC, id DESC);

ALTER TABLE transparency_contracts ENABLE ROW LEVEL SECURITY;
ALTER TABLE transparency_contracts FORCE ROW LEVEL SECURITY;
CREATE POLICY transparency_contracts_tenant_isolation ON transparency_contracts
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE kpi_indicators ENABLE ROW LEVEL SECURITY;
ALTER TABLE kpi_indicators FORCE ROW LEVEL SECURITY;
CREATE POLICY kpi_indicators_tenant_isolation ON kpi_indicators
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE kpi_values ENABLE ROW LEVEL SECURITY;
ALTER TABLE kpi_values FORCE ROW LEVEL SECURITY;
CREATE POLICY kpi_values_tenant_isolation ON kpi_values
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE programme_projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE programme_projects FORCE ROW LEVEL SECURITY;
CREATE POLICY programme_projects_tenant_isolation ON programme_projects
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE consultation_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE consultation_comments FORCE ROW LEVEL SECURITY;
CREATE POLICY consultation_comments_tenant_isolation ON consultation_comments
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE whistleblowing_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE whistleblowing_reports FORCE ROW LEVEL SECURITY;
CREATE POLICY whistleblowing_reports_tenant_isolation ON whistleblowing_reports
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE information_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE information_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY information_requests_tenant_isolation ON information_requests
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE accessibility_feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE accessibility_feedback FORCE ROW LEVEL SECURITY;
CREATE POLICY accessibility_feedback_tenant_isolation ON accessibility_feedback
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
