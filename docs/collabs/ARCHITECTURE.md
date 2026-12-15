# Architecture — current decisions and target design

Reutilizar registro de agentes, tracing, AI Studio, chat, serviços, banco, jobs e filas existentes. Separar fatos atuais de decisões de implementação futura; não acrescentar infraestrutura sem uma lacuna comprovada.

## Fatos verificados — fase 1
- Catálogo/runtime: `backend/src/services/aiTeamCatalog.ts` contém 18 entradas ativas de modelo ou workflow, contratos de entrada e saídas, ferramentas, departamentos e automações. `AI_TEAM_COLLAB_IDENTITIES` agora fornece identidade de apresentação para cada ID existente.
- Tracing: `AiTeamExecution` já persiste execução e passos. `serializeExecutionSteps` em `backend/src/controllers/aiTeam.controller.ts` já corrige alguns IDs antigos e filtra placeholders; agora anexa a identidade atual na serialização, sem alterar registros históricos nem armazenar nomes como chave.
- Admin: `getAdminAiTeamCatalog` expõe as identidades junto ao catálogo. As páginas de agentes, organização/departamento, ferramenta, custos, filtros de logs e detalhe de execução mostram a mesma identidade. IDs técnicos continuam usados em URLs, filtros, joins e métricas.
- Chat: `CreatorManagerChat.tsx` usa a identidade devolvida em cada execução e mantém `aiAgentDisplay.ts` apenas como fallback para previews e respostas antigas sem metadados.
- Papéis: `LEAD`, `MANAGER` e `SPECIALIST` descrevem responsabilidade, não se o item faz uma chamada LLM. Workflows determinísticos permanecem tools/serviços do backend e não foram renomeados como capacidades.
- Identidade é somente apresentação. Não há migration, alteração de autorização, mudança de roteamento ou criação de novos managers na fase 1.

Evidência desta fase: `npm run build` passou no backend e frontend. Lint do repositório não passa por erros existentes em diversos arquivos; veja `PROGRESS.md`.

## Fatos verificados — fase 2
- O runtime em `backend/src/services/aiTeamManager.ts` usa um `ManagerPlan` tipado e uma chamada do General Manager para pedidos não triviais. Ações determinísticas de baixo risco podem ser resolvidas antes do planner. O plano escolhe um branch backend conhecido; texto do modelo nunca chama ferramenta arbitrária.
- `plannerPrompt` limita histórico recente, remove respostas factuais de conta do contexto e envia capacidades/rotas permitidas. Handlers de perfil, templates, inbox e outreach voltam a validar plano, propriedade, consentimento, permissão e confirmação no servidor.
- Outreach já aceita um conjunto solicitado de marcas sem teto fixo; resolve tags existentes exatamente, consulta histórico da conta, reutiliza template inicial e ignora o Pitch Writer quando usa texto completo fornecido. Envio precisa de intenção explícita e permissão; seletores resolvem contatos ambíguos e uma ação pendente é reivindicada atomicamente para impedir envio duplicado.
- O chat não tem ação de agendamento/follow-up recorrente. `delegate_agent` está `Planned`, e o runtime não executa dispatch recursivo; portanto não há ciclo/delegação ilimitada a conter ainda.
- Evidência desta fase: revisão dos caminhos no serviço e `npm run build` backend concluído. `backend/package.json` não define suite de testes. Não foram enviados e-mails reais.
- Limitação: o registry do planner e o dispatch do serviço são contratos declarativos mais branches explícitos, não um executor genérico de grafo. O executor de workflows persistentes da fase 4 precisa permanecer separado e não deve alterar a semântica atual do chat.

## Fase 3 — managers verificados
- Reach-equivalent: `creator-writing-manager` owns explicit directory outreach, exact category batches, account history, contact eligibility, template reuse, shared Pitch Writer handoff, and the protected send route.
- Echo-equivalent: `follow-up-operations-manager` is deterministic and has no separate planner call. It checks eligibility and selection; `follow-up-writer` remains the single shared writer when saved copy cannot be reused. Purpose and source message are saved in the pending action; the server validates the latest unanswered selector and rechecks the thread, plan, settings, and actionable-open signal before explicit send.
- Scout-equivalent: `brand-intelligence-manager` owns deterministic directory search and exact saved-tag matching, and delegates current-source research to the shared Brand Enrichment Specialist when needed. It does not claim creator-brand fit.
- Sort: `inbox-classifier` remains a directly invoked specialist for categorization/reply-risk metadata; Davi's inbox workflow service handles deterministic operations and policy. Direct classification does not call the General Manager again.
- Traces persist technical IDs and expose the matching Collab identity through the shared catalog. Specialist writers/classifier/research are reused, not duplicated. None of these chat workflows starts a recurring job or sends a message without the existing explicit permission/send route.

## Fase 4 — workflow engine em andamento
- Existing worker infrastructure already supports scheduled inbox indexing, scheduled categorization/digest, and event-queued inbound triage. It uses bounded batches, persisted cursors/next-run values, lease claims, limited retry/backoff, active-Max checks, and handler-level consent/permission validation.
- `AiTeamAssignment` now persists one account-scoped assignment for each supported built-in workflow. It projects the existing `AiTeamSettings` consent/schedule fields, supports owner-scoped pause/resume, and links a real automation execution to its assignment. It does not create a second worker or send path.
- The admin platform control now has a separate `automationsEnabled` kill switch. The five-minute worker fails closed if that control cannot be read; it stops claiming new scheduled/event work while leaving the independent Manager chat setting alone. Already claimed work may finish.
- Runtime authority remains in the existing atomic settings/queue claims (`AiTeamSettings` and inbound message status), not in the assignment projection. This avoids introducing a second lease that could disagree with the current worker. `AiTeamAssignment` stores the user-facing assignment identity, enabled state, cadence/next run, and last execution link.
- Any future email-sending assignment stays disabled until the account's explicit automation and send permissions are present; current chat send permissions do not grant scheduled/event sends.
- Implemented after the initial F4 pass: assignments are surfaced in the Max workspace and have owner-scoped pause/resume controls. The existing worker/lease system remains authoritative; no second executor was added.
- Isolated MongoDB runtime checks passed for account-scoped assignments, pause/resume, downgrade blocking, overlapping scheduler claims, and recovery of an expired lease. These tests do not simulate a process restart and do not cover every billing/reconciliation edge.
- Scheduled follow-ups now persist the exact message and a stable Resend idempotency key before sending. Retries reuse both; an uncertain provider outcome holds the quota reservation and is not blindly retried after the provider's key-retention window. Add-on reservation can be released after a definitive failure and reserved again on a safe retry. This does not yet reconcile an accepted send whose response was lost.
- Remaining: exercise a real worker restart, accepted-send/webhook reconciliation, monthly quota-before-addon ordering, and response/opt-out suppression with provider calls mocked. Do not add a run/step executor unless the existing `AiTeamExecution` trace proves insufficient.

## Fase 5 — Workspace (in progress)
- `/collabs` is a Creator Max surface for the account's supported assignments, run summaries, inbox-review alerts, global automation state, and focused Collab chat entry points. It does not expose admin controls to creators.
- Navigation is shown only for active Max Creator sessions; every API action is independently checked server-side for owner, Creator role, and active Max plan.
- Server-side plan/role guards and account-scoped API behavior were reviewed; builds pass. Remaining: validate the actual responsive layout, PWA states, and plan transitions in a browser. The computer-use browser host was unavailable in this session.

## Fase 6 — Live activity (in progress)
- `AiTeamActivityEvent` is the account-scoped, 90-day event stream for execution start/step/finish and safe entity changes. Full execution traces remain in `AiTeamExecution`.
- Authenticated SSE polls persisted events, uses ordered cursors, and emits only Collab identity, safe tool/status labels, and identifiers. It excludes email bodies/subjects/addresses, prompts, and model reasoning.
- Temporary MongoDB runtime checks confirmed account isolation, safe event serialization, and cursor-based replay after a saved event ID. Remaining: exercise the actual SSE HTTP connection through reconnect/disconnect, duplicate delivery, stale cursors, and multiple concurrent streams. ObjectId cursor ordering has not been stress-tested across independent processes.

## Fase 7 — Focused chats (in progress)
- Lia/Clara/Renan/Bia are allowlisted `collabId` values on the existing conversation model. A partial unique index gives each account one persistent conversation per focused Collab while ordinary Manager chats remain independent.
- Server-side route, selected inbox operation, pending action, and selector validation enforce each Collab's domain boundary; unsupported requests are blocked before domain dispatch. Focused chats reuse the existing Manager/runtime and do not create separate LLM agents or billing paths.
- Temporary MongoDB checks confirmed focused conversations persist, remain distinct per `collabId`, and are invisible across owners. Pure scope guards and server dispatch checks were reviewed. Remaining: exercise the complete allowed/denied action matrix through authenticated HTTP requests.

## Fase 8 — Inbox presence (in progress)
- Successful AI inbox categorization/uncategorization emits a safe `entity_changed` event tied to the account, execution, and inbox conversation. Only identifiers, change type, category label, and actor identity are shared.
- Creator Inbox consumes the account-authorized SSE feed and shows an expiring row indicator or dismissible toast. It never opens, selects, or scrolls the conversation automatically.
- Temporary runtime tests confirmed the account-scoped entity event and safe serializer; a persisted `collabsPresenceEnabled` setting now disables only the Inbox visual cue and is independent from automation pause. Inbox does not open its presence stream when the setting is off. Remaining: verify the visible row/toast, timer expiry, mobile layout, multiple tabs, and OS reduced-motion behavior in a browser.

## Shared execution
Registro de Collabs: ID estável, nome, avatar, role (LEAD/MANAGER/SPECIALIST), descrição, capacidades, inputs/outputs, condições de acionamento e exclusão, tools e delegações permitidas, suporte a chat/automação. Lead roteia intenção: tarefa simples -> especialista; processo -> manager; operação determinística -> tool autorizada; recorrência -> proposta de Assignment. Manager pode chamar especialistas compartilhados e tools; scheduler chama manager ou especialista diretamente. Limitar profundidade, ciclos, chamadas, tempo e orçamento. Origem explícita: chat, scheduled, event, manual assignment. Validação server-side, não confiar em LLM para autorização.

## Durable workflows
Conceitos (adaptar ao schema real): definição versionada, assignment por creator, run, step, approval, activity event. Jobs persistentes, timezone/DST, retries limitados, backoff, leases/concurrency, idempotência, recuperação após restart, dedupe por entidade e ação, cancelamento cooperativo. Estado de aprovação vinculado ao conteúdo/recipiente e escopo. Revalidar antes de efeitos externos; tratar envio incerto sem retry cego, reconciliar com provider quando possível. Pausa/downgrade bloqueiam novos efeitos; documentar ações já em trânsito. Scheduler não depende de browser.

## Segurança e billing
Isolamento por creator em queries, eventos e chats. Verificar plano, contato elegível, créditos, orçamento IA, limites, autorização, opt-out, supressão, respostas recebidas e duplicidade. Consumir mensal antes de extra, atomicamente, reconciliar falhas conforme billing existente; sem compra automática. Nunca expor segredos, prompts internos ou raciocínio privado. Conteúdo externo é dado não confiável, não instrução. Testes sem envio real. Preservar recursos existentes fora do Max.

## Activity
Eventos estruturados persistentes: eventId, creatorId, collabId, runId, stepId, assignmentId, origem, tipo, estado, entidade, resumo seguro, timestamp, resultado. Reutilizar tracing; publicar após persistência/commit, deduplicar e ordenar, recuperar após reconexão. SSE/WebSocket ou mecanismo existente, autorização por creator. Workspace, histórico, chat e Presence consomem mesma fonte. Presence usa IDs estáveis de entidade/componente, overlay pointer-events none; sem depender de DOM para execução. Não inventar progresso.

## Decision log
Preencher durante implementação: data, fase, decisão, evidência no código, tradeoff, arquivos, testes e pendências.

### 2026-12-15 — Presence visual opt-out
- Decisão: persistir `collabsPresenceEnabled` em `AiTeamSettings`, default `true`, e tratá-la como preferência de apresentação por conta. Ela não muda consentimento, plano, automações ou a execução de `inbox-classifier`.
- Evidência: `getCreatorManagerSettings`/`updateCreatorManagerSettings` serializam e gravam o campo; `/collabs` oferece switch acessível; `Inbox` consulta a preferência e só abre o SSE de presença quando ativa. A atividade da própria página Collabs continua disponível.
- Tradeoff: ao abrir a Inbox de uma conta Max, uma rota leve lê apenas essa preferência; falha nessa leitura suprime a indicação visual e não bloqueia o Inbox. Ela não carrega as demais configurações do Manager nem dispara indexação/análise.
- Testes: banco Mongo temporário confirmou default, persistência e independência de `automationsEnabled`; builds backend/frontend passaram e ESLint direcionado a `CreatorCollabs.tsx` passou. Browser host indisponível; inspeção visual fica pendente.

### 2026-12-14 — Fase 1, identidade compartilhada
- Decisão: manter os IDs técnicos como fonte de roteamento/tracing e acrescentar uma camada única de identidade Collab retornada pelo catálogo. UI não deve derivar identidade do nome interno do agente.
- Evidência: `AI_TEAM_AGENTS`, `AI_TEAM_COLLAB_IDENTITIES`, `getAiTeamCollabIdentity`, `serializeExecutionSteps` e `getAdminAiTeamCatalog`.
- Tradeoff: respostas e traces antigos são apresentados com a identidade atual do ID canônico; snapshots históricos não guardam nomes/avatars antigos. Isso evita migration e mantém consistência atual entre chat/admin.
- Pendência: validar se produto deseja preservar snapshots históricos da identidade; por ora não é necessário e não altera dados armazenados.

### 2026-12-14 — Fase 2, roteamento do Manager
- Decisão: manter uma única ação tipada por solicitação do chat e reutilizar handlers backend existentes. Não adicionar um segundo Manager LLM para Reach/Echo/Scout antes de provar que a coordenação determinística atual não cobre o processo.
- Evidência: enum `ManagerAction`, schema `MANAGER_PLAN_SCHEMA`, `plannerPrompt`, branches de `executeCreatorManagerRequest`, `executeBrandEmailSendWorkflow`, confirmação `executePendingBrandSendChoice` e ferramenta `dispatch_registered_route`.
- Tradeoff: perguntas compostas que precisem de vários domínios ainda podem exigir mais de uma interação; lotes de outreach já são executados em uma tarefa única. Não há paralelismo multi-agente no chat atual.
- Pendência: fase 3 define os limites e uso efetivo de Reach/Echo/Scout/Sort; fase 4 tratará recorrência, persistência, pausa, retries e eventos.

### 2026-12-14 — Fase 3, domain managers audit
- Decisão: implement Reach/Echo/Scout behavior by making current account-scoped workflow owners explicit, not by adding three more model planners. Sort remains a directly invoked specialist for classification.
- Evidência: `AI_TEAM_DEPARTMENTS`, `AI_AGENT_INPUT_CONTRACTS`, `executeCreatorManagerRequest`, existing outreach, brand-directory, follow-up, and inbox handlers. Shared Pitch Writer, Follow-up Writer, Brand Enrichment Specialist and Inbox Classifier stay single specialists.
- Tradeoff: domain workflow managers may be deterministic code and skip LLM calls when the task is clear; the General Manager remains the only cross-domain natural-language planner. Date-sensitive web research is the only domain handoff that makes its own model call when source research is requested.

### 2026-12-14 — Fase 3, coordenação de follow-up
- Decisão: um fluxo determinístico confere a elegibilidade e escolhe a conversa; reutiliza a sequência salva e chama o Follow-up Writer compartilhado apenas se precisar de nova escrita.
- Evidência: `executeCreatorFollowupRequest`, `findEligibleFollowupThreads`, `inboxDraftPurpose`/`inboxDraftSourceMessageId` no pending action e revalidação em `decideCreatorInboxAction`.
- Tradeoff: sem chamada adicional de planner depois que o creator escolhe a conversa; o envio continua dependente do botão explícito e do handler de reply já existente.
- Pendência concluída: os demais domínios foram auditados contra os contratos e o runtime; Fase 3 está verificada. Nenhum envio real foi feito.

### 2026-12-14 — Fase 4, assignments duráveis
- Decisão: a entidade `AiTeamAssignment` é um registro durável e account-scoped que projeta o consentimento/schedule legado; os workers atuais continuam responsáveis por leases, cursores, retries e efeitos.
- Implementado: materialização/sincronização nas leituras e gravações do Manager Settings; endpoints de listagem e pause/resume validam dono, papel Creator, Max ativo, consentimentos e dependências. Categorization/digest aceitam apenas intervalos já permitidos pelo produto.
- Implementado: cada execução de schedule/event aponta para `assignmentId` e atualiza o último run da atribuição. O controle administrativo tem um switch global independente para automações; se a leitura falhar, o worker não inicia uma nova rodada.
- Limite: desligar uma atribuição bloqueia novos claims pelo settings/queue atual; uma ação que já foi reivindicada pode terminar. O assignment ainda é uma projeção, não um executor independente nem uma lease concorrente.
- Próximo: validar downgrade, restart e sobreposição do cron com MongoDB conectado antes de concluir a fase 4; assignments já foram integrados ao workspace Max.
