-- Municipal events agenda: dated, placed records published to the public.
CREATE TABLE events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  category text NOT NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  place_label text,
  geometry geometry(Point, 4326),
  status text NOT NULL DEFAULT 'draft',
  published_at timestamptz,
  version integer NOT NULL DEFAULT 1,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT events_title_length CHECK (char_length(title) BETWEEN 3 AND 200),
  CONSTRAINT events_body_length CHECK (char_length(body) BETWEEN 3 AND 20000),
  CONSTRAINT events_category_valid CHECK (
    category IN ('culture', 'sport', 'market', 'meeting', 'festival', 'other')
  ),
  CONSTRAINT events_status_valid CHECK (status IN ('draft', 'published', 'archived')),
  CONSTRAINT events_window_valid CHECK (ends_at > starts_at),
  CONSTRAINT events_place_label_length CHECK (
    place_label IS NULL OR char_length(place_label) BETWEEN 1 AND 200
  ),
  CONSTRAINT events_version_positive CHECK (version > 0)
);
CREATE INDEX events_tenant_starts_idx ON events (tenant_id, starts_at ASC, id ASC);
CREATE INDEX events_public_idx ON events (tenant_id, starts_at ASC)
  WHERE status = 'published';
CREATE INDEX events_geometry_idx ON events USING GIST (geometry);

ALTER TABLE events ENABLE ROW LEVEL SECURITY;
ALTER TABLE events FORCE ROW LEVEL SECURITY;
CREATE POLICY events_tenant_isolation ON events
  USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
