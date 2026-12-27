# Progresso e checkpoints

## Hub — workflow state e retomada

- `AI_ARCHITECTURE.md` e `DECISIONS.md` descrevem a separação entre memória conversacional, estado operacional por tarefa e autorização server-side.
- O estado operacional e as ações pendentes estão associados ao `taskId`; perguntas paralelas preservam uma interação pendente recuperável, enquanto intenção nova não consome a ação da tarefa anterior.
- O loop tipado e a idempotência persistente estão conectados ao caminho de retomada do outreach existente. O loop ainda não é um orquestrador global de todos os domínios.
- Validação concluída: build do backend e 39 testes focados de workflow, loop, integração/HTTP passaram; `git diff --check` passou. O teste emitiu somente um aviso Mongoose existente sobre o índice duplicado de `relationshipId`.
- Próximo passo: conectar outros domínios ao loop somente quando cada handler tiver contrato tipado e política própria de permissão, confirmação e idempotência; não há pendência para este checkpoint.
