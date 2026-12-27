# Banco e persistência

MongoDB via Mongoose 8; conexão em `backend/src/bd.ts`. Há 56 arquivos de modelos em `backend/src/models/` (contagem no momento deste levantamento). Better Auth usa também `@better-auth/mongo-adapter`. Anexos binários ficam no GridFS; metadados associados às mensagens.

Modelos importantes incluem User, Brand, Conversation/Message, BusinessWorkspace/Membership/Invitation, e famílias `aiTeam*`, `aiInbox*`, marketing, afiliados e billing. Índices e preparação de índices ocorrem em modelos e no bootstrap `server.ts`; migrations/backfills ficam em `backend/src/scripts/` e `backend/scripts/`. Consulte o schema do modelo diretamente para campos e relações: este documento não replica campos sujeitos a mudança.

Em `User.creatorProfile.featuredWork`, cada vídeo/post pode ter uma legenda opcional de até 280 caracteres para contextualizar a peça no portfólio público.
