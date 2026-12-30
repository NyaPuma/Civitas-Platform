-- Municipal land cadastre: parcels with geometry, onus/leases and
-- conservation state. Holder details stay staff-only (web layer omits them
-- from public shapes); the register itself is tenant-internal.
CREATE TABLE land_parcels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  label text NOT NULL,
  parish text,
  owner_type text NOT NULL DEFAULT 'municipal',
  encumbrances text,
  lease_note text,
  conservation_status text NOT NULL DEFAULT 'unknown',
  geometry geometry(Polygon, 4326) NOT NULL,
  version integer NOT NULL DEFAULT 1,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT land_parcels_label_length CHECK (char_length(label) BETWEEN 2 AND 200),
  CONSTRAINT land_parcels_parish_length CHECK (parish IS NULL OR char_length(parish) BETWEEN 1 AND 120),
  CONSTRAINT land_parcels_owner_valid CHECK (owner_type IN ('municipal', 'leased_out', 'leased_in', 'other')),
  CONSTRAINT land_parcels_encumbrances_length CHECK (encumbrances IS NULL OR char_length(encumbrances) BETWEEN 1 AND 2000),
  CONSTRAINT land_parcels_lease_length CHECK (lease_note IS NULL OR char_length(lease_note) BETWEEN 1 AND 2000),
  CONSTRAINT land_parcels_conservation_valid CHECK (conservation_status IN ('good', 'degraded', 'needs_attention', 'unknown')),
  CONSTRAINT land_parcels_version_positive CHECK (version > 0)
);
CREATE INDEX land_parcels_tenant_label_idx ON land_parcels (tenant_id, label, id);
CREATE INDEX land_parcels_geometry_idx ON land_parcels USING GIST (geometry);

ALTER TABLE land_parcels ENABLE ROW LEVEL SECURITY;
ALTER TABLE land_parcels FORCE ROW LEVEL SECURITY;
CREATE POLICY land_parcels_tenant_isolation ON land_parcels
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
