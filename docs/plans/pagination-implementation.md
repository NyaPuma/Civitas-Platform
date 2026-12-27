# Plano de Implementação: Paginação Completa

**Data:** 2026-12-26
**Estado:** Schemas de contrato já commitados (opcionais, backward-compatible)

---

## 1. Análise do Estado Atual

### Endpoints de listagem afetados

| Serviço | Endpoint | Limite atual | Tipo |
|---|---|---|---|
| content | `GET /editorial/articles` | 200 | Staff |
| content | `GET /public/editorial/articles` | 100 | Público |
| content | `GET /jobs` | 200 | Staff |
| content | `GET /public/jobs` | 100 | Público |
| content | `GET /notices` | 200 | Staff |
| content | `GET /public/notices` | 100 | Público |
| content | `GET /events` | 200 | Staff |
| content | `GET /public/events` | 100 | Público |
| geospatial | `GET /business-listings` | 500 | Staff |
| geospatial | `GET /public/business-listings` | 200 | Público |
| geospatial | `GET /support-points` | 500 | Staff |
| geospatial | `GET /public/support-points` | 500 | Público |
| geospatial | `GET /risks` | — | Staff |
| geospatial | `GET /public/risks` | — | Público |
| documents | `GET /documents` | 200 | Staff |
| documents | `GET /public/documents` | — | Público |
| operations | `GET /incidents` | — | Staff |
| operations | `GET /resources` | — | Staff |

### Contracts já preparados

```typescript
// packages/contracts/src/content.ts
export const paginationSchema = z.object({
  total: z.number().int().nonnegative(),
  limit: z.number().int().positive().max(200),
  offset: z.number().int().nonnegative(),
  hasMore: z.boolean(),
});

export const listParamsSchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().nonnegative().default(0),
});
```

Schemas de resposta já têm `pagination: paginationSchema.optional()`.

---

## 2. Decisões de Design

### 2.1 Offset vs Cursor

| Abordagem | Prós | Contras | Decisão |
|---|---|---|---|
| **Offset** (`?offset=50`) | Simples, familiar, fácil de implementar | Pode saltar items com inserts.concorrentes | **Escolhida para v1** |
| Cursor (`?after=<id>`) | Consistente com inserts | Mais complexa, requer ordenação estável | Futura fase |

### 2.2 Defaults

| Parâmetro | Default | Max | Notas |
|---|---|---|---|
| `limit` | 50 | 200 | Compatível com schemas |
| `offset` | 0 | — | Sem limite superior |

### 2.3 Backward Compatibility

- Schemas têm `pagination` opcional → consumers antigos não quebram
- Se `?limit`/`?offset` não forem fornecidos, usa defaults (50/0)
- Response mantém formato `{ items: [...] }` + `pagination` opcional

---

## 3. Fases de Implementação

### Fase 1: Serviços de Domínio (content)

#### 3.1 `apps/content/src/editorial.ts`

**Alterar:** `listEditorialArticles`, `listPublicEditorialArticles`

```typescript
// Antes
export async function listEditorialArticles(
  pool: Pool,
  context: TenantContext,
): Promise<EditorialArticle[]> {
  // ... LIMIT 200
}

//Depois
export interface PaginatedResult<T> {
  items: T[];
  pagination: Pagination;
}

export async function listEditorialArticles(
  pool: Pool,
  context: TenantContext,
  params: ListParams = { limit: 50, offset: 0 },
): Promise<PaginatedResult<EditorialArticle>> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const [result, countResult] = await Promise.all([
      client.query(
        `SELECT ${COLUMNS} FROM editorial_articles
         WHERE tenant_id = $1
         ORDER BY created_at DESC, id DESC
         LIMIT $2 OFFSET $3`,
        [context.tenantId, params.limit, params.offset],
      ),
      client.query(
        `SELECT COUNT(*)::text AS count FROM editorial_articles
         WHERE tenant_id = $1`,
        [context.tenantId],
      ),
    ]);
    const total = Number(countResult.rows[0]?.count ?? 0);
    return {
      items: result.rows.map(mapArticle),
      pagination: {
        total,
        limit: params.limit,
        offset: params.offset,
        hasMore: params.offset + params.limit < total,
      },
    };
  });
}
```

**Ficheiros a alterar:**
- `apps/content/src/editorial.ts` — 2 funções
- `apps/content/src/jobs.ts` — 2 funções (`listJobPostings`, `listPublicJobPostings`)
- `apps/content/src/notices.ts` — 2 funções
- `apps/content/src/events.ts` — 2 funções

#### 3.2 `apps/geospatial/src/business-listings.ts`

**Alterar:** `listBusinessListings`, `listPublicBusinessListings`

Nota: `listPublicBusinessListings` já tem filtros (`q`, `category`, `parish`). A paginação deve ser aplicada DEPOIS dos filtros.

```typescript
export async function listPublicBusinessListings(
  pool: Pool,
  tenantId: string,
  filters: PublicListingFilters = {},
  params: ListParams = { limit: 50, offset: 0 },
): Promise<PaginatedResult<PublicBusinessListing>> {
  // Construir WHERE clause com filtros + paginação
  // COUNT com os mesmos filtros
  // LIMIT/OFFSET na query principal
}
```

**Ficheiros a alterar:**
- `apps/geospatial/src/business-listings.ts` — 2 funções
- `apps/geospatial/src/support-points.ts` — 2 funções
- `apps/geospatial/src/risks.ts` — 2 funções

#### 3.3 `apps/documents/src/documents.ts`

**Alterar:** `listDocuments`, `listPublicDocuments`

#### 3.4 `apps/operations/src/incidents.ts`, `resources.ts`

**Alterar:** List functions com filtros existentes

---

### Fase 2: Rotas API

#### 3.5 Rotas Staff (content)

`apps/content/src/routes/editorial.ts`:

```typescript
app.get("/editorial/articles", async (request, reply) => {
  const context = await requirePrincipal(request, deps.verifyToken, "content:read");
  const params = listParamsSchema.parse(request.query);
  const result = await listEditorialArticles(deps.pool, context, params);
  return reply.code(200).header("cache-control", "no-store").send(result);
});
```

**Padrão para todas as rotas staff:**
1. Importar `listParamsSchema` de `@civitas/contracts`
2. Parsear `request.query` com `listParamsSchema`
3. Passar `params` para a função de domínio
4. Send o result directamente (já tem `{ items, pagination }`)

**Ficheiros de rotas a alterar:**
- `apps/content/src/routes/editorial.ts` — GET /editorial/articles
- `apps/content/src/routes/jobs.ts` — GET /jobs
- `apps/content/src/routes/notices.ts` — GET /notices
- `apps/content/src/routes/events.ts` — GET /events
- `apps/geospatial/src/routes/business-listings.ts` — GET /business-listings
- `apps/geospatial/src/routes/support-points.ts` — GET /support-points
- `apps/geospatial/src/routes/risks.ts` — GET /risks
- `apps/documents/src/routes/documents.ts` — GET /documents
- `apps/operations/src/routes/incidents.ts` — GET /incidents
- `apps/operations/src/routes/resources.ts` — GET /resources

#### 3.6 Rotas Públicas

`apps/content/src/routes/public.ts`:

```typescript
app.get("/public/editorial/articles", async (request, reply) => {
  const tenant = await resolveHostTenant(request);
  const params = listParamsSchema.parse(request.query);
  const result = await listPublicEditorialArticles(deps.pool, tenant.tenantId, params);
  return reply
    .code(200)
    .header("cache-control", "public, max-age=30")
    .send({ tenantName: tenant.name ?? tenant.slug ?? "", ...result });
});
```

**Nota:** As rotas públicas já têm filtros de query (ex: `q`, `category`, `parish` para business-listings). A paginação deve ser combinada com os filtros existentes.

**Ficheiros de rotas públicas a alterar:**
- `apps/content/src/routes/public.ts` — 4 endpoints
- `apps/geospatial/src/routes/public.ts` — 4 endpoints (business-listings, support-points, risks)
- `apps/documents/src/routes/public.ts` — 1 endpoint

---

### Fase 3: Web — BFF Routes

As rotas BFF do web já passam o query string para o upstream. Não precisam de alteração excepto para:

1. **Validar params de paginação** (opcional — o upstream valida)
2. **Passar `pagination` nos responses** (já passa porque é transparent proxy)

**Verificar:** `apps/web/src/app/api/**/route.ts` — os proxies devem passar `pagination` automaticamente.

---

### Fase 4: Web — Componentes

#### 3.7 `editorial-board.tsx`

Adicionar estado de paginação e botão "Carregar mais":

```typescript
"use client";

export function EditorialBoard({ initialArticles, canWrite, canReview }) {
  const [articles, setArticles] = useState(initialArticles);
  const [pagination, setPagination] = useState<Pagination | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  const loadMore = useCallback(async () => {
    if (!pagination?.hasMore) return;
    setLoadingMore(true);
    const nextOffset = pagination.offset + pagination.limit;
    const response = await fetch(
      `/api/editorial/articles?limit=${pagination.limit}&offset=${nextOffset}`,
      { signal: AbortSignal.timeout(5_000) },
    );
    if (response.ok) {
      const body = await response.json() as ListEditorialArticlesResponse;
      setArticles(prev => [...prev, ...body.items]);
      setPagination(body.pagination);
    }
    setLoadingMore(false);
  }, [pagination]);

  // ... no JSX, adicionar:
  {pagination?.hasMore && (
    <button onClick={loadMore} disabled={loadingMore}>
      {loadingMore ? t("actions.loading") : t("actions.loadMore")}
    </button>
  )}
}
```

**Componentes a alterar:**
- `apps/web/src/components/editorial-board.tsx`
- `apps/web/src/components/job-board.tsx`
- `apps/web/src/components/business-board.tsx`
- `apps/web/src/components/suppliers-directory.tsx` (já tem filtros, adicionar paginação)
- `apps/web/src/components/notice-board.tsx`
- `apps/web/src/components/event-board.tsx`

#### 3.8 Pages Server Components

As pages server components (`app/editorial/page.tsx`, etc.) já fazem `fetchEditorialArticles(token)` que retorna array. Precisam de ser atualizadas para lidar com `PaginatedResult`:

```typescript
// apps/web/src/lib/content.ts
 export async function fetchEditorialArticles(
   accessToken: string,
   params?: ListParams,
 ): Promise<PaginatedResult<EditorialArticle>> {
   const qs = params ? `?limit=${params.limit}&offset=${params.offset}` : "";
   const response = await fetch(`${contentUrl()}/editorial/articles${qs}`, {
     headers: { authorization: `Bearer ${accessToken}` },
     cache: "no-store",
     signal: AbortSignal.timeout(2_000),
   });
   if (!response.ok) return { items: [], pagination: { total: 0, limit: 50, offset: 0, hasMore: false } };
   return await response.json() as PaginatedResult<EditorialArticle>;
 }
```

---

### Fase 5: Testes

#### 3.9 Testes de Integração (content)

`apps/content/test/integration/editorial.test.ts`:

```typescript
it("paginates staff list with limit and offset", async () => {
  // Create 3 articles
  await createArticle({ title: "Article 1" });
  await createArticle({ title: "Article 2" });
  await createArticle({ title: "Article 3" });

  // First page: limit=2, offset=0
  const page1 = await app.inject({
    method: "GET",
    url: "/editorial/articles?limit=2&offset=0",
    headers: auth(token),
  });
  const body1 = page1.json();
  expect(body1.items).toHaveLength(2);
  expect(body1.pagination).toEqual({
    total: 3,
    limit: 2,
    offset: 0,
    hasMore: true,
  });

  // Second page: limit=2, offset=2
  const page2 = await app.inject({
    method: "GET",
    url: "/editorial/articles?limit=2&offset=2",
    headers: auth(token),
  });
  const body2 = page2.json();
  expect(body2.items).toHaveLength(1);
  expect(body2.pagination.hasMore).toBe(false);
});
```

**Testes a adicionar:**
- Paginação staff (limit, offset, hasMore)
- Paginação pública (limit, offset, hasMore)
- Paginação com filtros (business-listings com q/category/parish + paginação)
- Cases de bordo: offset beyond total, limit=1, limit=200

#### 3.10 Testes E2E

`apps/web/e2e/editorial.spec.ts`:

```typescript
test("load more button paginates editorial articles", async ({ page }) => {
  await login(page);
  // Create 3 articles via UI or API
  // ...
  await page.goto("/editorial");
  // Verify first page shows 2 items
  // Click "Load more"
  // Verify 3rd item appears
});
```

---

## 4. Ordem de Implementação Recomendada

1. **Fase 1** — Serviços de domínio (content: editorial, jobs; geospatial: business-listings)
2. **Fase 2** — Rotas API correspondentes
3. **Fase 3** — Testes de integração para os alterados
4. **Fase 4** — Web: lib fetchers + components
5. **Fase 5** — Testes E2E
6. **Fase 6** — Estender aos outros serviços (notices, events, documents, operations, support-points, risks)

---

## 5. ficheiros a Criar/Alterar

### Novos ficheiros
- Nenhum (todos são alterações)

### Ficheiros a Alterar

| # | Ficheiro | Alteração |
|---|---|---|
| 1 | `apps/content/src/editorial.ts` | 2 funções de listagem |
| 2 | `apps/content/src/jobs.ts` | 2 funções |
| 3 | `apps/content/src/notices.ts` | 2 funções |
| 4 | `apps/content/src/events.ts` | 2 funções |
| 5 | `apps/geospatial/src/business-listings.ts` | 2 funções |
| 6 | `apps/geospatial/src/support-points.ts` | 2 funções |
| 7 | `apps/geospatial/src/risks.ts` | 2 funções |
| 8 | `apps/documents/src/documents.ts` | 2 funções |
| 9 | `apps/operations/src/incidents.ts` | 1 função |
| 10 | `apps/operations/src/resources.ts` | 1 função |
| 11 | `apps/content/src/routes/editorial.ts` | 1 rota |
| 12 | `apps/content/src/routes/jobs.ts` | 1 rota |
| 13 | `apps/content/src/routes/notices.ts` | 1 rota |
| 14 | `apps/content/src/routes/events.ts` | 1 rota |
| 15 | `apps/content/src/routes/public.ts` | 4 rotas |
| 16 | `apps/geospatial/src/routes/business-listings.ts` | 1 rota |
| 17 | `apps/geospatial/src/routes/support-points.ts` | 1 rota |
| 18 | `apps/geospatial/src/routes/risks.ts` | 1 rota |
| 19 | `apps/geospatial/src/routes/public.ts` | 3 rotas |
| 20 | `apps/documents/src/routes/documents.ts` | 1 rota |
| 21 | `apps/documents/src/routes/public.ts` | 1 rota |
| 22 | `apps/operations/src/routes/incidents.ts` | 1 rota |
| 23 | `apps/operations/src/routes/resources.ts` | 1 rota |
| 24 | `apps/web/src/lib/content.ts` | 4 fetchers |
| 25 | `apps/web/src/lib/geospatial.ts` | 3 fetchers |
| 26 | `apps/web/src/components/editorial-board.tsx` | Paginação UI |
| 27 | `apps/web/src/components/job-board.tsx` | Paginação UI |
| 28 | `apps/web/src/components/business-board.tsx` | Paginação UI |
| 29 | `apps/web/src/components/suppliers-directory.tsx` | Paginação UI |
| 30 | `apps/web/src/components/notice-board.tsx` | Paginação UI |
| 31 | `apps/web/src/components/event-board.tsx` | Paginação UI |
| 32 | `apps/content/test/integration/editorial.test.ts` | Testes paginação |
| 33 | `apps/content/test/integration/jobs.test.ts` | Testes paginação |
| 34 | `apps/geospatial/test/integration/business-listings.test.ts` | Testes paginação |
| 35 | Catalogs (53 files) | `actions.loadMore`, `actions.loading` |

---

## 6. Catalog Entries Necessários

Adicionar a todos os 53 ficheiros de locale:

```json
{
  "actions": {
    "loadMore": "Load more",
    "loading": "Loading…"
  }
}
```

pt-PT:
```json
{
  "actions": {
    "loadMore": "Carregar mais",
    "loading": "A carregar…"
  }
}
```

---

## 7. Critérios de Aceitação

- [ ] todos os endpoints de listagem aceitam `?limit` e `?offset`
- [ ] responses incluem `pagination: { total, limit, offset, hasMore }`
- [ ] `hasMore` é `true` quando há mais items
- [ ] componentes web mostram botão "Carregar mais" quando `hasMore`
- [ ] paginação funciona com filtros existentes (business-listings)
- [ ] testes de integração cobrem paginação
- [ ] testes E2E cobrem "load more"
- [ ] backward compatible: consumers sem paginação continuam a funcionar
- [ ] typecheck, lint, build, testes passam
