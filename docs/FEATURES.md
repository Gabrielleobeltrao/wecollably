# Funcionalidades e domínios

Funcionalidades visíveis no código incluem descoberta/listagem de marcas e contatos, outreach por email e follow-ups, inbox/threading e anexos, perfis de creator e integrações sociais, campanhas e workspaces business, billing Stripe, afiliados, marketing, administração e AI Team.

Mapa do backend: `src/routes/` e `src/controllers/` por domínio; regras auxiliares e integrações em `src/services/`; tarefas agendadas em `src/scheduler/`. Telas principais em `frontend/src/pages/`; AI Team admin em `pages/admin/ai-team/`, business em `pages/business/`. Planos/entitlements e limites são implementados em `backend/src/config/`, `services/creatorPlanEntitlement.ts` e middleware. Regras específicas devem ser confirmadas no serviço/controller correspondente antes de alteração.
