# Progress

Status inicial: não implementado nem auditado por este plano. Não confundir funcionalidades existentes com etapas concluídas.

| Fase | Status | Evidência |
|---|---|---|
| 1 Identity | Verified | Shared backend identity map in `backend/src/services/aiTeamCatalog.ts`; admin API serializes it for agents and execution steps; Creator Manager chat and AI Team pages consume it. Backend/frontend builds pass. |
| 2 Routing | Verified | `aiTeamManager.ts` routes one typed Manager action, applies exact-category and outreach-history overrides, uses bounded pending interactions, and dispatches to registered account/template/brand/inbox workflows. Server handlers recheck permissions and send eligibility. Backend TypeScript build passes. |
| 3 Managers | Verified | `AI_TEAM_DEPARTMENTS`, manager/workflow contracts, `executeCreatorManagerRequest`, and persisted route steps cover outreach, follow-ups, brand discovery, and inbox classification/operations. Shared writers/classifier are reused; no duplicate specialists are introduced. |
| 4 Workflow engine | In progress | `AiTeamAssignment` persists one account-scoped record per supported workflow and pause/resume updates the existing consent/settings source. Execution traces link to assignments. Admin has an independent global automation kill switch; current workers remain the executor and source of leases/idempotency. Static review/build passed; scheduler restart/downgrade/concurrency still need a connected database runtime. |
| 5 Workspace | In progress | Max Creators have a dedicated `/collabs` page with account-scoped assignments, pause/resume, run summaries, inbox review alerts, global automation state, and focused chat launchers. Route, navigation, and backend authorization compile; browser/DB integration remains unverified. |
| 6 Live activity | In progress | Persisted account-scoped activity events stream through authenticated SSE and appear in Collabs. Events omit email content and prompt/reasoning data. Backend/frontend builds pass; reconnect and concurrent runtime behavior still need a connected database. |
| 7 Chats | In progress | Four allowlisted Collab scopes reuse one persisted chat per account and have server-enforced action/inbox-operation boundaries. Focused chats are available from Collabs; static authorization-path review and builds pass, with live database/UI verification outstanding. |
| 8 Presence | In progress | Successful AI category changes emit safe entity events; Inbox surfaces short-lived row indicators/toasts without opening or navigating the conversation. Static build passes; live cross-tab SSE behavior remains unverified. |
| Final validation | In progress | `git diff --check`, backend build, and frontend build pass. No database-backed integration/browser session was available, so workflow leases, SSE, account isolation under live traffic, and real plan transitions remain to verify. |

## Session log
Registrar fase, mudanças, arquivos, migrations, comandos e resultados, decisões, bloqueios e próximo passo. Estados: Pending, In progress, Blocked, Verified. Atualizar antes de encerrar sessão e após cada fase. Retomar pelo primeiro item não verificado, conferindo estado real do código.

### Fase 1 — Identity (Verified)
- Centralizei identidade de apresentação no catálogo atual do backend, cobrindo todos os IDs ativos: nome fictício curto, role (`LEAD`/`MANAGER`/`SPECIALIST`), especialidade, iniciais e paleta.
- Preservei IDs técnicos, contratos, permissões, tools e IDs já persistidos. O serializador de trace normaliza IDs legados antes de anexar identidade; não requer migration.
- O endpoint administrativo retorna a mesma identidade para o roster. Chat, identidade de atividade, avatars, filtros, detalhes de agentes/departamentos, detalhes de execução, ferramentas e custos passaram a consumir essa identidade. Respostas antigas sem `collabIdentity` continuam usando o fallback existente.
- Evidência: `npm run build` em `backend` e `frontend` concluíram com sucesso. O build frontend alertou que o ambiente atual está em Node 18.20.5, abaixo do engine/Vite requerido (20.19+ ou 22.12+), além de avisos já existentes de chunks/import dinâmico. `npm run lint` falha no repositório por centenas de erros pré-existentes (`no-explicit-any`, `no-empty`, Fast Refresh); o lint direcionado aos arquivos tocados também encontra esses padrões preexistentes, sem erro novo nos trechos de identidade.
- Continuação documentada abaixo: o inventário e a validação das rotas estão registrados nas fases 2 e 3.

### Fase 2 — Routing (Verified)
- O fluxo real parte de `executeCreatorManagerRequest`: ações determinísticas (identidade de e-mail, data, saudação, criação de categoria e pedidos simples de inbox) bypassam o planner; as demais fazem uma chamada tipada do General Manager e seguem por um único branch de execução.
- O schema limita ações aos enum registrados. O prompt fornece capacidades configuradas e contratos de rota; os dados de conta são carregados apenas pelo handler dono do domínio. Não há execução recursiva/delegação LLM: `delegate_agent` continua `Planned`, portanto ciclos de agentes não podem ocorrer neste runtime.
- Outreach: `draft_brand_pitch` salva um rascunho sem enviar. `send_brand_email` requer pedido explícito e `brandChatSendEnabled`; usa template ou texto completo já fornecido sem chamar Pitch Writer, e só chama o writer quando falta copy. Categorias são resolvidas pelas tags salvas, histórico fica no escopo do creator, a busca não aplica teto fixo de marcas, e uma seleção ambígua de contatos é agrupada em uma única confirmação. Cota agregada, elegibilidade e cooldown são revalidados antes do envio pelo serviço de outreach existente.
- Scheduling/follow-up não faz parte do enum de ações do chat, logo uma pergunta não ativa recorrência silenciosamente. Perguntas pendentes expiram e são persistidas com estado; cancelamento e reivindicação atômica de envio impedem reexecução do mesmo pedido.
- Evidência: inspeção de `MANAGER_PLANNER_SYSTEM`, `MANAGER_PLAN_SCHEMA`, `plannerPrompt`, `executeCreatorManagerRequest`, `executeBrandEmailSendWorkflow`, `executePendingBrandSendChoice` e `sendManagerBrandMultiBrandBatch`; `npm run build` em `backend` passou. Não há suite de testes de backend configurada no `backend/package.json`; os limites e caminhos foram confirmados pelo código e pela compilação, não por envio real.
- Tradeoff: o Manager continua usando uma chamada de planejamento por tarefa não determinística; chamadas diretas existentes reduzem custo para operações triviais. A fase não adiciona novo modelo, ferramenta ou envio externo.
- Próximo: validar a experiência de Collabs com banco conectado e revisar fluxos de fallback em navegador.

### 2026-12-14 — Fase 3 — managers verificados
- Reach-equivalent is `creator-writing-manager` (Lia): resolves explicit brand sets and exact category matches, loads creator/brand/history/template data, reuses saved templates, calls the shared Pitch Writer only when needed, and delegates sends to the existing protected outreach handler.
- Echo-equivalent is `follow-up-operations-manager` (Renan): verifies eligible no-reply threads, preserves the follow-up purpose through a selector, reuses saved copy or the shared Follow-up Writer, and leaves sending behind the existing explicit reply action.
- Scout-equivalent is `brand-intelligence-manager` (Clara): handles exact directory/category search and reuses Brand Enrichment Specialist for sourced research. Search does not claim creator-brand fit.
- Sort remains the direct `inbox-classifier` specialist (Bia); deterministic inbox operations remain with Davi's workflow service. Classification does not add a second manager/model call.
- Trace uses stable technical IDs plus current Collab identity. Shared specialists remain single entries; no new copy-writing specialists or duplicate routing managers were added.
- Evidence: inspected manager contracts, department assignments, manager route dispatch, outreach/follow-up/inbox execution paths and `AiTeamExecution.steps`; backend/frontend builds had already passed after these changes. No real email was sent.

### 2026-12-14 — Follow-up workflow e continuação de seletores
- Registrei `follow-up-operations-manager` como workflow determinístico de domínio, com contrato de entrada, escopo por creator e tools declaradas. Ele distingue follow-up comum de aberto-sem-resposta, reutiliza o texto salvo da sequência quando existe e chama o Follow-up Writer compartilhado apenas quando precisa gerar copy. O fluxo só cria rascunho; não agenda nem envia por conta própria.
- A lista de conversas usa a mensagem de saída mais recente por thread. Para aberto-sem-resposta exige `firstActionableOpenAt`; para ambos bloqueia threads respondidas ou fora da sequência elegível. A ação explícita de envio revalida plano, configuração, mensagem de origem, estado de resposta e sinal de abertura antes de chamar o handler já existente.
- A seleção de inbox preserva a finalidade no metadado persistido do seletor; o servidor valida que a resposta selecionou um resultado listado e que o seletor ainda está pendente. Corrigi também a detecção de `answer` para aceitar erros comuns (`awnser`, `anwser`, `answear`) e a recuperação visual do seletor após falha temporária, evitando uma resposta de erro que o deixaria travado.
- Evidência: `npm run build` passou no backend e frontend nesta sessão. O build frontend avisou que Node 18.20.5 está abaixo do mínimo pedido por Vite (20.19+ ou 22.12+), além dos avisos preexistentes de chunks/import dinâmico. `git diff --check` passou. Não rodei testes nem enviei e-mails reais.
- Limite: Fase 3 now has all planned domain coverage through existing workflows; this session added the missing Echo follow-up coordinator and selector recovery. The old “AI Logs” Admin Overview shortcut/page was removed in `575fca9`; current logs remain under AI Team → Execution Logs.

### 2026-12-14 — Fase 4 em andamento
- Auditoria encontrou agendamentos existentes para inbox indexing, auto-categorization e digest, além de fila idempotente para inbound triage/auto-reply. Esses workers já usam leases, batches limitados, retry/backoff e filtros de plano/consentimento.
- Implementado nesta etapa: modelo account-scoped `AiTeamAssignment`, sincronizado pelos endpoints de Manager Settings; pause/resume de cada assignment atualiza e valida os campos de consentimento já usados pelos workers. Cadências permitidas continuam sendo as mesmas do Settings.
- Implementado nesta etapa: `AiTeamExecution.assignmentId` liga execuções agendadas/event-driven à atribuição e registra o último run. Controle administrativo inclui `automationsEnabled`, separado do controle do chat; o worker falha fechado se não conseguir ler a configuração global.
- Limite: assignments são a camada durável de configuração/consulta; leases, cursores, tentativas e efeitos continuam no worker e em `AiTeamSettings`/fila. Uma tarefa já reivindicada pode terminar ao pausar. Não há segundo executor nem envio externo novo.
- Próximo: validar downgrade, restart e sobreposição de scheduler com MongoDB conectado antes de concluir F4.

### 2026-12-15 — Fases 4–8 implementadas; validação estática concluída
- F4: os assignments aparecem na área Max; pause/resume continua atualizando os campos de consentimento usados pelos workers. O switch global de automações é separado do switch do chat. A execução ainda usa os workers e leases existentes.
- F5: `/collabs` adiciona uma área Creator Max para automações, estado de execução, alertas de revisão e entrada nos chats focados. Menu e API têm verificações de plano/papel; o servidor continua sendo a autoridade.
- F6: `AiTeamActivityEvent` mantém um feed de 90 dias, ordenado por sequência, para execuções e mudanças reais. SSE autenticado transmite apenas estados seguros, sem conteúdo de e-mail, prompts ou raciocínio.
- F7: Lia, Clara, Renan e Bia têm conversas persistentes com escopo validado no backend; operações, ações pendentes e seletores revalidam o escopo antes do dispatch/efeito.
- F8: categorização concluída pelo sistema publica evento de entidade. A Inbox mostra presença temporária por linha ou aviso discreto, sem abrir a conversa nem alterar a seleção.
- Evidência: `git diff --check`, `cd backend && npm run build` e `cd frontend && npm run build` passaram. O build frontend reporta que Node 18 está abaixo do mínimo requerido pelo Vite e mantém avisos de chunks/import dinâmico.
- Limite de validação: não havia sessão MongoDB/navegador de integração disponível; as rotas, streams, scheduler após restart/downgrade, isolamento em tráfego concorrente e mudanças reais em Inbox ainda precisam ser exercitados em runtime. Nenhum envio real foi feito nesta validação.
- Remoção de logs legados: o atalho/página “AI Logs” fora da seção AI Team foi retirado em `575fca9`; Execution Logs permanece em AI Team.
