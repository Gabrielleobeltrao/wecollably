# AI Team / Hub

O domínio AI Team está montado em `/ai-team`; rotas em `backend/src/routes/aiTeam.routes.ts`, handlers em `controllers/aiTeam.controller.ts`. O loop server-owned está em `services/aiTeamAgentLoop.ts`; serviços relacionados incluem manager, assignments, workflow state, schedule, creator memory, chat scopes, catalog, activity e inbox workflow. Persistência correspondente em modelos `aiTeam*`, `aiCreatorMemory`, `aiInbox*`, `aiKnowledgeDocument`.

Automação agendada: `scheduler/aiTeamAutomations.ts`; avaliações: `backend/evals/evaluateHubRun.ts` e casos JSON, com testes `backend/test/aiTeam*.test.ts` e `collabsContracts.test.ts`. O código menciona Hub e Collabs; contratos/autorizações devem ser conferidos nos handlers, serviços e testes antes de mudança. Não assumir autonomia de ferramenta sem verificar a política server-side.
