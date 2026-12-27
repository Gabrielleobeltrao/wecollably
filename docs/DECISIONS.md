# Decisões registradas

- MongoDB/Mongoose é o armazenamento principal; GridFS guarda binários de anexos (`backend/src/bd.ts`, serviços de attachment e modelos de mensagem).
- Sessões via Better Auth e cookies httpOnly (README e configuração de auth).
- Backend e frontend são deployados separadamente (README e Dockerfiles; `vercel.json`).
- Schedulers executam in-process; o README recomenda uma instância para evitar disparos duplicados.
- OAuth social é criptografado em repouso com AES-256-GCM (`lib/socialTokens.ts`).
- O Hub separa memória/checkpoints conversacionais, estado operacional identificado por `taskId` e autorização em ações pendentes/configurações. Checkpoint não autoriza operação; retomada após expiração exige proposta/confirmação nova (`aiTeamWorkflowState.ts`, `aiTeamConversation.ts`).
- Idempotência de retomada de outreach usa recibo persistente com escopo de usuário, conversa, tarefa, ferramenta e entrada; ações de envio também têm reivindicação atômica no próprio pending action. Isso ainda não é uma política universal de idempotência para todos os domínios (`aiTeamToolInvocation.ts`, `aiTeamManager.ts`).

Estas são descrições de decisões verificadas; justificativas históricas não encontradas no código não são presumidas.
