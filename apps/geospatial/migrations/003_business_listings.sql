-- Business directory: municipal suppliers and service providers (yellow pages).
CREATE TABLE business_listings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  name text NOT NULL,
  category text NOT NULL,
  description text NOT NULL,
  address text,
  parish text,
  phone text,
  email text,
  website text,
  geometry geometry(Point, 4326) NOT NULL,
  status text NOT NULL DEFAULT 'draft',
  publish_at timestamptz,
  version integer NOT NULL DEFAULT 1,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT business_listings_name_length CHECK (char_length(name) BETWEEN 2 AND 200),
  CONSTRAINT business_listings_category_valid CHECK (
    category IN ('restaurant', 'cafe', 'retail', 'repair', 'construction',
                 'professional', 'health', 'education', 'transport', 'other')
  ),
  CONSTRAINT business_listings_description_length CHECK (char_length(description) BETWEEN 3 AND 5000),
  CONSTRAINT business_listings_address_length CHECK (
    address IS NULL OR char_length(address) <= 300
  ),
  CONSTRAINT business_listings_parish_length CHECK (
    parish IS NULL OR char_length(parish) <= 100
  ),
  CONSTRAINT business_listings_phone_length CHECK (
    phone IS NULL OR char_length(phone) <= 50
  ),
  CONSTRAINT business_listings_email_length CHECK (
    email IS NULL OR char_length(email) <= 200
  ),
  CONSTRAINT business_listings_website_length CHECK (
    website IS NULL OR char_length(website) <= 500
  ),
  CONSTRAINT business_listings_status_valid CHECK (
    status IN ('draft', 'published', 'archived')
  ),
  CONSTRAINT business_listings_version_positive CHECK (version > 0),
  CONSTRAINT business_listings_publish_at_required_when_published CHECK (
    status <> 'published' OR publish_at IS NOT NULL
  )
);
CREATE INDEX business_listings_geometry_idx ON business_listings USING GIST (geometry);
CREATE INDEX business_listings_tenant_created_idx
  ON business_listings (tenant_id, created_at DESC, id DESC);
CREATE INDEX business_listings_public_idx
  ON business_listings (tenant_id, publish_at DESC, id)
  WHERE status = 'published';
CREATE INDEX business_listings_category_idx
  ON business_listings (tenant_id, category)
  WHERE status = 'published';
CREATE INDEX business_listings_parish_idx
  ON business_listings (tenant_id, parish)
  WHERE status = 'published';

ALTER TABLE business_listings ENABLE ROW LEVEL SECURITY;
ALTER TABLE business_listings FORCE ROW LEVEL SECURITY;
CREATE POLICY business_listings_tenant_isolation ON business_listings
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
