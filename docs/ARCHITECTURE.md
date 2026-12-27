# Arquitetura

Monorepo npm com `backend/` (Express 5 + TypeScript, ESM) e `frontend/` (React/Vite). `npm run dev` inicia ambos; `backend/src/server.ts` carrega env, conecta Mongo, prepara índices e inicia schedulers. `backend/src/app.ts` configura middleware e monta rotas. Backend segue routes → controllers → services/models; persistência Mongoose/MongoDB, com uso do driver Mongo pelo Better Auth e GridFS para anexos. Frontend concentra telas em `frontend/src/pages` e componentes em `frontend/src/components`.

Pontos de entrada: `backend/src/server.ts`, `backend/src/app.ts`, `backend/src/bd.ts`, `frontend/src/main.tsx` e `frontend/src/App.tsx`. A lista completa de domínios e rotas está em `API.md`; modelos em `DATABASE.md`.
