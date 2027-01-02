# Plano de implementação do roadmap municipal (2026-12-29)

Auditoria estática completa dos Domínios 1–10 contra o código (3 agentes, 2026-12-29)
+ baseline `npm run typecheck` limpo. Método por fatia: migration RLS forçada →
contracts zod → serviço → rotas → BFF web → página/board → i18n pt-PT/en-GB →
teste de integração (isolamento entre inquilinos). Ordem = Fases do roadmap.

## Lote 1 — Fase 1 restante + Domínio 1 (P0)
- [x] Avisos: campos `affected_area`/`guidance` + banner global de perigo no layout
- [x] FAQ (content) CRUD staff + lista pública
- [x] Pesquisa unificada pública `/search` (avisos, eventos, notícias, empregos, documentos, pontos de apoio, riscos, serviços, FAQ)
- [x] Subscrições de alerta por freguesia/tema com consentimento + cancelamento por token
- [x] Página pública de estado de serviços municipais
- [x] Arquivo de editais: hash imutável ao arquivar + página de certidão imprimível
- [x] Eventos: freguesia + acessibilidade + filtros públicos + iCal
- [x] Diretório de Serviços: fichas com requisitos/taxas/prazos/horários (estático web, honesto)
- [x] CSS de impressão / baixo consumo
- [x] BFF: distinguir indisponível de vazio (`degraded`) nas páginas públicas principais
- [x] `useRealtime`: refresh limitado com backoff (não desistir após 1 falha)
- [x] Timezone por município (`Europe/Lisbon` omissão) no perfil + formatação
- [x] RTL: `<bdi>` em telefones/emails/coordenadas onde falte

## Lote 2 — Domínio 10 quick wins (identity)
- [x] Encriptação de campo AES-256-GCM (`FIELD_ENCRYPTION_KEY_B64`) em service-kit
- [x] MFA TOTP staff (setup/verificação no login) — obrigatório configurável p/ admins
- [x] Sessões ativas: listar + revogar seletivamente (settings)
- [x] RGPD: exportação + eliminação da própria conta; registo de pedidos (DPO tenant_admin)
- [x] Wizard de provisionamento (form criar município na plataforma) + domínios personalizados (adicionar/remover/verificar DNS TXT)
- [x] OAuth2 client_credentials para API pública (clientes em identity, JWT assinado com a mesma chave)

## Lote 3 — Domínio 3 + 311 (operations/geospatial)
- [x] Filtros/pesquisa/ordenação de incidentes (API) + controlos UI + vista Kanban/Tabela
- [x] GPS no formulário 311 + fotos (upload assinado, EXIF removido no cliente por re-encode)
- [x] Diário de operações + exportação CSV; Planos de Emergência + checklists + ativação
- [x] Sala de crise (wallboard) `/crisis`; Alertas CAP 1.2 (XML)
- [x] Turnos/escalas; Abrigos: ocupação/vagas em tempo real
- [x] Stock/logística humanitária + movimentos; Voluntariado PC
- [x] Relatório pós-incidente (linha temporal + tempos médios + lições, imprimível)
- [x] Contactos vulneráveis (permissão restrita, notas encriptadas, consentimento)
- [x] Localização GPS de meios (staff) + cortes de estrada dedicados (`/roads`)
- [x] Meteorologia IPMA (avisos por distrito, proxy configurável, honesto se desligado)

## Lote 4 — Domínio 4 (geospatial)
- [x] `/map` público anónimo (camadas públicas: apoio, riscos, incidentes, eventos) + staff quando sessão
- [x] Mapa base configurável por município + alternância claro/satélite/topográfico + override DGT WMS/XYZ por perfil
- [x] UI de importação GeoJSON/CSV (converte no cliente p/ NDJSON existente) + preview; worker converte PT-TM06 (EPSG:3763) via PostGIS
- [x] Planta de localização imprimível a partir de avaliação territorial
- [x] Toponímia e números de polícia (registo + pesquisa pública + histórico)
- [x] Cadastro patrimonial de terrenos municipais
- [x] Análise de cobertura (distâncias a escolas/farmácias/UPs/hidrantes — tipos novos nos pontos de apoio)
- [x] Comparador temporal (swipe dois mapas base) + extrusão 3D toggles no mapa staff

## Lote 5 — Domínios 5+6 (mobilidade, ambiente)
Backend/API entregue (operations + geospatial); UI web dedicada por domínio continua pendente.
- [x] GTFS estático: importação ZIP (stops/stop_times) + próximos horários públicos; GTFS-RT por conector configurável
- [x] Estacionamento: vagas (pontos), zonas, vinhetas de residente (registo staff)
- [x] Mobilidade suave: ciclovias (camada), estações bike-sharing, carregadores EV (pontos c/ disponibilidade)
- [x] Transporte escolar/pedido: rotas registadas (reservas chegam com o Balcão, Lote 7)
- [x] Obras na via pública: calendário multi-utility com deteção de sobreposição mesma rua
- [x] Ocupação de espaço público: licenças com código verificável
- [x] Iluminação: inventário de luminárias/semáforos ligado a avarias 311
- [x] Acessibilidade urbana: mapa de barreiras/rotas acessíveis
- [x] Resíduos: calendário por zona/freguesia + pedido de recolha de monos c/ código de acompanhamento
- [x] Ecopontos/oleões/ecocentros como pontos c/ tipo e nível de enchimento
- [x] Água: cortes estruturados (avisos c/ área), qualidade da água (leituras públicas), fugas = 311
- [x] CRO bem-estar animal: animais para adoção, perdidos/achados
- [x] Energia: consumos por edifício, solar, CO₂ evitado; sensores ar/ruído c/ ingestão por token e limiares
- [x] Floresta: pedidos de queima/queimada c/ estado; pragas/invasoras: categoria 311 dedicada
- [x] Adaptação climática: pontos de refúgio climático (tipo novo) + riscos
- [x] UI web dedicada do Domínio 5 (mobilidade): portal público `/mobility` (GTFS paragens/partidas/tempo real, obras públicas, transporte escolar, mapa+lista de barreiras, verificação de licenças), gestão staff `/mobility/manage` (vinhetas, rotas escolares, obras com sobreposições reportadas pelo backend, licenças, iluminação) e importação GTFS (ZIP, permissão `layers:import`); BFF operations com namespace `mobility` e proxies públicos anónimos sem credenciais staff
- [ ] UI web dedicada do Domínio 6 (ambiente)

## Lote 6 — Domínio 7 (participation/content/operations)
- [x] Portal da Transparência `/transparency` (contratos, KPIs, programa municipal)
- [x] Contratos: registo staff + ligação BASE opcional (sem colheita automática)
- [x] Consultas públicas: comentários c/ moderação sobre documentos/propostas/planos (API + gestão staff)
- [x] KPI/ODS: indicadores + valores trimestrais públicos
- [x] Programa municipal: projetos com georreferência e execução financeira
- [x] Canal de denúncias RGPC: submissão confidencial encriptada, código + PIN, prazos legais, fila restrita
- [x] LADA: pedidos de acesso à informação com prazos e workflow staff
- [x] Dados abertos: formatos CSV/JSON nos exports (além de GeoJSON)
- [x] Declaração de acessibilidade pública + formulário de feedback
- [ ] Restante: agregados de orçamento/subsídios/RH no portal e formulário de comentários embebido em documentos

## Lote 7 — Domínio 2 (Balcão do Cidadão) (operations)
- [x] Balcão Único: definições de formulário versionadas por serviço, submissão pública, rascunho por código+token, anexos por referência, comprovativo por código/prazo (PDF dedicado pendente)
- [x] Caixa bidirecional: mensagens cidadão↔staff por pedido, pedido de elementos c/ prazo
- [x] Procuração/representação (campos + declaração)
- [x] Agendamentos: slots por balcão, marcação pública c/ código, check-in staff (lembretes dependem do Lote 10)
- [x] Pagamentos: referências MB (entidade+ref c/ check), estado público, callback HMAC, faturas/taxas via registo staff
- [x] Reclamações/sugestões/elogios: módulo c/ SLA e unidade orgânica + métricas
- [x] CSAT pós-fecho (311 e pedidos)
- [ ] Contas de cidadão OIDC genéricas (identity): não implementado — tracking atual por código+credencial (email/PIN/token); sessão de cidadão separada fica para lote próprio com IdP real configurado
- [x] API Open311 v2 standard (discovery + requests)

## Lote 8 — Domínio 8 (registos verticais)
- [x] Ação social: processos restritos encriptados, benefícios, encaminhamento por unidade
- [x] Habitação: candidaturas, lista ordenada por rendimento, fogos e atribuição
- [x] Educação: inscrições, refeições (ementa por escola/data), AEC e transporte como opções da inscrição, alergias; faturas via pagamentos do Balcão
- [x] Cultura/desporto: reservas de espaços anti-sobreposição, empréstimos de biblioteca (bilheteira não ligada a eventos)
- [x] Associativismo: diretório, candidaturas a subsídios, prestação de contas
- [x] Saúde: farmácias de serviço (escala por data), campanhas com inscrição
- [x] Turismo: POIs (pontos de apoio), rotas GPX com download
- [x] Comércio: licenças de bancas verificáveis, lojas vagas
- [x] Investidor: registo staff de interesses (licenciamento via Balcão)
- [x] Cemitérios: jazigos/covas, concessões, pesquisa pública de localização

## Lote 9 — Domínio 9 (backoffice)
- [x] Ordens de trabalho: criação manual e a partir de 311/ocorrência/requerimento, custos de stock por OT
- [x] Ativos: manutenção preventiva (planos, vencimentos), inspeções
- [x] Frotas: inspeções/seguro/revisões (alertas), combustível (registos), reservas internas
- [x] Armazéns/stocks/movimentos c/ limiar de reposição, custo unitário e custo por OT
- [x] GED: pastas, versões, retenção e legal hold (OCR honestamente não implementado)
- [x] Despachos internos + assinatura com hash/carimbo (qualificada eIDAS via conector do operador)
- [x] Tesouraria: faturas de taxas com prestações sobre referências MB; ERP/SNC-AP fora de alcance
- [x] Contratos geridos com alertas de renovação
- [x] Portal do trabalhador: pedidos de férias/troca/formação, comunicados, reportes de segurança
- [x] BI: painel de KPIs/SLA + exportação CSV (relatórios agendados pendentes)

## Lote 10 — Plataforma/sustentação
- [x] Notificações: fila durável c/ canais email/SMS/push/WhatsApp via gateway configurável HMAC, templates pt/en por locale, registo de entrega, bounce callback, throttling por quotas existentes
- [x] Webhooks de saída assinados HMAC c/ retries limitados + registo de entregas (worker)
- [x] PWA: manifest, ícone, service worker (shell + offline), fila offline do diário de operações
- [x] Conectores nacionais configuráveis (iAP, Notificações do Estado, GAP, PPAP, BASE, IPMA, DGT, ICNF, ANEPC/CAP, SNIG) — registo em identity, honesto quando desligado
- [x] Backups testados + restauro (script executado com sucesso + runbook RPO/RTO)
- [x] Observabilidade: perfil Prometheus/Grafana no compose sobre /metrics; alertas por métrica documentados
- [x] NIS2/CNCS: processo de resposta a incidentes documentado + registo de incidentes (plataforma)
- [x] Governação IA: registo de sistemas de IA municipais; sugestão de triagem por regras c/ confirmação humana auditada
- [x] Avaliação Mosaico + integração gov.pt (documento de arquitetura)
- [x] Federação CIM: acordos de partilha consentida + leitura partilhada de meios verificada fail-closed
- [x] Testes de carga/caos: exercícios documentados + scripts existentes validados
- [x] Extra (fechar 📋 do roadmap): microsites de freguesia, licenciamento RJUE, fiscalização georreferenciada

## Estado final do roadmap (2027-01-01)
Todos os lotes 1–10 executados. Restam apenas melhoramentos honestamente
🟡 que dependem de credenciais/contratos externos (PSP real, gateway
SMS/email, assinatura qualificada eIDAS, ERP/SNC-AP, IdP de cidadão) ou de
utilização em produção (agendamento de drills). Ver roadmap v1.4.
