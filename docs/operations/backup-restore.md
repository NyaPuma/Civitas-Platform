# Backups, restauro e recuperação de desastre

## Objetivo

Provar regularmente que os dados municipais são recuperáveis. Um backup só
conta como válido depois de um restauro verificado.

## O que existe

- Postgres (PostGIS) com bases por bounded context:
  `civitas_identity`, `civitas_operations`, `civitas_content`,
  `civitas_documents`, `civitas_geospatial`, `civitas_participation`,
  `civitas_audit`.
- Objetos em object storage (documentos, fotos de reportes, exports).

## Drill automatizado (`scripts/backup-test.sh`)

1. Faz dump SQL de todas as bases `civitas_*` (exceto `*_test`) do Postgres
   em execução via `docker compose exec`.
2. Restaura `civitas_identity` para uma base descartável
   (`civitas_restore_test`).
3. Verifica tabelas restauradas e contagem de linhas em `tenants`.
4. Remove a base de teste. Os dumps ficam em `/tmp/opencode/civitas-backups`
   (ou no diretório passado como argumento).

Execução registada: 15 tabelas restauradas e verificadas com sucesso.

## RPO/RTO alvo

| Medida | Alvo operacional |
|---|---|
| RPO (perda máxima de dados) | ≤ 24 h (dump diário fora do host) |
| RTO (tempo de restauro do serviço) | ≤ 4 h para a stack completa |
| Frequência do drill | mensal (script) + revisão trimestral do processo |

## Restauro manual

```bash
# 1) Subir apenas a infraestrutura
npm run infra:up
# 2) Criar bases e aplicar migrações (estado limpo) OU restaurar dumps:
bash scripts/backup-test.sh /tmp/opencode/civitas-backups
# Para restauro real, importar cada dump na sua base:
docker compose exec -T postgres psql -U postgres -d civitas_operations \
  < /tmp/opencode/civitas-backups/civitas_operations.sql
# 3) Subir serviços
npm run compose:up
```

Notas:
- Dumps incluem `--clean --if-exists`; restaurar sobre bases existentes
  substitui objetos geridos pelo dump.
- Object storage deve ser copiado com o respetivo volume/backup do host;
  as chaves são derivadas de tenant+identificadores, sem caminhos locais.
- Segredos vivem fora dos dumps (variáveis de ambiente); rotacionar após
  qualquer restauro em ambiente partilhado.
