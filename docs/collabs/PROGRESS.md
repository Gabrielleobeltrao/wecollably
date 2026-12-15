# Progress

Status inicial: não implementado nem auditado por este plano. Não confundir funcionalidades existentes com etapas concluídas.

| Fase | Status | Evidência |
|---|---|---|
| 1 Identity | Verified | Shared backend identity map in `backend/src/services/aiTeamCatalog.ts`; admin API serializes it for agents and execution steps; Creator Manager chat and AI Team pages consume it. Backend/frontend builds pass. |
| 2 Routing | Verified | `aiTeamManager.ts` routes one typed Manager action, applies exact-category and outreach-history overrides, uses bounded pending interactions, and dispatches to registered account/template/brand/inbox workflows. Server handlers recheck permissions and send eligibility. Backend TypeScript build passes. |
| 3 Managers | Pending | — |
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
