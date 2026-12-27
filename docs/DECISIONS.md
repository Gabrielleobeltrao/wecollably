# Decisões registradas

- MongoDB/Mongoose é o armazenamento principal; GridFS guarda binários de anexos (`backend/src/bd.ts`, serviços de attachment e modelos de mensagem).
- Sessões via Better Auth e cookies httpOnly (README e configuração de auth).
- Backend e frontend são deployados separadamente (README e Dockerfiles; `vercel.json`).
- Schedulers executam in-process; o README recomenda uma instância para evitar disparos duplicados.
- OAuth social é criptografado em repouso com AES-256-GCM (`lib/socialTokens.ts`).

Estas são descrições de decisões verificadas; justificativas históricas não encontradas no código não são presumidas.
