# Resposta a incidentes (NIS2/CNCS) — processo operacional

Âmbito: plataforma Civitas e incidentes de segurança que afetem
confidencialidade, integridade ou disponibilidade dos serviços municipais.

## Registo

Todos os incidentes são registados em `platform_incidents` (administração de
plataforma em identity: `GET/POST /platform/incidents`), com:

- título e resumo factual (sem dados pessoais desnecessários),
- severidade (`low` | `medium` | `high` | `critical`),
- data de deteção e, quando aplicável, data de notificação à autoridade
  competente (CNCS/ANEPC consoante o tipo),
- estado: `detected → notified → contained → resolved`.

## Fluxo

1. **Deteção** — alertas de monitorização (métricas de erro/latência/filas),
   relatórios de cidadãos/staff ou auditoria interna (`/audit-events`).
2. **Registo** — criar o incidente na plataforma antes de investigar em
   profundidade; severidade inicial é provisória.
3. **Contenção** — medidas reversíveis primeiro: suspender tenant comprometido
   (administração global), revogar sessões/clients, rotacionar segredos,
   desligar conectores afetados.
4. **Notificação** — incidentes relevantes para a NIS2 são notificados ao
   CNCS nos prazos legais (comunicação precoce 24 h, notificação 72 h e
   relatório final), sempre com confirmação humana do responsável nomeado.
   A plataforma regista `notified_at`; não envia notificações automáticas.
5. **Erradicação e recuperação** — restauro a partir de backups testados
   (ver `docs/operations/backup-restore.md`), verificação de integridade.
6. **Relatório final** — resumo, causas, impacto e ações corretivas no
   campo `summary` do registo.

## Papéis

- **Dono do incidente**: administrador de plataforma de serviço.
- **Aprovador de notificação externa**: responsável nomeado pelo operador
  (fora da plataforma; a plataforma só regista).
- Nenhuma ação automatizada notifica autoridades nem expõe dados de outros
  inquilinos; o isolamento por inquilino (RLS) mantém-se em todos os passos.

## Exercícios

- Um exercício de mesa trimestral usando um incidente registado fictício
  neste processo (sem dados reais) e um drill de restauro
  (`scripts/backup-test.sh`).
