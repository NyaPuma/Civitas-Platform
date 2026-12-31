-- Open data downloads in GeoJSON, plain JSON and CSV.
ALTER TABLE open_data_datasets
  DROP CONSTRAINT open_data_datasets_formats_valid,
  DROP CONSTRAINT open_data_datasets_format_valid;
ALTER TABLE open_data_datasets
  ADD CONSTRAINT open_data_datasets_formats_valid CHECK (
    open_data_string_array_valid(formats, 1, 10, ARRAY['geojson', 'json', 'csv']::text[])
  ),
  ADD CONSTRAINT open_data_datasets_format_valid CHECK (
    format IN ('geojson', 'json', 'csv')
  );

ALTER TABLE open_data_export_jobs
  DROP CONSTRAINT open_data_export_jobs_format_valid;
ALTER TABLE open_data_export_jobs
  ADD CONSTRAINT open_data_export_jobs_format_valid CHECK (
    format IN ('geojson', 'json', 'csv')
  );
