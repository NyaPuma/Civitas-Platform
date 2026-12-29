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
- [ ] Encriptação de campo AES-256-GCM (`FIELD_ENCRYPTION_KEY_B64`) em service-kit
- [ ] MFA TOTP staff (setup/verificação no login) — obrigatório configurável p/ admins
- [ ] Sessões ativas: listar + revogar seletivamente (settings)
- [ ] RGPD: exportação + eliminação da própria conta; registo de pedidos (DPO tenant_admin)
- [ ] Wizard de provisionamento (form criar município na plataforma) + domínios personalizados (adicionar/remover/verificar DNS TXT)
- [ ] OAuth2 client_credentials para API pública (clientes em identity, JWT assinado com a mesma chave)

## Lote 3 — Domínio 3 + 311 (operations/geospatial)
- [ ] Filtros/pesquisa/ordenação de incidentes (API) + controlos UI + vista Kanban/Tabela
- [ ] GPS no formulário 311 + fotos (upload assinado, EXIF removido no cliente por re-encode)
- [ ] Diário de operações + exportação CSV; Planos de Emergência + checklists + ativação
- [ ] Sala de crise (wallboard) `/crisis`; Alertas CAP 1.2 (XML)
- [ ] Turnos/escalas; Abrigos: ocupação/vagas em tempo real
- [ ] Stock/logística humanitária + movimentos; Voluntariado PC
- [ ] Relatório pós-incidente (linha temporal + tempos médios + lições, imprimível)
- [ ] Contactos vulneráveis (permissão restrita, notas encriptadas, consentimento)
- [ ] Localização GPS de meios (staff) + cortes de estrada dedicados (`/roads`)
- [ ] Meteorologia IPMA (avisos por distrito, proxy configurável, honesto se desligado)

## Lote 4 — Domínio 4 (geospatial)
- [ ] `/map` público anónimo (camadas públicas: apoio, riscos, incidentes, eventos) + staff quando sessão
- [ ] Mapa base configurável por município + alternância claro/satélite/topográfico + override DGT WMS/XYZ por perfil
- [ ] UI de importação GeoJSON/CSV (converte no cliente p/ NDJSON existente) + preview; worker converte PT-TM06 (EPSG:3763) via PostGIS
- [ ] Planta de localização imprimível a partir de avaliação territorial
- [ ] Toponímia e números de polícia (registo + pesquisa pública + histórico)
- [ ] Cadastro patrimonial de terrenos municipais
- [ ] Análise de cobertura (distâncias a escolas/farmácias/UPs/hidrantes — tipos novos nos pontos de apoio)
- [ ] Comparador temporal (swipe dois mapas base) + extrusão 3D toggles no mapa staff

## Lote 5 — Domínios 5+6 (mobilidade, ambiente)
- [ ] GTFS estático: importação ZIP (stops/stop_times) + próximos horários públicos `/transport`; GTFS-RT por conector configurável
- [ ] Estacionamento: vagas (pontos), zonas, vinhetas de residente (registo staff)
- [ ] Mobilidade suave: ciclovias (camada), estações bike-sharing, carregadores EV (pontos c/ disponibilidade)
- [ ] Transporte escolar/pedido: rotas registadas + reserva via Balcão
- [ ] Obras na via pública: calendário multi-utility com deteção de sobreposição mesma rua
- [ ] Ocupação de espaço público: licenças com código QR verificável publicamente
- [ ] Iluminação: inventário de luminárias/semáforos ligado a avarias 311
- [ ] Acessibilidade urbana: mapa de barreiras/rotas acessíveis
- [ ] Resíduos: calendário por zona/freguesia + pedido de recolha de monos c/ código de acompanhamento
- [ ] Ecopontos/oleões/ecocentros como pontos c/ tipo e nível de enchimento
- [ ] Água: cortes estruturados (avisos c/ área), qualidade da água (leituras públicas), fugas = 311
- [ ] CRO bem-estar animal: animais para adoção, perdidos/achados
- [ ] Energia: consumos por edifício, solar, CO₂ evitado; sensores ar/ruído c/ ingestão por token e limiares
- [ ] Floresta: pedidos de queima/queimada c/ estado; pragas/invasoras: categoria 311 dedicada
- [ ] Adaptação climática: pontos de refúgio climático (tipo novo) + riscos

## Lote 6 — Domínio 7 (participation/content/operations)
- [ ] Portal da Transparência `/transparency` (contratos, subsídios, orçamento/doc., KPIs, atas)
- [ ] Contratos: registo staff + alertas de renovação + ligação BASE opcional
- [ ] Consultas públicas: comentários c/ moderação sobre documentos/propostas/planos
- [ ] KPI/ODS: indicadores + valores trimestrais públicos
- [ ] Programa municipal: projetos com georreferência e execução financeira
- [ ] Canal de denúncias RGPC: submissão confidencial encriptada, código + PIN, prazos legais, fila restrita
- [ ] LADA: pedidos de acesso à informação com prazos e workflow staff
- [ ] Dados abertos: formatos CSV/JSON nos exports (hoje GeoJSON)
- [ ] Declaração de acessibilidade pública + formulário de feedback

## Lote 7 — Domínio 2 (Balcão do Cidadão) (operations)
- [ ] Balcão Único: definições de formulário versionadas por serviço, submissão pública, rascunho por código+token, anexos assinados, comprovativo imprimível
- [ ] Caixa bidirecional: mensagens cidadão↔staff por pedido, pedido de elementos c/ prazo
- [ ] Procuração/representação (campos + declaração)
- [ ] Agendamentos: slots por balcão, marcação pública c/ código, check-in staff
- [ ] Pagamentos: referências MB (entidade+ref c/ check), estado público, callback HMAC (PPAP-style), faturas/taxas
- [ ] Reclamações/sugestões/elogios: módulo c/ SLA e unidade orgânica + métricas
- [ ] CSAT pós-fecho (311 e pedidos)
- [ ] Contas de cidadão OIDC genéricas (identity, sessão separada, honesto se não configurado)
- [ ] API Open311 v2 standard (discovery + requests)

## Lote 8 — Domínio 8 (registos verticais)
- [ ] Ação social: processos restritos encriptados, benefícios, encaminhamento
- [ ] Habitação: candidaturas, lista ordenada, fogos e contratos
- [ ] Educação: inscrições, refeições, AEC, transporte, alergias, faturas via pagamentos
- [ ] Cultura/desporto: reservas de espaços, bilheteira por reservas, empréstimos de biblioteca (registo mínimo)
- [ ] Associativismo: registo de associações, candidaturas a subsídios, prestação de contas
- [ ] Saúde: farmácias de serviço (escala), campanhas de vacinação/rastreio
- [ ] Turismo: POIs, rotas GPX (download), guia
- [ ] Comércio: licenças de bancas (ocupação), lojas vagas
- [ ] Investidor: licenças económicas (Balcão) + registo staff
- [ ] Cemitérios: jazigos/covas, concessões, pesquisa pública de localização

## Lote 9 — Domínio 9 (backoffice)
- [ ] Ordens de trabalho: entidade dedicada, criação manual e a partir de 311/ocorrência, custos
- [ ] Ativos: manutenção preventiva (planos, vencimentos), inspeções
- [ ] Frotas: inspeções/seguro/revisões (alertas), combustível (registos), reservas internas
- [ ] Armazéns/stocks/movimentos (Lote 3) c/ limiar de reposição e custo por OT
- [ ] GED: pastas, versões, retenção (OCR: honesto parcial — extração de texto quando disponível)
- [ ] Despachos internos + assinatura com hash/carimbo (qualificada eIDAS via conector)
- [ ] Tesouraria: faturas de taxas, planos prestacionais, conciliação por callback/manual
- [ ] Portal do trabalhador: pedidos de férias/troca de turno/formação, comunicações, reportes de segurança
- [ ] BI: painel de KPIs/SLA + exportação CSV; relatórios agendados via worker→documentos

## Lote 10 — Plataforma/sustentação
- [ ] Notificações: outbox c/ canais email/SMS/push/WhatsApp via gateway configurável HMAC, templates pt/en, registo de entrega, bounce callback, throttling
- [ ] Webhooks de saída assinados HMAC c/ retries + registo de entregas (worker)
- [ ] PWA: manifest, ícones, service worker (shell + offline), fila offline do diário de operações
- [ ] Conectores nacionais configuráveis (iAP, Notificações do Estado, GAP, PPAP, BASE, IPMA, DGT, ICNF, ANEPC/CAP, SNIG) — registo em identity, honesto quando desligado
- [ ] Backups testados + restauro (scripts + runbook RPO/RTO)
- [ ] Observabilidade: provisioning Grafana/Prometheus no compose (perfil), alertas SLO documentados
- [ ]NIS2/CNCS: processo de resposta a incidentes documentado + registo de incidentes (plataforma)
- [ ] Governação IA: registo de sistemas de IA municipais; sugestão de triagem assistiva c/ confirmação humana auditada
- [ ] Avaliação Mosaico + integração gov.pt (documentos de arquitetura)
- [ ] Federação CIM: acordos de partilha consentida + leitura partilhada de meios/camadas em emergência
- [ ] Testes de carga/caos: exercícios documentados + scripts existentes validados

## Fora de alcance honesto (sem credenciais reais)
Credenciais de IdPs/gateways nacionais, PSP real, envio SMS/email real sem gateway configurado,
OCR real, WMS via MapServer (requer sidecar), CityGML/3D Tiles format completo, IA generativa
com modelo externo. Nesses casos: adaptador configurável + estado honesto (nunca dados fictícios).
