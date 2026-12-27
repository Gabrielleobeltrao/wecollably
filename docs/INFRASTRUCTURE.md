# Infraestrutura

Desenvolvimento via Node 20.19+ e npm workspaces por prefixo; root `npm run dev` inicia backend e frontend. Backend porta 8181 e frontend 5180 conforme README; configuração em `backend/.env` e `frontend/.env`. Backend Dockerfile em `backend/Dockerfile`; frontend Dockerfile em `frontend/Dockerfile`; `vercel.json` presente na raiz.

README documenta deploy Render (backend), Vercel (frontend), MongoDB Atlas, Resend e Stripe. Schedulers rodam no processo backend (ver `server.ts` e `scheduler/`); múltiplas instâncias podem duplicar tarefas conforme README. Serviços externos encontrados no código: MongoDB, Stripe, Resend, OpenAI, Google/YouTube, Meta/Instagram, TikTok e web-push.
