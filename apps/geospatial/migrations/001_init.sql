-- Geospatial bounded context. PostGIS is installed in the database by the
-- infrastructure bootstrap; every tenant-owned table is RLS-protected.

CREATE TABLE layers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  slug text NOT NULL,
  name text NOT NULL,
  category text NOT NULL DEFAULT 'operational',
  description text,
  geometry_type text,
  feature_count integer NOT NULL DEFAULT 0,
  bbox_xmin double precision,
  bbox_ymin double precision,
  bbox_xmax double precision,
  bbox_ymax double precision,
  version integer NOT NULL DEFAULT 1,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT layers_slug_format CHECK (slug ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?$'),
  CONSTRAINT layers_category_valid CHECK (category IN ('operational', 'risk', 'territorial', 'reference')),
  CONSTRAINT layers_tenant_slug_unique UNIQUE (tenant_id, slug),
  CONSTRAINT layers_tenant_id_unique UNIQUE (tenant_id, id),
  CONSTRAINT layers_bbox_complete CHECK (
    (bbox_xmin IS NULL AND bbox_ymin IS NULL AND bbox_xmax IS NULL AND bbox_ymax IS NULL)
    OR (bbox_xmin IS NOT NULL AND bbox_ymin IS NOT NULL AND bbox_xmax IS NOT NULL AND bbox_ymax IS NOT NULL)
  )
);
CREATE INDEX layers_tenant_updated_idx ON layers (tenant_id, updated_at DESC, id DESC);

CREATE TABLE import_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  layer_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'queued',
  source_name text NOT NULL,
  spool_path text NOT NULL,
  checksum_sha256 text NOT NULL,
  bytes bigint NOT NULL,
  total_features integer,
  imported_features integer NOT NULL DEFAULT 0,
  rejected_features integer NOT NULL DEFAULT 0,
  error_summary text,
  started_at timestamptz,
  completed_at timestamptz,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT import_jobs_status_valid CHECK (status IN ('queued', 'running', 'completed', 'failed')),
  CONSTRAINT import_jobs_tenant_layer_fk FOREIGN KEY (tenant_id, layer_id)
    REFERENCES layers (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT import_jobs_tenant_id_unique UNIQUE (tenant_id, id)
);
CREATE INDEX import_jobs_tenant_created_idx ON import_jobs (tenant_id, created_at DESC);

CREATE TABLE layer_features (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  layer_id uuid NOT NULL,
  import_job_id uuid NOT NULL,
  geometry geometry(Geometry, 4326) NOT NULL,
  properties jsonb NOT NULL DEFAULT '{}'::jsonb,
  source_feature_id text,
  imported_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT layer_features_tenant_layer_fk FOREIGN KEY (tenant_id, layer_id)
    REFERENCES layers (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT layer_features_tenant_job_fk FOREIGN KEY (tenant_id, import_job_id)
    REFERENCES import_jobs (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX layer_features_geometry_idx ON layer_features USING GIST (geometry);
CREATE INDEX layer_features_tenant_layer_idx ON layer_features (tenant_id, layer_id);
CREATE INDEX layer_features_job_idx ON layer_features (import_job_id);

CREATE TABLE outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  event_type text NOT NULL,
  payload jsonb NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  attempts integer NOT NULL DEFAULT 0,
  last_error text
);
CREATE INDEX geospatial_outbox_unpublished_idx ON outbox (occurred_at) WHERE published_at IS NULL;

ALTER TABLE layers ENABLE ROW LEVEL SECURITY;
ALTER TABLE layers FORCE ROW LEVEL SECURITY;
CREATE POLICY layers_tenant_isolation ON layers
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE import_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE import_jobs FORCE ROW LEVEL SECURITY;
CREATE POLICY import_jobs_tenant_isolation ON import_jobs
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE layer_features ENABLE ROW LEVEL SECURITY;
ALTER TABLE layer_features FORCE ROW LEVEL SECURITY;
CREATE POLICY layer_features_tenant_isolation ON layer_features
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE outbox FORCE ROW LEVEL SECURITY;
CREATE POLICY outbox_tenant_isolation ON outbox
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY outbox_relay_select ON outbox FOR SELECT TO civitas_relay USING (true);
CREATE POLICY outbox_relay_update ON outbox FOR UPDATE TO civitas_relay USING (true) WITH CHECK (true);
GRANT SELECT, UPDATE ON outbox TO civitas_relay;
