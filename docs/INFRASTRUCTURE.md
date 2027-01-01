# Infraestrutura

Desenvolvimento via Node 20.19+ e npm workspaces por prefixo; root `npm run dev` inicia backend e frontend. Backend porta 8181 e frontend 5180 conforme README; configuração em `backend/.env` e `frontend/.env`. Backend Dockerfile em `backend/Dockerfile`; frontend Dockerfile em `frontend/Dockerfile`; `vercel.json` presente na raiz.

## Verificação da versão publicada

- API de produção: `https://api.wecollably.com`. Depois de publicar `main`, `GET /health/runtime` deve retornar o SHA integral do merge ativo; `GET /health` deve retornar `ok`.
- Frontend de produção: `https://wecollably.com`; confirme que a URL retorna HTTP 200 e serve os assets após a publicação.
- O backend está ligado ao fluxo de deploy do Coolify. A publicação só é considerada ativa depois da confirmação do SHA em `/health/runtime`; push ou merge no GitHub, isoladamente, não confirma deploy.
- Antes do merge, crie uma tag `rollback/...` no SHA retornado em `/health/runtime` e envie a tag ao `origin`. Para esta publicação, a tag será documentada em `docs/PROGRESS.md`.
- Antes de cada merge para `main`, o workflow `.github/workflows/pre-merge-ai-validation.yml` executa a suíte completa do backend, todos os grupos determinísticos da AI Evaluation Suite, o grupo de schemas, builds de backend/frontend e `git diff --check`. O modo real da avaliação não roda em CI.

README documenta deploy Render (backend), Vercel (frontend), MongoDB Atlas, Resend e Stripe. Schedulers rodam no processo backend (ver `server.ts` e `scheduler/`); múltiplas instâncias podem duplicar tarefas conforme README. Serviços externos encontrados no código: MongoDB, Stripe, Resend, OpenAI, Google/YouTube, Meta/Instagram, TikTok e web-push.
