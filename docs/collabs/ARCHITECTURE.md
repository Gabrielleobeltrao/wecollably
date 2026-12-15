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

## Fase 3 — managers em andamento
- `follow-up-operations-manager` é um workflow determinístico, sem chamada própria ao modelo. Ele coordena elegibilidade e seleção; `follow-up-writer` continua sendo o único especialista de escrita quando não existe copy salva para reaproveitar.
- A finalidade (`followup` ou `opened_noreply`) e o ID da mensagem de origem são guardados na ação pendente. A resposta ao seletor é validada no servidor contra o último seletor ainda não respondido e contra o conjunto de conversas exibidas. Antes do envio explícito, o servidor verifica novamente plano, configuração, última mensagem enviada, ausência de resposta posterior e, para aberto-sem-resposta, `firstActionableOpenAt`.
- Essa implementação não agenda follow-ups, não envia automaticamente e não amplia a política de envio existente. Fase 3 segue incompleta até os demais managers e os limites de domínio planejados serem auditados.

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

### 2026-12-14 — Fase 3, coordenação de follow-up (parcial)
- Decisão: um fluxo determinístico confere a elegibilidade e escolhe a conversa; reutiliza a sequência salva e chama o Follow-up Writer compartilhado apenas se precisar de nova escrita.
- Evidência: `executeCreatorFollowupRequest`, `findEligibleFollowupThreads`, `inboxDraftPurpose`/`inboxDraftSourceMessageId` no pending action e revalidação em `decideCreatorInboxAction`.
- Tradeoff: sem chamada adicional de planner depois que o creator escolhe a conversa; o envio continua dependente do botão explícito e do handler de reply já existente.
- Pendências: revisar cobertura de manager para os demais domínios e validar os fluxos interativos em ambiente de desenvolvimento. Nenhum envio real foi feito nesta sessão.
