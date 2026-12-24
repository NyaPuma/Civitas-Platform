-- Citizen proposals for a participatory budget cycle. Anonymous submitters
-- have no identity: the row records the system actor and staff moderate every
-- proposal before it can become public (status 'published').

-- Composite foreign keys need a unique target on (id, tenant_id) so a
-- proposal can never point at another tenant's cycle.
ALTER TABLE budget_cycles
  ADD CONSTRAINT budget_cycles_id_tenant_unique UNIQUE (id, tenant_id);

CREATE TABLE proposals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  cycle_id uuid NOT NULL,
  reference text NOT NULL,
  title text NOT NULL,
  description text NOT NULL,
  category text NOT NULL,
  estimated_cost_cents bigint,
  -- The participation database has no PostGIS; a point is a validated pair.
  geometry_lon double precision,
  geometry_lat double precision,
  status text NOT NULL DEFAULT 'submitted',
  version integer NOT NULL DEFAULT 1,
  created_by uuid NOT NULL,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT proposals_cycle_tenant_fk FOREIGN KEY (cycle_id, tenant_id)
    REFERENCES budget_cycles (id, tenant_id),
  CONSTRAINT proposals_tenant_reference_unique UNIQUE (tenant_id, reference),
  CONSTRAINT proposals_title_length CHECK (char_length(title) BETWEEN 5 AND 200),
  CONSTRAINT proposals_description_length CHECK (
    char_length(description) BETWEEN 20 AND 10000
  ),
  CONSTRAINT proposals_category_valid CHECK (
    category IN ('mobility', 'environment', 'education', 'culture',
                 'social', 'urbanism', 'health', 'other')
  ),
  CONSTRAINT proposals_status_valid CHECK (
    status IN ('submitted', 'under_review', 'needs_info', 'approved',
               'rejected', 'published')
  ),
  CONSTRAINT proposals_cost_positive CHECK (
    estimated_cost_cents IS NULL OR estimated_cost_cents > 0
  ),
  CONSTRAINT proposals_geometry_pair CHECK (
    (geometry_lon IS NULL) = (geometry_lat IS NULL)
  ),
  CONSTRAINT proposals_geometry_range CHECK (
    (geometry_lon IS NULL OR geometry_lon BETWEEN -180 AND 180)
    AND (geometry_lat IS NULL OR geometry_lat BETWEEN -90 AND 90)
  ),
  CONSTRAINT proposals_version_positive CHECK (version > 0)
);
CREATE INDEX proposals_tenant_cycle_status_idx
  ON proposals (tenant_id, cycle_id, status, submitted_at DESC, id);
CREATE INDEX proposals_tenant_status_idx
  ON proposals (tenant_id, status, submitted_at DESC, id);

ALTER TABLE proposals ENABLE ROW LEVEL SECURITY;
ALTER TABLE proposals FORCE ROW LEVEL SECURITY;
CREATE POLICY proposals_tenant_isolation ON proposals
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

-- Per-tenant reference sequence (`PB-<year>-<sequence>`). The counter row is
-- incremented inside the submitting transaction, so concurrent submissions
-- cannot reuse a number and the unique constraint is a second line of defence.
CREATE TABLE proposal_counters (
  tenant_id uuid PRIMARY KEY,
  last_sequence integer NOT NULL DEFAULT 0,
  CONSTRAINT proposal_counters_sequence_nonnegative CHECK (last_sequence >= 0)
);

ALTER TABLE proposal_counters ENABLE ROW LEVEL SECURITY;
ALTER TABLE proposal_counters FORCE ROW LEVEL SECURITY;
CREATE POLICY proposal_counters_tenant_isolation ON proposal_counters
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
