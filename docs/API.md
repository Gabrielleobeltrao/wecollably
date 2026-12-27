# API e integrações

`backend/src/app.ts` monta `/user`, `/templates`, `/brands`, `/ai-team`, Stripe e routers de support, webhook, outreach, inbox, admin, social, marketing, affiliate, talent e business. Rotas e middlewares estão em `backend/src/routes/*.ts`; handlers em `controllers/`. API JSON Express; conferir router/controller para payloads e status vigentes.

Integrações expostas pelo código: Better Auth (`/api/auth`), Stripe billing/webhook, Resend email e eventos, inbound Resend/Postmark, OAuth social (YouTube, Instagram, TikTok), web push e provedores de IA. Webhook handlers: `replyWebhook.routes.ts`, `stripe.route.ts` e controller de eventos Resend. Evite inferir contrato só pelo nome da rota.

O salvamento de `creatorProfile.featuredWork` aceita `caption` opcional (até 280 caracteres) por item. A leitura do perfil público inclui essa legenda apenas para itens visíveis.
