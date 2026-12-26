# ADR-0014: Business directory in geospatial service

- **Status:** Proposed
- **Date:** 2026-12-26
- **Owners:** Civitas engineering
- **Related decisions:** ADR-0013 job postings; support-points pattern

## Context

Municipalities need a public directory of suppliers and service providers (yellow pages style) with contact information, search filters, category/parish filtering, and map locations. This requires PostGIS geometry for map rendering.

## Options considered

1. **Geospatial service (like support-points).** Chosen: the directory needs geometry for map display; geospatial already owns location-based public data with the same RLS model.
2. **Content service (like editorial/jobs).** Rejected: those aggregates have no geometry; adding geometry would mix concerns.
3. **Dedicated directory service.** Rejected for v1: over-engineering for a CRUD resource with geometry.

## Decision

- Store `draft`, `published`, `archived` on `business_listings` in the geospatial database.
- `support-points:write` permission is reused for staff management (can be split later if needed).
- Public visibility: `status = 'published'`.
- Public projection includes contact fields (phone, email, website, address) — this is the purpose of a directory.
- Public list supports query filters: `q` (text search on name/description), `category`, `parish`.
- Map integration reuses existing MapLibre GL patterns.

## Consequences

The geospatial service owns business listings alongside support points and risks. Staff manage listings through the same permission model. The deployment remains consistent with existing patterns.

## Verification

Test every allowed and forbidden transition, stale versions, read-only restrictions, cross-tenant access, filter behavior (text search, category, parish), map coordinate correctness, and public deep scans for internal fields.
