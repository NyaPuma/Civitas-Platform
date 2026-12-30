-- Civil protection extensions: operations log, emergency plans, shifts,
-- volunteer registry, road closures, work orders, stock, shelter-support
-- registers, vulnerable contacts and after-action reports.

CREATE TABLE operation_log_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  incident_id uuid REFERENCES incidents (id) ON DELETE SET NULL,
  kind text NOT NULL DEFAULT 'note',
  body text NOT NULL,
  mentions jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT operation_log_kind_valid CHECK (kind IN ('note', 'decision', 'action', 'handover')),
  CONSTRAINT operation_log_body_length CHECK (char_length(body) BETWEEN 1 AND 5000),
  CONSTRAINT operation_log_mentions_array CHECK (jsonb_typeof(mentions) = 'array')
);
CREATE INDEX operation_log_tenant_created_idx ON operation_log_entries (tenant_id, created_at DESC, id DESC);
CREATE INDEX operation_log_incident_idx ON operation_log_entries (tenant_id, incident_id, created_at DESC);

ALTER TABLE operation_log_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE operation_log_entries FORCE ROW LEVEL SECURITY;
CREATE POLICY operation_log_tenant_isolation ON operation_log_entries
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

CREATE TABLE emergency_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  code text NOT NULL,
  title text NOT NULL,
  kind text NOT NULL DEFAULT 'municipal',
  activation_level text NOT NULL DEFAULT 'inactive',
  body text NOT NULL DEFAULT '',
  version integer NOT NULL DEFAULT 1,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT emergency_plans_code_length CHECK (char_length(code) BETWEEN 2 AND 40),
  CONSTRAINT emergency_plans_title_length CHECK (char_length(title) BETWEEN 3 AND 200),
  CONSTRAINT emergency_plans_kind_valid CHECK (kind IN ('municipal', 'flood', 'wildfire', 'earthquake', 'blizzard', 'industrial', 'other')),
  CONSTRAINT emergency_plans_level_valid CHECK (activation_level IN ('inactive', 'alert', 'contingency', 'emergency')),
  CONSTRAINT emergency_plans_body_length CHECK (char_length(body) <= 20000),
  CONSTRAINT emergency_plans_version_positive CHECK (version > 0),
  CONSTRAINT emergency_plans_tenant_code_unique UNIQUE (tenant_id, code)
);

ALTER TABLE emergency_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE emergency_plans FORCE ROW LEVEL SECURITY;
CREATE POLICY emergency_plans_tenant_isolation ON emergency_plans
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

CREATE TABLE plan_checklist_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  plan_id uuid NOT NULL REFERENCES emergency_plans (id) ON DELETE CASCADE,
  role_title text NOT NULL,
  task text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  done boolean NOT NULL DEFAULT false,
  done_by uuid,
  done_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT plan_checklist_role_length CHECK (char_length(role_title) BETWEEN 2 AND 120),
  CONSTRAINT plan_checklist_task_length CHECK (char_length(task) BETWEEN 3 AND 500),
  CONSTRAINT plan_checklist_sort_range CHECK (sort_order BETWEEN 0 AND 100000)
);
CREATE INDEX plan_checklist_plan_idx ON plan_checklist_items (tenant_id, plan_id, sort_order, id);

ALTER TABLE plan_checklist_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE plan_checklist_items FORCE ROW LEVEL SECURITY;
CREATE POLICY plan_checklist_tenant_isolation ON plan_checklist_items
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

CREATE TABLE shifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  team_resource_id uuid REFERENCES resources (id) ON DELETE SET NULL,
  display_name text NOT NULL,
  role_title text NOT NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  readiness text NOT NULL DEFAULT 'scheduled',
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT shifts_name_length CHECK (char_length(display_name) BETWEEN 2 AND 120),
  CONSTRAINT shifts_role_length CHECK (char_length(role_title) BETWEEN 2 AND 120),
  CONSTRAINT shifts_window_valid CHECK (ends_at > starts_at),
  CONSTRAINT shifts_readiness_valid CHECK (readiness IN ('scheduled', 'ready', 'on_duty', 'stand_down'))
);
CREATE INDEX shifts_tenant_starts_idx ON shifts (tenant_id, starts_at ASC, id ASC);

ALTER TABLE shifts ENABLE ROW LEVEL SECURITY;
ALTER TABLE shifts FORCE ROW LEVEL SECURITY;
CREATE POLICY shifts_tenant_isolation ON shifts
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

CREATE TABLE stock_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  sku text,
  name text NOT NULL,
  unit text NOT NULL DEFAULT 'unit',
  quantity integer NOT NULL DEFAULT 0,
  reorder_threshold integer NOT NULL DEFAULT 0,
  expires_on date,
  location_label text,
  version integer NOT NULL DEFAULT 1,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT stock_items_name_length CHECK (char_length(name) BETWEEN 2 AND 200),
  CONSTRAINT stock_items_unit_length CHECK (char_length(unit) BETWEEN 1 AND 40),
  CONSTRAINT stock_items_quantity_nonnegative CHECK (quantity >= 0),
  CONSTRAINT stock_items_threshold_nonnegative CHECK (reorder_threshold >= 0),
  CONSTRAINT stock_items_version_positive CHECK (version > 0)
);
CREATE INDEX stock_items_tenant_name_idx ON stock_items (tenant_id, name, id);

ALTER TABLE stock_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_items FORCE ROW LEVEL SECURITY;
CREATE POLICY stock_items_tenant_isolation ON stock_items
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

CREATE TABLE stock_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  item_id uuid NOT NULL REFERENCES stock_items (id) ON DELETE CASCADE,
  work_order_id uuid,
  kind text NOT NULL,
  delta integer NOT NULL,
  reason text,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT stock_movements_kind_valid CHECK (kind IN ('receipt', 'issue', 'adjustment', 'distribution', 'return')),
  CONSTRAINT stock_movements_delta_nonzero CHECK (delta <> 0),
  CONSTRAINT stock_movements_reason_length CHECK (reason IS NULL OR char_length(reason) BETWEEN 1 AND 500)
);
CREATE INDEX stock_movements_item_idx ON stock_movements (tenant_id, item_id, created_at DESC, id DESC);

ALTER TABLE stock_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_movements FORCE ROW LEVEL SECURITY;
CREATE POLICY stock_movements_tenant_isolation ON stock_movements
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

CREATE TABLE volunteers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  display_name text NOT NULL,
  contact text NOT NULL,
  certifications jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'registered',
  availability_note text,
  version integer NOT NULL DEFAULT 1,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT volunteers_name_length CHECK (char_length(display_name) BETWEEN 2 AND 120),
  CONSTRAINT volunteers_contact_length CHECK (char_length(contact) BETWEEN 3 AND 250),
  CONSTRAINT volunteers_certs_array CHECK (jsonb_typeof(certifications) = 'array'),
  CONSTRAINT volunteers_status_valid CHECK (status IN ('registered', 'mobilized', 'stand_down', 'inactive')),
  CONSTRAINT volunteers_note_length CHECK (availability_note IS NULL OR char_length(availability_note) BETWEEN 1 AND 1000),
  CONSTRAINT volunteers_version_positive CHECK (version > 0)
);
CREATE INDEX volunteers_tenant_status_idx ON volunteers (tenant_id, status, display_name);

ALTER TABLE volunteers ENABLE ROW LEVEL SECURITY;
ALTER TABLE volunteers FORCE ROW LEVEL SECURITY;
CREATE POLICY volunteers_tenant_isolation ON volunteers
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

CREATE TABLE vulnerable_contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  display_name text NOT NULL,
  parish text,
  contact_enc text NOT NULL,
  legal_basis text NOT NULL,
  evacuation_plan_enc text,
  version integer NOT NULL DEFAULT 1,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT vulnerable_name_length CHECK (char_length(display_name) BETWEEN 2 AND 120),
  CONSTRAINT vulnerable_parish_length CHECK (parish IS NULL OR char_length(parish) BETWEEN 1 AND 120),
  CONSTRAINT vulnerable_basis_length CHECK (char_length(legal_basis) BETWEEN 3 AND 500),
  CONSTRAINT vulnerable_version_positive CHECK (version > 0)
);
CREATE INDEX vulnerable_tenant_parish_idx ON vulnerable_contacts (tenant_id, parish, display_name);

ALTER TABLE vulnerable_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE vulnerable_contacts FORCE ROW LEVEL SECURITY;
CREATE POLICY vulnerable_tenant_isolation ON vulnerable_contacts
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

CREATE TABLE road_closures (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  title text NOT NULL,
  street_label text NOT NULL,
  reason text NOT NULL DEFAULT 'other',
  detour_text text,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  geometry geometry(Point, 4326),
  version integer NOT NULL DEFAULT 1,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT road_closures_title_length CHECK (char_length(title) BETWEEN 3 AND 200),
  CONSTRAINT road_closures_street_length CHECK (char_length(street_label) BETWEEN 2 AND 300),
  CONSTRAINT road_closures_reason_valid CHECK (reason IN ('works', 'event', 'emergency', 'hazard', 'other')),
  CONSTRAINT road_closures_detour_length CHECK (detour_text IS NULL OR char_length(detour_text) BETWEEN 1 AND 2000),
  CONSTRAINT road_closures_window_valid CHECK (ends_at > starts_at),
  CONSTRAINT road_closures_version_positive CHECK (version > 0)
);
CREATE INDEX road_closures_tenant_window_idx ON road_closures (tenant_id, starts_at ASC, id ASC);
CREATE INDEX road_closures_geometry_idx ON road_closures USING GIST (geometry);

ALTER TABLE road_closures ENABLE ROW LEVEL SECURITY;
ALTER TABLE road_closures FORCE ROW LEVEL SECURITY;
CREATE POLICY road_closures_tenant_isolation ON road_closures
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

CREATE TABLE work_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  incident_id uuid REFERENCES incidents (id) ON DELETE SET NULL,
  team_label text,
  status text NOT NULL DEFAULT 'open',
  priority text NOT NULL DEFAULT 'normal',
  scheduled_on date,
  cost_cents integer NOT NULL DEFAULT 0,
  version integer NOT NULL DEFAULT 1,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT work_orders_title_length CHECK (char_length(title) BETWEEN 3 AND 200),
  CONSTRAINT work_orders_body_length CHECK (char_length(description) <= 10000),
  CONSTRAINT work_orders_team_length CHECK (team_label IS NULL OR char_length(team_label) BETWEEN 1 AND 200),
  CONSTRAINT work_orders_status_valid CHECK (status IN ('open', 'scheduled', 'in_progress', 'completed', 'cancelled')),
  CONSTRAINT work_orders_priority_valid CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  CONSTRAINT work_orders_cost_nonnegative CHECK (cost_cents >= 0),
  CONSTRAINT work_orders_version_positive CHECK (version > 0)
);
CREATE INDEX work_orders_tenant_status_idx ON work_orders (tenant_id, status, created_at DESC, id DESC);

ALTER TABLE work_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE work_orders FORCE ROW LEVEL SECURITY;
CREATE POLICY work_orders_tenant_isolation ON work_orders
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

CREATE TABLE incident_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  incident_id uuid NOT NULL UNIQUE REFERENCES incidents (id) ON DELETE CASCADE,
  lessons_learned text NOT NULL DEFAULT '',
  recommendations text NOT NULL DEFAULT '',
  version integer NOT NULL DEFAULT 1,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT incident_reports_lessons_length CHECK (char_length(lessons_learned) <= 10000),
  CONSTRAINT incident_reports_recommendations_length CHECK (char_length(recommendations) <= 10000),
  CONSTRAINT incident_reports_version_positive CHECK (version > 0)
);

ALTER TABLE incident_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE incident_reports FORCE ROW LEVEL SECURITY;
CREATE POLICY incident_reports_tenant_isolation ON incident_reports
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

CREATE TABLE incident_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  incident_id uuid NOT NULL REFERENCES incidents (id) ON DELETE CASCADE,
  storage_key text NOT NULL,
  content_type text NOT NULL,
  size_bytes integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT incident_photos_key_length CHECK (char_length(storage_key) BETWEEN 3 AND 500),
  CONSTRAINT incident_photos_type_valid CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp')),
  CONSTRAINT incident_photos_size_range CHECK (size_bytes BETWEEN 1 AND 5242880)
);
CREATE INDEX incident_photos_incident_idx ON incident_photos (tenant_id, incident_id, created_at DESC);

ALTER TABLE incident_photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE incident_photos FORCE ROW LEVEL SECURITY;
CREATE POLICY incident_photos_tenant_isolation ON incident_photos
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
