# Tenant branding

Each municipality tenant has a curated visual identity: an accent colour, a
surface tint, a font key and an optional logo. The identity service owns the
data; the web app renders it on every page and writes changes through the
identity API. Tenants never supply CSS, fonts or arbitrary tokens.

## Ownership and isolation

- `tenant_branding` lives in the identity service database, one row per
  tenant (`tenant_id` primary key, `REFERENCES tenants (id) ON DELETE CASCADE`).
  Identity is the branding control plane; the web app only calls it.
- **The table has no Row-Level Security policy.** Isolation is enforced at the
  route boundary that reaches it:
  - tenant routes take the tenant from the verified access-token claim
    (`claims.tid`), never from the body, query or a header;
  - writes re-check the actor's live `tenant_admin` membership in the
    database before touching the row;
  - platform routes require an active user with `is_platform_admin`;
  - public routes resolve the tenant from the request host through
    `tenant_domains`; an unknown host returns 404 (fail closed, no default
    tenant).
- Integration tests prove that one tenant administrator cannot read or write
  another tenant's branding, and that a logo is served only on the host that
  owns it.

| Column | Meaning |
|---|---|
| `tenant_id` | Owning tenant, primary key |
| `accent_color` | `#rrggbb`, default `#7a2530` |
| `surface_tint` | `#rrggbb`, default `#f6f1e6` |
| `font_key` | `hyperlegible`, `source-serif` or `plex-sans`, default `hyperlegible` |
| `logo_bytes`, `logo_content_type`, `logo_alt` | The stored logo triple; all null or all set |
| `logo_version` | Starts at 0, increments on every logo write; used as the public cache key |
| `updated_at`, `updated_by` | Last change time and actor |

A tenant without a row gets the defaults above, no logo and version 0.

## The four tokens

| Token | Field | Allowed values | Default |
|---|---|---|---|
| Accent colour | `accentColor` | Lowercase hex `#rrggbb` (`^#[0-9a-f]{6}$`) | `#7a2530` |
| Surface tint | `surfaceTint` | Lowercase hex `#rrggbb` | `#f6f1e6` |
| Brand font | `fontKey` | `hyperlegible`, `source-serif`, `plex-sans` | `hyperlegible` |
| Logo | `hasLogo`, `logoAlt`, `logoVersion` | PNG or WebP plus alt text | No logo |

- The hex pattern is lowercase only. The settings form lowercases what the user
  types before sending it.
- The database repeats the hex and font-key checks with `CHECK` constraints, so
  a direct SQL write cannot store a value the API would reject.
- The logo columns belong to the logo endpoints. The update schema still
  carries an optional `logoAlt`, but `PUT /tenant/branding` and
  `PUT /platform/tenants/:id/branding` reject it with 400 so a partial logo
  state can never be written.
- How the tokens reach the page is documented in
  [design-tokens.md](design-tokens.md).

## Logo constraints

Enforced by the identity service (`apps/identity/src/tenant-branding.ts`):

- Content type must be `image/png` or `image/webp`.
- The bytes must actually be that format: a PNG signature or a WebP
  `RIFF....WEBP` header. The declared content type must match the detected one
  (an SVG or mislabelled file is rejected).
- At most 64 KB of decoded bytes.
- Width and height at most 512×512, read from the PNG `IHDR` or the WebP
  `VP8X`/`VP8L`/`VP8` header.
- Alt text is required, trimmed, 1-160 characters.
- The database constraint `tenant_branding_logo_complete` allows either the
  whole logo triple or none of it, and restricts the stored content type to
  PNG/WebP with non-null alt text.
- Uploading or replacing a logo increments `logo_version`; deleting it also
  increments the version and clears the triple. The web app requests
  `/api/tenant/logo?v=<logoVersion>` so a new version is a new URL.

The header shows the logo when one exists and loads; otherwise it shows the
`Civitas` wordmark. The logo box is fixed at 44×44 with `object-fit: contain`.

## Contrast rules

The evaluation lives once in `packages/contracts/src/contrast.ts`
(`evaluateBrandingContrast`), shared by the identity service and the web app.
It exports `relativeLuminance`, `contrastRatio`, `readableInk`,
`nearestPassingShade` and `evaluateBrandingContrast`.

Three pairs are measured on every save and on every keystroke in the form:

| Pair id | Foreground | Background | Minimum |
|---|---|---|---|
| `accentOnWhite` | Accent colour | `#ffffff` | 4.5:1 |
| `inkOnSurface` | `#1a1713` | Surface tint | 4.5:1 |
| `accentOnSurface` | Accent colour | Surface tint | 3:1 |

- `readableInk` picks `#ffffff` or `#1a1713` for `--brand-accent-ink`, whichever
  has the higher ratio against the accent.
- The identity service wraps the evaluation in `assertBrandingContrast`. A
  failing pair raises `BrandingContrastError` with the measured ratio, the
  minimum, the surface and a suggested passing shade; the routes return 400
  with those details.
- The form uses the same evaluation through `contrastRows`
  (`apps/web/src/lib/branding.ts`): it shows each ratio to two decimals, decides
  pass/fail on the unrounded ratio, offers the suggested shade as a button, and
  disables saving while any pair fails or a colour is incomplete.
- The server repeats the check, so bypassing the disabled button cannot persist
  an inaccessible combination.
- Accessibility consequences are covered in [accessibility.md](accessibility.md).

## Routes

Tenant routes (Bearer access token; tenant from the token claims):

| Method and path | Permission | Effect |
|---|---|---|
| `GET /tenant/branding` | Any member of the tenant | Read own branding |
| `PUT /tenant/branding` | `tenant_admin` | Update accent, surface and font (contrast checked) |
| `PUT /tenant/branding/logo` | `tenant_admin` | Upload or replace the logo and alt text |
| `DELETE /tenant/branding/logo` | `tenant_admin` | Remove the logo |

Platform routes (Bearer access token; active platform administrator):

| Method and path | Effect |
|---|---|
| `GET /platform/tenants/:id/branding` | Read any tenant's branding |
| `PUT /platform/tenants/:id/branding` | Update colours and font (contrast checked) |
| `PUT /platform/tenants/:id/logo` | Upload or replace the logo |
| `DELETE /platform/tenants/:id/logo` | Remove the logo |

Public and internal routes (resolved by host):

| Method and path | Behaviour |
|---|---|
| `GET /internal/tenants/resolve?host=` | Returns tenant identity and branding for a host, or 404 for an unknown host. Used by the web app server-side. |
| `GET /public/tenant-info` | Active tenants only: identity, branding and public contact fields; `Cache-Control: public, max-age=30` |
| `GET /public/tenant-logo` | Active tenants only: the stored image, or 404 when there is none |
| `GET /public-incidents` | Operations: the sanitized public pin projection for the host tenant; unknown or suspended host 404; `Cache-Control: public, max-age=30` |
| `POST /public/reports` | Operations: an anonymous citizen report for the host tenant, rate-limited per tenant+IP; unknown host 404 |
| `GET /public/events` | Content: published upcoming events for the host tenant; unknown host 404; `Cache-Control: public, max-age=30` |

The live-map endpoints take the tenant from the host exactly like the tenant
info routes, and fail closed with the same 404. The realtime gateway resolves
the tenant from the host as well: an anonymous WebSocket (no access cookie) is
accepted only for a known active host, may subscribe to `public-map` only, and
never receives another tenant's hints or an authenticated topic.

The web BFF proxies the tenant surface: `GET/PUT /api/tenant/branding`,
`PUT/DELETE /api/tenant/branding/logo` and `GET /api/tenant/logo`. The platform
branding routes are API-only; the platform page currently manages tenant
listing and status.

## Cache and ETag behaviour

- Host → tenant resolution is cached in Redis under `host:<domain>` for 60
  seconds. Branding, logo, tenant profile and tenant status writes delete the
  keys for every domain of the tenant, so a saved identity is visible
  immediately. A cache failure falls back to the database.
- Cached entries written before branding or `defaultLocale` existed are treated
  as misses and rewritten from the database.
- `/public/tenant-info` is cacheable for 30 seconds.
- `/public/tenant-logo` is cacheable for 300 seconds and carries
  `ETag: "logo-<version>"` plus `X-Content-Type-Options: nosniff`.
  A matching `If-None-Match` gets `304 Not Modified`; upload, replacement and
  deletion all change the version and therefore the ETag.
- The Next.js logo proxy forwards `If-None-Match` and preserves the
  `content-type`, `etag` and `cache-control` headers, including the 304.
- The `<html>` element is rendered per request with the four brand properties;
  it is not cached in the browser.
