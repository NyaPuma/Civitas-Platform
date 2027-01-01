# Avaliação de compatibilidade: Mosaico e ecossistema gov.pt

Data: 2026-12-31 · Âmbito: capacidades governamentais adoptáveis (Fase 6)

## Sistema de design público Mosaico (ARTE)

A Civitas usa um sistema visual próprio ("Civic Record": serifada editorial,
carimbos de estado, record lists) em `apps/web`, com identidade por município
(logo/cores/fonte com validação WCAG 2.2 AA).

Posição: **não adotar o Mosaico como tema visual direto**, porque:

- a identidade por município é um requisito de produto (cada câmara tem a sua
  marca), incompatível com um tema único nacional;
- os componentes próprios já cumprem acessibilidade (foco visível, navegação
  por teclado, `axe-core` em E2E) e i18n em 53 localidades com RTL.

Recomendação: revisão periódica de tokens (espaçamento, foco, tipografia)
contra o Mosaico como referência secundária, sem migrações visuais. Decisão
revísivel se um município exigir conformidade visual gov.pt.

## Ecossistema gov.pt / app gov.pt

- **Autenticação**: provedor OIDC genérico já configurável (Autenticação.gov /
  Chave Móvel Digital) para votação verificada; contas de cidadão separadas
  continuam por implementar (ver roadmap Domínio 2).
- **Interoperabilidade (iAP)**: registo de conectores em
  `platform_connectors` (kind `iap`) com estado honesto quando desligado;
  nenhum consumo de dados "once-only" é simulado sem credenciais reais.
- **Notificações do Estado / GAP / PPAP**: gateways configuráveis com
  callbacks HMAC (notificações e pagamentos); sem credenciais, os ecrãs
  mostram indisponibilidade em vez de dados fictícios.
- **Dados abertos**: catálogo DCAT-AP com colheita HTTP já disponível;
  registo em dados.gov.pt/data.europa.eu é ato do operador junto dessas
  plataformas.

## Conclusão

Interoperar por APIs e padrões (OIDC, DCAT-AP, CAP, Open311), manter a
identidade municipal própria e nunca apresentar integrações não ligadas
como funcionais.
