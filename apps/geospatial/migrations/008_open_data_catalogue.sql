-- Tenant-owned open-data catalogue metadata and its geospatial source relation.
-- The export table is additive storage for a later task; no export behaviour is
-- introduced by this migration.

-- Keep JSONB metadata constraints aligned with the bounded contract schemas.
CREATE FUNCTION open_data_string_array_valid(
  value jsonb,
  min_items integer,
  max_items integer,
  allowed_values text[] DEFAULT NULL
) RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  element jsonb;
  text_value text;
BEGIN
  IF value IS NULL THEN
    RETURN false;
  END IF;
  IF jsonb_typeof(value) <> 'array' THEN
    RETURN false;
  END IF;
  IF jsonb_array_length(value) < min_items
     OR jsonb_array_length(value) > max_items THEN
    RETURN false;
  END IF;
  IF (SELECT count(DISTINCT elements.value #>> '{}')
      FROM jsonb_array_elements(value) AS elements) <> jsonb_array_length(value) THEN
    RETURN false;
  END IF;
  FOR element IN
    SELECT elements.value FROM jsonb_array_elements(value) AS elements
  LOOP
    IF jsonb_typeof(element) <> 'string' THEN
      RETURN false;
    END IF;
    text_value := element #>> '{}';
    IF length(text_value) < 1
       OR length(text_value) > 100
       OR text_value <> btrim(text_value) THEN
      RETURN false;
    END IF;
    IF allowed_values IS NOT NULL
       AND NOT (text_value = ANY(allowed_values)) THEN
      RETURN false;
    END IF;
  END LOOP;
  RETURN true;
END;
$$;

CREATE FUNCTION open_data_provenance_valid(value jsonb) RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
STRICT
AS $$
DECLARE
  provenance_entry record;
  text_value text;
  entry_count integer;
BEGIN
  IF jsonb_typeof(value) = 'string' THEN
    text_value := value #>> '{}';
    RETURN length(text_value) BETWEEN 1 AND 2000
      AND text_value = btrim(text_value);
  END IF;
  IF jsonb_typeof(value) <> 'object' THEN
    RETURN false;
  END IF;
  SELECT count(*) INTO entry_count FROM jsonb_object_keys(value);
  IF entry_count < 1 OR entry_count > 20 THEN
    RETURN false;
  END IF;
  FOR provenance_entry IN SELECT * FROM jsonb_each(value) LOOP
    IF length(provenance_entry.key) < 1
       OR length(provenance_entry.key) > 100 THEN
      RETURN false;
    END IF;
    IF jsonb_typeof(provenance_entry.value) <> 'string' THEN
      RETURN false;
    END IF;
    text_value := provenance_entry.value #>> '{}';
    IF length(text_value) < 1
       OR length(text_value) > 2000
       OR text_value <> btrim(text_value) THEN
      RETURN false;
    END IF;
  END LOOP;
  RETURN true;
END;
$$;

CREATE TABLE open_data_datasets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  slug text NOT NULL,
  title text NOT NULL,
  description text,
  keywords jsonb NOT NULL DEFAULT '[]'::jsonb,
  categories jsonb NOT NULL DEFAULT '[]'::jsonb,
  publisher text,
  contact text,
  bbox_xmin double precision,
  bbox_ymin double precision,
  bbox_xmax double precision,
  bbox_ymax double precision,
  temporal_start timestamptz,
  temporal_end timestamptz,
  licence text NOT NULL,
  update_frequency text NOT NULL,
  formats jsonb NOT NULL DEFAULT '["geojson"]'::jsonb,
  format text NOT NULL DEFAULT 'geojson',
  publication_date timestamptz,
  modification_date timestamptz,
  provenance jsonb,
  allowed_properties jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'draft',
  version integer NOT NULL DEFAULT 1,
  published_at timestamptz,
  withdrawn_at timestamptz,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT open_data_datasets_slug_format CHECK (slug ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?$'),
  CONSTRAINT open_data_datasets_slug_length CHECK (char_length(slug) BETWEEN 1 AND 80),
  CONSTRAINT open_data_datasets_title_length CHECK (char_length(title) BETWEEN 1 AND 200),
  CONSTRAINT open_data_datasets_description_length CHECK (description IS NULL OR char_length(description) <= 5000),
  CONSTRAINT open_data_datasets_keywords_valid CHECK (open_data_string_array_valid(keywords, 0, 50, NULL::text[])),
  CONSTRAINT open_data_datasets_categories_valid CHECK (open_data_string_array_valid(categories, 0, 50, NULL::text[])),
  CONSTRAINT open_data_datasets_publisher_valid CHECK (
    publisher IS NULL OR (char_length(publisher) BETWEEN 1 AND 200 AND publisher = btrim(publisher))
  ),
  CONSTRAINT open_data_datasets_contact_valid CHECK (
    contact IS NULL OR (char_length(contact) BETWEEN 1 AND 320 AND contact = btrim(contact))
  ),
  CONSTRAINT open_data_datasets_bbox_complete CHECK (
    (bbox_xmin IS NULL AND bbox_ymin IS NULL AND bbox_xmax IS NULL AND bbox_ymax IS NULL)
    OR (bbox_xmin IS NOT NULL AND bbox_ymin IS NOT NULL AND bbox_xmax IS NOT NULL AND bbox_ymax IS NOT NULL)
  ),
  CONSTRAINT open_data_datasets_bbox_longitude_valid CHECK (
    bbox_xmin IS NULL OR (bbox_xmin BETWEEN -180 AND 180 AND bbox_xmax BETWEEN -180 AND 180)
  ),
  CONSTRAINT open_data_datasets_bbox_latitude_valid CHECK (
    bbox_ymin IS NULL OR (bbox_ymin BETWEEN -90 AND 90 AND bbox_ymax BETWEEN -90 AND 90)
  ),
  CONSTRAINT open_data_datasets_bbox_longitude_order CHECK (bbox_xmin IS NULL OR bbox_xmin <= bbox_xmax),
  CONSTRAINT open_data_datasets_bbox_latitude_order CHECK (bbox_ymin IS NULL OR bbox_ymin <= bbox_ymax),
  CONSTRAINT open_data_datasets_temporal_order CHECK (
    temporal_start IS NULL OR temporal_end IS NULL OR temporal_start <= temporal_end
  ),
  CONSTRAINT open_data_datasets_licence_valid CHECK (licence IN ('CC-BY-4.0', 'CC0-1.0', 'OGL-3.0')),
  CONSTRAINT open_data_datasets_frequency_valid CHECK (update_frequency IN ('continuous', 'daily', 'weekly', 'monthly', 'quarterly', 'yearly', 'irregular')),
  CONSTRAINT open_data_datasets_formats_valid CHECK (open_data_string_array_valid(formats, 1, 10, ARRAY['geojson']::text[])),
  CONSTRAINT open_data_datasets_format_valid CHECK (format IN ('geojson')),
  CONSTRAINT open_data_datasets_format_matches_formats CHECK (format = formats->>0),
  CONSTRAINT open_data_datasets_provenance_valid CHECK (provenance IS NULL OR open_data_provenance_valid(provenance)),
  CONSTRAINT open_data_datasets_allowlist_shape CHECK (
    jsonb_typeof(allowed_properties) = 'array'
    AND jsonb_array_length(allowed_properties) <= 100
  ),
  CONSTRAINT open_data_datasets_status_valid CHECK (status IN ('draft', 'published', 'withdrawn')),
  CONSTRAINT open_data_datasets_version_positive CHECK (version > 0),
  CONSTRAINT open_data_datasets_tenant_slug_unique UNIQUE (tenant_id, slug),
  CONSTRAINT open_data_datasets_tenant_id_unique UNIQUE (tenant_id, id)
);
CREATE INDEX open_data_datasets_tenant_status_updated_idx
  ON open_data_datasets (tenant_id, status, updated_at DESC, id DESC);

CREATE TABLE open_data_dataset_layers (
  tenant_id uuid NOT NULL,
  dataset_id uuid NOT NULL,
  layer_id uuid NOT NULL,
  source_type text NOT NULL DEFAULT 'geospatial',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, dataset_id),
  CONSTRAINT open_data_dataset_layers_tenant_layer_unique UNIQUE (tenant_id, layer_id),
  CONSTRAINT open_data_dataset_layers_source_type_valid CHECK (source_type IN ('geospatial')),
  CONSTRAINT open_data_dataset_layers_dataset_fk FOREIGN KEY (tenant_id, dataset_id)
    REFERENCES open_data_datasets (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT open_data_dataset_layers_layer_fk FOREIGN KEY (tenant_id, layer_id)
    REFERENCES layers (tenant_id, id) ON DELETE RESTRICT
);
CREATE INDEX open_data_dataset_layers_tenant_layer_idx
  ON open_data_dataset_layers (tenant_id, layer_id);

CREATE TABLE open_data_export_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  dataset_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'queued',
  format text NOT NULL DEFAULT 'geojson',
  feature_count integer,
  bytes bigint,
  error_summary text,
  storage_key text,
  download_url text,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  completed_at timestamptz,
  CONSTRAINT open_data_export_jobs_status_valid CHECK (status IN ('queued', 'running', 'completed', 'failed')),
  CONSTRAINT open_data_export_jobs_format_valid CHECK (format IN ('geojson')),
  CONSTRAINT open_data_export_jobs_feature_count_nonnegative CHECK (feature_count IS NULL OR feature_count >= 0),
  CONSTRAINT open_data_export_jobs_bytes_nonnegative CHECK (bytes IS NULL OR bytes >= 0),
  CONSTRAINT open_data_export_jobs_error_summary_length CHECK (error_summary IS NULL OR char_length(error_summary) <= 2000),
  CONSTRAINT open_data_export_jobs_storage_key_length CHECK (storage_key IS NULL OR char_length(storage_key) <= 2000),
  CONSTRAINT open_data_export_jobs_download_url_length CHECK (download_url IS NULL OR char_length(download_url) <= 2000),
  CONSTRAINT open_data_export_jobs_tenant_id_unique UNIQUE (tenant_id, id),
  CONSTRAINT open_data_export_jobs_dataset_fk FOREIGN KEY (tenant_id, dataset_id)
    REFERENCES open_data_datasets (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX open_data_export_jobs_tenant_dataset_idx
  ON open_data_export_jobs (tenant_id, dataset_id, created_at DESC, id DESC);
CREATE INDEX open_data_export_jobs_tenant_created_idx
  ON open_data_export_jobs (tenant_id, created_at DESC, id DESC);

ALTER TABLE open_data_datasets ENABLE ROW LEVEL SECURITY;
ALTER TABLE open_data_datasets FORCE ROW LEVEL SECURITY;
CREATE POLICY open_data_datasets_tenant_isolation ON open_data_datasets
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE open_data_dataset_layers ENABLE ROW LEVEL SECURITY;
ALTER TABLE open_data_dataset_layers FORCE ROW LEVEL SECURITY;
CREATE POLICY open_data_dataset_layers_tenant_isolation ON open_data_dataset_layers
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE open_data_export_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE open_data_export_jobs FORCE ROW LEVEL SECURITY;
CREATE POLICY open_data_export_jobs_tenant_isolation ON open_data_export_jobs
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
