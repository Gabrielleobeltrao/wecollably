# Progress

Status inicial: não implementado nem auditado por este plano. Não confundir funcionalidades existentes com etapas concluídas.

| Fase | Status | Evidência |
|---|---|---|
| 1 Identity | Verified | Shared backend identity map in `backend/src/services/aiTeamCatalog.ts`; admin API serializes it for agents and execution steps; Creator Manager chat and AI Team pages consume it. Backend/frontend builds pass. |
| 2 Routing | Verified | `aiTeamManager.ts` routes one typed Manager action, applies exact-category and outreach-history overrides, uses bounded pending interactions, and dispatches to registered account/template/brand/inbox workflows. Server handlers recheck permissions and send eligibility. Backend TypeScript build passes. |
| 3 Managers | In progress | `aiTeamCatalog.ts` registers the deterministic Follow-up Workflow manager and its contracts; the workflow checks account plan/settings, no-reply eligibility, and revalidates before explicit send. Builds pass; broader manager coverage remains. |
| 4 Workflow engine | Pending | — |
| 5 Workspace | Pending | — |
| 6 Live activity | Pending | — |
| 7 Chats | Pending | — |
| 8 Presence | Pending | — |
| Final validation | Pending | — |

## Session log
Registrar fase, mudanças, arquivos, migrations, comandos e resultados, decisões, bloqueios e próximo passo. Estados: Pending, In progress, Blocked, Verified. Atualizar antes de encerrar sessão e após cada fase. Retomar pelo primeiro item não verificado, conferindo estado real do código.

### Fase 1 — Identity (Verified)
- Centralizei identidade de apresentação no catálogo atual do backend, cobrindo todos os IDs ativos: nome fictício curto, role (`LEAD`/`MANAGER`/`SPECIALIST`), especialidade, iniciais e paleta.
- Preservei IDs técnicos, contratos, permissões, tools e IDs já persistidos. O serializador de trace normaliza IDs legados antes de anexar identidade; não requer migration.
- O endpoint administrativo retorna a mesma identidade para o roster. Chat, identidade de atividade, avatars, filtros, detalhes de agentes/departamentos, detalhes de execução, ferramentas e custos passaram a consumir essa identidade. Respostas antigas sem `collabIdentity` continuam usando o fallback existente.
- Evidência: `npm run build` em `backend` e `frontend` concluíram com sucesso. O build frontend alertou que o ambiente atual está em Node 18.20.5, abaixo do engine/Vite requerido (20.19+ ou 22.12+), além de avisos já existentes de chunks/import dinâmico. `npm run lint` falha no repositório por centenas de erros pré-existentes (`no-explicit-any`, `no-empty`, Fast Refresh); o lint direcionado aos arquivos tocados também encontra esses padrões preexistentes, sem erro novo nos trechos de identidade.
- Próximo: revisar e testar roteamento existente, então registrar diferenças comprovadas antes de ajustar.

### Fase 2 — Routing (Verified)
- O fluxo real parte de `executeCreatorManagerRequest`: ações determinísticas (identidade de e-mail, data, saudação, criação de categoria e pedidos simples de inbox) bypassam o planner; as demais fazem uma chamada tipada do General Manager e seguem por um único branch de execução.
- O schema limita ações aos enum registrados. O prompt fornece capacidades configuradas e contratos de rota; os dados de conta são carregados apenas pelo handler dono do domínio. Não há execução recursiva/delegação LLM: `delegate_agent` continua `Planned`, portanto ciclos de agentes não podem ocorrer neste runtime.
- Outreach: `draft_brand_pitch` salva um rascunho sem enviar. `send_brand_email` requer pedido explícito e `brandChatSendEnabled`; usa template ou texto completo já fornecido sem chamar Pitch Writer, e só chama o writer quando falta copy. Categorias são resolvidas pelas tags salvas, histórico fica no escopo do creator, a busca não aplica teto fixo de marcas, e uma seleção ambígua de contatos é agrupada em uma única confirmação. Cota agregada, elegibilidade e cooldown são revalidados antes do envio pelo serviço de outreach existente.
- Scheduling/follow-up não faz parte do enum de ações do chat, logo uma pergunta não ativa recorrência silenciosamente. Perguntas pendentes expiram e são persistidas com estado; cancelamento e reivindicação atômica de envio impedem reexecução do mesmo pedido.
- Evidência: inspeção de `MANAGER_PLANNER_SYSTEM`, `MANAGER_PLAN_SCHEMA`, `plannerPrompt`, `executeCreatorManagerRequest`, `executeBrandEmailSendWorkflow`, `executePendingBrandSendChoice` e `sendManagerBrandMultiBrandBatch`; `npm run build` em `backend` passou. Não há suite de testes de backend configurada no `backend/package.json`; os limites e caminhos foram confirmados pelo código e pela compilação, não por envio real.
- Tradeoff: o Manager continua usando uma chamada de planejamento por tarefa não determinística; chamadas diretas existentes reduzem custo para operações triviais. A fase não adiciona novo modelo, ferramenta ou envio externo.
- Próximo: inventariar managers/domínios atuais e decidir como Reach/Echo/Scout reutilizam workflows existentes sem duplicar regras nem introduzir chamadas de modelo desnecessárias.

### 2026-12-14 — Follow-up workflow e continuação de seletores
- Registrei `follow-up-operations-manager` como workflow determinístico de domínio, com contrato de entrada, escopo por creator e tools declaradas. Ele distingue follow-up comum de aberto-sem-resposta, reutiliza o texto salvo da sequência quando existe e chama o Follow-up Writer compartilhado apenas quando precisa gerar copy. O fluxo só cria rascunho; não agenda nem envia por conta própria.
- A lista de conversas usa a mensagem de saída mais recente por thread. Para aberto-sem-resposta exige `firstActionableOpenAt`; para ambos bloqueia threads respondidas ou fora da sequência elegível. A ação explícita de envio revalida plano, configuração, mensagem de origem, estado de resposta e sinal de abertura antes de chamar o handler já existente.
- A seleção de inbox preserva a finalidade no metadado persistido do seletor; o servidor valida que a resposta selecionou um resultado listado e que o seletor ainda está pendente. Corrigi também a detecção de `answer` para aceitar erros comuns (`awnser`, `anwser`, `answear`) e a recuperação visual do seletor após falha temporária, evitando uma resposta de erro que o deixaria travado.
- Evidência: `npm run build` passou no backend e frontend nesta sessão. O build frontend avisou que Node 18.20.5 está abaixo do mínimo pedido por Vite (20.19+ ou 22.12+), além dos avisos preexistentes de chunks/import dinâmico. `git diff --check` passou. Não rodei testes nem enviei e-mails reais.
- Limite: Fase 3 continua em andamento; este commit cobre somente coordenação de follow-up e continuidade do seletor, não todos os managers/domínios planejados. A tela antiga/atalho “AI Logs” do Admin Overview já foi removida em `575fca9`; os logs permanecem em AI Team → Execution Logs.
