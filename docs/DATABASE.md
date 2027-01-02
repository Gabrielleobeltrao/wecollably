# Banco e persistência

Creator Planner persiste documentos `CreatorPlannerItem` com owner, tipo/status, datas all-day como `YYYY-MM-DD`, campos específicos e checklist. Índices compostos cobrem owner/data, owner/tipo/status e owner/colaboração. A V1 não exige backfill.

MongoDB via Mongoose 8; conexão em `backend/src/bd.ts`. Há 56 arquivos de modelos em `backend/src/models/` (contagem no momento deste levantamento). Better Auth usa também `@better-auth/mongo-adapter`. Anexos binários ficam no GridFS; metadados associados às mensagens.

Modelos importantes incluem User, Brand, Conversation/Message, BusinessWorkspace/Membership/Invitation, e famílias `aiTeam*`, `aiInbox*`, marketing, afiliados e billing. Índices e preparação de índices ocorrem em modelos e no bootstrap `server.ts`; migrations/backfills ficam em `backend/src/scripts/` e `backend/scripts/`. Consulte o schema do modelo diretamente para campos e relações: este documento não replica campos sujeitos a mudança.

O bootstrap do Learning Engine normaliza memórias antigas sem `agentId` para `general-manager`, cria a unicidade `{ userId, agentId, key }` e remove apenas o índice único legado exato `{ userId, key }`. Isso preserva os documentos existentes e permite a mesma chave de preferência em agentes diferentes.

## AI Credits e migração

- `User.aiCreditsUsage` guarda período ativo, versão do esquema, créditos v2 usados, reservas em micro-USD e IDs idempotentes de reservas/liquidações. `User.aiCreditsPolicy` guarda limite/expiração/suspensão administrativa, responsável e motivo; ambos os subdocumentos internos são omitidos do JSON público.
- `AiCreditEvent` é o ledger de entitlement de ciclo, reserva, reconciliação, reversão e ajuste administrativo. Cada conta tem chave de evento única. Eventos guardam provider/modelo, categoria, versão de tarifa, tokens/cache, custo estimado/real, falha sanitizada, `userAttributed` e snapshot/motivo administrativo; não guardam prompts nem conteúdo integral de emails. Custo de saída inválida permanece auditado como não atribuído à franquia.
- O bootstrap do servidor cria os índices declarados do ledger antes de aceitar tráfego; em especial, a chave única por conta/evento sustenta idempotência entre retries.
- A reserva usa custo estimado antes do provider e altera `reservedMicroUsd` atomicamente; a liquidação usa custo reportado e ID de reserva, sendo replay-safe. A reserva é liberada se o provider não foi chamado. Eventos históricos permanecem mesmo quando o contador renova/restaura.
- O esquema token-era (`100 tokens/credit`) permanece como histórico no `AiUsageLog`; os valores não têm custo confiável e não são convertidos nem cobrados retroativamente. Na primeira chamada v2, uso/reserva do período começam em zero. Renovação usa `getQuotaPeriodKey`; mudança de entitlement preserva apenas uso e reservas v2 atuais, nunca valores token-era.
- Franquias padrão: Free 0, Pro 0, Plus 450 e Max 900. Overrides não alteram `plan` nem concedem permissões. Não é necessária migração de dados em massa para leitura do novo saldo.

Em `User.creatorProfile.featuredWork`, cada vídeo/post pode ter uma legenda opcional de até 280 caracteres para contextualizar a peça no portfólio público.

## Atlas Vector Search

- `brands.brand_ai_context_vector` indexa `aiContext.embedding` (1024 dimensões, cosine). `aiContext.embeddingSourceHash` identifica o texto pesquisável; lease/token internos impedem geração concorrente e não são campos públicos.
- `aiemailanalyses.ai_email_analysis_vector` indexa `embedding` (1024, cosine) e declara `userScope` como filtro do `$vectorSearch`. O handler também confirma `userId`, consentimento, plano Max e janela elegível após recuperar resultados.
- `AiEmailAnalysis` guarda status, tentativas, horário de próxima tentativa, erro sanitizado e lease dos embeddings da inbox. A busca de trabalho é escopada pelo dono/versão e valida a mensagem inbound e janela Max via lookup antes de limitar o lote; existe índice composto para os estados de retry.
- `npm --prefix backend run backfill:brand-vectors` preenche somente vetores ausentes/incompatíveis de marcas visíveis, em lotes controlados. `npm --prefix backend run verify:atlas-vectors` verifica readiness, cobertura, busca semântica e isolamento de conta consentida.
