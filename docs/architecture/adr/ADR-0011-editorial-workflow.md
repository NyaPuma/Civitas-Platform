# ADR-0011: Editorial workflow, review permission and revision audit

- **Status:** Proposed
- **Date:** 2026-12-26
- **Owners:** Civitas engineering
- **Related decisions:** ADR-0005 web stack and CMS; editorial content slice

## Context

Municipal editorial content needs an author/reviewer boundary and a trace of decisions. Existing notices are operational alerts with a simpler draft/published/archived lifecycle and must not be repurposed implicitly.

## Options considered

1. **Separate editorial aggregate in the content service.** Chosen: clear ownership, no changes to alert semantics, and a small vertical slice.
2. **Extend notices with editorial fields.** Rejected for v1: mixes alert severity/visibility with news workflow and makes public filtering harder to reason about.
3. **Adopt an external CMS.** Deferred: would add identity bridging, tenancy and operating cost before the required workflow is proven.

## Decision

- Store `draft`, `in_review`, `approved` and `archived` on `editorial_articles`.
- `content:write` creates, edits drafts and submits. `content:review` approves, requests changes and archives. Readers need `content:read`.
- Approval sets `publishAt`; requesting changes returns the article to draft with a staff-only note.
- Every mutation increments `version` and inserts an append-only revision in the same tenant transaction.
- Public projections expose only id, title, body and publish timestamp for approved due articles.

## Consequences

The content service owns the workflow and audit history; identity remains the permission authority. Operators can prepare content but cannot self-approve. There is no external CMS or new runtime dependency. Staff must understand that review notes and actor metadata are private.

## Verification

Test every allowed and forbidden transition, stale versions, read-only/operator/reviewer roles, cross-tenant access, append-only database behavior and public deep scans for internal fields.
