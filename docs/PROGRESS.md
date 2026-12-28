# Progresso e checkpoints

## Hub — consolidação do workflow compartilhado (2026-12-27)

- Adicionada arquitetura server-owned em cinco camadas na documentação: Hub, Workflow Registry, Workflow Engine, Collabs e Tools.
- Criado `aiTeamWorkflowRegistry.ts`, com contratos explícitos de domínio, entradas, passos, permissões, transições determinísticas e condições de conclusão/pausa para bio draft/aplicação aprovada, busca de marcas, outreach e retomada, conta, templates/assinaturas, configurações e inbox.
- Criado `aiTeamWorkflowEngine.ts`: valida que todas as implementações de ferramenta pertencem ao workflow, confere a permissão declarada e impede transições fora do catálogo. O engine reaproveita o driver e os serviços atuais; não reimplementa envio, validação de plano, confirmação ou idempotência.
- Migrados para o engine registrado: leitura → Profile Bio Writer; busca de recomendações de marcas; validação → retomada de outreach; e adapters de conta, templates/assinaturas, workflow settings e inbox. O caminho de outreach individual/em lote permanece no serviço atual, acessado pelo handler registrado.
- A aplicação da bio aprovada tem contrato próprio e continua usando o valor explícito selecionado pelo creator e a validação existente. Conversação livre e tarefas paralelas continuam fora da autoridade operacional do workflow pendente.
- Draft de pitch e busca read-only da inbox agora usam adapters registrados sobre os handlers existentes. Esses contratos ainda são etapas únicas no registry; seus passos internos continuam implementados e validados pelos serviços atuais.
- Adicionados testes para integridade do registry, transição permitida, transição inventada, divergência de permission e tentativa de ferramenta fora do catálogo. Os testes existentes mantêm regressões do caminho bio, busca e outreach individual/em lote com handlers/serviços reais e dependências simuladas.
- `npm --prefix backend run build`: passou.
- Regressões focadas do Hub (engine, AgentLoop, estado, integração, busca pendente, controller e lifecycle): **54/54 passaram**.
- `npm --prefix backend test`: **91/91 passaram**. Aviso Mongoose preexistente de índice duplicado `relationshipId` continua aparecendo e não falha os testes.
- Não houve build de frontend porque nenhum arquivo de frontend mudou. Não houve conexão com Mongo de produção, provider de e-mail ou deploy.
- Nenhum commit, push ou deploy foi feito.

## Hub V1 — validação de release (2026-12-27)

- Escopo congelado. A correção deste checkpoint é limitada a isolamento de retomada por tarefa, validação da interação pendente mais recente, alias de `brands` para `brand` e atualização do fixture HTTP do reply para simular o limitador de burst e a persistência já usados pelo handler real.
- `start_new`/`none` passam a bloquear recuperação operacional do histórico no proxy entregue aos handlers. A busca de resultados antigos também não é executada quando há `activeWorkflow.taskId`. Contexto persistido de outra tarefa continua disponível para histórico da conversa, mas não autoriza nem preenche a nova execução.
- A retomada de interação exige correspondência com a tarefa e, quando existente, com seu `pendingActionId`; ações de outra tarefa e metadados de template de outra tarefa são ignorados. `metadata.field: "brands"` é normalizado para `brand` na persistência e na recuperação.
- Builds: backend (`npm --prefix backend run build`) e frontend (`npm --prefix frontend run build`) passaram. Vite ainda avisa sobre importação mista de `api.ts` e bundles grandes; são avisos, não erros de build.
- Regressões focadas Hub: **57/57 passaram**, incluindo fluxo controller/HTTP, estado e isolamento de tarefa, Agent Loop, retomada de busca após pergunta paralela sem `pendingActionId`, confirmação/reply, escopos de Collab e replay idempotente.
- Suíte backend completa: **83/83 passaram**. As cinco falhas preexistentes registradas no checkpoint anterior foram resolvidas sem relaxar autorização de produto: o helper de mensagem automática foi implementado com deduplicação; o teste HTTP agora exercita um escopo visível cujo contrato permite categorizar e nega reply/archive; a expectativa de presença usa a identidade canônica Lens; os testes de follow-up isolam corretamente fixtures de Creator de Talent/Mongo; e o teste de auto-reply cobre a checagem atual de consentimento imediatamente antes do despacho.
- A retomada de resultados de busca sem ação pendente agora só recupera resultado explicitamente associado ao `activeWorkflow.taskId`; existe regressão negativa para resultado de outra tarefa. `start_new` continua isolando seleções históricas.
- Índices foram verificados no schema e em teste: índice único parcial `(userId, systemKey)` para threads de sistema e índice não único `(userId, collabId)` para permitir múltiplas conversas por Collab. O startup executa `ensureAiTeamConversationIndexes()` antes de servir tráfego, removendo o antigo índice único de Collab quando presente e criando os índices atuais. Não havia conexão Mongo de produção nesta validação; portanto, o estado físico dos índices no cluster alvo não foi consultado.
- Segurança/idempotência: regressões cobrem rejeição fora do escopo/sem permissão, consentimento revalidado antes do auto-reply, ações de reply confirmadas e replay sem segundo envio, além de recibos persistentes entre execuções. Não foi feito envio real a provider nem teste concorrente em cluster Mongo nesta execução.
- Liberação controlada: **GO condicionado a uma verificação operacional do Mongo no primeiro deploy/canário** (confirmar os índices efetivos e logs de startup antes de ampliar tráfego). O kill switch global `managerChatEnabled` e o controle por conta permanecem disponíveis; não há rollout percentual/coorte. Não houve deploy.

## Próximos passos de release

1. No deploy controlado, conferir os índices efetivos da coleção `aiteamconversations` e sucesso do startup antes de abrir tráfego amplo.
2. Liberar manualmente com `managerChatEnabled` como kill switch; monitorar erros e duplicações sem registrar conteúdo ou endereços privados.
## Hub execution lifecycle follow-up (2026-12-27)

Implemented after the V1 routing validation:

- Domain handlers now pass through the typed AgentLoop adapter for account/profile, templates/signatures, workflow settings, inbox, and outreach. Their existing services still enforce permissions, feature flags, confirmation, and send idempotency.
- Controller lifecycle is derived from structured workflow disposition, pending-interaction metadata, and successful operational tool steps. A successful conversational response, route dispatch, or knowledge lookup alone cannot mark a supported operational task complete.
- The bio draft path now chains allowlisted profile read → Profile Bio Writer in one request. It stops at creator review; only the existing exact-value update path changes the profile after the creator acts.
- Added regressions for no-op route promises, lifecycle across account/template/signature/workflow/inbox/brand domains, automatic two-step bio preparation, and draft → approval → update task transitions.

Validation performed for this change:

- `npm --prefix backend run build`: passed.
- Focused Hub suite (`aiTeamAgentLoop`, `aiTeamWorkflowState`, `aiTeamWorkflowIntegration`, `aiTeamWorkflowControllerIntegration`, `aiTeamActionLifecycleHttp`): **38/38 passed** after final edits.
- Full backend suite `npm --prefix backend test`: **87/87 passed** after final code/test edits.
- Frontend: unchanged; no frontend build run for this backend-only change.
- These tests use service/model stubs where noted; no production database, external email provider, or production Hub conversation was exercised.

Release note: no deployment or commit has been made. The backend suite passed; production behavior still needs controlled release monitoring and was not exercised against live services.

## Hub Registry consolidation follow-up (2026-12-27)

- Removidos os overrides de intenção que convertiam consultas/recomendações em envio. O catálogo agora resolve ações do Manager por `managerActions`, incluindo `find_brands` e `recommend_brands` separadamente.
- Recomendações interativas reutilizam a rotina de matching de perfil/categorias e Brand Intelligence já usada pelo Brand Discovery agendado. A busca no diretório segue correspondência explícita e não autoriza outreach.
- O Engine valida as condições de conclusão do Registry, exige resultado estruturado quando o contrato diz `tool_result` e bloqueia a conclusão emitida por etapa com continuação declarada.
- O domínio de esclarecimentos genéricos é persistido a partir do workflow registrado; uma tarefa nova não herda domínio da anterior.
- Regressões incluídas para resolução do catálogo, conclusão declarativa e domínio de esclarecimento. O teste HTTP existente atravessa controller → Manager → handler real → persistência simulada e confirma isolamento ao mudar de assunto.
- Validação nesta revisão: `npm --prefix backend run build` passou; suíte focada de workflows/controller **47/47 passou**; suíte completa `npm --prefix backend test` **96/96 passou**. `git diff --check` também passou.
- A suíte completa ainda emite um aviso Mongoose preexistente de índice duplicado em `relationshipId`; isso não falha o build nem os testes e não foi alterado neste escopo.
- Os testes de integração exercitam controller → Manager → Engine/handler → persistência simulada, incluindo mudança de assunto; provedores externos e Mongo de produção não foram acionados. Não houve envio real, commit, push ou deploy.

## Inventário de capacidades do Registry Creator (2026-12-27)

- Contraposto o inventário solicitado às rotas, handlers e serviços atuais e adicionado um catálogo de cobertura com **97 capacidades**. Cada entrada indica efeito, permissão, condição de confirmação/conclusão, workflow de destino quando realmente roteável e uma nota de limite funcional.
- O inventário é separado do catálogo de workflows executáveis. Só entradas `implemented` precisam apontar a workflow registrado; `partial` registra cobertura incompleta, e `manual`/`pending` não apontam a uma rota que o Hub possa executar. O endpoint admin de catálogo publica a cobertura com `scope: creator`, sem fornecê-la ao planner como permissões.
- Status observados: 45 implementadas, 41 parciais, 10 manuais e 1 pendente. O forward tem endpoint autenticado na plataforma, mas permanece indisponível pelo Hub até ter handler registrado; o usuário deve usar a inbox UI.
- Testes: build backend passou; regressões de registry + controller/handlers **17/17 passaram**; suíte backend completa **97/97 passou**. Aviso Mongoose de índice duplicado `relationshipId` permanece preexistente.
- Não houve alteração de permissão, nova operação de envio, migração de outros domínios para Creator, acesso ao Mongo de produção, envio real, commit, push ou deploy.

## Consolidação final do Registry — validação controlada (2026-12-27)

- Corrigida a propagação do resultado do Engine nos adapters: falha/bloqueio não é apresentado como sucesso. `creator.bio.apply` solicita informação quando o handler ainda não produziu uma escrita e só conclui com recibo `update_creator_profile` bem-sucedido contendo o campo `bio`.
- O lifecycle consulta evidência e condições do workflow registrado. Leituras não concluem alterações; passos falhos, resultados genéricos e permissões de confirmação declaradas sem interação concreta não viram conclusão/confirmação.
- Busca e recomendação podem retornar opções sem ficarem falsamente pendentes: recibo específico da operação registrada prevalece sobre a metadata de seleção que acompanha os resultados. Esclarecimentos conservam domínio do Registry, não o domínio genérico inferido do nome da ação.
- Foram preservadas as **97 capacidades catalogadas**. Capacidades parciais não foram integradas nesta etapa.
- Validação: build backend passou; testes focados (`aiTeamWorkflowEngine`, `aiTeamWorkflowIntegration`, `aiTeamWorkflowControllerIntegration`) **21/21 passaram**; suíte completa backend **101/101 passou**; `git diff --check` passou.
- A suíte continua mostrando aviso Mongoose preexistente para índice duplicado em `relationshipId`. Não falha build/teste e ficou fora do escopo.
- Testes usam stubs para persistência/serviços externos. Não foram feitos envios reais nem acesso ao Mongo de produção. O backend está preparado para **validação controlada**, usando o kill switch existente; monitorar bio, busca/recomendação e envios individuais/em lote no canário antes de ampliar tráfego. Não houve deploy.

## Auditoria Registry ↔ recibos dos handlers (2026-12-27)

- Comparados `completionEvidence` e `interactionKinds` com os formatos retornados pelos handlers existentes, sem ampliar as capacidades nem permissões.
- `creator.bio.apply`: quando falta valor exato, o handler agora emite `account_request_clarification` com `workflowDisposition: awaiting_input`; o `dispatch_registered_route` que já foi registrado não é evidência de escrita. `update_creator_profile` continua sendo obrigatório para concluir, com o campo `bio` confirmado.
- `creator.inbox`: o resultado real do fluxo `inbox_request` de busca/filtro usa `kind: inbox_search` e passo `filter_creator_inbox`; esse par agora está listado como recibo de conclusão de busca. Ações que alteram a inbox continuam sujeitas às permissões/confirmations existentes.
- Testes usam os formatos reais relevantes (incluindo dispatch anterior, metadata de interação, nomes de ferramenta e resultado de busca), com caso negativo para dispatch sem operação e cobertura da matriz existente de 97 capacidades.
- Validação: build backend passou; testes focados **22/22**; suíte completa backend **102/102**; `git diff --check` passou. Aviso Mongoose de índice duplicado `relationshipId` permanece e não falha a suíte.
- Preparado para validação controlada em produção; testes não acessaram Mongo/provider de produção nem enviaram mensagens reais. Usar o kill switch existente e observar clarificação de bio e buscas no canário antes de ampliar tráfego. Sem deploy nesta etapa.

## Qualidade conversacional do Hub (2026-12-27)

- Adicionado `turnIntent` ao contrato compacto do planner: `conversation`, `query`, `execute` ou `pending_reply`. O estado de uma tarefa anterior serve de contexto, mas não é usado pelo servidor como motivo para classificar uma nova pergunta como execução.
- A política conversacional limita o dispatch: conversa não pode executar ferramentas; consultas só podem usar rotas de leitura, busca e recomendação; escrita/envio precisam de intenção operacional explícita; resposta pendente só continua com uma interação válida e ligada à tarefa atual. Tópicos paralelos mantêm a tarefa anterior preservada, mas fora do escopo do turno.
- Ajustados os adapters e o controller para escolher fallback pelo resultado estruturado. Um texto do modelo como “vou encaminhar” não substitui operação/evidência e não é repassado como promessa. Fallbacks usam linguagem natural. O prompt orienta o Hub a aconselhar, responder dúvidas de plataforma e não expor nomenclatura interna.
- Regressões incluídas para pergunta de recomendação durante outreach pendente, pergunta misroteada como envio, resposta a interação exata, ausência de interação, leitura versus mutação e linguagem natural para bloqueio/falha. As regressões existentes de controller → Manager → handler/persistência e de envio individual/lote continuam passando.
- Validação: `npm --prefix backend run build` passou; `npm --prefix backend test` passou **108/108**. A suíte ainda imprime o aviso preexistente de índice Mongoose duplicado em `relationshipId`; não causa falha.
- Não foram acessados logs/banco de produção nem acionados serviços externos ou envios. Isso valida a barreira arquitetural local, mas não substitui observação controlada do comportamento do modelo em produção. Nenhum commit, push ou deploy nesta etapa.

## Acabamento conversacional e consultas mal roteadas (2026-12-28)

- Permitido o filtro de inbox como leitura na Conversation Policy, preservando a autorização do handler.
- Consulta classificada com rota mutável agora é recuperada como resposta à pergunta atual, com histórico, memória do creator e conhecimento de plataforma limitados. A recuperação não pode despachar uma operação.
- Erros de conclusão do Engine usam o apresentador compartilhado; clarificações estruturadas informam o campo faltante em linguagem natural.
- Regressões novas exercitam o planner de ponta a ponta com mensagens naturais de múltiplos turnos: consulta paralela durante confirmação de envio, pergunta de filtro da inbox e resposta a uma interação pendente. Um provider fixture reproduz o resultado do modelo no limite real de `createResponsesHubTurn`; não houve chamada de LLM em produção.
- Validação final: build backend passou; suíte completa **114/114 passou**; `git diff --check` passou. Permanece o aviso Mongoose já existente de índice duplicado `relationshipId`.
- Nenhum envio, banco ou serviço de produção foi acionado. Pronto para canário controlado, com atenção à classificação do modelo vivo antes de ampliar tráfego.

## Responses Hub integrado inicialmente (2026-12-28)

- A primeira integração selecionava o loop Responses por flag; essa seleção e o caminho alternativo foram removidos na consolidação V1 mais recente abaixo.
- Tool search nativo hospedado carrega funções deferred derivadas do Workflow Registry e capabilities implementadas; escopo do Collab e permissões/flags da conta filtram o catálogo entregue ao modelo. A function call seleciona uma rota tipada; execução segue pelo `executeCreatorManagerRequest`, Engine e serviço/handler atuais.
- O controller avalia a resposta depois de resolver recibos do workflow; correção é de comunicação e não repete mutações. Foram adicionados resumo progressivo e campos de resumo no documento de conversa, preservando histórico completo e estado operacional separado.
- Validação final local: `npm --prefix backend run build` passou; `npm --prefix backend test` passou **120/120**; `git diff --check` passou. Testes novos cobrem flag no limite real `createResponsesHubTurn`, tool search nativo, execução sem repetição, evaluator, resumo e filtro de permissão por operação.
- Chamada real ao modelo não foi possível: `OPENAI_API_KEY` está ausente no ambiente. Os cenários específicos de Jessica também não existem no repositório; usei o conjunto local de continuidade do Hub e não inventei transcrições. Não houve produção, email real, commit, push ou deploy.
- Para fechar validação externa faltam credencial de desenvolvimento injetada com segurança e transcrições/casos aprovados da Jessica. Nenhuma operação foi executada contra serviço externo durante os testes.

## Responses Hub como orquestrador principal (2026-12-28)

- Tool calls do Hub agora executam o handler registrado durante o loop e retornam recibos/metadata seguros à Responses API. O modelo pode usar um resultado real de recomendação ou busca para escolher o passo seguinte. A Conversation Policy e os handlers ainda aplicam a validação antes do dispatch.
- O loop bloqueia novas chamadas após confirmação/entrada pendente, bloqueio/falha e dispatch irreversível de envio ou resposta/exclusão de inbox. O prompt nativo foi reduzido e o idioma solicitado para o conteúdo está separado do idioma da conversa para bio, pitch e template.
- O evaluator recebe tanto a resposta quanto os conteúdos produzidos. Pode rever o email draft ainda não enviado e a proposta de template pendente pelo action ID; nenhuma operação irreversível é repetida. Bio corrigida é devolvida como rascunho.
- Nova cobertura verifica recibo real no turno seguinte, bloqueio de tool após confirmação e o adapter de `createResponsesHubTurn`. `npm --prefix backend run build` passou; suíte completa backend **122/122 passou** (aviso existente de índice Mongoose `relationshipId`).
- Validação conversacional com modelo real segue bloqueada porque `OPENAI_API_KEY` está ausente; transcrições/casos aprovados da Jessica também não existem neste workspace. Não alego resultado dos cenários ao vivo. Executei apenas fixtures locais e nenhuma operação externa.

## Correções de integração do Responses Hub (2026-12-28)

- `normalizeManagerRouterOutput` agora mantém `requestedContentLanguage` validado em `actionArgsJson` quando o campo de envelope chega vazio.
- O adapter retorna um envelope interno com recibo original para o controller e uma cópia sanitizada para a Responses API. Os destinatários completos continuam no metadata do seletor do creator e endereços não são enviados ao modelo.
- A interrupção do loop usa a disposição resolvida pelo Workflow Registry, inclusive `awaiting_input` e `awaiting_confirmation`. Após falha de uma chamada do modelo depois da execução, o Hub finaliza com o último recibo e tokens observados, sem executar o handler novamente.
- Turnos sem tool calls finalizam como sucesso com estado, idioma e tokens persistidos. `requestId` repetido devolve a mensagem existente sem repetir o modelo ou handler.
- Regressão integrada `controller → Responses Hub → account handler → persistência → replay` passou, junto às regressões de idioma, metadata, interrupção e falha após operação. Build passou; suíte backend **127/127 passou**; `git diff --check` passou.
- A avaliação live com o modelo configurado no catálogo foi executada em adapters simulados e sem efeitos externos. Resultado observado: mudança de assunto encerrou como resposta; pedido de recomendação não despachou envio; confirmação final selecionou o handler simulado e parou em `awaiting_confirmation`; “yes” para seleção de destinatário pediu esclarecimento e não enviou; a solicitação em português para template em francês manteve a conversa em português e o idioma do conteúdo como `français`. Uma execução anterior variou no turno de confirmação (respondeu sem despacho), o que reforça a natureza probabilística do planner; nenhum envio real ocorreu.
- O teste de controller usa provider fixture, e não modelo real. Os casos/transcrições aprovados da Jessica não existem neste workspace, portanto não foram reproduzidos. Nenhuma operação externa foi executada.

## Responses Hub V1 consolidado (2026-12-28)

- O Responses Hub é agora o único orquestrador conversacional. `createResponsesHubTurn` usa o modelo e reasoning effort do catálogo; a feature flag, o planner JSON legado, seu system prompt/schema e o fallback de chamada JSON foram removidos.
- `executeCreatorManagerRequest` continua sendo a fronteira compartilhada de handlers: function calls do Hub passam por Registry, Engine, Collabs e ferramentas existentes. Resolver cancelamento, confirmação server-owned e seleção estruturada segue determinístico; retomada de texto livre usa a decisão do Hub já validada pelo handler.
- O controller não consulta mais flag para avaliação de conteúdo ou resumo progressivo. Não houve alterações ao catálogo de capabilities, permissões, confirmação, memória persistente, idempotência ou serviços de execução.
- Regressões agora usam fixture do protocolo Responses, cobrindo tool search nativo, dispatch pelo Hub, consulta segura durante tarefa pendente, filtro de inbox, resposta pendente, recibo após falha de finalização e integração controller → Hub → handler → persistência/replay.
- Validação desta etapa: `npm --prefix backend run build` passou; `npm --prefix backend test` passou **126/126**; regressões focadas Hub + controller passaram **8/8**; `git diff --check` passou. A suíte ainda emite apenas o aviso Mongoose preexistente de índice duplicado `relationshipId`.
