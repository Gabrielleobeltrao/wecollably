# API e integrações

## Creator Planner

`/creator/planner/items` e `/creator/planner/summary` exigem sessão e entitlement Creator ativo Pro/Plus/Max. Itens são sempre escopados pelo owner da sessão; datas de prazo são strings `YYYY-MM-DD`. A listagem aceita `type`, `status`, `search`, `collaborationId`, `from`, `to`, `page` e `limit`. CRUD e resumo ficam em `routes/creatorPlanner.routes.ts`.

`backend/src/app.ts` monta `/user`, `/templates`, `/brands`, `/ai-team`, Stripe e routers de support, webhook, outreach, inbox, admin, social, marketing, affiliate, talent e business. Rotas e middlewares estão em `backend/src/routes/*.ts`; handlers em `controllers/`. API JSON Express; conferir router/controller para payloads e status vigentes.

## AI Studio admin

- A interface mantém os caminhos `/adm/ai-team*`; no backend, as rotas existentes `/ai-team/admin/catalog`, `/knowledge`, `/executions`, `/executions/:id` e `/usage` exigem `requireAuth` + `requireAdm`.
- `GET /ai-team/admin/executions` aceita `status`, `agentId`, `automationId`, `accountId`, `executionId`, `conversationId`, `traceId`, `model`, `capability`, `from`/`window` e texto `search`. `limit` tem teto de 50. Listagem retorna resumo sanitizado; o trace completo fica em `GET /ai-team/admin/executions/:id`.
- `GET /ai-team/admin/usage` agrega por período. Campos de execução/modelCall são usados uma vez; custos são estimativas. Capability não tem alocação de token/custo e a API expõe somente sua contagem/status dos steps.
- Learning Center: `GET /ai-team/admin/learning/overview`, `/agents`, `/feedback`, `/feedback/:id`, `/examples`, `/creators` e `/learning/:agentId/policy` usam autenticação administrativa (o prefixo montado é `/ai-team/admin`). Feedback aceita filtros apenas para campos persistidos; detalhe retorna a solicitação resumida e a mensagem exata vinculada à avaliação. Exemplos começam em `draft`, exigem aprovação antes de `published` e guardam versões/histórico. `PATCH /ai-team/admin/learning/feedback/:id/review` registra a revisão administrativa.
- Consentimento individual do Draft: `GET` e `PUT /ai-team/learning/consent` usam a conta autenticada. Personalização pessoal e compartilhamento de Learning são opções distintas da autorização de acesso ao Collab. Concessões guardam versão e datas; revogação do compartilhamento remove exemplos originados pelo creator e desativa os registros correspondentes de feedback.
- `GET /health/runtime` fornece identidade de runtime e build, sem métricas de saúde de provider, banco vetorial ou workers.

Integrações expostas pelo código: Better Auth (`/api/auth`), Stripe billing/webhook, Resend email e eventos, inbound Resend/Postmark, OAuth social (YouTube, Instagram, TikTok), web push e provedores de IA. Webhook handlers: `replyWebhook.routes.ts`, `stripe.route.ts` e controller de eventos Resend. Evite inferir contrato só pelo nome da rota.

O salvamento de `creatorProfile.featuredWork` aceita `caption` opcional (até 280 caracteres) por item. A leitura do perfil público inclui essa legenda apenas para itens visíveis.
