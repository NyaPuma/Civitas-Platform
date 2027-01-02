# Roadmap Extensivo da Plataforma Municipal Civitas

Versão: 1.4 · Data: 2027-01-01 (Lotes 1–10 executados; estados reverificados contra o código)  
Âmbito: Produto, UX/UI, Operações Municipais, Território, Dados Abertos, Interoperabilidade, Segurança, Infraestrutura e Mobile.

> **Nota de rigor operacional:** as funcionalidades marcadas como **Disponível** correspondem a capacidades já implementadas no repositório Civitas. Todas as restantes estão marcadas como **Parcial** ou **Planeado** e não devem exibir dados fictícios como informação oficial.

---

## Visão Estratégica

Transformar a Civitas numa **plataforma municipal multi-inquilino completa**, capaz de servir desde pequenas câmaras municipais e juntas de freguesia até grandes municípios e Comunidades Intermunicipais (CIM) / Áreas Metropolitanas, com uma única base arquitetural modular:

1. **Portal do Cidadão** (informação pública, serviços digitais, transparência, participação e alertas).
2. **Sala de Operações & Proteção Civil** (ocorrências em tempo real, despacho, meios, GIS operacional, planos de emergência).
3. **Gestão Territorial & Urbanismo** (SIG municipal, PDM/PO, avaliações territoriais, licenciamento, cadastro e obras).
4. **Governação & Backoffice Municipal** (processos internos, recursos humanos de campo, frotas, inventário patrimonial, finanças/contratação e auditoria).
5. **Plataforma SaaS Multi-Inquilino** (administração global separada da administração municipal, isolamento RLS, observabilidade, quotas justas e integrações).

---

## Legenda de Estado e Prioridade

- **Estado:** `✅ Disponível` | `🟡 Parcial` | `📋 Planeado`
- **Prioridade:** `P0` (essencial imediato) · `P1` (alto impacto) · `P2` (expansão estratégica) · `P3` (inovação / escala)
- **Horizonte:**
  - **H1 (0–3 meses):** Fundações UX, fiabilidade e MVP municipal operacional completo
  - **H2 (3–6 meses):** Balcão do Cidadão, 311, alertas multicanal e SIG operacional
  - **H3 (6–12 meses):** Licenciamento, ambiente/resíduos, mobilidade, transparência e participação
  - **H4 (12–18 meses):** Smart City/IoT, social/habitação/educação/cultura, frotas/ativos e interoperabilidade nacional/EU
  - **H5 (18–24 meses):** IA assistiva com governação, gémeo digital municipal e escala intermunicipal/CIM

---

## Domínio 1 — Portal do Cidadão & Comunicação Pública

| Capacidade | Estado | Prioridade | Horizonte | Descrição |
|---|---|---|---|---|
| Avisos e editais públicos com severidade | ✅ Disponível | P0 | H1 | Publicação com `info`, `warning`, `danger`, vigência e autoria |
| Documentos públicos com download assinado | ✅ Disponível | P0 | H1 | Biblioteca categorizada com URLs assinados de curto prazo |
| Contactos de emergência e morada do município | ✅ Disponível | P0 | H1 | Apresentados publicamente quando configurados pelo administrador |
| Identidade visual por município (logo, cores, fonte) | ✅ Disponível | P0 | H1 | Com validação de contraste WCAG 2.2 AA |
| Portal público com pesquisa unificada | ✅ Disponível | P0 | H1 | Página `/search` (avisos, eventos, notícias, empregos, documentos, serviços, pontos de apoio, riscos e FAQ) com correspondência insensível a acentos |
| Banner global de alerta de proteção civil | ✅ Disponível | P0 | H1 | Banner global no layout a partir do aviso `danger` mais recente, com área afetada, orientações oficiais e timestamp de publicação |
| Diretório de Serviços Municipais (A–Z) | 🟡 Parcial | P0 | H2 | Landing por secretaria + detalhes editáveis por staff; submissão transacional disponível no Balcão Único (`/balcao`) |
| Agenda Cultural, Desportiva e Institucional | ✅ Disponível | P1 | H2 | Eventos com freguesia e acessibilidade, filtros públicos por tema/freguesia e exportação iCal (`/api/public/events.ics`) |
| Notícias, Comunicados e Galeria de Imprensa | 🟡 Parcial | P1 | H2 | Fluxo editorial com rascunho, revisão, agendamento (`publishAt`) e arquivo; galeria/multimédia continua planeada |
| Subscrição de alertas por freguesia/tema | 🟡 Parcial | P1 | H2 | Registo de subscrição por freguesia/tema com consentimento RGPD e cancelamento por token; envio multicanal chega com o lote de notificações (Domínio 10) |
| Guia de Perguntas Frequentes (FAQ) e Assistente | 🟡 Parcial | P2 | H3 | FAQ pública pesquisável (incluída na pesquisa unificada) gerida por staff; assistente conversacional continua planeado |
| Microsites de Juntas de Freguesia | 🟡 Parcial | P2 | H3 | Páginas por freguesia (`/freguesias/[freguesia]`) com eventos locais e subscrição de alertas; permissões delegadas por freguesia não separadas das de staff |
| Página de estado dos serviços municipais | ✅ Disponível | P1 | H2 | Página `/service-status` alimentada por registos staff por serviço (ok/degradado/indisponível/manutenção/planeado) |
| Arquivo de editais e certidão de afixação | ✅ Disponível | P1 | H3 | Editais arquivados ficam congelados (imutáveis) com hash SHA-256 e datas de publicação/retirada; certidão imprimível em `/edicts/[id]` |
| Modo de baixo consumo de dados / impressão | 🟡 Parcial | P2 | H2 | Folha de impressão (papel-first, sem mapas/imagens nem chrome); modo de dados reduzidos continua planeado |

---

## Domínio 2 — Atendimento ao Cidadão & "O Meu Município" (Open311)

| Capacidade | Estado | Prioridade | Horizonte | Descrição |
|---|---|---|---|---|
| Reporte de anomalias na via pública (311) | ✅ Disponível | P0 | H2 | Submissão anónima com pin (`/suggest`), código de acompanhamento, SLA configurável, deduplicação, timeline pública e fotos |
| Geolocalização e fotos no reporte | ✅ Disponível | P0 | H2 | Pin/GPS no formulário e fotos com remoção de metadados EXIF no cliente (re-encode) |
| Deduplicação espacial de reportes | ✅ Disponível | P1 | H2 | Agrupa reportes públicos da mesma categoria a ≤100 m e ≤30 dias, soma o contador e mantém o código partilhado; deduplicação best-effort |
| Acompanhamento público por código e mapa | 🟡 Parcial | P1 | H2 | Código e timeline anonimizada (submetido → aceite → resolvido) e mapa público após aceite existem; triagem/encaminhamento e notificações continuam planeados |
| Balcão Único Digital (Requerimentos) | 🟡 Parcial | P0 | H2 | Formulários dinâmicos versionados por serviço, rascunhos por código+token, anexos por referência a documentos e comprovativo por código/prazo; PDF dedicado planeado |
| Autenticação de cidadão (Chave Móvel Digital / OIDC) | 🟡 Parcial | P0 | H2 | Provedor OIDC genérico activável (ex.: Autenticação.gov/CMD) já usado para votação verificada; contas/sessões de cidadão planeadas, separadas das de funcionários |
| Agendamento de atendimento presencial e vídeo | 🟡 Parcial | P1 | H2 | Marcações por balcão com slots, código de confirmação e check-in por staff; lembretes multicanal chegam com as notificações (Domínio 10) e vídeo não implementado |
| Pagamentos municipais (MB / MB Way / Ref. / Cartão) | 🟡 Parcial | P1 | H3 | Referências estilo Multibanco com dígito de controlo, estado público e liquidação por callback HMAC; PSP real exige configuração do operador |
| Gestão de Reclamações, Sugestões e Elogios | ✅ Disponível | P1 | H2 | Módulo com SLA, unidade orgânica, workflow de resposta e métricas por tipo/estado/unidade |
| Sondagens e questionários de satisfação (CSAT) | ✅ Disponível | P2 | H3 | Avaliação 1–5 pós-fecho ligada a reportes 311 e requerimentos, com média por tipo para staff |
| Caixa de notificações e mensagens bidirecionais | 🟡 Parcial | P1 | H2 | Mensagens cidadão↔staff por requerimento com pedido de elementos e prazo, acessíveis por código+email; envio por email/SMS depende do lote de notificações |
| Procuração e representação de empresas/entidades | ✅ Disponível | P2 | H3 | Submissão em representação com representante, representado, relação e declaração aceite registadas no requerimento |
| Integração API Open311 v2 | ✅ Disponível | P2 | H3 | Discovery `/.well-known/open311/v2`, serviços, criação e consulta de pedidos sobre os reportes 311 |

---

## Domínio 3 — Proteção Civil, Emergência & Operações de Campo

| Capacidade | Estado | Prioridade | Horizonte | Descrição |
|---|---|---|---|---|
| Registo e ciclo de vida de ocorrências | ✅ Disponível | P0 | H1 | Estados, severidade, versão otimista e histórico de transições |
| Feed operacional em tempo real (WebSocket) | ✅ Disponível | P0 | H1 | Notificações tenant-scoped com reconciliação pela API |
| Gestão de meios e afetação a ocorrências | ✅ Disponível | P0 | H1 | Estado disponível/alocado/fora de serviço e histórico de despacho |
| Catálogo de pontos de apoio (abrigos, saúde, etc.) | ✅ Disponível | P0 | H1 | Listagem pública agrupada e gestão interna com coordenadas |
| Catálogo de riscos municipais | ✅ Disponível | P0 | H1 | Riscos públicos e gestão interna com níveis e mitigação |
| Filtros, pesquisa, ordenação e vista Kanban/Tabela | ✅ Disponível | P0 | H1 | Filtros por estado/tipo/severidade e pesquisa de texto na API de incidentes; explorador no workspace com vistas lista/quadro/tabela em tempo real |
| Diário de operações (log cronológico estruturado) | ✅ Disponível | P0 | H2 | Registo cronológico com tipos (nota/decisão/ação/entrega), ligação a ocorrência, menções e exportação CSV; PDF via impressão da página |
| Planos de Emergência (PMEPC, incêndio, cheias) | ✅ Disponível | P0 | H2 | Planos com níveis de ativação (inativo/alerta/contingência/emergência), checklists por cargo com conclusão registada por utilizador |
| Sala de Crise / Centro de Operações Municipal (COM) | 🟡 Parcial | P1 | H2 | Wallboard `/crisis` (contagens por estado, planos ativos, vagas em abrigos, diário recente) com refresh em tempo real; organograma de comando continua planeado |
| Alertas CAP (Common Alerting Protocol 1.2) | ✅ Disponível | P1 | H2 | Geração de documentos CAP 1.2 (XML) a partir do plano de emergência ativo, com severidade/urgência por nível |
| Gestão de Turnos, Escalas e Prontidão | ✅ Disponível | P1 | H3 | Escalas de turno com equipa, cargo, janela e nível de prontidão registadas na página de proteção civil |
| Gestão de Abrigos e Vagas em Tempo Real | ✅ Disponível | P1 | H2 | Ocupação em tempo real nos pontos de apoio (ocupados/capacidade, animais permitidos, bens essenciais), pública na lista e no wallboard de crise |
| Gestão de Logística Humanitária e Donativos | ✅ Disponível | P2 | H3 | Stock com movimentos transacionais (receção/emissão/distribuição), limiar de reposição e validade; donativos registam-se como receções de stock |
| Gestão de Voluntariado de Proteção Civil | ✅ Disponível | P2 | H3 | Registo de voluntários com certificações, disponibilidade e estado de mobilização; seguros/horas continuam planeados |
| Relatórios Pós-Incidente (After-Action Review) | ✅ Disponível | P1 | H3 | Relatório por ocorrência em `/incidents/[id]/report`: linha temporal do histórico, tempos até ativo/resolvido, lições aprendidas e recomendações (imprimível) |
| Meteorologia, Risco de Incêndio e Hidrometria | 🟡 Parcial | P1 | H2 | Proxy de avisos oficiais IPMA por área (`/weather`, configurável por `IPMA_API_BASE_URL`); hidrometria/qualidade do ar continuam planeadas |
| Reunião automática de contactos vulneráveis | 🟡 Parcial | P2 | H4 | Registo restrito de contactos vulneráveis com base legal, contactos e planos de evacuação encriptados (permissão `protection:sensitive`); reunião automática continua planeada |
| Modo offline de campo (PWA + sincronização) | 🟡 Parcial | P1 | H3 | PWA instalável com shell offline; diário de operações com fila local e sincronização automática ao regressar a rede; checklists offline por expandir |
| Rastreamento GPS opcional de meios e equipas | 🟡 Parcial | P2 | H3 | Última posição GPS de meios/equipas registada por staff (`POST /resources/:id/location`, leitura staff); geocercas por turno continuam planeadas |

---

## Domínio 4 — SIG Municipal, Território & Urbanismo

| Capacidade | Estado | Prioridade | Horizonte | Descrição |
|---|---|---|---|---|
| Camadas geoespaciais tenant-scoped e vector tiles MVT | ✅ Disponível | P0 | H1 | PostGIS + endpoint de viewport e tiles vetoriais |
| Avaliações territoriais assíncronas com desenho de polígono | ✅ Disponível | P0 | H1 | Pipeline durável com worker justo por inquilino e deteção de sobreposições |
| Mapa público interativo (sem exigir login) | ✅ Disponível | P0 | H1 | Rota pública `/map` anónima com ocorrências/eventos ao vivo, pontos de apoio e riscos; staff mantém as camadas MVT |
| UI de importação de GeoJSON / Shapefile / GeoPackage | 🟡 Parcial | P0 | H1 | Assistente web de importação GeoJSON/CSV com pré-visualização e estado do job; coordenadas PT-TM06 (EPSG:3763) convertidas pelo worker via PostGIS; Shapefile/GeoPackage continuam planeados |
| Mapa de base configurável + ortofotomapas DGT | 🟡 Parcial | P0 | H1 | Alternância claro/satélite/topográfico e URL XYZ configurável por município no perfil (apontável a ortofotomapas DGT); PMTiles/offline continua planeado |
| Consulta de PDM / Plantas de Ordenamento e Condicionantes | 🟡 Parcial | P0 | H2 | Planta de localização imprimível a partir de avaliação territorial (polígono, camadas e riscos intersetados); catálogo PDM e extratos regulamentares continuam planeados |
| Licenciamento Urbanístico e Obras Particulares | 🟡 Parcial | P1 | H3 | Processo RJUE completo no Balcão (comunicação/licença/alteração/demolição), decisão por staff, taxa por referência MB e vistorias; prazos/taxas por regulamento municipal em configuração |
| Fiscalização Municipal e Autos de Contraordenação | 🟡 Parcial | P1 | H3 | Autos georreferenciados ligados a ocorrências 311, com coima e workflow jurídico; notificações legais formais continuam externas |
| Gestão de Toponímia e Números de Polícia | ✅ Disponível | P1 | H3 | Registo de toponímia com freguesia, código postal e histórico de designações; pesquisa pública em `/toponymy` |
| Cadastro Patrimonial e Terrenos Municipais | ✅ Disponível | P1 | H3 | Cadastro de parcelas com geometria, área calculada (EPSG:3763), titularidade, ónus, arrendamentos e conservação em `/parcels` |
| Análise de Rede (isócronas, rotas e cobertura) | 🟡 Parcial | P2 | H4 | Análise de cobertura em `/coverage`: distância geodesica ao ponto mais próximo por tipo (escolas, farmácias, abrigos, marcos, saúde, bombeiros); routing/isócronas continuam planeados |
| Comparador temporal de ortofotomapas (swipe) | ✅ Disponível | P2 | H4 | Comparador no mapa staff: camada satélite sobreposta com opacidade deslizante sobre o mapa base |
| Publicação WMS / WFS / OGC API Features | 🟡 Parcial | P2 | H4 | OGC API Features (Core) publicado sobre os conjuntos de dados abertos; WMS/WFS continuam planeados (requer sidecar de rendering) |
| Modelos 3D / Gémeo Digital Urbano (CityGML / 3D Tiles) | 🟡 Parcial | P3 | H5 | Extrusão 3D no mapa staff de polígonos com propriedade `height`; CityGML/3D Tiles continuam planeados |

---

## Domínio 5 — Mobilidade, Transportes & Espaço Público

| Capacidade | Estado | Prioridade | Horizonte | Descrição |
|---|---|---|---|---|
| Cortes de estrada e condicionamentos de trânsito | ✅ Disponível | P0 | H2 | Entidade dedicada com janela temporal, motivo, desvio e ponto no mapa; página pública `/roads` e registo staff; aviso automático por notice continua manual |
| Transportes públicos (GTFS / GTFS-RT) | ✅ Disponível | P1 | H3 | Importação GTFS estático (staff, ZIP), paragens e próximos horários públicos em `/mobility`, GTFS-RT por conector configurável com estado indisponível explícito |
| Estacionamento municipal e zonas tarifadas | 🟡 Parcial | P1 | H3 | Pontos com vagas, zonas e vinhetas de residente com registo/gestão staff em `/mobility/manage`; pagamentos ainda não ligados |
| Mobilidade suave (ciclovias, bike-sharing, pontos EV) | 🟡 Parcial | P2 | H3 | Camada de ciclovias, estações e carregadores EV como pontos de apoio com disponibilidade (API) |
| Transporte escolar e a pedido (zonas rurais) | ✅ Disponível | P2 | H4 | Rotas públicas e gestão staff em `/mobility(+/manage)`; reservas chegam com o Balcão Único (Lote 7) |
| Gestão de obras na via pública (coordenação) | ✅ Disponível | P1 | H3 | Calendário público filtrável + registo staff com sobreposições na mesma rua reportadas pelo backend |
| Ocupação de espaço público (esplanadas, feiras, andaimes) | ✅ Disponível | P1 | H3 | Licenças staff com código verificável publicamente em `/mobility#licence-verify` (projeção pública sem titular); submissão online chega com o Balcão Único (Lote 7) |
| Iluminação pública inteligente e semáforos | ✅ Disponível | P2 | H4 | Inventário de luminárias/semáforos/pilaretes com gestão staff, estados operacionais e mapa; ligação a avarias 311 por categoria |
| Acessibilidade urbana (barreiras, rampas, passadeiras) | ✅ Disponível | P1 | H3 | Mapa público de barreiras com lista legível alternativa em `/mobility` (API geospatial) |

---

## Domínio 6 — Ambiente, Resíduos, Água & Energia

| Capacidade | Estado | Prioridade | Horizonte | Descrição |
|---|---|---|---|---|
| Calendário de recolha de resíduos por rua/freguesia | 🟡 Parcial | P0 | H2 | Calendário por zona/freguesia e tipo de resíduo com lista pública (API); UI dedicada planeada |
| Mapa de ecopontos, oleões, pilhas e ecocentros | 🟡 Parcial | P1 | H2 | Ecopontos como pontos de apoio (`eco_point`) com nível de enchimento registado por staff |
| Pedido de recolha de monos / resíduos verdes | 🟡 Parcial | P0 | H2 | Agendamento público com código de acompanhamento e janela horária (API); foto chega com anexos do Balcão |
| Gestão de limpeza urbana e espaços verdes | 🟡 Parcial | P1 | H3 | Registo de planos/ordens de limpeza e espaços verdes por staff (API) |
| Bem-estar animal e adoção municipal (CRO) | 🟡 Parcial | P1 | H3 | Animais para adoção e perdidos/achados com lista pública (API) |
| Monitorização de água, saneamento e cortes | 🟡 Parcial | P1 | H3 | Cortes estruturados com área afetada, leituras públicas de qualidade da água; fugas via 311 |
| Eficiência energética e comunidades de energia | 🟡 Parcial | P2 | H4 | Consumos por edifício e produção solar com CO₂ evitado calculados dos registos (API) |
| Gestão florestal, faixas de combustível e queimadas | 🟡 Parcial | P0 | H2 | Pedidos de queima/queimada com estado (registo municipal; estado ICNF exige credenciais) |
| Sensores ambientais e qualidade do ar/ruído | 🟡 Parcial | P2 | H4 | Sensores com ingestão por token, séries de leituras, limiares e resumo público |
| Biodiversidade, pragas e espécies invasoras | 🟡 Parcial | P2 | H4 | Categoria dedicada de reporte 311 para pragas/invasoras com campanha registada por staff |
| Adaptação climática e ilhas de calor | 🟡 Parcial | P3 | H5 | Pontos de refúgio climático (`climate_refuge`) nos pontos de apoio e riscos municipais |

---

## Domínio 7 — Transparência, Participação Cívica & Governação

| Capacidade | Estado | Prioridade | Horizonte | Descrição |
|---|---|---|---|---|
| Registo de auditoria interno | ✅ Disponível | P0 | H1 | Eventos persistidos e consultáveis por administradores |
| Portal da Transparência Municipal | 🟡 Parcial | P0 | H2 | Página `/transparency` com contratos, indicadores e programa; orçamento/subsídios/RH agregados continuam por ligar |
| Atas, Ordens do Dia e Deliberações (CM / AM) | ✅ Disponível | P0 | H2 | Reuniões, ordem do dia, moções com histórico de versões e registo oficial agregado de votação (sem chamada nominal por membro; vídeo continua planeado) |
| Orçamento Participativo | ✅ Disponível | P1 | H3 | Ciclos, submissão anónima de propostas, validação técnica, alocação orçamental determinística e resultados publicados; votação activável com provedor OIDC de cidadão configurado pelo operador (+ registo de elegibilidade por NIF) — sem provedor configurado permanece desactivada e nenhuma votação legal é conduzida pelo produto |
| Consultas Públicas e Debates | 🟡 Parcial | P1 | H3 | Comentários sobre documentos/propostas/planos com moderação por staff (API + gestão em `/transparency/manage`); formulário por documento planeado |
| Portal de Dados Abertos (DCAT-AP / CKAN) | ✅ Disponível | P1 | H3 | Catálogo DCAT-AP com OGC API Features e exportações GeoJSON/JSON/CSV síncronas e assíncronas |
| Indicadores de Desempenho (KPIs / ODS ONU) | ✅ Disponível | P2 | H3 | Indicadores com meta, objetivo ODS e valores registados por período, publicados no portal da transparência |
| Contratação Pública e Fornecedores | 🟡 Parcial | P2 | H4 | Registo de contratos com estado/montante e ligação opcional ao BASE; sem colheita automática do portal BASE |
| Canal de Denúncias (RGPC / Lei 93/2021) | ✅ Disponível | P1 | H3 | Submissão confidencial encriptada (AES-256-GCM) com código + PIN, prazo de resposta de 90 dias e fila restrita a `protection:sensitive` |
| Carta de Compromissos e Execução de Programa | 🟡 Parcial | P2 | H4 | Projetos do programa com orçamento/executado, freguesia e coordenadas, publicados no portal; mapa público planeado |
| Integridade e Pedido de Acesso a Informação (LADA) | ✅ Disponível | P2 | H4 | Pedidos com código de acompanhamento, prazo legal e workflow de resposta/extensão/recusa por staff |

---

## Domínio 8 — Ação Social, Habitação, Educação, Cultura & Economia

| Capacidade | Estado | Prioridade | Horizonte | Descrição |
|---|---|---|---|---|
| Apoio Social e Acompanhamento de Processos | 🟡 Parcial | P1 | H3 | Processos restritos com descrição encriptada (AES-256-GCM), benefícios e unidade atribuída, apenas para `protection:sensitive`; teleassistência e banco alimentar não integrados |
| Habitação Municipal e Renda Apoiada | ✅ Disponível | P1 | H3 | Fogos municipais com lista pública, candidaturas ordenadas por rendimento e atribuição/histórico por staff |
| Educação (Inscrições, Refeições, AEC, Transportes) | 🟡 Parcial | P1 | H3 | Inscrições do encarregado com refeições, transporte escolar e alergias; ementa publicada por escola/data; faturas via referências do Balcão |
| Bibliotecas, Museus, Teatros e Desporto | 🟡 Parcial | P1 | H3 | Espaços com reservas anti-sobreposição, catálogo de biblioteca com empréstimos e limites de exemplares; bilheteira por reservas de eventos não ligada |
| Associativismo e Apoio a Coletividades | ✅ Disponível | P1 | H3 | Diretório público de associações, candidaturas a subsídios com workflow e prestação de contas registada por staff |
| Saúde Local e Rede de Cuidados / Farmácias | 🟡 Parcial | P2 | H3 | Farmácia de serviço do dia e campanhas (vacinação/rastreios) com inscrição pública; centros de saúde são referenciação externa |
| Turismo, Património e Rotas Culturais | 🟡 Parcial | P2 | H4 | Rotas pedestres com download GPX e POIs turísticos no mapa público; alojamentos e guia comercial não integrados |
| Comércio Local, Feiras, Mercados e Emprego | 🟡 Parcial | P2 | H4 | Bolsa de lojas vagas pública e licenças de banca verificáveis por código; eventos de mercado usam a agenda existente |
| Apoio ao Investidor e Empresas (Balcão do Empreendedor) | 🟡 Parcial | P2 | H4 | Registo staff de interesses de investimento por setor/zona; licenciamento económico via formulários do Balcão |
| Gestão de Cemitérios Municipais | 🟡 Parcial | P2 | H4 | Jazigos/covas com titular e validade de concessão; pesquisa pública de localização por nome/referência; movimentos como registo staff básico |

---

## Domínio 9 — Backoffice Operacional, Ativos, Frotas & Work Orders

| Capacidade | Estado | Prioridade | Horizonte | Descrição |
|---|---|---|---|---|
| Gestão de equipa e papéis (RBAC por inquilino) | ✅ Disponível | P0 | H1 | Convites, alteração de papéis, remoção com auditoria |
| Perfil institucional e branding por município | ✅ Disponível | P0 | H1 | Contactos, notas internas privadas, idioma e identidade visual |
| Ordens de Trabalho (Work Orders) e Manutenção | ✅ Disponível | P0 | H2 | Criação manual e a partir de ocorrências/reportes 311 e requerimentos, com custos imputados de stock valorado por ordem |
| Inventário de Ativos Municipais (EAM/CMMS) | ✅ Disponível | P1 | H3 | Ativos com planos de manutenção preventiva (alertas de vencimento) e registo de inspeções |
| Gestão de Frotas e Combustível | ✅ Disponível | P1 | H3 | Viaturas com seguro/inspeção/revisão sob alerta, registos de combustível e reservas internas anti-sobreposição |
| Gestão de Armazéns, Stocks e Materiais | ✅ Disponível | P2 | H4 | Entradas/saídas ligadas a ordens de trabalho, custo unitário por item, limiares de reposição e alertas de validade |
| Gestão Documental Eletrónica (GED) e Arquivo | 🟡 Parcial | P1 | H2 | Pastas, versões encadeadas, retenção e legal hold (bloqueia eliminação); OCR não implementado |
| Workflow e Assinatura Digital Qualificada | 🟡 Parcial | P1 | H3 | Despachos internos com selo SHA-256 e carimbo temporal verificável; assinatura qualificada eIDAS depende de conector do operador |
| Tesouraria, Taxas e Conciliação Bancária | 🟡 Parcial | P2 | H4 | Faturas com plano de prestações sobre referências Multibanco e estado derivado dos pagamentos; integração ERP/SNC-AP não ligada |
| Gestão de Contratos e Alertas de Renovação | ✅ Disponível | P2 | H3 | Contratos geridos com prazos, garantia, gestor e alertas de renovação configuráveis por contrato |
| Portal do Trabalhador Municipal | 🟡 Parcial | P2 | H4 | Pedidos de férias/troca/formação com decisão, comunicados internos e reportes de segurança no trabalho; dados de RH permanecem externos |
| Business Intelligence e Relatórios Agendados | 🟡 Parcial | P1 | H3 | Painel `/backoffice` com KPIs e SLA (ocorrências, pedidos, reclamações, CSAT, frotas/stock) e exportação CSV a pedido; envio agendado não implementado |

---

## Domínio 10 — Plataforma SaaS, Multi-Tenancy, Segurança & Interoperabilidade

| Capacidade | Estado | Prioridade | Horizonte | Descrição |
|---|---|---|---|---|
| Isolamento RLS por inquilino em todas as BD | ✅ Disponível | P0 | H1 | PostgreSQL com papel restrito e resolução server-side |
| Administração global de municípios (suspender/ativar) | ✅ Disponível | P0 | H1 | Separada explicitamente da administração de inquilino |
| Escalamento justo de tarefas assíncronas (worker) | ✅ Disponível | P0 | H1 | Quotas e bulkhead por inquilino (ADR-0011) |
| 53 catálogos de idiomas + RTL em `apps/web` | 🟡 Parcial | P1 | H2 | `en-GB` e `pt-PT` revistos; 51 em revisão nativa pendente |
| Autenticação forte (MFA/TOTP, WebAuthn/Passkeys, SSO) | 🟡 Parcial | P0 | H2 | MFA TOTP implementado (segredos encriptados AES-256-GCM): obrigatório para administradores de plataforma no login, ativável pelos restantes utilizadores nas definições; WebAuthn/passkeys e SSO staff continuam planeados |
| Gestão de sessões ativas e revogação seletiva | ✅ Disponível | P1 | H2 | Lista de sessões do utilizador nas definições com revogação seletiva (inclui a sessão atual) |
| Encriptação por campo para dados sensíveis (RGPD) | ✅ Disponível | P0 | H2 | Utilitário AES-256-GCM em `@civitas/service-kit` (`FIELD_ENCRYPTION_KEY_B64`, fail-closed) aplicado a segredos TOTP e reutilizado em denúncias/contactos vulneráveis/ação social |
| Direitos RGPD automatizados (portabilidade, esquecimento, consentimentos) | 🟡 Parcial | P0 | H2 | Auto-serviço nas definições: exportação JSON dos meus dados e eliminação de conta (anonimização + revogação total); registo DPO de pedidos com prazo de 30 dias; consentimentos vivem nas subscrições de alerta |
| Provisionamento self-service / onboarding assistido | 🟡 Parcial | P1 | H3 | Wizard de criação de município na página de plataforma (slug/domínio/admin); TLS/DNS automatizados continuam planeados |
| Domínios personalizados (custom domains) por câmara | 🟡 Parcial | P1 | H2 | Domínios adicionais por município com verificação DNS TXT (`_civitas-challenge`); domínios não verificados não resolvem; certificados continuam manuais |
| Escala intermunicipal (CIM / federação de municípios) | 🟡 Parcial | P2 | H4 | Acordos consentidos entre municípios com leitura partilhada de meios após verificação fail-closed; partilha de camadas por acordo registado |
| Conectores nacionais/europeus | 🟡 Parcial | P1 | H3–H4 | Registo configurável por conector (iAP, Notificações do Estado, GAP, PPAP, BASE, DGT, ICNF, ANEPC/CAP, SNIG, Autenticação.gov) com estado honesto; chamadas reais exigem credenciais do operador (IPMA e CAP já operacionais) |
| Webhooks de saída assinados (HMAC) e API pública OAuth2 | ✅ Disponível | P1 | H3 | OAuth2 client_credentials por município e webhooks HMAC com retries limitados, registo de entregas e segredo encriptado |
| Notificações fiáveis (Email, SMS, Push, WhatsApp) | 🟡 Parcial | P0 | H2 | Fila durável com templates por idioma/canal, throttling por quotas dos serviços, callbacks de entrega/bounce e envio por gateway HMAC configurável; sem gateway configurado as entregas ficam em fila visível |
| Retenção, backups testados e recuperação de desastre (DR) | 🟡 Parcial | P0 | H1 | Drill `scripts/backup-test.sh` executado com sucesso (dump de todas as bases + restauro verificado) e runbook com RPO/RTO; agendamento externo do drill a cargo do operador |
| Observabilidade completa (OTel, métricas, alertas SLO) | 🟡 Parcial | P0 | H1 | Perfil `observability` do compose com Prometheus/Grafana sobre `/metrics` de todos os serviços; alertas SLO documentados por métrica |
| Testes de carga, caos e acessibilidade contínua | 🟡 Parcial | P0 | H1 | Playwright + axe-core, testes k6/load existentes, revisão manual com leitor de ecrã |
| App móvel nativa / PWA instalável (Cidadão + Campo) | 🟡 Parcial | P1 | H3 | PWA instalável (manifest + service worker + offline) para cidadão e campo; câmara/GPS usam APIs do browser, sem app nativa |
| Copiloto de IA municipal com governação | 🟡 Parcial | P3 | H5 | Registo municipal de sistemas de IA e sugestão de triagem por regras determinísticas com confirmação humana obrigatória e auditada; LLM/RAG externo não ligado |

---

## Capacidades governamentais adoptáveis (investigação 2026-12-26)

Fontes oficiais consultadas: ARTE — Agência para a Reforma Tecnológica do Estado (arte.gov.pt: identidade digital, interoperabilidade iAP) e portal nacional de dados abertos dados.gov.pt. Síntese do que uma instituição pública pode adoptar/reutilizar, com o estado actual na Civitas:

| Capacidade | Fonte / padrão | Estado na Civitas | Fase proposta |
|---|---|---|---|
| Interoperabilidade iAP «once-only» (troca segura de dados entre entidades) | ARTE/iAP | 🟡 Parcial (registo de conector configurável; sem credenciais não há consumo) | Fase 5 |
| Notificações do Estado (comunicações oficiais com rastreabilidade e validade legal) | ARTE | 🟡 Parcial (fila de notificações com registo de entrega pronta para o gateway; ligação oficial por configurar) | Fase 5 |
| Gateway de Mensagens SMS (GAP) centralizado e auditável | ARTE | 🟡 Parcial (canal SMS na fila de notificações via gateway HMAC; contrato GAP por configurar) | Fase 5 |
| Gateway de Pagamentos (PPAP) para taxas e serviços | ARTE | 🟡 Parcial (referências Multibanco + callback HMAC; PPAP por configurar) | Fase 5 |
| Aceleradores de Processos (componentes reutilizáveis de serviços digitais) | ARTE | 🟡 Parcial (módulos próprios por serviço) | Fase 5 |
| Interoperabilidade transfronteiriça UE (cidadãos/empresas de outros Estados-Membros) | ARTE / normas europeias | 🟡 Parcial (OIDC genérico reutilizável por IdPs europeus; flows nacionais por configurar) | Fase 5 |
| Identificação/autenticação oficial (Cartão de Cidadão, CMD, MFA) | 🟡 Parcial (OIDC genérico para votação; MFA TOTP de staff implementado, obrigatório p/ administradores de plataforma) | Fase 2/5 |
| Assinatura digital qualificada e certificação eletrónica | ARTE | 🟡 Parcial (selo hash com carimbo temporal em despachos; assinatura qualificada eIDAS depende de conector) | Fase 3 |
| gov.pt / app gov.pt e Loja de Cidadão Virtual (integração no ecossistema nacional) | ARTE | 🟡 Parcial (avaliação concluída em `docs/architecture/mosaico-govpt-assessment.md`; integração por APIs) | Fase 6 |
| Sistema de design público Mosaico (avaliação de compatibilidade com o Civic Record) | ARTE (mosaico.gov.pt) | ✅ Avaliação concluída (manter identidade municipal; rever tokens periodicamente) | Fase 6 |
| Dados abertos DCAT-AP com colheita para dados.gov.pt e data.europa.eu (incl. conjuntos de alto valor) | dados.gov.pt (udata) / Diretiva (UE) 2019/1024 | 🟡 Parcial (catálogo DCAT-AP colhível por HTTP; registo nas plataformas é ato do operador) | Fase 6 |
| IA responsável na AP (IA.gov): registo e governação de sistemas de IA municipais | ARTE (ia.gov.pt) | 🟡 Parcial (registo de conector configurável; sem credenciais não há consumo) | Fase 6 |
| Cibersegurança articulada com o CNCS e resposta a incidentes | ARTE/CNCS | 🟡 Parcial (registo de incidentes NIS2 + processo documentado em `docs/security/incident-response.md`) | Fase 6 |
| Declaração de acessibilidade e mecanismo de feedback (utilizadores com deficiência) | Prática ARTE (declaração pública) / requisitos UE de acessibilidade web | ✅ Disponível (página `/accessibility` com formulário de feedback triado por staff) | Fase 6 |

Notas de rigor: endpoints, scopes e credenciais de IdPs/gateways nacionais são sempre confirmados nos metadados oficiais do serviço à data da integração — nunca fixados no código. Nenhuma capacidade acima implica dados fictícios: sem ligação real configurada, a Civitas mostra o estado honesto (indisponível/planeado).

---

## Sequenciamento Recomendado (Próximas Entregas Concretas)

### Fase 1 — Consolidação & Novo Front-End (Imediato · H1)
1. Decisão registada: `apps/web` é o front-end de referência (a experiência `apps/portal` foi arquivada fora do repositório e não será recommitada); consolidar componentes e sistema de design em `apps/web`.
2. Corrigir falhas silenciosas nos clientes BFF (distinguir **erro/indisponível** de **lista vazia** em todo o stack).
3. Implementar ciclo de refresh/backoff limitado em `useRealtime` e multiplexar tópicos num único WebSocket por sessão.
4. Corrigir bidi RTL (`<bdi dir="ltr">`) em telefones, emails, URLs, códigos e coordenadas; adicionar fuso horário configurável por município (`Europe/Lisbon` por omissão em PT).
5. Adicionar mapa base configurável e UI de importação GeoJSON/CSV no serviço geoespacial.
6. Publicar testes E2E Playwright e axe-core para `apps/web` com stack completo ativo.

### Fase 2 — Balcão Cívico & Sala de Operações (H2)
1. **Reportes 311 + Balcão Único** (submissão pública, fotos, pin no mapa, tracking por código, SLA e triagem).
2. **Diário de Operações & Planos de Emergência** (checklists, anexos, histórico de decisões, alertas multicanal Email/SMS/Push).
3. **Agendamentos & Notificações** (atendimento presencial, filas, subscrição por freguesia/tema).
4. **MFA/Passkeys & Conformidade RGPD** (painel DPO, consentimentos e exportação de dados).
5. **Calendário de Resíduos & Recolha de Monos** (impacto imediato no uso diário pelos munícipes).

### Fase 3 — Governação, Urbanismo & Transparência (H3)
1. **Portal da Transparência & Dados Abertos (DCAT-AP)** + **Atas/Deliberações**.
2. **Orçamento Participativo & Consultas Públicas**.
3. **Ordens de Trabalho (Work Orders) & Fiscalização Municipal**.
4. **Pagamentos Municipais & Licenciamento / Ocupação de Espaço Público**.
5. **App PWA / Campo Offline** e **Canal de Denúncias encriptado**.

### Fase 4 — Município Inteligente & Intermunicipal (H4–H5)
1. **EAM/Ativos, Frotas, Armazéns** e **Ação Social/Habitação/Educação/Cultura**.
2. **Integração IoT (água, ar, ruído, estacionamento, resíduos, iluminação)** via pipeline assíncrono durável.
3. **Interoperabilidade nacional/europeia** (CMD, BASE, IPMA, DGT, ICNF, SNIG/INSPIRE, CAP, Open311, GTFS).
4. **Federação Intermunicipal (CIM)** com partilha controlada de recursos e layers em emergências regionais.
5. **IA Assistiva Auditável** (RAG sobre regulamentos/atas, triagem sugerida e resumos com revisão humana obrigatória).

### Fase 5 — Interoperabilidade Nacional & Confiança Digital (H3–H4)
1. **iAP «once-only»** e **Notificações do Estado**: consumir dados já conhecidos por outras entidades em vez de pedir de novo ao cidadão; comunicações oficiais rastreáveis.
2. **GAP (SMS)** e **PPAP (pagamentos)** como gateways configuráveis: alertas multicanal e pagamentos municipais sem construir infraestrutura própria de SMS/pagamentos.
3. **Assinatura digital qualificada** e **identidade transfronteiriça UE**: documentos assinados com valor legal e acesso por cidadãos europeus.
4. **MFA/passkeys obrigatórios** para administradores de plataforma e proteção civil (Domínio 10).

### Fase 6 — Dados Abertos, Acessibilidade & Governação (H4–H5)
1. **Portal de Dados Abertos DCAT-AP** com colheita automática para dados.gov.pt/data.europa.eu (incl. conjuntos de alto valor geoespaciais) e metadados de qualidade.
2. **Declaração de acessibilidade** pública com mecanismo de feedback e monitorização contínua WCAG.
3. **Prontidão NIS2/CNCS**: inventário de sistemas, registo e notificação de incidentes, exercícios de restauro testados.
4. **Governação de IA** à imagem da IA.gov: registo municipal de sistemas de IA, avaliação de risco e revisão humana obrigatória.
5. **Integrações gov.pt/app gov.pt** e avaliação de compatibilidade com o sistema de design Mosaico.

---

## Métricas de Sucesso do Produto

| Dimensão | Indicador | Meta Inicial |
|---|---|---|
| Experiência Cidadão | Tempo para encontrar contacto/aviso/abrigo | < 10 s (mobile e desktop) |
| Acessibilidade | Violações WCAG 2.2 AA sérias/críticas | 0 em todas as rotas principais |
| Fiabilidade Operacional | Falsos "sem dados" em falha de serviço | 0 (estado degradado explícito) |
| Tempo Real | Latência de invalidação UI após evento | < 1,5 s (p95) |
| Performance Web | LCP em 4G mobile (portal público) | < 2,5 s |
| Isolamento Multi-Inquilino | Fugas entre inquilinos em testes automatizados | 0 |
| Adoção Municipal | Resolução de reportes 311 dentro do SLA | ≥ 85% |
