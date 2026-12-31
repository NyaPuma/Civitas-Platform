-- Domain 8 vertical registries: social, housing, education, culture,
-- associations, health, tourism routes, commerce, investors, cemeteries.

CREATE TABLE social_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  code text NOT NULL,
  beneficiary_name text NOT NULL,
  contact_email text NOT NULL,
  household_size integer NOT NULL,
  parish text NOT NULL,
  benefit_type text NOT NULL,
  description_enc text NOT NULL,
  legal_basis text NOT NULL DEFAULT 'Apoio social municipal (consentimento e interesse público)',
  assigned_unit text,
  status text NOT NULL DEFAULT 'received',
  version integer NOT NULL DEFAULT 1,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT social_cases_status_valid CHECK (
    status IN ('received', 'in_review', 'approved', 'rejected', 'concluded')
  ),
  CONSTRAINT social_cases_tenant_code_unique UNIQUE (tenant_id, code)
);
CREATE INDEX social_cases_tenant_idx ON social_cases (tenant_id, created_at DESC, id DESC);

CREATE TABLE housing_properties (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  reference text NOT NULL,
  typology text NOT NULL,
  parish text NOT NULL,
  address text NOT NULL,
  monthly_rent_cents bigint NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'available',
  notes text,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT housing_properties_status_valid CHECK (
    status IN ('available', 'occupied', 'maintenance')
  ),
  CONSTRAINT housing_properties_tenant_ref_unique UNIQUE (tenant_id, reference)
);

CREATE TABLE housing_applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  code text NOT NULL,
  applicant_name text NOT NULL,
  email text NOT NULL,
  household_size integer NOT NULL,
  monthly_income_cents bigint NOT NULL DEFAULT 0,
  desired_typology text NOT NULL,
  notes text,
  status text NOT NULL DEFAULT 'received',
  property_id uuid REFERENCES housing_properties (id) ON DELETE SET NULL,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT housing_applications_status_valid CHECK (
    status IN ('received', 'waiting', 'approved', 'rejected', 'housed')
  ),
  CONSTRAINT housing_applications_tenant_code_unique UNIQUE (tenant_id, code)
);
CREATE INDEX housing_applications_order_idx
  ON housing_applications (tenant_id, monthly_income_cents ASC, created_at ASC);

CREATE TABLE education_enrolments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  code text NOT NULL,
  child_name text NOT NULL,
  guardian_name text NOT NULL,
  guardian_email text NOT NULL,
  school text NOT NULL,
  level text NOT NULL,
  meal_plan boolean NOT NULL DEFAULT false,
  transport boolean NOT NULL DEFAULT false,
  allergies text,
  activity_name text,
  status text NOT NULL DEFAULT 'received',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT education_enrolments_status_valid CHECK (
    status IN ('received', 'confirmed', 'rejected')
  ),
  CONSTRAINT education_enrolments_tenant_code_unique UNIQUE (tenant_id, code)
);

CREATE TABLE education_meals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  school text NOT NULL,
  meal_date date NOT NULL,
  menu_text text NOT NULL,
  allergen_notes text,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT education_meals_tenant_school_date_unique UNIQUE (tenant_id, school, meal_date)
);
CREATE INDEX education_meals_date_idx ON education_meals (tenant_id, meal_date DESC);

CREATE TABLE culture_spaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  name text NOT NULL,
  kind text NOT NULL,
  capacity integer NOT NULL,
  location text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT culture_spaces_kind_valid CHECK (kind IN ('library', 'theatre', 'sports', 'other'))
);

CREATE TABLE culture_bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  code text NOT NULL,
  space_id uuid NOT NULL REFERENCES culture_spaces (id) ON DELETE CASCADE,
  citizen_name text NOT NULL,
  citizen_email text NOT NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  purpose text NOT NULL,
  status text NOT NULL DEFAULT 'requested',
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT culture_bookings_status_valid CHECK (
    status IN ('requested', 'confirmed', 'cancelled', 'rejected')
  ),
  CONSTRAINT culture_bookings_window CHECK (ends_at > starts_at),
  CONSTRAINT culture_bookings_tenant_code_unique UNIQUE (tenant_id, code)
);
CREATE INDEX culture_bookings_space_time_idx
  ON culture_bookings (tenant_id, space_id, starts_at);

CREATE TABLE library_books (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  title text NOT NULL,
  author text NOT NULL,
  isbn text,
  copies integer NOT NULL DEFAULT 1,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE library_loans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  book_id uuid NOT NULL REFERENCES library_books (id) ON DELETE CASCADE,
  borrower_name text NOT NULL,
  borrower_email text NOT NULL,
  borrowed_at timestamptz NOT NULL DEFAULT now(),
  due_at timestamptz NOT NULL DEFAULT (now() + interval '21 days'),
  returned_at timestamptz,
  created_by uuid NOT NULL
);
CREATE INDEX library_loans_book_idx ON library_loans (tenant_id, book_id, returned_at);

CREATE TABLE associations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  name text NOT NULL,
  kind text NOT NULL,
  parish text NOT NULL,
  contact_email text NOT NULL,
  description text NOT NULL DEFAULT '',
  active boolean NOT NULL DEFAULT true,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE association_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  code text NOT NULL,
  association_name text NOT NULL,
  applicant_name text NOT NULL,
  applicant_email text NOT NULL,
  purpose text NOT NULL,
  amount_cents bigint NOT NULL,
  status text NOT NULL DEFAULT 'received',
  accountability_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT association_grants_status_valid CHECK (
    status IN ('received', 'in_review', 'approved', 'rejected', 'accounted')
  ),
  CONSTRAINT association_grants_tenant_code_unique UNIQUE (tenant_id, code)
);

CREATE TABLE pharmacy_duty (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  pharmacy_name text NOT NULL,
  address text NOT NULL,
  parish text NOT NULL,
  phone text,
  duty_date date NOT NULL,
  note text,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pharmacy_duty_date_idx ON pharmacy_duty (tenant_id, duty_date DESC);

CREATE TABLE health_campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  title text NOT NULL,
  description text NOT NULL,
  location text NOT NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  target_audience text,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT health_campaigns_window CHECK (ends_at >= starts_at)
);

CREATE TABLE campaign_registrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  campaign_id uuid NOT NULL REFERENCES health_campaigns (id) ON DELETE CASCADE,
  citizen_name text NOT NULL,
  citizen_email text NOT NULL,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE tourism_routes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  title text NOT NULL,
  description text NOT NULL,
  parish text NOT NULL,
  distance_metres integer NOT NULL,
  duration_minutes integer NOT NULL,
  gpx_text text NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE commerce_listings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  address text NOT NULL,
  zone text NOT NULL,
  area_square_metres integer NOT NULL,
  rent_cents bigint,
  description text NOT NULL DEFAULT '',
  contact text,
  available boolean NOT NULL DEFAULT true,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE stall_licences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  code text NOT NULL,
  holder_name text NOT NULL,
  market_zone text NOT NULL,
  stall_number text NOT NULL,
  starts_on date NOT NULL,
  ends_on date NOT NULL,
  status text NOT NULL DEFAULT 'active',
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT stall_licences_status_valid CHECK (status IN ('active', 'suspended', 'expired')),
  CONSTRAINT stall_licences_window CHECK (ends_on >= starts_on),
  CONSTRAINT stall_licences_tenant_code_unique UNIQUE (tenant_id, code)
);

CREATE TABLE investor_interests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  company_name text NOT NULL,
  contact_name text NOT NULL,
  contact_email text NOT NULL,
  sector text NOT NULL,
  zone_interest text,
  notes text,
  status text NOT NULL DEFAULT 'received',
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE cemetery_plots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  plot_ref text NOT NULL,
  zone text NOT NULL,
  kind text NOT NULL,
  status text NOT NULL DEFAULT 'free',
  deceased_name text,
  holder_name text,
  concession_expires_on date,
  notes text,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT cemetery_plots_kind_valid CHECK (kind IN ('grave', 'mausoleum', 'niche')),
  CONSTRAINT cemetery_plots_status_valid CHECK (status IN ('free', 'occupied', 'conceded')),
  CONSTRAINT cemetery_plots_tenant_ref_unique UNIQUE (tenant_id, plot_ref)
);
CREATE INDEX cemetery_plots_search_idx
  ON cemetery_plots (tenant_id, deceased_name, holder_name);

ALTER TABLE social_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE social_cases FORCE ROW LEVEL SECURITY;
CREATE POLICY social_cases_tenant_isolation ON social_cases
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE housing_properties ENABLE ROW LEVEL SECURITY;
ALTER TABLE housing_properties FORCE ROW LEVEL SECURITY;
CREATE POLICY housing_properties_tenant_isolation ON housing_properties
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE housing_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE housing_applications FORCE ROW LEVEL SECURITY;
CREATE POLICY housing_applications_tenant_isolation ON housing_applications
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE education_enrolments ENABLE ROW LEVEL SECURITY;
ALTER TABLE education_enrolments FORCE ROW LEVEL SECURITY;
CREATE POLICY education_enrolments_tenant_isolation ON education_enrolments
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE education_meals ENABLE ROW LEVEL SECURITY;
ALTER TABLE education_meals FORCE ROW LEVEL SECURITY;
CREATE POLICY education_meals_tenant_isolation ON education_meals
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE culture_spaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE culture_spaces FORCE ROW LEVEL SECURITY;
CREATE POLICY culture_spaces_tenant_isolation ON culture_spaces
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE culture_bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE culture_bookings FORCE ROW LEVEL SECURITY;
CREATE POLICY culture_bookings_tenant_isolation ON culture_bookings
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE library_books ENABLE ROW LEVEL SECURITY;
ALTER TABLE library_books FORCE ROW LEVEL SECURITY;
CREATE POLICY library_books_tenant_isolation ON library_books
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE library_loans ENABLE ROW LEVEL SECURITY;
ALTER TABLE library_loans FORCE ROW LEVEL SECURITY;
CREATE POLICY library_loans_tenant_isolation ON library_loans
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE associations ENABLE ROW LEVEL SECURITY;
ALTER TABLE associations FORCE ROW LEVEL SECURITY;
CREATE POLICY associations_tenant_isolation ON associations
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE association_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE association_grants FORCE ROW LEVEL SECURITY;
CREATE POLICY association_grants_tenant_isolation ON association_grants
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE pharmacy_duty ENABLE ROW LEVEL SECURITY;
ALTER TABLE pharmacy_duty FORCE ROW LEVEL SECURITY;
CREATE POLICY pharmacy_duty_tenant_isolation ON pharmacy_duty
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE health_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE health_campaigns FORCE ROW LEVEL SECURITY;
CREATE POLICY health_campaigns_tenant_isolation ON health_campaigns
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE campaign_registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE campaign_registrations FORCE ROW LEVEL SECURITY;
CREATE POLICY campaign_registrations_tenant_isolation ON campaign_registrations
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE tourism_routes ENABLE ROW LEVEL SECURITY;
ALTER TABLE tourism_routes FORCE ROW LEVEL SECURITY;
CREATE POLICY tourism_routes_tenant_isolation ON tourism_routes
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE commerce_listings ENABLE ROW LEVEL SECURITY;
ALTER TABLE commerce_listings FORCE ROW LEVEL SECURITY;
CREATE POLICY commerce_listings_tenant_isolation ON commerce_listings
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE stall_licences ENABLE ROW LEVEL SECURITY;
ALTER TABLE stall_licences FORCE ROW LEVEL SECURITY;
CREATE POLICY stall_licences_tenant_isolation ON stall_licences
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE investor_interests ENABLE ROW LEVEL SECURITY;
ALTER TABLE investor_interests FORCE ROW LEVEL SECURITY;
CREATE POLICY investor_interests_tenant_isolation ON investor_interests
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE cemetery_plots ENABLE ROW LEVEL SECURITY;
ALTER TABLE cemetery_plots FORCE ROW LEVEL SECURITY;
CREATE POLICY cemetery_plots_tenant_isolation ON cemetery_plots
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
