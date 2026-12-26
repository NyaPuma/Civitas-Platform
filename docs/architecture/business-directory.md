# Business directory slice

- **Status:** Proposed
- **Date:** 2026-12-26
- **Scope:** Municipal supplier and service directory (yellow pages style) with search, category/parish filters, and map locations.

## Problem and acceptance criteria

Citizens and companies need to easily find and contact local suppliers and service providers. The first vertical slice must prove:

1. Staff with `support-points:write` (or a new `directory:write` permission) can create, edit, publish, and archive business listings.
2. Public visitors can browse published listings and view full contact details.
3. Public listing supports text search, category filter, and parish (freguesia) filter.
4. Published listings appear on a map with their geographic location.
5. Only published listings are visible publicly; archived listings disappear.
6. Every mutation is tenant-scoped and version-checked.
7. Public responses contain contact info (phone, email, website) but no internal metadata.

## Target architecture and service boundaries

- `apps/geospatial` owns `business_listings` with PostGIS geometry for map rendering.
- `apps/web` renders staff and public pages with BFF proxies and map integration.
- No new deployable service, database, broker, worker or realtime topic is introduced.

## Data ownership

| Entity | Owner | Visibility |
|---|---|---|
| Business listing | geospatial | Staff via authenticated tenant context; public only when published |

## Communication and failure model

Synchronous HTTP with short deadlines. Public reads support query filters evaluated in PostgreSQL. Map rendering uses existing vector-tile and GeoJSON patterns.

## Deployment and rollback

Apply geospatial migration `003_business_listings.sql`, restart geospatial and web, and run focused integration/browser tests. Roll back application code first; the additive table may remain unused.
