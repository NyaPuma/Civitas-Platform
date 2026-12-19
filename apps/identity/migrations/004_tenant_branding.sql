-- Per-tenant visual identity. Small, curated tokens only: the web app writes
-- them as CSS custom properties and never accepts tenant CSS.
CREATE TABLE tenant_branding (
  tenant_id uuid PRIMARY KEY REFERENCES tenants (id) ON DELETE CASCADE,
  accent_color text NOT NULL DEFAULT '#7a2530'
    CHECK (accent_color ~ '^#[0-9a-f]{6}$'),
  surface_tint text NOT NULL DEFAULT '#f6f1e6'
    CHECK (surface_tint ~ '^#[0-9a-f]{6}$'),
  font_key text NOT NULL DEFAULT 'hyperlegible'
    CHECK (font_key IN ('hyperlegible', 'source-serif', 'plex-sans')),
  logo_bytes bytea,
  logo_content_type text,
  logo_alt text,
  logo_version integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  CONSTRAINT tenant_branding_logo_complete CHECK (
    (logo_bytes IS NULL AND logo_content_type IS NULL AND logo_alt IS NULL)
    OR (logo_bytes IS NOT NULL
        AND logo_content_type IN ('image/png', 'image/webp')
        AND logo_alt IS NOT NULL)
  )
);
