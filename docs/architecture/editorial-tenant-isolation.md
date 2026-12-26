# Editorial tenant ownership and isolation matrix

Tenant identity is resolved on the server from the verified host and/or authenticated membership. A client-supplied tenant ID is never authoritative. Unknown, suspended or ambiguous tenants fail closed.

| Entity/path | Owner and class | Enforcement | Public/cache rule |
|---|---|---|---|
| `editorial_articles` | content, tenant-owned | `tenant_id NOT NULL`, composite `(id, tenant_id)` relations, forced RLS and tenant transaction context | Host-resolved public projection only |
| `editorial_article_revisions` | content, tenant-owned | Composite article/tenant FK, forced RLS, append-only trigger | Never public |
| Staff list/detail/mutations | content + identity | `content:read` for reads; `content:write` for draft/submit; `content:review` for review/archive | Authenticated responses `no-store` |
| Public list/detail | content | Active host tenant, approved status and `publishAt <= now()` | `public, max-age=30`; tenant resolved by host, never by query parameter |
| Revisions/audit export | content | Staff-only and tenant-scoped | No shared cache or object-storage path |
| Realtime rooms/jobs | none in this slice | No new room, subscription or background job | Not applicable |

## Required negative tests

- Tenant A reads and mutates its own article; tenant B receives 404 for direct detail and mutation, and cannot infer it through list, search or public detail.
- A read-only role cannot write; an operator without `content:review` cannot approve, request changes or archive.
- Missing/invalid tenant context, cross-tenant foreign keys, stale versions and replayed mutations fail closed.
- Public responses from both tenants contain only their own due articles; no revision, reviewer, author or internal note leaks.
- Tests use the restricted application database role, not a table owner or superuser.
