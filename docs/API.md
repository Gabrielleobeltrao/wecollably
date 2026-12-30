# API e integrações

`backend/src/app.ts` monta `/user`, `/templates`, `/brands`, `/ai-team`, Stripe e routers de support, webhook, outreach, inbox, admin, social, marketing, affiliate, talent e business. Rotas e middlewares estão em `backend/src/routes/*.ts`; handlers em `controllers/`. API JSON Express; conferir router/controller para payloads e status vigentes.

## AI Studio admin

- A interface mantém os caminhos `/adm/ai-team*`; no backend, as rotas existentes `/ai-team/admin/catalog`, `/knowledge`, `/executions`, `/executions/:id` e `/usage` exigem `requireAuth` + `requireAdm`.
- `GET /ai-team/admin/executions` aceita `status`, `agentId`, `automationId`, `accountId`, `executionId`, `conversationId`, `traceId`, `model`, `capability`, `from`/`window` e texto `search`. `limit` tem teto de 50. Listagem retorna resumo sanitizado; o trace completo fica em `GET /ai-team/admin/executions/:id`.
- `GET /ai-team/admin/usage` agrega por período. Campos de execução/modelCall são usados uma vez; custos são estimativas. Capability não tem alocação de token/custo e a API expõe somente sua contagem/status dos steps.
- `GET /health/runtime` fornece identidade de runtime e build, sem métricas de saúde de provider, banco vetorial ou workers.

Integrações expostas pelo código: Better Auth (`/api/auth`), Stripe billing/webhook, Resend email e eventos, inbound Resend/Postmark, OAuth social (YouTube, Instagram, TikTok), web push e provedores de IA. Webhook handlers: `replyWebhook.routes.ts`, `stripe.route.ts` e controller de eventos Resend. Evite inferir contrato só pelo nome da rota.

O salvamento de `creatorProfile.featuredWork` aceita `caption` opcional (até 280 caracteres) por item. A leitura do perfil público inclui essa legenda apenas para itens visíveis.
