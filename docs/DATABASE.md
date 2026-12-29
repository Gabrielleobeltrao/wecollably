# Banco e persistência

MongoDB via Mongoose 8; conexão em `backend/src/bd.ts`. Há 56 arquivos de modelos em `backend/src/models/` (contagem no momento deste levantamento). Better Auth usa também `@better-auth/mongo-adapter`. Anexos binários ficam no GridFS; metadados associados às mensagens.

Modelos importantes incluem User, Brand, Conversation/Message, BusinessWorkspace/Membership/Invitation, e famílias `aiTeam*`, `aiInbox*`, marketing, afiliados e billing. Índices e preparação de índices ocorrem em modelos e no bootstrap `server.ts`; migrations/backfills ficam em `backend/src/scripts/` e `backend/scripts/`. Consulte o schema do modelo diretamente para campos e relações: este documento não replica campos sujeitos a mudança.

Em `User.creatorProfile.featuredWork`, cada vídeo/post pode ter uma legenda opcional de até 280 caracteres para contextualizar a peça no portfólio público.

## Atlas Vector Search

- `brands.brand_ai_context_vector` indexa `aiContext.embedding` (1024 dimensões, cosine). `aiContext.embeddingSourceHash` identifica o texto pesquisável; lease/token internos impedem geração concorrente e não são campos públicos.
- `aiemailanalyses.ai_email_analysis_vector` indexa `embedding` (1024, cosine) e declara `userScope` como filtro do `$vectorSearch`. O handler também confirma `userId`, consentimento, plano Max e janela elegível após recuperar resultados.
- `AiEmailAnalysis` guarda status, tentativas, horário de próxima tentativa, erro sanitizado e lease dos embeddings da inbox. A busca de trabalho é escopada pelo dono/versão e valida a mensagem inbound e janela Max via lookup antes de limitar o lote; existe índice composto para os estados de retry.
- `npm --prefix backend run backfill:brand-vectors` preenche somente vetores ausentes/incompatíveis de marcas visíveis, em lotes controlados. `npm --prefix backend run verify:atlas-vectors` verifica readiness, cobertura, busca semântica e isolamento de conta consentida.
