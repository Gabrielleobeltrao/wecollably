# Hub, AI Team e Collabs

## Mapa do fluxo

As rotas do AI Team ficam em `backend/src/routes/aiTeam.routes.ts`; `aiTeam.controller.ts` valida a requisição, carrega a conversa e as configurações, executa o Manager e persiste a resposta e a transição da tarefa. `aiTeamManager.ts` reúne o planner e os handlers de domínio existentes. Serviços especializados continuam responsáveis por inbox, outreach, templates, perfil, automações e demais operações.

O planner retorna uma ação estruturada e uma decisão de ciclo de tarefa (`continue_current`, `start_new`, `resume_paused` ou `none`). No fluxo de outreach com uma pergunta ou escolha pendente, o Manager consulta o planner antes de consumir texto livre. Isso permite distinguir uma resposta da tarefa de uma pergunta paralela ou intenção nova. Cancelamento explícito é resolvido antes de interpretar o texto como resposta. Escolhas estruturadas da interface seguem pelos handlers da seleção pendente.

## Três camadas de estado

- **Memória conversacional:** mensagens da conversa, resumo/checkpoint e memória do creator. Serve para contexto e continuidade; uma lembrança ou resposta do modelo não concede permissão.
- **Estado operacional:** `activeWorkflow.operationalState`, isolado por `taskId`, guarda etapa, marcas, template, objetivo, modo de escrita e contagem/dados de destinatários. Uma tarefa nova não adota dados de outra; estado legado sem `taskId` é descartado ao entrar no limite de uma tarefa identificada. E-mails de destinatários permanecem dados server-side, não são enviados no contexto do planner.
- **Autorização:** `pendingActions` e configurações/permissões server-side. A ação pendente aponta para a tarefa (`workflowTaskId`), expira e é verificada pelo handler antes da operação. `aiTeamTaskScope.ts` projeta no handler apenas ações da tarefa escolhida; alterações são mescladas de volta preservando ações de tarefas pausadas. Uma tarefa nova recebe uma lista vazia, mesmo que a conversa ainda tenha ações antigas. Checkpoint operacional pode ajudar a reconstruir uma proposta, mas nunca substitui uma confirmação nova nem autorização expirada.

Os dados persistidos da conversa e os schemas correspondentes estão em `backend/src/models/aiTeamConversation.ts`. A transição e a mesclagem do checkpoint ficam em `backend/src/services/aiTeamWorkflowState.ts`. Uma tarefa interrompida pode permanecer em `workflowTasks` como pausada; `resume_paused` restaura somente o checkpoint e as decisões salvas naquela tarefa, ignorando seleções anexadas à requisição que retomou. Uma interação pendente é localizada pelo `taskId` e `pendingActionId` da última pergunta válida, mesmo que o usuário faça uma pergunta paralela no intervalo. Retomar conserva as decisões operacionais, mas não restaura autoridade de execução que expirou.

## Execução de tarefas

`aiTeamAgentLoop.ts` é um driver server-owned de ferramentas tipadas: valida ferramenta, permissão, limite de passos e resultado; uma ferramenta pode devolver a próxima ferramenta. Atualmente, o uso no Manager está focado em retomar entradas tipadas do outreach: valida o contexto/ação pendente e chama o workflow de outreach já existente. Não é um loop autônomo global para todos os agentes ou domínios.

O loop do outreach tem limite local de quatro etapas (o driver limita a seis no máximo). Ele não inventa destinatários nem confirma envio. Os serviços existentes revalidam marca, template, elegibilidade, permissões, limites e confirmação. O envio da proposta continua condicionado à confirmação explícita apropriada.

Idempotência tem duas proteções distintas:

- Retomadas tipadas usam `AiTeamToolInvocation`, com chave única por usuário, conversa, tarefa, ferramenta e entrada. Recibos compactos são retidos por TTL de 90 dias para reproduzir um resultado já concluído; uma execução em andamento não inicia outra cópia.
- O resultado completo de uma ferramenta pode alimentar a resposta imediata da interface. O campo `receiptValue` define separadamente o recibo persistido: seletores que contêm e-mails ou outros dados privados guardam só o tipo da interação e referências necessárias. A retomada por idempotência reconstitui a interface consultando a mensagem persistida da mesma tarefa/ação, sem guardar os dados sensíveis no recibo.
- Ações de envio pendentes usam a própria ação no banco e uma reivindicação atômica de estado antes de chamar o serviço. Isso protege o envio mesmo em duas requisições concorrentes.

Não trate a primeira proteção como uma idempotência universal para cada ferramenta/plataforma. Ao conectar outros domínios ao loop, cada operação com efeito externo precisa definir chave estável, autorização, confirmação e política de replay próprias, reaproveitando seu serviço atual.

## Normalização e status

O planner é normalizado na fronteira de roteamento em `aiTeamManager.ts`: aliases singulares/plurais (`brand`/`brands`) e opções (`choice`/`choices`/`choiceOptions`) são convertidos para os campos canônicos antes de chegar aos handlers. Interações `text_choice` de política de destinatários são retomadas pelo handler de seleção de envio em lote, usando o propósito persistido e a ação da mesma tarefa. Os handlers ainda validam seus próprios dados.

Workflow status é mantido no servidor. Um resultado `partial` não conclui uma tarefa. Interações pendentes mantêm a etapa aberta; falha/bloqueio não significam conclusão. Nova intenção cria outro `taskId`, e um pivô pausa a anterior em vez de misturar suas seleções. O modelo pode recomendar decisão de ciclo; o controller e os handlers aplicam a transição e as autorizações.

## Validação

Testes do fluxo estão em `backend/test/aiTeamWorkflowState.test.ts`, `aiTeamAgentLoop.test.ts`, `aiTeamTaskScope.test.ts`, `aiTeamPendingBrandSearch.test.ts`, `aiTeamWorkflowIntegration.test.ts`, `aiTeamWorkflowControllerIntegration.test.ts` e `aiTeamActionLifecycleHttp.test.ts`. `aiTeamWorkflowControllerIntegration.test.ts` atravessa o controller HTTP real, Manager, handler real de inbox e persistência simulada, verificando que uma tarefa nova não herda seleções nem remove a ação pausada. Os testes do Manager validam retomada após pergunta paralela, política de destinatários, aliases e privacidade do recibo de idempotência.

Validação focada:

```sh
npm --prefix backend run build
cd backend && npx tsx --test test/aiTeamWorkflowState.test.ts test/aiTeamAgentLoop.test.ts test/aiTeamTaskScope.test.ts test/aiTeamPendingBrandSearch.test.ts test/aiTeamWorkflowIntegration.test.ts test/aiTeamWorkflowControllerIntegration.test.ts test/aiTeamActionLifecycleHttp.test.ts
```

Antes de alterar uma permissão ou efeito externo, confira o handler/serviço correspondente e os testes do domínio. Este documento descreve o código atual; ele não substitui a validação dos contratos e das configurações de runtime.
