# Verificação Técnica e Visual do Front-End Atual (`apps/web`)

Data da auditoria: 2026-12-21  
Ramo base verificado: `feat/domain-localization` (`2cf7294`)  
Escopo: `apps/web` (Next.js 16.5.3, React 19.3.1, TypeScript 5.9.3, MapLibre GL 6.22.0, next-intl 4.17.4)

## 1. Resumo Executivo

As verificações estáticas e os testes unitários do `apps/web` passam sem erros. No entanto, a inspeção visual das capturas de ecrã de referência (`apps/web/e2e/visual.spec.ts-snapshots/*.png`) e a auditoria do código-fonte identificaram **defeitos funcionais, de fiabilidade, acessibilidade/RTL, desempenho e experiência de utilização** que justificam a criação de um novo front-end moderno (`apps/portal`) e a evolução planeada em [municipal-platform-roadmap.md](municipal-platform-roadmap.md).

## 2. Verificações Executadas

| Verificação | Comando | Resultado |
|---|---|---|
| Restrição de nomes | `node Scripts/check-project-terms.mjs` | **PASSOU** — sem identificadores restritos |
| TypeScript (`@civitas/web`) | `npm --prefix Civitas run typecheck -w @civitas/web` | **PASSOU** — `tsc --noEmit` limpo |
| ESLint (raiz do repositório) | `npm --prefix Civitas run lint` | **PASSOU** — sem erros |
| Testes unitários (`@civitas/web`) | `npm --prefix Civitas test -w @civitas/web` | **PASSOU** — 17 ficheiros, 241 testes |
| Testes E2E Playwright (stack ao vivo) | `npm run e2e -w @civitas/web` | **NÃO EXECUTADO** — apenas a infraestrutura Docker (`postgres`, `redis`, `nats`, `object-storage`) estava ativa; os processos dos serviços (`4001–4007`) e web (`3000`) não estavam a escutar |
| Inspeção visual de capturas Linux | Leitura direta de 12/15 PNGs em `apps/web/e2e/visual.spec.ts-snapshots/` | **CONCLUÍDA** (`portal`, `workspace`, `portal-mobile`, `workspace-mobile`, `incident`, `map`, `login`, `settings`, `territorial`, `platform`, `portal-ar-AE`, `portal-pt-PT`) |

## 3. Problemas Críticos e Altos (Código e Fiabilidade)

1. **Falhas silenciosas de rede apresentadas como "sem dados" (Crítico — Proteção Civil)**
   - Em `apps/web/src/lib/content.ts` (`fetchPublicNotices`, `fetchPublicDocuments`) e `apps/web/src/lib/geospatial.ts` (`fetchPublicSupportPoints`, `fetchPublicRisks`, `fetchLayers`, `fetchSupportPoints`, `fetchTerritorialAssessments`, `fetchRisks`), qualquer timeout (2 000 ms) ou falha HTTP é silenciada e devolve `[]`.
   - Impacto: se o serviço de conteúdos ou geoespacial estiver indisponível durante uma ocorrência, o portal pode mostrar ao cidadão "Ainda não existem avisos públicos" ou "Sem pontos de apoio", induzindo falsa sensação de normalidade.
2. **`fetchIncidents` sem `try/catch` e ausência total de fronteiras de erro/carregamento (Alto)**
   - `apps/web/src/lib/operations.ts` (linhas 21–36) não captura exceções de rede, ao contrário de `fetchResources`.
   - Não existem ficheiros `error.tsx`, `loading.tsx`, `not-found.tsx` nem `global-error.tsx` em `apps/web/src/app/`.
3. **Ciclo de reconexão WebSocket sem limite e falha silenciosa no refresh (Alto)**
   - Em `apps/web/src/lib/use-realtime.ts` (linhas 55–60), quando o socket fecha com código `4401`, o cliente chama `/api/auth/refresh` e volta a ligar imediatamente sem backoff nem limite de tentativas (risco de loop infinito se o utilizador perder permissões ou o inquilino for suspenso). Se o refresh falhar por erro transitório, o cliente permanece offline indefinidamente.
   - Em `apps/web/src/components/map-explorer.tsx`, são abertas **duas** ligações WebSocket independentes (`geospatial-layers` e `support-points`) em vez de multiplexar tópicos.
   - Em `apps/web/src/lib/env.ts` (linha 33), `realtimePort()` devolve `"4003"` por omissão mesmo sem variável de ambiente definida (o comentário pretendia ligação *same-origin* quando ausente).
4. **Waterfalls sequenciais no SSR (Médio/Alto)**
   - `apps/web/src/app/workspace/page.tsx`: `fetchIncidents`, `fetchResources` e `fetchTerritorialAssessments` correm em série.
   - `apps/web/src/app/incidents/[id]/page.tsx`: `history`, `assignments` e `resources` correm em série.
   - `apps/web/src/app/map/page.tsx`: `layers` e `supportPoints` correm em série.
   - `apps/web/src/app/risks/page.tsx`: `publicRisks`, `session`, `token` e `risks` correm em série.
5. **Inconsistência na resolução de `x-forwarded-host` (Médio)**
   - `tenant.ts` normaliza e remove porta/vírgulas do `x-forwarded-host`, enquanto `content.ts` e `geospatial.ts` reencaminham o cabeçalho bruto.
6. **Guardas de inquilino suspenso e `resolveTenant()` incompletas (Médio)**
   - `apps/web/src/app/audit/page.tsx` não invoca `resolveTenant()`.
   - A maioria das páginas autenticadas (`/resources`, `/notices`, `/documents`, `/team`, `/settings`, `/map`) não verifica `tenant.status !== "active"`.
7. **Diálogos nativos `window.confirm()` para ações destrutivas (Médio — UX/Acessibilidade)**
   - Presentes em `document-board.tsx`, `platform-tenant-board.tsx` e `team-board.tsx`, sem foco gerido nem coerência visual.

## 4. Problemas Visuais, de UX, Acessibilidade e RTL (Capturas de Ecrã)

1. **Identidade duplicada no cabeçalho**: sem logótipo, `TenantLogo` renderiza o wordmark `Civitas` ao lado de `Larkspur / CIVITAS` — lido como *"Civitas Larkspur CIVITAS"*. Além disso, a identidade do município não é um link navegável.
2. **Navegação sobrecarregada com quebra em 2–3 linhas**: em `workspace-linux.png` e `platform-linux.png` (11–12 links), a barra de idiomas e o botão *Sign out* caem para uma segunda linha (e a navegação para uma linha adicional em `/platform`).
3. **Navegação inconsistente por estado de sessão**:
   - Utilizadores anónimos veem links para **Mapa** e **Documentos**, mas ambos terminam em ecrãs de pedido de autenticação.
   - Utilizadores autenticados perdem o link de regresso ao portal público (`/`).
4. **Hierarquia semântica de títulos (`<h1>`) e `<title>` estático**: quase todas as páginas internas usam `<h1>{tenant.name}</h1>` em vez do nome da secção (Ocorrências, Mapa, Recursos, Definições, Equipa). Em `layout.tsx`, `generateMetadata()` devolve sempre `"Civitas"` para todas as rotas.
5. **Bugs bidirecionais (RTL) em `portal-ar-AE-linux.png`**:
   - Telefone de emergência invertido (`000 000 210 351+` em vez de `+351 210 000 000`).
   - Morada mista invertida (`Test Square 1` em vez de `1 Test Square`).
   - Falta isolamento `<bdi dir="ltr">` em telefones, emails, URLs, códigos de referência e coordenadas.
6. **Mapas sem mapa de base e sem importação pela UI**: em `map-linux.png` e `territorial-linux.png`, o mapa aparece como um retângulo bege vazio; quando não há camadas, `MapCanvas` nem sequer inicializa o MapLibre nem mostra pontos de apoio.
7. **Fuso horário fixo em `UTC`**: todas as datas são renderizadas em `UTC` em vez do fuso horário configurado pelo município (`Europe/Lisbon` por omissão em PT) ou pelo navegador.
8. **Ausência de rodapé (`<footer>`), breadcrumbs, pesquisa e filtros**: o feed operacional em `/workspace` mantém o formulário de criação sempre expandido acima da lista, sem pesquisa, filtro por estado/gravidade/tipo, ordenação nem paginação visível.
9. **Carregamento global de CSS do MapLibre**: `layout.tsx` importa `maplibre-gl/dist/maplibre-gl.css` em todas as rotas, penalizando páginas públicas e de autenticação.
10. **Módulos monolíticos**: `territorial-workspace.tsx` tem 1 017 linhas e `globals.css` tem 1 449 linhas.
11. **Etiquetas em inglês nas capturas antigas**: em `portal-pt-PT-linux.png` e `portal-ar-AE-linux.png` os selos aparecem como `INFO` e `WARNING` (as capturas precisam de ser regeneradas após a recente branch `feat/domain-localization`).
12. **Identidade visual demasiado austera para um portal municipal moderno**: o visual de "jornal em papel quente" oferece pouca diferenciação entre operações críticas, serviços ao cidadão, mapas e navegação diária em mobile ou em sala de operações.

## 5. Resposta Arquitetural

Para preservar integralmente o ramo `feat/domain-localization`, os 241 testes e as 15 capturas de referência em `apps/web`, o novo front-end foi criado em **`apps/portal`** (`@civitas/portal`, porta `3001`), consumindo `@civitas/contracts` e os mesmos sete microsserviços (`4001–4007`) e gateway realtime (`4003`), com:

- Sistema de design cívico moderno e claro (alta legibilidade, acento institucional parametrizável por inquilino com limite de contraste WCAG, navegação única de uma linha com menus agrupados e rodapé completo).
- Estados honestos de indisponibilidade de serviço (nunca transforma erro de API em lista vazia).
- Carregamento paralelo em SSR (`Promise.all`), fronteiras `loading.tsx`, `error.tsx` e `not-found.tsx`, e títulos `<title>`/`<h1>` semânticos por rota.
- Isolamento bidirecional `<bdi dir="ltr">` em telefones, emails, URLs, códigos e coordenadas.
- Confirmações acessíveis integradas na UI em vez de `window.confirm()`.
- Consola operacional com KPIs, estado realtime com backoff limitado, pesquisa e filtros rápidos, e ligação direta ao mapa público e ao explorador de roadmap municipal (`/roadmap`).
