ALTER TABLE tenant_profiles ADD COLUMN basemap_tiles_url text;
ALTER TABLE tenant_profiles ADD CONSTRAINT tenant_profiles_basemap_url_length
  CHECK (basemap_tiles_url IS NULL OR char_length(basemap_tiles_url) BETWEEN 10 AND 500);
ALTER TABLE tenant_profiles ADD CONSTRAINT tenant_profiles_basemap_url_https
  CHECK (basemap_tiles_url IS NULL OR basemap_tiles_url LIKE 'https://%');
