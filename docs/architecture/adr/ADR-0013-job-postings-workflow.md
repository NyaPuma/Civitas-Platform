# ADR-0013: Job postings — simple publish workflow

- **Status:** Proposed
- **Date:** 2026-12-26
- **Owners:** Civitas engineering
- **Related decisions:** ADR-0011 editorial workflow; editorial content slice

## Context

Municipalities need to publish employment opportunities. Unlike editorial articles, job postings do not require a multi-step review/approval workflow — staff with content management permission can publish directly. The slice should be simpler than editorial while maintaining tenant isolation and public/private separation.

## Options considered

1. **Simple publish workflow in content service.** Chosen: draft → published → closed, matching the simplicity of notices/events.
2. **Full review workflow like editorial.** Rejected for v1: adds complexity without a proven need for job postings.
3. **Dedicated HR/recruitment service.** Rejected for v1: over-engineering for a CRUD resource; content service already owns public-facing municipal content.

## Decision

- Store `draft`, `published`, `closed` on `job_postings`.
- `content:write` creates, edits, publishes, and closes postings.
- Public visibility: `status = 'published'` AND `application_deadline > now()`.
- Public projection exposes only public-safe fields; no author, version, or workflow state.
- No revision/audit log in v1 (can be added later if needed).

## Consequences

The content service owns job postings alongside other public content. Staff can publish directly without a separate review step. The deployment remains small and consistent with existing patterns.

## Verification

Test every allowed and forbidden transition, stale versions, read-only restrictions, cross-tenant access, deadline-based visibility, and public deep scans for internal fields.
