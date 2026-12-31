-- Balcão Único (Lote 7): versioned service forms, citizen requests with
-- drafts/messages, appointments, payment references, complaints and CSAT.

CREATE TABLE service_forms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  service_key text NOT NULL,
  title text NOT NULL,
  version integer NOT NULL DEFAULT 1,
  fields jsonb NOT NULL DEFAULT '[]'::jsonb,
  sla_days integer NOT NULL DEFAULT 30,
  active boolean NOT NULL DEFAULT true,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT service_forms_version_positive CHECK (version > 0),
  CONSTRAINT service_forms_sla_valid CHECK (sla_days BETWEEN 1 AND 365),
  CONSTRAINT service_forms_tenant_key_version_unique UNIQUE (tenant_id, service_key, version)
);
CREATE INDEX service_forms_tenant_key_idx ON service_forms (tenant_id, service_key, version DESC);

CREATE TABLE service_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  code text NOT NULL,
  form_id uuid REFERENCES service_forms (id) ON DELETE SET NULL,
  form_version integer,
  service_key text NOT NULL,
  subject text NOT NULL,
  citizen_name text NOT NULL,
  citizen_email text NOT NULL,
  representation jsonb,
  answers jsonb NOT NULL DEFAULT '{}'::jsonb,
  attachment_document_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'submitted',
  is_draft boolean NOT NULL DEFAULT false,
  draft_token_hash text,
  answer text,
  legal_deadline_at timestamptz NOT NULL DEFAULT (now() + interval '30 days'),
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT service_requests_status_valid CHECK (
    status IN ('submitted', 'in_review', 'missing_info', 'answered', 'concluded', 'rejected')
  ),
  CONSTRAINT service_requests_tenant_code_unique UNIQUE (tenant_id, code)
);
CREATE INDEX service_requests_tenant_idx
  ON service_requests (tenant_id, created_at DESC, id DESC);
CREATE INDEX service_requests_email_idx
  ON service_requests (tenant_id, citizen_email);

CREATE TABLE service_request_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  request_id uuid NOT NULL REFERENCES service_requests (id) ON DELETE CASCADE,
  author_kind text NOT NULL,
  body text NOT NULL,
  deadline_at timestamptz,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT service_request_messages_kind_valid CHECK (author_kind IN ('citizen', 'staff'))
);
CREATE INDEX service_request_messages_request_idx
  ON service_request_messages (request_id, created_at ASC, id ASC);

CREATE TABLE appointment_services (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  name text NOT NULL,
  location text NOT NULL,
  slot_minutes integer NOT NULL DEFAULT 30,
  active boolean NOT NULL DEFAULT true,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT appointment_services_slot_valid CHECK (slot_minutes BETWEEN 5 AND 240)
);

CREATE TABLE appointment_bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  code text NOT NULL,
  service_id uuid NOT NULL REFERENCES appointment_services (id) ON DELETE CASCADE,
  citizen_name text NOT NULL,
  citizen_email text NOT NULL,
  starts_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'booked',
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT appointment_bookings_status_valid CHECK (
    status IN ('booked', 'checked_in', 'completed', 'cancelled', 'no_show')
  ),
  CONSTRAINT appointment_bookings_tenant_code_unique UNIQUE (tenant_id, code)
);
CREATE INDEX appointment_bookings_service_time_idx
  ON appointment_bookings (tenant_id, service_id, starts_at);

CREATE TABLE payment_references (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  entity text NOT NULL,
  reference text NOT NULL,
  description text NOT NULL,
  amount_cents bigint NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  citizen_email text,
  service_request_id uuid REFERENCES service_requests (id) ON DELETE SET NULL,
  paid_at timestamptz,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT payment_references_status_valid CHECK (
    status IN ('pending', 'paid', 'failed', 'cancelled')
  ),
  CONSTRAINT payment_references_amount_positive CHECK (amount_cents > 0),
  CONSTRAINT payment_references_tenant_ref_unique UNIQUE (tenant_id, entity, reference)
);
CREATE INDEX payment_references_tenant_idx
  ON payment_references (tenant_id, created_at DESC, id DESC);

CREATE TABLE citizen_complaints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  code text NOT NULL,
  kind text NOT NULL,
  subject text NOT NULL,
  body text NOT NULL,
  organizational_unit text NOT NULL,
  citizen_name text,
  citizen_email text,
  status text NOT NULL DEFAULT 'received',
  answer text,
  sla_deadline_at timestamptz NOT NULL DEFAULT (now() + interval '30 days'),
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT citizen_complaints_kind_valid CHECK (
    kind IN ('complaint', 'suggestion', 'compliment')
  ),
  CONSTRAINT citizen_complaints_status_valid CHECK (
    status IN ('received', 'in_review', 'answered', 'concluded')
  ),
  CONSTRAINT citizen_complaints_tenant_code_unique UNIQUE (tenant_id, code)
);
CREATE INDEX citizen_complaints_tenant_idx
  ON citizen_complaints (tenant_id, created_at DESC, id DESC);

CREATE TABLE csat_responses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  subject_type text NOT NULL,
  subject_id uuid NOT NULL,
  score integer NOT NULL,
  comment text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT csat_responses_type_valid CHECK (subject_type IN ('incident', 'service_request')),
  CONSTRAINT csat_responses_score_valid CHECK (score BETWEEN 1 AND 5)
);
CREATE INDEX csat_responses_tenant_idx ON csat_responses (tenant_id, created_at DESC);

ALTER TABLE service_forms ENABLE ROW LEVEL SECURITY;
ALTER TABLE service_forms FORCE ROW LEVEL SECURITY;
CREATE POLICY service_forms_tenant_isolation ON service_forms
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE service_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE service_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY service_requests_tenant_isolation ON service_requests
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE service_request_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE service_request_messages FORCE ROW LEVEL SECURITY;
CREATE POLICY service_request_messages_tenant_isolation ON service_request_messages
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE appointment_services ENABLE ROW LEVEL SECURITY;
ALTER TABLE appointment_services FORCE ROW LEVEL SECURITY;
CREATE POLICY appointment_services_tenant_isolation ON appointment_services
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE appointment_bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE appointment_bookings FORCE ROW LEVEL SECURITY;
CREATE POLICY appointment_bookings_tenant_isolation ON appointment_bookings
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE payment_references ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_references FORCE ROW LEVEL SECURITY;
CREATE POLICY payment_references_tenant_isolation ON payment_references
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE citizen_complaints ENABLE ROW LEVEL SECURITY;
ALTER TABLE citizen_complaints FORCE ROW LEVEL SECURITY;
CREATE POLICY citizen_complaints_tenant_isolation ON citizen_complaints
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE csat_responses ENABLE ROW LEVEL SECURITY;
ALTER TABLE csat_responses FORCE ROW LEVEL SECURITY;
CREATE POLICY csat_responses_tenant_isolation ON csat_responses
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
