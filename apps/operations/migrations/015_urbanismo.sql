-- Urban licensing (RJUE) and municipal enforcement (autos de contraordenação).

CREATE TABLE urban_licences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  code text NOT NULL,
  applicant_name text NOT NULL,
  applicant_email text NOT NULL,
  kind text NOT NULL,
  works_description text NOT NULL,
  address text NOT NULL,
  parish text NOT NULL,
  estimated_cost_cents bigint,
  status text NOT NULL DEFAULT 'submitted',
  decision_note text,
  payment_reference_id uuid REFERENCES payment_references (id) ON DELETE SET NULL,
  version integer NOT NULL DEFAULT 1,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT urban_licences_kind_valid CHECK (
    kind IN ('prior_notice', 'licence', 'alteration', 'demolition')
  ),
  CONSTRAINT urban_licences_status_valid CHECK (
    status IN ('submitted', 'in_review', 'approved', 'rejected', 'concluded')
  ),
  CONSTRAINT urban_licences_tenant_code_unique UNIQUE (tenant_id, code)
);
CREATE INDEX urban_licences_tenant_idx ON urban_licences (tenant_id, created_at DESC, id DESC);

CREATE TABLE urban_inspections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  licence_id uuid NOT NULL REFERENCES urban_licences (id) ON DELETE CASCADE,
  scheduled_on date NOT NULL,
  kind text NOT NULL,
  result text NOT NULL DEFAULT 'pending',
  notes text,
  inspector_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT urban_inspections_kind_valid CHECK (kind IN ('preliminary', 'final')),
  CONSTRAINT urban_inspections_result_valid CHECK (result IN ('pending', 'ok', 'issues'))
);
CREATE INDEX urban_inspections_licence_idx ON urban_inspections (tenant_id, licence_id, scheduled_on);

CREATE TABLE enforcement_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  code text NOT NULL,
  title text NOT NULL,
  description text NOT NULL,
  address text,
  parish text,
  lon double precision,
  lat double precision,
  offender_name text,
  fine_cents bigint,
  incident_id uuid REFERENCES incidents (id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'open',
  officer_id uuid NOT NULL,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT enforcement_reports_status_valid CHECK (
    status IN ('open', 'under_review', 'decided', 'closed')
  ),
  CONSTRAINT enforcement_reports_coords_paired CHECK (
    (lon IS NULL AND lat IS NULL) OR (lon IS NOT NULL AND lat IS NOT NULL)
  ),
  CONSTRAINT enforcement_reports_tenant_code_unique UNIQUE (tenant_id, code)
);
CREATE INDEX enforcement_reports_tenant_idx
  ON enforcement_reports (tenant_id, created_at DESC, id DESC);

ALTER TABLE urban_licences ENABLE ROW LEVEL SECURITY;
ALTER TABLE urban_licences FORCE ROW LEVEL SECURITY;
CREATE POLICY urban_licences_tenant_isolation ON urban_licences
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE urban_inspections ENABLE ROW LEVEL SECURITY;
ALTER TABLE urban_inspections FORCE ROW LEVEL SECURITY;
CREATE POLICY urban_inspections_tenant_isolation ON urban_inspections
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE enforcement_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE enforcement_reports FORCE ROW LEVEL SECURITY;
CREATE POLICY enforcement_reports_tenant_isolation ON enforcement_reports
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
