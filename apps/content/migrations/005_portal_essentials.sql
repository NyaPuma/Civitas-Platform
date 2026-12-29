-- Portal essentials: civil-protection banner fields on notices, immutable
-- edict archive (hash + frozen timestamps), event parish/accessibility,
-- public FAQ, alert subscriptions (GDPR consent) and municipal service status.
ALTER TABLE notices ADD COLUMN affected_area text;
ALTER TABLE notices ADD COLUMN guidance text;
ALTER TABLE notices ADD COLUMN archived_at timestamptz;
ALTER TABLE notices ADD COLUMN archive_hash text;
ALTER TABLE notices ADD CONSTRAINT notices_affected_area_length
  CHECK (affected_area IS NULL OR char_length(affected_area) BETWEEN 1 AND 200);
ALTER TABLE notices ADD CONSTRAINT notices_guidance_length
  CHECK (guidance IS NULL OR char_length(guidance) BETWEEN 1 AND 2000);
ALTER TABLE notices ADD CONSTRAINT notices_archive_hash_format
  CHECK (archive_hash IS NULL OR archive_hash ~ '^[0-9a-f]{64}$');

ALTER TABLE events ADD COLUMN parish text;
ALTER TABLE events ADD COLUMN accessibility text;
ALTER TABLE events ADD CONSTRAINT events_parish_length
  CHECK (parish IS NULL OR char_length(parish) BETWEEN 1 AND 120);
ALTER TABLE events ADD CONSTRAINT events_accessibility_length
  CHECK (accessibility IS NULL OR char_length(accessibility) BETWEEN 1 AND 500);

CREATE TABLE faqs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  question text NOT NULL,
  answer text NOT NULL,
  category text NOT NULL DEFAULT 'general',
  sort_order integer NOT NULL DEFAULT 0,
  published boolean NOT NULL DEFAULT false,
  version integer NOT NULL DEFAULT 1,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT faqs_question_length CHECK (char_length(question) BETWEEN 3 AND 300),
  CONSTRAINT faqs_answer_length CHECK (char_length(answer) BETWEEN 3 AND 10000),
  CONSTRAINT faqs_category_length CHECK (char_length(category) BETWEEN 1 AND 60),
  CONSTRAINT faqs_sort_order_range CHECK (sort_order BETWEEN 0 AND 100000),
  CONSTRAINT faqs_version_positive CHECK (version > 0)
);
CREATE INDEX faqs_tenant_category_idx ON faqs (tenant_id, category, sort_order, id);
CREATE INDEX faqs_public_idx ON faqs (tenant_id, sort_order, id) WHERE published;

ALTER TABLE faqs ENABLE ROW LEVEL SECURITY;
ALTER TABLE faqs FORCE ROW LEVEL SECURITY;
CREATE POLICY faqs_tenant_isolation ON faqs
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

CREATE TABLE alert_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  email text NOT NULL,
  parish text,
  topics jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'active',
  consent_at timestamptz NOT NULL DEFAULT now(),
  unsubscribe_token uuid NOT NULL DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT alert_subscriptions_email_format CHECK (position('@' IN email) > 1),
  CONSTRAINT alert_subscriptions_email_length CHECK (char_length(email) BETWEEN 5 AND 254),
  CONSTRAINT alert_subscriptions_parish_length
    CHECK (parish IS NULL OR char_length(parish) BETWEEN 1 AND 120),
  CONSTRAINT alert_subscriptions_topics_array CHECK (jsonb_typeof(topics) = 'array'),
  CONSTRAINT alert_subscriptions_status_valid CHECK (status IN ('active', 'unsubscribed')),
  CONSTRAINT alert_subscriptions_tenant_email_parish_unique UNIQUE (tenant_id, email, parish)
);
CREATE INDEX alert_subscriptions_tenant_status_idx ON alert_subscriptions (tenant_id, status, id);

ALTER TABLE alert_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE alert_subscriptions FORCE ROW LEVEL SECURITY;
CREATE POLICY alert_subscriptions_tenant_isolation ON alert_subscriptions
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

CREATE TABLE service_status_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  service_key text NOT NULL,
  label text NOT NULL,
  status text NOT NULL DEFAULT 'ok',
  note text,
  version integer NOT NULL DEFAULT 1,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT service_status_tenant_key_unique UNIQUE (tenant_id, service_key),
  CONSTRAINT service_status_key_format CHECK (service_key ~ '^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$'),
  CONSTRAINT service_status_label_length CHECK (char_length(label) BETWEEN 2 AND 120),
  CONSTRAINT service_status_status_valid CHECK (
    status IN ('ok', 'degraded', 'outage', 'maintenance', 'planned')
  ),
  CONSTRAINT service_status_note_length
    CHECK (note IS NULL OR char_length(note) BETWEEN 1 AND 1000),
  CONSTRAINT service_status_version_positive CHECK (version > 0)
);
CREATE INDEX service_status_tenant_idx ON service_status_reports (tenant_id, service_key);

ALTER TABLE service_status_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE service_status_reports FORCE ROW LEVEL SECURITY;
CREATE POLICY service_status_tenant_isolation ON service_status_reports
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
