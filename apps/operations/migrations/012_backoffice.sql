-- Backoffice (Lote 9): assets/fleet, dispatches, treasury, managed contracts,
-- employee portal; stock unit costs and work-order/service-request links.

ALTER TABLE stock_items
  ADD COLUMN unit_cost_cents bigint NOT NULL DEFAULT 0,
  ADD CONSTRAINT stock_items_unit_cost_nonnegative CHECK (unit_cost_cents >= 0);

ALTER TABLE work_orders
  ADD COLUMN service_request_id uuid REFERENCES service_requests (id) ON DELETE SET NULL;

CREATE TABLE assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  code text NOT NULL,
  name text NOT NULL,
  kind text NOT NULL,
  location text,
  status text NOT NULL DEFAULT 'in_service',
  acquired_on date,
  notes text,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT assets_status_valid CHECK (status IN ('in_service', 'maintenance', 'retired')),
  CONSTRAINT assets_tenant_code_unique UNIQUE (tenant_id, code)
);

CREATE TABLE maintenance_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  asset_id uuid NOT NULL REFERENCES assets (id) ON DELETE CASCADE,
  name text NOT NULL,
  interval_months integer NOT NULL,
  next_due_on date NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT maintenance_plans_interval_valid CHECK (interval_months BETWEEN 1 AND 120)
);
CREATE INDEX maintenance_plans_due_idx ON maintenance_plans (tenant_id, next_due_on);

CREATE TABLE asset_inspections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  asset_id uuid NOT NULL REFERENCES assets (id) ON DELETE CASCADE,
  performed_on date NOT NULL,
  result text NOT NULL,
  notes text,
  inspector_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT asset_inspections_result_valid CHECK (result IN ('ok', 'issues'))
);

CREATE TABLE vehicles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  plate text NOT NULL,
  label text NOT NULL,
  asset_id uuid REFERENCES assets (id) ON DELETE SET NULL,
  insurance_expires_on date,
  inspection_expires_on date,
  next_service_on date,
  active boolean NOT NULL DEFAULT true,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT vehicles_tenant_plate_unique UNIQUE (tenant_id, plate)
);

CREATE TABLE fuel_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  vehicle_id uuid NOT NULL REFERENCES vehicles (id) ON DELETE CASCADE,
  litres double precision NOT NULL,
  cost_cents bigint NOT NULL,
  odometer_km integer NOT NULL,
  logged_on date NOT NULL DEFAULT CURRENT_DATE,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fuel_logs_amounts_valid CHECK (litres > 0 AND cost_cents >= 0)
);

CREATE TABLE vehicle_reservations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  vehicle_id uuid NOT NULL REFERENCES vehicles (id) ON DELETE CASCADE,
  reserved_by uuid NOT NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  purpose text NOT NULL,
  status text NOT NULL DEFAULT 'booked',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT vehicle_reservations_status_valid CHECK (status IN ('booked', 'cancelled', 'completed')),
  CONSTRAINT vehicle_reservations_window CHECK (ends_at > starts_at)
);
CREATE INDEX vehicle_reservations_time_idx
  ON vehicle_reservations (tenant_id, vehicle_id, starts_at);

CREATE TABLE internal_dispatches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  document_id uuid,
  status text NOT NULL DEFAULT 'draft',
  signature_hash text,
  signed_at timestamptz,
  signed_by uuid,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT internal_dispatches_status_valid CHECK (status IN ('draft', 'signed', 'archived')),
  CONSTRAINT internal_dispatches_signature_consistency CHECK (
    (status = 'draft' AND signature_hash IS NULL)
    OR (status <> 'draft' AND signature_hash IS NOT NULL)
  )
);

CREATE TABLE treasury_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  code text NOT NULL,
  description text NOT NULL,
  amount_cents bigint NOT NULL,
  due_on date NOT NULL,
  cancelled boolean NOT NULL DEFAULT false,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT treasury_invoices_amount_positive CHECK (amount_cents > 0),
  CONSTRAINT treasury_invoices_tenant_code_unique UNIQUE (tenant_id, code)
);

CREATE TABLE treasury_instalments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  invoice_id uuid NOT NULL REFERENCES treasury_invoices (id) ON DELETE CASCADE,
  seq integer NOT NULL,
  amount_cents bigint NOT NULL,
  due_on date NOT NULL,
  payment_reference_id uuid REFERENCES payment_references (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT treasury_instalments_seq_unique UNIQUE (invoice_id, seq)
);

CREATE TABLE managed_contracts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  title text NOT NULL,
  supplier text NOT NULL,
  amount_cents bigint NOT NULL DEFAULT 0,
  starts_on date NOT NULL,
  ends_on date NOT NULL,
  guarantee_cents bigint NOT NULL DEFAULT 0,
  manager_name text NOT NULL,
  renewal_alert_days integer NOT NULL DEFAULT 90,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT managed_contracts_window CHECK (ends_on >= starts_on),
  CONSTRAINT managed_contracts_alert_valid CHECK (renewal_alert_days BETWEEN 1 AND 365)
);
CREATE INDEX managed_contracts_ends_idx ON managed_contracts (tenant_id, ends_on);

CREATE TABLE employee_leave_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  requester_id uuid NOT NULL,
  kind text NOT NULL,
  starts_on date NOT NULL,
  ends_on date NOT NULL,
  notes text,
  status text NOT NULL DEFAULT 'pending',
  decided_by uuid,
  decision_note text,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT employee_leave_kind_valid CHECK (kind IN ('vacation', 'shift_swap', 'training', 'other')),
  CONSTRAINT employee_leave_status_valid CHECK (status IN ('pending', 'approved', 'rejected')),
  CONSTRAINT employee_leave_window CHECK (ends_on >= starts_on)
);
CREATE INDEX employee_leave_requester_idx ON employee_leave_requests (tenant_id, requester_id, created_at DESC);

CREATE TABLE staff_announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  pinned boolean NOT NULL DEFAULT false,
  published_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX staff_announcements_idx ON staff_announcements (tenant_id, pinned DESC, created_at DESC);

CREATE TABLE safety_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  reporter_id uuid NOT NULL,
  title text NOT NULL,
  description text NOT NULL,
  location text,
  status text NOT NULL DEFAULT 'open',
  incident_id uuid REFERENCES incidents (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT safety_reports_status_valid CHECK (status IN ('open', 'in_review', 'closed'))
);

ALTER TABLE assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE assets FORCE ROW LEVEL SECURITY;
CREATE POLICY assets_tenant_isolation ON assets
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE maintenance_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE maintenance_plans FORCE ROW LEVEL SECURITY;
CREATE POLICY maintenance_plans_tenant_isolation ON maintenance_plans
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE asset_inspections ENABLE ROW LEVEL SECURITY;
ALTER TABLE asset_inspections FORCE ROW LEVEL SECURITY;
CREATE POLICY asset_inspections_tenant_isolation ON asset_inspections
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE vehicles ENABLE ROW LEVEL SECURITY;
ALTER TABLE vehicles FORCE ROW LEVEL SECURITY;
CREATE POLICY vehicles_tenant_isolation ON vehicles
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE fuel_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE fuel_logs FORCE ROW LEVEL SECURITY;
CREATE POLICY fuel_logs_tenant_isolation ON fuel_logs
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE vehicle_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE vehicle_reservations FORCE ROW LEVEL SECURITY;
CREATE POLICY vehicle_reservations_tenant_isolation ON vehicle_reservations
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE internal_dispatches ENABLE ROW LEVEL SECURITY;
ALTER TABLE internal_dispatches FORCE ROW LEVEL SECURITY;
CREATE POLICY internal_dispatches_tenant_isolation ON internal_dispatches
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE treasury_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE treasury_invoices FORCE ROW LEVEL SECURITY;
CREATE POLICY treasury_invoices_tenant_isolation ON treasury_invoices
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE treasury_instalments ENABLE ROW LEVEL SECURITY;
ALTER TABLE treasury_instalments FORCE ROW LEVEL SECURITY;
CREATE POLICY treasury_instalments_tenant_isolation ON treasury_instalments
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE managed_contracts ENABLE ROW LEVEL SECURITY;
ALTER TABLE managed_contracts FORCE ROW LEVEL SECURITY;
CREATE POLICY managed_contracts_tenant_isolation ON managed_contracts
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE employee_leave_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE employee_leave_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY employee_leave_requests_tenant_isolation ON employee_leave_requests
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE staff_announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_announcements FORCE ROW LEVEL SECURITY;
CREATE POLICY staff_announcements_tenant_isolation ON staff_announcements
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE safety_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE safety_reports FORCE ROW LEVEL SECURITY;
CREATE POLICY safety_reports_tenant_isolation ON safety_reports
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
