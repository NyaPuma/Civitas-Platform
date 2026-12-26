# Job postings slice

- **Status:** Proposed
- **Date:** 2026-12-26
- **Scope:** Municipal employment opportunities with drafting, publishing, and public browsing.

## Problem and acceptance criteria

Municipalities need to publish employment opportunities on their portal. The first vertical slice must prove:

1. Staff with `content:write` can create, edit, publish, and close job postings.
2. Public visitors can browse published job postings and view full details.
3. Only published postings whose application deadline has not passed are visible publicly.
4. Closed postings disappear from the public listing.
5. Every mutation is tenant-scoped and version-checked.
6. Public responses contain no internal metadata (author, version, workflow state).

## Target architecture and service boundaries

- `apps/content` remains the write authority for `job_postings` in the content PostgreSQL database.
- `apps/web` renders staff and public pages and exposes thin BFF proxies.
- No new deployable service, database, broker, worker or realtime topic is introduced.
- Job postings use a separate aggregate and routes, independent of notices, events, and editorial articles.

## Data ownership

| Entity | Owner | Visibility |
|---|---|---|
| Job posting | content | Staff via authenticated tenant context; public only when published and deadline not passed |

## Communication and failure model

Mutation and query traffic is synchronous HTTP with short deadlines. Deadline-based visibility is evaluated by the database clock during public reads. If a future requirement needs application tracking or email notifications, a separate design is required.

## Deployment and rollback

Apply content migration `004_jobs.sql`, restart content and web, and run focused integration/browser tests. Roll back application code first; the additive table may remain without being referenced.
