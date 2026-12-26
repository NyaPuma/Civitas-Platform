# Editorial content slice

- **Status:** Proposed
- **Date:** 2026-12-26
- **Scope:** Municipal news and official comunicados with drafting, review, approval, scheduled publication and public reading.

## Problem and acceptance criteria

Staff need a complete editorial journey without mixing editorial articles with operational alerts or inventing service health. The first vertical slice must prove:

1. A writer with `content:write` creates and edits a draft and submits it for review.
2. A reviewer with `content:review` approves or requests changes; a writer without that permission cannot review.
3. Approval sets `publishAt`. Only approved articles whose `publishAt` is due are visible publicly; future articles remain scheduled and archived articles disappear.
4. Every mutation is tenant-scoped, version-checked and recorded in an append-only revision log.
5. Public list/detail responses contain no author, reviewer, review note, workflow version or other internal metadata.
6. The web journey works from staff draft to public article, including empty, not-found and degraded states.

## Target architecture and service boundaries

- `apps/content` remains the write authority for `editorial_articles` and `editorial_article_revisions` in the content PostgreSQL database.
- `apps/web` renders staff and public pages and exposes thin BFF proxies. It owns no editorial business data.
- No new deployable service, database, broker, worker or realtime topic is introduced in this slice.
- Existing notices and events keep their current contracts and visibility rules; editorial articles use a separate aggregate and routes.

## Data ownership

| Entity | Owner | Visibility |
|---|---|---|
| Editorial article | content | Staff via authenticated tenant context; public only when approved and due |
| Editorial revision | content | Staff/audit only; append-only |
| Editorial permission | identity/contracts | `content:read`, `content:write`, `content:review` |

## Communication and failure model

Mutation and query traffic is synchronous HTTP with short deadlines. Scheduled visibility is evaluated by the database clock during public reads; there is no delayed side effect to lose. If a future requirement needs external delivery, a durable outbox/worker must be designed separately rather than hidden in a page read.

## Deployment and rollback

Apply content migration `003_editorial.sql`, restart content and web, and run focused integration/browser tests. No worker migration or relay configuration changes are required. Roll back application code first; the additive tables may remain without being referenced. See the deployment runbook and ADRs for detailed failure modes.
