# Progresso e checkpoints

## Hub V1 — validação de release (2026-12-27)

- Escopo congelado. A correção deste checkpoint é limitada a isolamento de retomada por tarefa, validação da interação pendente mais recente, alias de `brands` para `brand` e atualização do fixture HTTP do reply para simular o limitador de burst e a persistência já usados pelo handler real.
- `start_new`/`none` passam a bloquear recuperação operacional do histórico no proxy entregue aos handlers. A busca de resultados antigos também não é executada quando há `activeWorkflow.taskId`. Contexto persistido de outra tarefa continua disponível para histórico da conversa, mas não autoriza nem preenche a nova execução.
- A retomada de interação exige correspondência com a tarefa e, quando existente, com seu `pendingActionId`; ações de outra tarefa e metadados de template de outra tarefa são ignorados. `metadata.field: "brands"` é normalizado para `brand` na persistência e na recuperação.
- Builds: backend (`npm --prefix backend run build`) passou; frontend (`npm --prefix frontend run build`) passou. O Vite reporta avisos já conhecidos de importação mista de `api.ts` e bundles grandes.
- Regressões focadas Hub: 47/47 passaram, incluindo controller/HTTP, estado da tarefa, loop, retomada, isolamento e ação de reply com provider falso e replay sem reenvio.
- Suíte backend completa: 75/80 passaram; cinco falhas permanecem. Todas as seis falhas observadas antes nesta suíte foram reproduzidas no commit pai `5cc78a5` (pai de `f1286de`), portanto não foram introduzidas por esta alteração. A falha HTTP de reply era um fixture incompleto e foi corrigida; as cinco restantes são: import de teste `appendAutomationMessage` inexistente; expectativa antiga de código de erro de escopo; expectativa de presença divergente; teste de follow-up que depende de Mongo conectado; e expectativa de chamadas de settings no teste de auto-reply. Detalhes e decisão estão em `AI_ARCHITECTURE.md`.
- Nenhum schema, índice, permissão de produto ou seletor frontend foi alterado. Os seletores existentes foram cobertos por build e pelas regressões de normalização; não foi executado teste visual de navegador nesta máquina.
- Liberação: **NO-GO** enquanto a suíte completa continuar vermelha e o teste dependente de Mongo não for repetido em uma fixture/integration environment com Mongo disponível. O controle global existente `managerChatEnabled` permite desligar o Hub para rollback; não há rollout percentual/coorte. Não houve deploy.

## Próximos passos de release

1. Corrigir ou atualizar os cinco testes preexistentes, preservando os contratos reais; fornecer Mongo de teste para os testes que realmente precisam dele.
2. Reexecutar build, regressões focadas e suíte completa em Node 20.19+ (runtime exigido por `AGENTS.md`).
3. Liberar manualmente com `managerChatEnabled` como kill switch; manter o plano de rollback documentado e observar erros de execução sem registrar conteúdo ou endereços privados.
