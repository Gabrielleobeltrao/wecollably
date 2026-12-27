# Progresso e checkpoints

## Hub V1 — validação de release (2026-12-27)

- Escopo congelado. A correção deste checkpoint é limitada a isolamento de retomada por tarefa, validação da interação pendente mais recente, alias de `brands` para `brand` e atualização do fixture HTTP do reply para simular o limitador de burst e a persistência já usados pelo handler real.
- `start_new`/`none` passam a bloquear recuperação operacional do histórico no proxy entregue aos handlers. A busca de resultados antigos também não é executada quando há `activeWorkflow.taskId`. Contexto persistido de outra tarefa continua disponível para histórico da conversa, mas não autoriza nem preenche a nova execução.
- A retomada de interação exige correspondência com a tarefa e, quando existente, com seu `pendingActionId`; ações de outra tarefa e metadados de template de outra tarefa são ignorados. `metadata.field: "brands"` é normalizado para `brand` na persistência e na recuperação.
- Builds: backend (`npm --prefix backend run build`) e frontend (`npm --prefix frontend run build`) passaram. Vite ainda avisa sobre importação mista de `api.ts` e bundles grandes; são avisos, não erros de build.
- Regressões focadas Hub: **57/57 passaram**, incluindo fluxo controller/HTTP, estado e isolamento de tarefa, Agent Loop, retomada de busca após pergunta paralela sem `pendingActionId`, confirmação/reply, escopos de Collab e replay idempotente.
- Suíte backend completa: **83/83 passaram**. As cinco falhas preexistentes registradas no checkpoint anterior foram resolvidas sem relaxar autorização de produto: o helper de mensagem automática foi implementado com deduplicação; o teste HTTP agora exercita um escopo visível cujo contrato permite categorizar e nega reply/archive; a expectativa de presença usa a identidade canônica Lens; os testes de follow-up isolam corretamente fixtures de Creator de Talent/Mongo; e o teste de auto-reply cobre a checagem atual de consentimento imediatamente antes do despacho.
- A retomada de resultados de busca sem ação pendente agora só recupera resultado explicitamente associado ao `activeWorkflow.taskId`; existe regressão negativa para resultado de outra tarefa. `start_new` continua isolando seleções históricas.
- Índices foram verificados no schema e em teste: índice único parcial `(userId, systemKey)` para threads de sistema e índice não único `(userId, collabId)` para permitir múltiplas conversas por Collab. O startup executa `ensureAiTeamConversationIndexes()` antes de servir tráfego, removendo o antigo índice único de Collab quando presente e criando os índices atuais. Não havia conexão Mongo de produção nesta validação; portanto, o estado físico dos índices no cluster alvo não foi consultado.
- Segurança/idempotência: regressões cobrem rejeição fora do escopo/sem permissão, consentimento revalidado antes do auto-reply, ações de reply confirmadas e replay sem segundo envio, além de recibos persistentes entre execuções. Não foi feito envio real a provider nem teste concorrente em cluster Mongo nesta execução.
- Liberação controlada: **GO condicionado a uma verificação operacional do Mongo no primeiro deploy/canário** (confirmar os índices efetivos e logs de startup antes de ampliar tráfego). O kill switch global `managerChatEnabled` e o controle por conta permanecem disponíveis; não há rollout percentual/coorte. Não houve deploy.

## Próximos passos de release

1. No deploy controlado, conferir os índices efetivos da coleção `aiteamconversations` e sucesso do startup antes de abrir tráfego amplo.
2. Liberar manualmente com `managerChatEnabled` como kill switch; monitorar erros e duplicações sem registrar conteúdo ou endereços privados.
