-- Job postings: municipal employment opportunities.
CREATE TABLE job_postings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  title text NOT NULL,
  department text NOT NULL,
  description text NOT NULL,
  requirements text,
  location text,
  employment_type text NOT NULL,
  status text NOT NULL DEFAULT 'draft',
  publish_at timestamptz,
  application_deadline timestamptz NOT NULL,
  version integer NOT NULL DEFAULT 1,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT job_postings_title_length CHECK (char_length(title) BETWEEN 3 AND 200),
  CONSTRAINT job_postings_department_length CHECK (char_length(department) BETWEEN 2 AND 200),
  CONSTRAINT job_postings_description_length CHECK (char_length(description) BETWEEN 3 AND 20000),
  CONSTRAINT job_postings_requirements_length CHECK (
    requirements IS NULL OR char_length(requirements) <= 10000
  ),
  CONSTRAINT job_postings_location_length CHECK (
    location IS NULL OR char_length(location) <= 200
  ),
  CONSTRAINT job_postings_employment_type_valid CHECK (
    employment_type IN ('full_time', 'part_time', 'contract', 'internship', 'temporary')
  ),
  CONSTRAINT job_postings_status_valid CHECK (
    status IN ('draft', 'published', 'closed')
  ),
  CONSTRAINT job_postings_version_positive CHECK (version > 0),
  CONSTRAINT job_postings_publish_at_required_when_published CHECK (
    status <> 'published' OR publish_at IS NOT NULL
  )
);
CREATE INDEX job_postings_tenant_created_idx
  ON job_postings (tenant_id, created_at DESC, id DESC);
CREATE INDEX job_postings_public_idx
  ON job_postings (tenant_id, publish_at DESC, id)
  WHERE status = 'published';

ALTER TABLE job_postings ENABLE ROW LEVEL SECURITY;
ALTER TABLE job_postings FORCE ROW LEVEL SECURITY;
CREATE POLICY job_postings_tenant_isolation ON job_postings
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
