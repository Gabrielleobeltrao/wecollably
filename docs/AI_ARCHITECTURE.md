# Hub, AI Team e Collabs

## Contexto efetivo dos agentes model-backed

O serviço `aiAgentContext.ts` compõe o envelope versionado `wecollably-agent-context-v1.1.0` no ponto real de chamada ao modelo: contexto Core da plataforma, responsabilidade do especialista, projeção permitida do creator, nota de contexto da tarefa e conhecimento publicado quando o chamador fornece trechos relevantes. `callJsonModel` aplica esse envelope a chamadas diretas, Hub e workers; os caminhos diretos de geração em `aiTemplateGenerator.ts`, `brandAiContext.ts` e `marketingAiGenerator.ts` também usam o composer. Serviços determinísticos continuam sem prompt. Os contratos `AI_AGENT_INPUT_CONTRACTS` e textos do AI Studio descrevem disponibilidade/entrada, mas não compõem por si sós o prompt enviado ao provider.

O composer não copia o histórico inteiro do Hub nem memória persistente para especialistas. Para Pitch Writer, o Context Engine adiciona contexto Learning somente quando a política do Draft está ativa e as autorizações individuais correspondentes estão vigentes: preferências pessoais vêm de `AiCreatorMemory` do creator/agente autenticado; exemplos são publicados, sanitizados, relevantes e limitados a três/600 tokens adicionais. Exemplos publicados usam embeddings Voyage compatíveis e o ranking semântico/lexical já aplicado ao Knowledge; busca lexical continua como fallback se embeddings/provider falharem. Conteúdo Learning fica como dado consultivo em mensagem separada, e as regras de sistema e a solicitação atual prevalecem. O Hub encaminha criação, tradução, revisão e melhoria profissional de pitches à capability registrada de Draft; o handler usa esse mesmo composer, inclusive quando chamado internamente pelo Hub. Revisão de rascunho salvo usa a capability separada `update_brand_pitch_draft`: o resolver valida a referência e seleção exatas na conversa, o backend carrega registros `brand` do creator autenticado e o Pitch Writer devolve a revisão. A persistência aplica somente `subject` e/ou `html` solicitados ao mesmo `_id`, com filtro de proprietário e `updatedAt`; lotes de até cinco são transacionais. Destinatários, anexos e demais campos não pedidos permanecem intactos, e nenhuma etapa envia email. Nenhum agente além do Pitch Writer recebe esse contexto.

O acesso ao Collab, uso de preferências pessoais e participação no acervo compartilhado têm estados independentes. `aiLearningConsent` registra versão, autorização, concessão e revogação. Feedback só entra no acervo com participação administrativa vigente e consentimento compartilhado do creator; revogar esse consentimento apaga exemplos derivados e desativa seus feedbacks. O Context Engine registra política, referências, estimativa de tokens, fallback e latência; telemetria do provider existente mantém tokens/cache/custo e a liquidação de AI Credits segue a reserva atual.

O detalhe administrativo de Creators reutiliza `AiCreatorMemory` (creator + agent + key), com categorias estruturadas (`creator_preference`, `representation`, `communication`, `business_rule`, `goal`, `other`) e chaves/valores dinâmicos; novas chaves descobertas não exigem alteração de schema. A UI separa campos allowlisted já existentes no perfil, slots de Core Preferences extensíveis por agente e demais chaves aprendidas. `aiGeneratorDefaults` aparece como configuração salva, sem ser copiado para a memória. Memória pessoal só é retornada quando a autorização/versionamento individual está vigente. “Última utilização” vem apenas de referências verificáveis em `AiTeamExecution.steps.learning` ou `traceEvents`; sem referência, é apresentada como indisponível.

Fixtures da revisão visual em desenvolvimento são marcados por `wecollably-learning-demo-v1`. A seed é limitada a `NODE_ENV=development` + banco `wecollably_dev`, não chama providers nem altera ledger/Settings. Usuários e exemplos marcados são recusados pelo Context Engine; relatórios operacionais de execução/uso excluem execuções demo. Só o overview do Learning agrega e mostra explicitamente a parcela de demonstração, separada do total da workspace.

## AI Credits (2026-12-29)

AI Credits substituem o contador antigo por custo de provider. Franquias centrais são Free 0, Pro 0, Plus 450 e Max 900 por período; 1 crédito equivale a US$ 0,01. O entitlement `aiWriting` e demais permissões continuam separados do saldo. As operações atribuíveis à conta incluem Hub/Responses, especialistas, escrita direta, classificação/indexação autorizada da inbox, embeddings da inbox e transcrição. Embeddings/manutenção global compartilhada do diretório e geração administrativa ficam como despesa de plataforma, não são debitados de múltiplos creators.

`aiCredits.ts` reserva custo estimado antes do provider, liquida com tokens/cache e o modelo efetivos e libera quando a chamada não chega ao provider. `AiCreditEvent` mantém histórico e tarifa versionada; modelCalls/steps agregados continuam para observabilidade, mas não causam outro débito. Reasoning que já consta nos tokens de output não é duplicado. Tarifas não cadastradas bloqueiam a chamada para evitar estimativa zero. Workers account-scoped usam o mesmo saldo e deixam o cursor para retry sem saldo; recebimento de email e tarefas determinísticas gratuitas não são interrompidos.

Os botões de Pitch, Follow-up, template e assinatura chamam diretamente o especialista configurado pelo endpoint de geração e usam uma única reserva/liquidação por chamada; não passam pelo Hub. Chats/Hub, classificação e embeddings atribuíveis seguem o mesmo controle central. Embeddings de documentos compartilhados, pesquisa pública de marcas e tarefas administrativas ficam como custo de plataforma; uma agregação de execução não gera um segundo débito. O backend e AI Studio conservam frações, tokens, cache, custo e modelo efetivo. A interface do creator arredonda somente a exibição; quando o saldo real é positivo e menor que um crédito, informa “Less than 1 credit remaining”. Reserva e progresso consideram o saldo real, incluindo operações em andamento.

Falhas depois de uma resposta faturável preservam o custo efetivo no ledger. Quando a saída é inutilizável por recusa, resposta vazia ou JSON inválido do provider/model path, o evento fica marcado como custo não atribuído ao creator (`userAttributed=false`): aparece no histórico administrativo, não reduz a franquia, e a visão de custo por creator exclui esse valor.

O saldo v2 começa em zero para contas com contadores históricos de tokens. Não há conversão retroativa ou cobrança do histórico; a trilha antiga permanece em `AiUsageLog`. Renovação usa `getQuotaPeriodKey`, upgrades carregam apenas consumo/reservas v2 do ciclo e downgrades aplicam o limite menor sem apagar histórico. Ajustes administrativos exigem `requireAdm` e motivo, não alteram `plan` nem concedem features. O dashboard do creator mostra saldo/uso/reset; AdmUsers e AI Studio mostram histórico, categoria, agente, provider, modelo, tarifa e custo atribuído.

Max era anunciado como uso de IA ilimitado. Antes de ativar novos limites para assinantes existentes, é necessária comunicação de produto e revisão de aviso/termos. Nenhum billing, conta de produção ou override individual foi alterado. Demo User e Jessica mantêm overrides existentes porque a implementação não toca nesses campos.

## Contratos de entrada e preferências

Os contratos separam os dados indispensáveis para executar a operação dos knobs opcionais de geração. Tone, length, style, format, emoji, idioma do conteúdo e objetivo editorial extra podem ser omitidos. O Hub envia a solicitação original e contexto relevante; especialistas usam preferências explícitas/salvas quando fornecidas e adotam defaults profissionais flexíveis quando não. O idioma de resposta da conversa é um controle de apresentação inferido no runtime; não obriga o creator a escolher idioma para o conteúdo. O schema Responses estrito mantém chaves opcionais como nullable, e o adapter remove valores `null` antes do handler; campos realmente indispensáveis são validados pela capability/workflow correspondente. Os contratos atualizados registram essa distinção para Bio, Pitch, Follow-up, Template, Signature, Pulse, Maven e Radar.

Na revisão de conteúdo, o contexto compartilhado e os prompts dos escritores orientam alterar apenas os aspectos solicitados e preservar idioma, estrutura, estilo e significado adequados do rascunho anterior. Antes de perguntar por um fato indispensável, o Hub/especialista deve usar perfil allowlisted, tarefa e resultados estruturados disponíveis; campos pessoais exatos e respostas de formulários não são inventados.

## Coordinators e runtime Collabs

Hub é o gerente conversacional geral; cada chat Compass, Reach, Scout e Echo usa o mesmo Responses runtime LLM-first, limitado ao contexto e às capabilities permitidas pelo scope. O coordenador é uma identidade conversacional de domínio, não uma segunda chamada obrigatória de planejamento. O Hub global continua livre para usar diretamente qualquer capability autorizada. O contexto de cada coordenador contém missão profissional, colaboradores pertinentes e seus limites; esses nomes orientam a descoberta, mas não concedem autorização.

Compass usa a operação estruturada já produzida pelo Hub; Creator Account Manager model-backed só é chamado quando a operação continua sem resolução, não por estar no chat Compass. A validação e execução de conta permanecem em Creator Account Tools. Reach usa os workflows determinísticos de outreach e chama Pitch Writer quando precisa de texto. Scout usa diretório, elegibilidade, recomendação e pesquisa de marca; seu scope permite `recommend_brands` e pode usar Brand Enrichment Specialist para pesquisa com fontes. Echo usa o workflow determinístico de follow-up e chama Follow-up Writer quando precisa de texto. Em mudança semântica para fora do scope, o runtime não despacha ferramenta incompatível nem transfere a conversa; orienta naturalmente para o Hub ou colaborador apropriado e mantém a tarefa anterior disponível/pausada.

O Context Engine fornece ao Hub um diretório compacto de colaboradores com nome, função e escopo, marcado explicitamente como orientação sem autoridade. Referências, permissões e execução continuam validadas pelo backend. Os especialistas model-backed recebem método profissional específico através do composer compartilhado, sem cópia integral do prompt ou histórico do Hub; chamadas determinísticas não recebem contexto de modelo. A continuidade e os resultados estruturados continuam ligados à conversa e à tarefa atuais.

Lens agora persiste sinais de natureza comercial, importância, resposta necessária, pedido de valores/contraproposta, aprovação/revisão e confiança de prazo. Esses campos entram em análises futuras; a versão de classificação não foi avançada e não há backfill/reprocessamento. O estado atual da conversa continua necessário para priorização e resposta; metadados antigos podem não conter os campos novos.

Pulse, Maven e Radar são especialistas opcionais descobertos pelo Hub, não roteadores. Pulse recebe métricas determinísticas account-scoped de `Message`, `EmailLog`, análises da inbox e quota; separa denominadores e cobertura e marca abertura como sinal de tracking, não leitura humana. Maven pode localizar propostas pela capability `maven_search_inbox`, que reutiliza a busca account-scoped existente e devolve resultados estruturados ao loop LLM-first; consentimento de leitura, janela elegível, propriedade da conversa e mensagens da análise são revalidados. Essa capability não indexa, seleciona via picker, categoriza, responde ou envia. Maven cita IDs de origem e só prepara contraproposta não enviada. Radar consulta campanhas abertas em página única, filtra marcas visíveis e usa os enums estruturados de remuneração/entregáveis; elegibilidade do backend e compatibilidade estimada ficam separadas. O draft da aplicação usa campos reais do formulário, valida tipos/opções e não submete. A submissão continua na rota autenticada existente, fora das novas tools de draft. Nenhuma automação foi ativada.

## Mapa do fluxo

As rotas do AI Team ficam em `backend/src/routes/aiTeam.routes.ts`; `aiTeam.controller.ts` valida a requisição, carrega a conversa e as configurações, executa o Responses Hub e persiste a resposta e a transição da tarefa. `aiTeamManager.ts` monta o contexto do Hub e adapta suas function calls aos handlers de domínio existentes. Serviços especializados continuam responsáveis por inbox, outreach, templates, perfil, automações e demais operações.

O Responses Hub é o único orquestrador conversacional e retorna function calls com uma ação e decisão de tarefa (`continue_current`, `start_new`, `resume_paused` ou `none`). Uma classificação como conversa ou consulta não encerra nem substitui, sozinha, uma tarefa ativa: o checkpoint fica disponível enquanto o Hub interpreta a relação com a pergunta pendente e o objetivo anterior. O handler valida a interação server-owned antes de continuar. Cancelamento explícito e escolhas estruturadas da interface continuam resolvidos por handlers determinísticos.

## Arquitetura compartilhada em cinco camadas

1. **Hub** (`aiTeamManager.ts` + controller): conversa, interpreta intenção, decide entre resposta livre e uma intenção registrada, e comunica o resultado. Ele não define sozinho os passos operacionais.
2. **Workflow Registry** (`aiTeamWorkflowRegistry.ts`): catálogo server-owned com IDs, domínio/intenção, entradas, passos, permissões de cada passo, transições determinísticas permitidas e condições de parada. Um fluxo sem registro não pode ser executado pelo engine.
3. **Workflow Engine** (`aiTeamWorkflowEngine.ts`, com o driver tipado de `aiTeamAgentLoop.ts`): valida catálogo, ferramentas, permissões declaradas, arestas de continuação, limite de passos e resultados estruturados. Ele coordena estado e para em input/confirmação/falha sem inferir sucesso pelo texto do Hub.
4. **Collabs**: especialistas como Profile Bio Writer, Pitch Writer, Creator Account Manager e Brand Intelligence. Entram apenas nas etapas que precisam de geração ou análise; não são autoridades de permissão nem definem a próxima etapa operacional.
5. **Tools**: serviços e operações reais do backend. Eles continuam verificando autorização, dados, plano, confirmação, concorrência e idempotência, e são a fonte da verdade sobre execução.

O catálogo atual cobre bio draft/aplicação aprovada, recomendações/busca de marcas, Pitch Writer para pitch reutilizável e atualização de drafts existentes, envio inicial e retomada de outreach, conta Creator, templates/assinaturas, configurações de workflow e operações/search da inbox. Criação e revisão de drafts são contratos distintos: `draft_brand_pitch` cria novos registros; `update_brand_pitch_draft` aceita somente referências tipadas a `email_draft_created`/`email_draft_updated`, escolhe drafts por índices/IDs validados e atualiza os mesmos registros. Respostas de criação sempre publicam a coleção `drafts`; referências legadas com um draft na raiz também seguem selecionáveis. Revisões retornam o conteúdo persistido e recibo `update_email_draft`/`email_draft_updated`, sem envio. Criações e edições de template recebem recibos com operation + toolName correspondentes; uma repetição idêntica da criação retorna o item persistido sem adicionar subdocumento, enquanto um nome já usado com conteúdo diferente pede edição explícita ou outro nome. O envio individual/em lote continua dentro do serviço de outreach existente e o registry não copia sua lógica.

O Hub pode escolher uma intenção e fornecer entradas, mas só o Registry decide quais etapas e dependências existem. O Engine percorre apenas as transições `next` declaradas e cada ferramenta retorna uma disposição estruturada. Perguntas paralelas não consomem interação pendente incompatível; uma tarefa pausada mantém estado por `taskId`, sem compartilhar seleções com uma tarefa nova.

### Memória e autoridade

- **Memória conversacional:** mensagens da conversa, resumo/checkpoint e memória do creator. Serve para contexto e continuidade; uma lembrança ou resposta do modelo não concede permissão.
- **Referências de resultados:** o Context Engine expõe referências compactas a resultados estruturados persistidos nas mensagens da mesma conversa. Cada workflow registra no Registry os tipos e coleções que aceita. Descoberta e execução compartilham o mesmo contrato de `sourceResultReference`, `sourceResultCollection`, `sourceResultIndexes` e `sourceResultItemIds`; seletores conflitantes, coleções não registradas e tipos inválidos são rejeitados sem coerção para texto. A LLM escolhe o resultado e os itens por referência, índice ou ID; o resolver valida proprietário, conversa, tipo e correspondência exata antes do handler. O Hub pode recuperar o payload sanitizado completo quando precisa analisá-lo, sem copiar todas as listas para cada chamada.
- **Corpos de email:** conteúdo de Pitch Writer é tratado como texto e convertido em HTML de email; templates HTML passam pelo sanitizador existente e mantêm o markup. Placeholders são persistidos e renderizados com as chaves camelCase do registry e a sintaxe `{{variableName}}`; aliases entre colchetes só são normalizados quando correspondem a uma variável registrada. A conversão compartilhada mantém texto e HTML alinhados ao transferir conteúdo entre drafts, templates e outreach.
- **Contrato de variáveis:** geração direta, Pitch Writer e Template Writer usam o registry compartilhado e uma projeção Creator derivada de valores realmente preenchidos. Dados de endereço e identificadores exclusivos do fluxo Talent não são expostos ao escritor Creator. `firstName` e `companyName` são runtime variables do outreach; aliases entre colchetes são centralizados nesse catálogo e só são normalizados quando inequívocos. Revisões mantêm variáveis Creator oficiais já presentes no conteúdo; conversões de pitch para template passam pelo Quill somente se houver placeholder sem correspondência inequívoca, que deve virar linguagem natural ou ser omitido antes da validação final. Variáveis desconhecidas restantes continuam bloqueando apresentação/salvamento. Draft pode listar, ler, criar e editar apenas templates iniciais; Quill mantém o escopo geral do serviço de templates.
- **Estado operacional:** `activeWorkflow.operationalState`, isolado por `taskId`, guarda etapa, marcas, template, objetivo, modo de escrita e contagem/dados de destinatários. Uma tarefa nova não adota dados de outra; estado legado sem `taskId` é descartado ao entrar no limite de uma tarefa identificada. E-mails de destinatários permanecem dados server-side, não são enviados no contexto do Hub.
- **Autorização:** `pendingActions` e configurações/permissões server-side. A ação pendente aponta para a tarefa (`workflowTaskId`), expira e é verificada pelo handler antes da operação. `aiTeamTaskScope.ts` projeta no handler apenas ações da tarefa escolhida; alterações são mescladas de volta preservando ações de tarefas pausadas. Uma tarefa nova recebe uma lista vazia, mesmo que a conversa ainda tenha ações antigas. Checkpoint operacional pode ajudar a reconstruir uma proposta, mas nunca substitui uma confirmação nova nem autorização expirada.

Os dados persistidos da conversa e os schemas correspondentes estão em `backend/src/models/aiTeamConversation.ts`. A transição e a mesclagem do checkpoint ficam em `backend/src/services/aiTeamWorkflowState.ts`. Uma tarefa interrompida pode permanecer em `workflowTasks` como pausada; `resume_paused` restaura somente o checkpoint e as decisões salvas naquela tarefa, ignorando seleções anexadas à requisição que retomou. Uma interação pendente é localizada pelo `taskId` e `pendingActionId` da última pergunta válida, mesmo que o usuário faça uma pergunta paralela no intervalo. Retomar conserva as decisões operacionais, mas não restaura autoridade de execução que expirou.

## Execução de tarefas

`aiTeamAgentLoop.ts` é o driver server-owned de ferramentas tipadas; `aiTeamWorkflowEngine.ts` é sua fronteira de execução contra o catálogo. O engine rejeita ferramenta não catalogada, incompatibilidade de permissão e continuação não declarada. O Hub não pode inventar ferramentas ou procedimentos. Cada handler continua mantendo suas validações.

O loop do outreach tem limite local de quatro etapas (o driver limita a seis no máximo). Ele não inventa destinatários nem confirma envio. Os serviços existentes revalidam marca, template, elegibilidade, permissões, limites e confirmação. O envio da proposta continua condicionado à confirmação explícita apropriada.

Idempotência tem duas proteções distintas:

- Retomadas tipadas usam `AiTeamToolInvocation`, com chave única por usuário, conversa, tarefa, ferramenta e entrada. Recibos compactos são retidos por TTL de 90 dias para reproduzir um resultado já concluído; uma execução em andamento não inicia outra cópia.
- O resultado completo de uma ferramenta pode alimentar a resposta imediata da interface. O campo `receiptValue` define separadamente o recibo persistido: seletores que contêm e-mails ou outros dados privados guardam só o tipo da interação e referências necessárias. A retomada por idempotência reconstitui a interface consultando a mensagem persistida da mesma tarefa/ação, sem guardar os dados sensíveis no recibo.
- Ações de envio pendentes usam a própria ação no banco e uma reivindicação atômica de estado antes de chamar o serviço. Isso protege o envio mesmo em duas requisições concorrentes.

Não trate a primeira proteção como uma idempotência universal para cada ferramenta/plataforma. Ao conectar outros domínios ao loop, cada operação com efeito externo precisa definir chave estável, autorização, confirmação e política de replay próprias, reaproveitando seu serviço atual.

## Intenção conversacional por turno

O Responses Hub classifica a mensagem atual em `conversation`, `query`, `execute` ou `pending_reply` nos argumentos da function call selecionada. A classificação não concede autorização nem encerra uma tarefa ativa. O Hub pode manter o checkpoint e tratar uma pergunta, resposta ou busca antes de retomá-la; handlers e engine continuam validando tarefa, permissões e confirmação no dispatch.

`aiTeamConversationPolicy.ts` aplica a fronteira antes do dispatch. Conversa livre só pode resultar em resposta; consulta permite respostas e rotas de leitura/busca/recomendação; mutações e envios precisam de intenção de execução; resposta pendente só continua quando há interação server-owned válida e o Hub associou o turno a ela. Um tópico paralelo começa como turno/tarefa independente e preserva a tarefa anterior pausada. Os handlers continuam verificando permissão, confirmação, elegibilidade e idempotência.

O controller apresenta a resposta final usando o resultado estruturado da operação. Respostas tranquilizadoras do modelo ou de um adapter não são recibo de sucesso. Fallbacks de input, falha e bloqueio são localizados e não revelam nomes de componentes internos. A resposta final mantém metadata de interface dos handlers (por exemplo, seletores e cards), enquanto texto conversacional não pode iniciar uma ação por si só.

Essa política é intencionalmente baseada em intenção e contrato de ação, não em frases específicas. A classificação é fornecida pela function call do Hub e validada no servidor; rotas de consulta não podem executar mutações, e a intenção conversacional não despacha ferramentas.

### Lifecycle operacional por resultado estruturado

`runAiTeamRegisteredDomainHandler` adapta handlers existentes de conta/perfil, templates/assinaturas, workflows e inbox ao catálogo e ao driver. Bio, busca/recomendações de marca e retomada de outreach usam o runner registrado de múltiplas etapas. Isso não substitui os serviços: os handlers continuam donos da validação e das operações. O controller define o lifecycle a partir de `workflowDisposition`, metadata de interação e etapas operacionais registradas; texto como “vou encaminhar” não é recibo de execução. `dispatch_registered_route` e busca de conhecimento não contam como operação de domínio.

Uma resposta HTTP/modelo pode ter sucesso enquanto a tarefa segue aberta. Clarificação e busca ficam em `awaiting_input`; propostas e rascunhos que precisam de ação do usuário ficam em `awaiting_confirmation`; resultado persistido ou ferramenta concluída pode fechar a tarefa. Falha e bloqueio continuam distintos de conclusão.

O caminho de bio usa `creator.bio.draft` para executar leitura de perfil permitida → Profile Bio Writer na mesma solicitação. O resultado permanece como rascunho e aguarda revisão; não grava a bio. A aplicação do texto aprovado é catalogada separadamente como `creator.bio.apply`; o handler de `update_profile` salva somente o valor exato escolhido pelo creator e mantém validação existente. Nenhuma autoridade de escrita foi concedida ao agente de redação.

Os adaptadores de domínio usam uma etapa registrada por invocação do handler; a continuação automática entre ferramentas ocorre dentro dos workflows que declaram dependências (como leitura + redação da bio e validação + retomada do outreach). O resultado de uma resposta pode ser conversacionalmente bem-sucedido enquanto a tarefa permanece aberta. Uma interação que depende do usuário encerra esse ciclo deliberadamente e é retomada numa nova solicitação, vinculada à tarefa/ação persistida. Não há worker assíncrono novo nem promessa de execução em background.

## Normalização e status

As function calls do Hub são normalizadas na fronteira de roteamento em `aiTeamManager.ts`: aliases singulares/plurais (`brand`/`brands`) e opções (`choice`/`choices`/`choiceOptions`) são convertidos para os campos canônicos antes de chegar aos handlers. Interações `text_choice` de política de destinatários são retomadas pelo handler de seleção de envio em lote, usando o propósito persistido e a ação da mesma tarefa. Os handlers ainda validam seus próprios dados.

Workflow status é mantido no servidor. Um resultado `partial` não conclui uma tarefa. Interações pendentes mantêm a etapa aberta; falha/bloqueio não significam conclusão. Nova intenção cria outro `taskId`, e um pivô pausa a anterior em vez de misturar suas seleções. O Hub pode propor a decisão de ciclo; o controller e os handlers aplicam a transição e as autorizações.

## Validação

Testes do fluxo estão em `backend/test/aiTeamWorkflowState.test.ts`, `aiTeamAgentLoop.test.ts`, `aiTeamTaskScope.test.ts`, `aiTeamPendingBrandSearch.test.ts`, `aiTeamWorkflowIntegration.test.ts`, `aiTeamWorkflowControllerIntegration.test.ts` e `aiTeamActionLifecycleHttp.test.ts`. `aiTeamWorkflowControllerIntegration.test.ts` atravessa o controller HTTP real, Manager, handler real de inbox e persistência simulada, verificando que uma tarefa nova não herda seleções nem remove a ação pausada. Os testes do Manager validam retomada após pergunta paralela, política de destinatários, aliases e privacidade do recibo de idempotência.

Validação focada:

```sh
npm --prefix backend run build
cd backend && npx tsx --test test/aiTeamWorkflowState.test.ts test/aiTeamAgentLoop.test.ts test/aiTeamTaskScope.test.ts test/aiTeamPendingBrandSearch.test.ts test/aiTeamWorkflowIntegration.test.ts test/aiTeamWorkflowControllerIntegration.test.ts test/aiTeamActionLifecycleHttp.test.ts
```

Antes de alterar uma permissão ou efeito externo, confira o handler/serviço correspondente e os testes do domínio. Este documento descreve o código atual; ele não substitui a validação dos contratos e das configurações de runtime.

Os testes de `aiTeamWorkflowEngine.test.ts` validam integridade do catálogo, continuação declarada, negação de mudança de permissão e rejeição de ferramenta não registrada. Os testes existentes cobrem lifecycle e continuidade de bio, recuperação de busca de marca, seleção individual/em lote, confirmação e idempotência. As regressões HTTP usam handlers reais nos caminhos cobertos; integrações externas são simuladas e não houve envio real a marcas.

### Execução multi-etapa e conclusão (2026-12-27)

- `aiTeamAgentLoop.ts` classifica estado operacional por resultado estruturado. Resposta conversacional bem-sucedida não fecha uma tarefa se houve apenas roteamento, conhecimento do produto ou ausência de operação; o resultado vira pedido de informação ou continua ativo.
- Os handlers registrados de conta/perfil, templates/assinaturas, workflows e inbox passam pelo adaptador tipado do loop. Validações de domínio, feature flags, confirmações e idempotência continuam nos serviços existentes.
- Bio: leitura allowlisted e Profile Bio Writer rodam em sequência sem nova mensagem. O loop para em aprovação; aplicar continua sendo uma chamada separada com o texto exato aceito pelo creator.
- Cobertura adicionada para lifecycle de domínios, handler sem operação real, encadeamento de duas ferramentas e transição bio rascunho → aprovação → perfil atualizado.

## Checkpoint de validação V1 (2026-12-27)

### Correções deste checkpoint

- A visão de conversa entregue aos handlers contém um marcador interno do limite de tarefa. Em `start_new` e `none`, helpers que tentam recuperar uma interação ou um template pelo histórico não podem fazê-lo. A busca de resultados de marca legada também fica desabilitada quando há uma tarefa ativa sem uma interação vinculada válida. O histórico continua armazenado e disponível para conversa/UI; ele não é fonte de seleção operacional para uma tarefa nova.
- `getPendingManagerInteraction` valida a tarefa e a ação juntas. Ao atravessar uma pergunta paralela, procura a última mensagem assistente compatível com `activeWorkflow.taskId` e `pendingActionId`; exige que a ação persistida não pertença a outra tarefa. Metadados antigos de confirmação de template também são rejeitados quando tarefa/ação não coincidem.
- `brands` é alias de entrada somente: a forma canônica persistida e retornada na interação é `brand`. Isso mantém compatibilidade com conversas legadas sem propagar ambiguidade aos seletores.
- O teste de reply HTTP usa o handler real e provider falso. Seu fixture agora simula a consulta do limitador de burst e a atualização do estado do workflow; confirmou a primeira entrega e o replay idempotente sem segundo envio.

### Fechamento da V1 (continuação, 2026-12-27)

- Resultados de busca de marcas são gravados com `workflowTaskId` da tarefa ativa. Depois de uma pergunta paralela, `getPendingManagerInteraction` pode recuperar o resultado mesmo sem `pendingActionId`, mas exige que o resultado pertença à tarefa atual. Uma regressão separada garante que resultado de tarefa anterior não seja reutilizado.
- As cinco falhas que constavam como preexistentes em `PROGRESS.md` foram fechadas preservando os contratos reais: `appendAutomationMessage` agora usa chave de thread única por conta e chave de dedupe por mensagem; o cenário de escopo HTTP testa a workflow visível de auto-categorização; a presença esperada usa o nome canônico Lens; os testes de follow-up removem dependência acidental de Mongo para fixtures de Creator; e a checagem de auto-reply agora é exercitada pelo router público-social real na fronteira de despacho. Nenhuma permissão de produção foi ampliada para fazer os testes passarem.
- A validação do schema confirma índice único parcial `{ userId: 1, systemKey: 1 }` para conversas de sistema e índice não único `{ userId: 1, collabId: 1 }` para conversas normais. `server.ts` chama a rotina de migração/criação dos índices antes de receber tráfego. Isso valida definição e bootstrap no código, não o conteúdo atual do catálogo de índices no Mongo de produção.
- O auto-reply social consulta consentimento, habilitação global e elegibilidade atual antes do despacho. Testes com serviço/provider simulado verificam que opt-out tardio não envia.

### Validação observada

- `npm --prefix backend run build`: passou.
- `npm --prefix frontend run build`: passou. Vite reporta import dinâmico/estático de `api.ts` e chunks maiores que 500 kB; sem falha.
- Regressões do Hub: **57/57 passaram**.
- Suíte completa `npm --prefix backend test`: **83/83 passaram**.
- O teste `aiTeamAutomationMessage` verifica o formato dos índices no schema; `aiTeamWorkflowIntegration`, `aiTeamReplyApprovalHttp` e `followupWorkflow` verificam isolamento, autorização e idempotência usando serviços externos simulados. Não houve integração com Mongo de produção nem envio real a email/provider.
- Há um aviso Mongoose preexistente de índice duplicado para `relationshipId`; não falhou build/test e não é alteração deste escopo.
- A validação de browser dos seletores não foi executada; o frontend não mudou neste checkpoint e o TypeScript/Vite build passou.

### Liberação e rollback

O sistema já possui `AiTeamPlatformControl.managerChatEnabled` como kill switch global e `User.managerChatEnabledByAdmin` como controle por conta. Para rollback, o administrador pode desabilitar globalmente o Manager Chat; o mecanismo é global, não uma liberação percentual nem uma coorte. A aplicação faz bootstrap dos índices necessários antes de iniciar tráfego. Como não houve acesso ao Mongo de produção nesta validação, o release controlado exige conferir os índices efetivos e logs de startup no primeiro canário antes de ampliar tráfego.

Os logs de execução acrescentados anteriormente continuam guardando resumo de ferramenta/erro, sem conteúdo de e-mail ou endereços; as alterações deste checkpoint não adicionam dados sensíveis a logs. O frontend não sofreu mudanças: o build verifica compilação dos seletores, enquanto validação visual/real de navegador não foi executada neste checkpoint.

## Registry, seleção e conclusão de workflow (2026-12-27)

- As ações semânticas do Manager resolvem via `managerActions` do Registry. Pergunta, recomendação e busca de diretório não são reescritas como ações de envio por overrides; o Hub só seleciona outreach com base na intenção atual e o handler existente continua exigindo revisão/confirmação.
- Busca comum e recomendação personalizada estão separadas. Brand Discovery agendado e recomendação do Hub compartilham o matching de perfil/categorias e os sinais de Brand Intelligence; a consulta comum continua usando termos explícitos ou tags salvas. Nenhuma recomendação envia e-mail.
- O Engine aplica as condições `completion`, exige resultado estruturado para `tool_result` e rejeita `completed` de uma etapa que tenha continuação declarada.
- Perguntas genéricas emitidas por handlers levam `workflowDomain` do Registry até a transição persistida. Assim, uma clarificação de outreach permanece no domínio de outreach; quando a decisão é iniciar uma tarefa nova, a anterior não fornece esse domínio.
- Testes cobrem resolução de ações do catálogo, completude de etapa, domínio da clarificação, retomada após pergunta paralela e mudança de assunto no fluxo HTTP real controller → Manager → inbox handler → persistência simulada. Serviços externos e persistência Mongo são simulados.

## Matriz de capacidades Creator (2026-12-27)

`aiTeamWorkflowRegistry.ts` agora mantém dois conjuntos distintos: workflows executáveis e um inventário de cobertura das capacidades Creator. Cada capability informa intenção/domínio, entradas, classe do efeito, permissão, confirmação, conclusão, estado de integração e nota verificável. `workflowId` só existe quando a capacidade aponta para um workflow do catálogo. Os registros `manual` e `pending` não podem apontar para workflow executável; capacidades `partial` indicam que há apenas uma parte do contrato ou uma rota especializada ainda fora do Engine. O endpoint administrativo `/api/ai-team/admin/catalog` inclui `workflowRegistry` com `scope: creator`; esse inventário não é exposto ao Hub como conjunto de ferramentas.

| Domínio do inventário | Cobertura | Estado atual |
| --- | ---: | --- |
| Brand Discovery / Outreach (`creator.brand.*`) | 11 | 5 implementadas, 5 parciais, 1 manual |
| E-mail (`creator.email.*`) | 4 | 1 implementada, 3 parciais |
| Follow-ups (`creator.followup.*`) | 6 | 1 implementada, 5 parciais |
| Inbox (`creator.inbox.*`) | 16 | 7 implementadas, 8 parciais, 1 pendente (forward) |
| Opportunities (`creator.opportunity.*`) | 4 | 4 parciais; o Collab focado existe, ainda sem integração geral no Engine |
| Templates (`creator.templates.*`) | 6 | 6 implementadas pelo handler existente |
| Assinaturas (`creator.signature.*`) | 7 | 6 implementadas, 1 parcial (inserção em mensagem) |
| Bio/perfil (`creator.bio.*`, `creator.profile.*`) | 8 | 6 implementadas, 2 manuais (upload de foto e preview público) |
| Social/Featured Work (`creator.social.*`, `creator.portfolio.*`) | 10 | 5 implementadas, 3 parciais, 2 manuais |
| Afiliados (`creator.affiliate.*`) | 6 | 5 parciais por existir especialista fora do Engine; saque permanece manual e não pode ser iniciado pelo agente |
| Conta/planos/billing (`creator.account.*`, `creator.plan.*`, `creator.billing.*`) | 9 | 3 implementadas, 2 parciais, 4 manuais |
| Workflows/tarefas (`creator.workflow.*`, `creator.task.*`) | 10 | 5 implementadas, 5 parciais |
| **Total** | **97** | **45 implementadas, 41 parciais, 10 manuais e 1 pendente** |

Os números descrevem o código e a integração do Hub, não apenas a existência de uma tela. “Manual” indica que uma operação autenticada/UI existente é o caminho de execução, sem ferramenta Hub. “Pendente” indica que falta uma operação Hub adequada; não é uma autorização para improvisar. “Parcial” nunca permite ao modelo completar etapas ausentes. Affiliate Specialist ainda tem dispatch próprio fora do Registry/Engine; campanhas/aplicações usam o Collab especializado; OAuth, arquivos e billing continuam em fluxos autenticados próprios. Business, Talent Management e Admin não fazem parte deste catálogo Creator e devem conservar isolamento e catálogos separados.

O teste `aiTeamWorkflowEngine.test.ts` valida IDs únicos, contratos de permissão, notas de cobertura, referências dos itens `implemented` e a ausência de workflow executável em itens `manual`/`pending`. Esta mudança documenta cobertura e não adiciona operações nem permissões.

### Fechamento da consolidação do Registry (2026-12-27)

- Os adapters agora propagam falha/bloqueio do Engine para o resultado estruturado do handler, inclusive para `creator.bio.apply`. Se faltam dados para a bio, o handler pausa pedindo esclarecimento; uma leitura de perfil ou uma atualização de outro campo não serve como recibo de alteração da bio.
- Condições de conclusão são lidas da definição do workflow. O resultado de uma busca/recomendação com opções permanece concluído como leitura quando há recibo da ferramenta registrada, mesmo que a metadata ainda descreva opções para o próximo passo; a declaração genérica de que o workflow aceita input não transforma essa busca em pendência.
- A conclusão de alteração exige a ferramenta e os metadados específicos declarados. Status de sucesso sem evidência, ferramenta de leitura ou etapa falha não concluem a mutação. A existência de um passo de confirmação no workflow também não fabrica um estado `awaiting_confirmation`: isso depende da interação estruturada realmente emitida.
- O domínio declarado pelo workflow prevalece sobre o nome genérico da ação de esclarecimento, evitando transformar uma pergunta paralela em tarefa de conta. Checklist e domínio persistido são emitidos com a definição registrada; o inventário permanece com 97 capacidades, sem integração de capacidades parciais neste trabalho.
- Regressões cobrem conversa/clarificação, recomendação e busca, bio com falta de informação e prova exata de escrita, pergunta paralela/mudança de assunto, e outreach individual/em lote com recibos específicos.

Validação desta revisão: build do backend passou; regressões focadas de Engine/integração/controller **21/21 passaram**; suíte completa do backend **101/101 passou**; `git diff --check` passou. Os testes usam persistência e serviços externos simulados. A suíte emite o aviso Mongoose preexistente de índice duplicado em `relationshipId`; não falhou validação e não foi alterado aqui. Não houve build frontend (nenhum arquivo frontend mudou), nem acesso ao Mongo de produção ou envio real.

### Auditoria de recibos reais do Registry (2026-12-27)

- O caminho real de aplicação de bio, quando o planner não fornece um valor exato, registra o dispatch geral mas não executa `update_creator_profile`. O handler agora retorna `account_request_clarification`/`awaiting_input` com o campo pendente. O dispatch sozinho continua sem valor como evidência de escrita.
- O caminho real de `inbox_request` com busca/filtro recebe `kind: inbox_search` e registra `filter_creator_inbox`; o contrato de `creator.inbox` agora reconhece esse par como resultado concluído de busca. Isso não altera a confirmação exigida para ações mutáveis da inbox.
- Regressões usam os formatos dos handlers: dispatch registrado + clarificação sem escrita, dispatch isolado sem evidência e filtro com `filter_creator_inbox` + `inbox_search`/resultados. Mantêm cobertura para evidência de escrita da bio, interações, busca/recomendação de marcas e envios individual/em lote.
- Validação: build backend passou; testes focados Engine/integração/controller **22/22 passaram**; suíte backend **102/102 passou**. Não houve chamada a serviços externos/Mongo de produção ou envio real.

## Acabamento conversacional e consultas mal roteadas (2026-12-28)

- `inbox_request.filter` é uma operação de leitura permitida pela Conversation Policy; autorização e escopo continuam validados pelo handler.
- Quando o planner marca o turno como consulta, mas escolhe uma rota mutável, o turno vira resposta independente e passa por recuperação conversacional usando a pergunta atual, histórico recente, memória do creator e conhecimento disponível. A recuperação não executa nem promete operações e usa fallback natural caso não consiga produzir resposta segura.
- Mensagens de falha e ausência de evidência no Workflow Engine usam o apresentador compartilhado. Clarificações estruturadas são exibidas a partir do campo faltante (operação, valores do perfil, marca/categoria, termos de busca, template, destinatários ou objetivo), em vez do texto genérico do Engine.
- Testes passam pelo `createResponsesHubTurn` com utterances e histórico realistas de vários turnos, incluindo uma pergunta durante uma confirmação de envio que recebe rota de envio incorreta, filtro de inbox e resposta à interação pendente. O provedor do modelo é uma fixture determinística para validar o contrato em segurança; não é chamada ao LLM vivo.
- Validação: build backend passou; suíte completa **114/114**; `git diff --check` passou. O aviso preexistente de índice Mongoose duplicado em `relationshipId` continua presente.
- Sem produção, Mongo real, e-mail ou deploy nesta validação. O código está preparado para canário controlado; observar classificação do modelo vivo e nenhuma rota de envio indevida antes de ampliar tráfego.

## Responses Hub — arquitetura V1 padrão (2026-12-28)

- O fluxo de conversa sempre chama `createResponsesHubTurn` e usa a Responses API. Modelo e esforço de raciocínio vêm de `getAiAgentModelConfig("general-manager")`; não há feature flag nem planner conversacional alternativo.
- O Hub usa `tool_choice: auto` e o `tool_search` hospedado nativo da Responses API. Funções de rota ficam deferred; cada uma corresponde a uma ação de workflow do Registry e inclui somente capacidades `implemented` do catálogo, filtradas ainda por escopo do chat e flags da conta. Conversa/clarificação ficam acessíveis de imediato.
- A chamada nativa agora executa o adapter registrado por `executeCreatorManagerRequest` dentro do loop. O recibo real e metadata segura voltam como `function_call_output`; o Hub pode interpretar busca/recomendação e pedir uma próxima etapa. O Hub deixa de encerrar o turno após apenas selecionar uma rota.
- A Conversation Policy e os handlers continuam validando intenção, escopo, permissões, confirmação e idempotência antes do dispatch interno. O loop para quando aguarda entrada/confirmação ou após um dispatch irreversível de envio/resposta/exclusão. Workflow Registry, Workflow Engine, handlers e Collabs existentes continuam donos das operações.
- A instrução de sistema do Hub foi reduzida. O idioma conversacional vem da mensagem atual; `requestedContentLanguage` segue separado nos argumentos de bio, pitch e template e é passado ao especialista.
- Depois dos recibos, o evaluator revisa a resposta e o conteúdo de bio, pitch e template com idioma esperado. Correções de pitch alteram somente o EmailDraft ainda não enviado do próprio usuário; correções de template alteram a proposta pendente identificada por action ID; correções de bio aparecem no rascunho. Nenhum dispatch irreversível é repetido. Uma falha do evaluator preserva o resultado validado.
- O resultado sanitizado para o modelo e a metadata original para o creator/persistência são mantidos separadamente. Endereços não aparecem no contexto do modelo; as escolhas completas permanecem no seletor exibido ao creator.
- Se uma chamada do modelo falhar depois de um handler, o Hub retorna o último recibo real e todos os tokens observados. A mesma chave de request do controller reproduz a resposta persistida sem executar novamente o handler. Turnos sem ferramentas finalizam e contabilizam tokens normalmente.
- Erros de capability preservam código, estágio, causa sanitizada, resumo tipado dos argumentos e correlação da chamada. O estado da execução é reconciliado por recibos: falha sem conclusão fica `failed`/`blocked`, recibo concluído antes de falha fica `partial`, e a confirmação/entrada pendente fica no `workflowStatus`. Etapas registradas representam chamadas e evidências reais; o frontend não cria agentes para preencher lacunas.
- Nas continuações do loop, o Hub mantém um orçamento operacional de 12 mil tokens, separado do saldo financeiro de AI Credits. A estimativa de entrada é calibrada por `usage.input_tokens` do provider com margem de segurança. O espaço reservado à finalização inclui a entrada compacta de tarefa/recibos e até 900 tokens de saída. Se uma continuação com ferramentas não couber, o Hub envia uma chamada final sem schemas, com contexto compacto e recibos reais; uma vaga do limite configurado de chamadas fica reservada para essa finalização. Resultados completos permanecem persistidos e no recibo server-side; seletores irrelevantes ao modo `result` são normalizados. Schemas adiados pelo `tool_search` não são contados como enviados. Leitura auxiliar informa a resposta sem assumir propriedade de tarefa; interações pendentes e recibos de escrita continuam operacionais.
- Mensagens completas permanecem em `messages`; `conversationSummary` guarda resumo progressivo até um índice de mensagem, com as seis mensagens mais recentes preservadas no contexto. Memória duradoura de creator e checkpoints operacionais continuam separados.
- Testes usam provider simulado para tool search nativo, recibos reais no turno seguinte, bloqueio após disposição pendente, fluxo controller → Hub → handler → persistência, replay idempotente, avaliação de conteúdo, resumo, limites e continuidade. A validação live e a limitação de casos Jessica estão registradas no checkpoint mais recente de `docs/PROGRESS.md`.

## Interpretação conversacional antes do dispatch (2026-12-28)

- Mensagens normais chegam ao Responses Hub antes da seleção de uma ação. Foram removidos atalhos por texto para saudação/data, consulta de identidade de email, busca/organização da inbox, follow-up, afiliados e criação de categoria, além da inferência de resposta para o último email aberto no controller.
- Organização e drafts de follow-up continuam como operações do `inbox_request`; o Hub escolhe `organize`, `followup_draft` ou `opened_noreply_draft` e o handler existente mantém consentimento, plano, elegibilidade e confirmação. Consultas de identidade privada não são expostas como ferramenta.
- Seleções explícitas vindas da UI continuam estruturadas. Confirmação/cancelamento só continuam a ação pendente identificada pelo servidor; autorização, escopo, validação, idempotência e bloqueios de envio/exclusão permanecem determinísticos.
- Foi removido o vínculo heurístico de uma frase curta de resposta com a última conversa visualizada. O Hub recebe o histórico/resultados e seleciona a operação e o alvo, ou pede uma escolha.
- A regressão de template após email anterior confirma que o corpo persistido aparece no contexto do Hub e pode ser enviado à capability de templates. A suíte e o build do backend passam; nenhuma chamada real, escrita de produção, deploy ou envio de email foi realizado nesta etapa.

## Ensaio isolado LLM-first (2026-12-28)

- `backend/evals/llmFirstReplay.ts` compara seis combinações com o replay local dos sete turnos da Jessica. O baseline chama o `createResponsesHubTurn` real, com o construtor de contexto, catálogo/schemas de rota e política atuais; a execução de cada rota é substituída por recibo sandbox. O braço LLM-first usa contexto selecionado por orçamento, ferramentas de leitura/draft independentes e um store de resultados em memória por conversa/usuário. Nenhum braço carrega Mongo nem chama handlers de escrita.
- O avaliador fixo `gpt-6.1-sol`/`medium` revisa o pedido, histórico, evidência e resposta; pode fornecer uma única revisão de texto. Ele não pode chamar ferramentas. O relatório separa `originalPass` de `overall` após revisão. Ele guarda somente métricas por turno, nomes de ferramentas e tokens; não guarda mensagens nem respostas.
- Na rodada pareada registrada em `/tmp` (artefato temporário local, não versionado), o baseline passou originalmente em 7/21 turnos e LLM-first em 18/21; ambos passaram 21/21 após 14 e 3 revisões, respectivamente. O baseline fez 27 tool calls e 51 chamadas Responses/evaluator; LLM-first fez 6 tool calls e 30 chamadas. Os tokens totais caíram de 234.310 para 58.518 (75,0%); custo estimado por preços Standard Short caiu de US$ 0,167691 para US$ 0,044979 (73,2%). O relatório por chamada separa tokens do Hub/evaluator, modelo, reasoning, duração, schemas e estimativas de segmentos do contexto sem persistir os textos.
- Os resultados são evidência preliminar: uma conversa, um replay por combinação, avaliador do mesmo modelo `gpt-6.1-sol` usado em um braço e ferramentas com resultados de amostra. A busca e o draft não usaram dados reais; portanto o ensaio mede interpretação/continuidade/seleção e custo, não qualidade real das marcas ou bios. Não substituir o runtime de produção com base apenas neste ensaio.
- A chamada `createResponsesHubTurn` aceita overrides de modelo/raciocínio só para este harness; sem overrides continua usando o catálogo central. A busca semântica de marca agora registra motivo estável de indisponibilidade/fallback na etapa do workflow, sem alterar seu fallback lexical.
- A fase dois acrescenta um adapter experimental de capability direta (`createLlmFirstResponsesHubTools`): os nomes e argumentos partem do Registry e das rotas existentes; o modelo não recebe campos obrigatórios de intenção/domínio e a fronteira injeta esses metadados antes do callback de rota. Escopo, feature gates e vínculo de interação pendente são preservados. O adapter não está conectado ao runtime padrão.
- O conjunto sintético ampliado cobre 18 conversas/31 turnos e separa pontuação da primeira resposta de qualquer revisão (o scorer não gera revisões). O avaliador é `gpt-6.2-sol`/medium, independente das seis combinações de geração. Uma execução piloto LLM-first Luna/low marcou 18/31; uso total incluindo avaliador: 54.782 tokens de entrada, 6.216 de saída, 46 chamadas e 14 chamadas de ferramenta, US$ 0,006214 e 101.716 ms somados. É apenas um piloto de uma combinação, não resultado comparativo nem aprovação.
- A matriz de 18 rodadas (seis combinações × três repetições) foi iniciada, mas o provedor retornou `credit_balance_exhausted`; as seis combinações ficaram sem relatório concluído. Nenhum custo foi estimado a partir desses trabalhos incompletos. A fase dois permanece pendente de chamadas adicionais na conta.
- O adapter direto foi testado com callback sandbox: schema sem classificação do modelo, gates de capabilities e associação de confirmação à tarefa/ação pendente. Não executou handlers reais. Os testes de integração existentes cobrem o adapter de rota real → handlers/persistência simulada, mas modelo ao vivo → capability direta → handlers reais ainda não foi validado; operações externas continuam bloqueadas nesta etapa.
- O store experimental agora separa repository e store e testa reidratação entre instâncias com isolamento por usuário/conversa; a implementação disponível é apenas memória compartilhada no processo. Ainda falta um adapter persistente ligado ao checkpoint/resultados do controller, então persistência entre reinícios do serviço não foi demonstrada.

## Runtime LLM-first funcional (checkpoint 2026-12-28)

- `createResponsesManagerRoute` usa `createLlmFirstResponsesHubTools` no caminho normal de conversa. O Hub pode responder sem ferramenta ou descobrir capabilities pelo `tool_search`, executar o callback seguro do controller e receber o recibo real antes de escolher o próximo passo.
- O adapter deriva as capabilities do Registry, mantém os gates existentes e cria no servidor os campos operacionais. Continuação usa o workflow ativo; retomada pausada aceita somente IDs existentes na conversa. Argumentos do modelo não definem intenção, identidade, escopo ou atualizações de memória.
- Bio Writer é uma capability opcional ligada a `creator.bio.draft`. O callback reutiliza `executeCreatorManagerRequest`, Workflow Engine, handlers e autorização existentes. Confirmação, idempotência e limites permanecem sob controle desses serviços.
- O contexto separa conversa recente, resumo, memória persistente, conhecimento publicado, estado operacional e referências a resultados. A recuperação lê mensagens persistidas em `AiTeamConversation.messages` da conversa autenticada, sem nova infraestrutura de banco.
- A revisão adicional fica restrita a bios, pitches e templates produzidos. Conversas e resultados de leitura não recebem uma segunda chamada de revisão.
- A suíte usa Responses API simulada, handlers isolados e persistência mockada. Não foi feita validação com provedor vivo ou banco real; a matriz ampla permanece incompleta e não foi repetida nesta etapa.

## Observabilidade e referências a conteúdo (2026-12-28)

- `/health/runtime` expõe commit SHA, ID da instância/runtime e versão LLM-first, sem configuração sensível. Execuções persistem esses identificadores e registram chamadas de modelo, medidas estimadas dos segmentos de contexto, eventos de capability e nomes de recibos reais; prompts e argumentos não são registrados nesses eventos.
- Busca e recomendação aceitam critérios em linguagem natural independentemente das tags canônicas e do perfil salvo. Se não houver critérios nem sinais do perfil, a recomendação pode usar a busca ampla de marcas visíveis e elegíveis, identificando que não foi personalizada pelo perfil. Telemetria registra nomes de ferramentas descobertas e chaves/valores de busca sanitizados, distinguindo argumento ausente de lista vazia ou inválida.
- Respostas anteriores do Hub, inclusive conteúdo conversacional sem metadata de especialista, ficam recuperáveis por referência de mensagem e podem ser reutilizadas como dados de entrada de capabilities. Recuperar conteúdo não aprova operações protegidas; handlers continuam exigindo confirmação vinculada à tarefa e ao conteúdo/ação exatos.
- Resolução de entidades aceita nomes exatos curtos e IDs presentes nos resultados da conversa, sempre revalidando visibilidade no banco. Telemetria de inbox registra termos e filtros sanitizados, mais campos ausentes/inválidos, sem registrar corpo ou endereços.
- Schemas de capabilities adiadas são carregados via tool search; métricas separam o resumo inicial de namespaces dos schemas adiados e não os contabilizam como tokens do contexto inicial. `/health/runtime` aceita `SOURCE_COMMIT` do Coolify e o SHA embutido no build como fallback.
- O override temporário de modelo é server-managed por conta, limitado a Sol/medium e expira em `hubModelOverrideExpiresAt`; Luna/low continua sendo o padrão do catálogo.
- A resposta do chat renderiza o subconjunto Markdown seguro em vez de exibir os delimitadores como texto.
- Execuções somam tokens e estimativas de custo de cada chamada observada uma única vez, incluindo falhas após chamadas, avaliador e pesquisa de marca; Sol usa sua tarifa Standard com cache quando informada. O modelo principal reflete a chamada do Hub, enquanto especialistas permanecem em `modelCalls`/steps.
- Depois que o serviço de outreach devolve um recibo de entrega, falha ao persistir o estado final da ação não transforma o envio em falha conversacional nem libera replay; a falha é registrada sem conteúdo livre. Erros do turno também registram tipo/código sanitizados, sem mensagem, prompt ou destinatários.

## Execution Trace do AI Engine (2026-12-29)

- Cada execução recebe `traceId` e registra eventos compactos no próprio `AiTeamExecution`, correlacionando controller, preflight/provider, Context Engine, Registry, chamadas Responses API, handlers/adapters, Workflow Engine, RAG/embeddings e persistência. O detalhe administrativo fica no endpoint de execução de AI Studio; o endpoint de chat recebe apenas o identificador.
- Eventos guardam estágio/status/duração, modelo e reasoning efetivos, tokens/cache/custo por chamada, estimativas e orçamento de contexto, nomes de tools descobertas, argumentos estruturais sanitizados, evidências de handler, runtime/commit/arquitetura e erro sanitizado (incluindo HTTP/provider request ID, causa e stack quando há exceção). Falhas estruturadas sem throw também viram eventos.
- O registro mantém no máximo 64 eventos de até 8 KiB cada por execução. Logs de aplicação recebem resumo compacto, sem stack; textos diagnósticos removem credenciais, emails, URLs, IDs e caminhos. `requestSummary` não duplica o texto integral da conversa. Não há chamada adicional à LLM para logging nem serviço ou flag de ambiente novo.
- O AI Studio consome o formato no detalhe administrativo de execução. Não foi definido TTL para apagar a execução inteira; os eventos têm limite fixo por documento e permanecem pelo mesmo período que o registro `AiTeamExecution` (atualmente sem índice TTL próprio).

## AI Studio administrativo (2026-12-29)

- A interface mantém `/adm/ai-team` e endpoints existentes, com rótulo visual AI Studio. `requireAuth` e `requireAdm` continuam protegendo catálogo, conhecimento, uso e traces. `/health/runtime` continua sem conteúdo de execução ou segredo.
- Overview, Logs, Detail e Usage & Costs leem execuções persistidas. Totais de chamada/token/custo são agregados no nível de execução; a tabela por modelo usa `modelCalls` e recorre a steps apenas em registros antigos sem esse campo. Por chamada são preservados modelo e reasoning efetivos; cache tem cobertura explícita, não presumida.
- Custos são estimativas das tarifas configuradas. Uso por capability deriva de tool steps e não recebe custo/token rateado, pois o backend não persiste essa atribuição. Uso por conta vem de agregados administrativos por `userId`. Model calls detalhados conservam os últimos 16 por execução; totais acumulados continuam separados.
- A resposta administrativa omite textos livres de resultados e steps, pois registros históricos podem conter copy gerada ou conteúdo de email. Mantém status, identificadores, tokens, evidências de handler, argumentos sanitizados e erro técnico sanitizado; o próprio usuário ainda recebe o conteúdo na conversa autorizada.
- A tela de Automations mostra registros do catálogo, histórico e filas persistidas dos workflows que expõem `AiInboxWorkflowEvent`. O backend não fornece heartbeat/queue counters globais dos workers de indexação nem estado global de Atlas/provider; a UI apresenta isso como indisponível. Estado `Active` do catálogo não significa worker atualmente ativo nem consentimento de toda conta.
- Knowledge & Guides exibe tutoriais/playbooks publicados, que são candidatos à recuperação pelo Context Engine em solicitações de orientação que passam pela política de recuperação. Essa coleção usa busca lexical e cosine local dos vetores persistidos; não usa Atlas Vector Search. Guardrails são dados de referência; autorização é aplicada pelos handlers.
- Trace detalhado permanece limitado a 64 eventos de até 8 KiB cada; chamadas de modelo guardam até 16 eventos por execução. Stack sanitizado só é entregue pelo endpoint de detalhe administrativo. Não há retenção separada: `AiTeamExecution` atualmente não tem TTL; remoção/arquivamento de execuções deve seguir a política operacional do banco, não uma limpeza automática nova.

## Revisão de heurísticas conversacionais (2026-12-28)

- Idioma da resposta, modo de redação do email/template, solicitação de revisão do conteúdo, operação subsequente da inbox e intenção de imagem em template são argumentos estruturados do Hub. Os adapters não os recalculam procurando palavras no prompt. Critérios de categoria sem tag canônica seguem como termos semânticos de busca; tags exatas ainda são usadas quando o usuário fornece uma categoria do catálogo.
- Continuam deliberadamente determinísticos: autorização/escopo/plano, confirmação ligada à ação persistida, exigência de destinatários explícitos, validação de URLs/datas/valores gravados e proteção contra valores de perfil inventados. Endereços informados pelo usuário podem ser extraídos para busca da própria inbox sem expô-los ao modelo.
- A política conversacional ainda impede que rótulos `conversation`/`query` despachem mutações. Isso é um limite de execução; não deve inferir o significado da mensagem a partir de frases.
- Uma confirmação de envio preparado usa a lista elegível e o conteúdo persistidos na mesma ação pendente. Perfil/bio têm capabilities explícitas sobre o handler de conta existente; atualizar valores exatos é reversível e não pede confirmação redundante, enquanto aplicar bio ainda exige aprovação exata vinculada ao draft/task.
- Os contratos classificam leitura como sem confirmação, geração como revisão, escrita reversível como autorização explícita, envios externos como revisão/confirmação, e exclusões como destrutivas com confirmação. O handler e o Registry continuam verificando permissão, alvo, conteúdo e evidência.
- A recuperação lexical de memória/resultados e os limites de histórico continuam sendo mecanismos de relevância/orçamento. Referências estruturadas também podem ser recuperadas pelo tool `hub_retrieve_persisted_result`; não há limite de domínio por tipo de conteúdo nessa ferramenta.
- `tokenize` preserva tokens curtos por padrão; buscas de conteúdo que precisam reduzir ruído passam um mínimo explícito. Marcas curtas (LG, HP, GE, 3M) são cobertas na detecção da entidade, nos termos de busca e na recuperação exata dos IDs de resultados anteriores.
- Atualização de perfil continua exigindo correspondência exata com o valor informado ou selecionado. O valor pode vir de conteúdo anterior do Hub se a operação estruturada selecionar aquele campo; uma confirmação pendente só reutiliza conteúdo vinculado ao taskId de perfil ativo.
- Validação focada: `aiTeamConversationPolicy.test.ts`, `aiTeamManagerConversation.test.ts` e `aiTeamResponsesHubDirectAdapter.test.ts`. Não foram feitas chamadas reais à API ou benchmarks.

## Confirmation at Commit (2026-12-28)

- Permissão da conta, intenção explícita e confirmação final são verificações distintas. O Hub interpreta naturalmente uma resposta à ação pendente e declara `pendingActionDecision`; o backend aplica a decisão somente ao `pendingActionId` ativo.
- Escritas reversíveis de perfil e criação/edição de templates são aplicadas após validação de permissão, quota, argumentos e versão do alvo. Exclusões, mudanças protegidas e envios externos mantêm confirmação final. Aprovar texto não autoriza envio.
- O envio de marca persiste conteúdo e conjunto exato de destinatários. A seleção textual apenas prepara uma nova revisão; a confirmação final reaproveita o estado salvo. A revisão exibe conteúdo e contatos e revalida elegibilidade antes do envio.
- Se o creator pedir revisão, a proposta anterior é cancelada antes de preparar outra; conteúdo ou destinatários alterados recebem nova revisão. Claims atômicos e checks existentes preservam expiração, permissão, isolamento e idempotência.
- Validação: build backend/frontend e 57 testes direcionados de Manager, Hub, estado de workflow, confirmação pendente e adapter. Sem chamadas reais ou operações externas.

## Identidade e Context Engine do Creator Manager (2026-12-28)

- `HUB_SYSTEM_PROMPT` é a instrução central versionada (`HUB_SYSTEM_PROMPT_VERSION`). Reúne identidade/missão, um mapa compacto do produto, compreensão semântica do workspace, descoberta de capabilities e as regras operacionais/segurança já necessárias. A versão entra nas métricas de contexto.
- `buildLlmFirstHubContext` organiza o payload em `creatorContext`, `platformContext`, `conversationContext` e `executionContext`; a identidade é o quinto componente e fica no system prompt. Memória persistente, RAG, conversa/resultados e estado/capabilities continuam separados.
- Perfil detalhado não é copiado automaticamente. O Hub consulta os campos relevantes por capability de conta autorizada; namespaces e nomes disponíveis refletem scope, permissões e plano, enquanto schemas completos permanecem adiados pelo tool search.
- O código não registra uma capability Creator Planner com esse nome. O prompt não inventa seu comportamento; referências a campanhas, oportunidades e experiências de especialistas respeitam as capabilities e guias efetivamente disponíveis.
- Regressão unitária valida identidade/versionamento, contexto agrupado, scope legível, capacidade disponível e ausência de PII de login. Build e 29 testes direcionados passaram; nenhuma API real ou dado de produção foi usado.

## Grounding, recibos e contabilização (2026-12-29)

- Respostas para resultados estruturados de marcas e pitches são montadas a partir das linhas do recibo persistido. Nomes e ordem exibidos são os mesmos usados pelo resolver; uma consulta Mongo `$in` é reordenada pelos IDs selecionados antes de preparar qualquer lote.
- Uma capability já concluída não é chamada novamente quando uma chamada subsequente não traz novos valores nos inputs declarados pelo Registry ou nova referência tipada. O recibo válido volta ao Hub e encerra o ciclo repetido.
- Se uma etapa posterior falhar após uma capability concluída, o estado de execução é parcial, o recibo bem-sucedido permanece e a resposta não o substitui por uma falha genérica. Exceções persistidas/registradas contêm apenas campos sanitizados (`type`, `code`, `param`, `message`).
- Cada chamada de modelo incrementa um contador monotônico. Todos os recibos individuais ficam preservados e totais de tokens/custos continuam acumulando inclusive chamadas falhas e execuções parciais.
- Critérios explícitos de recomendação definem o conjunto candidato antes dos sinais do perfil. O perfil não acrescenta palavras genéricas à busca solicitada. Pesquisa de marca reutiliza briefing dentro do TTL; enriquecimento externo só ocorre quando o contexto armazenado está ausente ou expirado.
- Validação direcionada: build do backend e testes de Hub, referências tipadas e recomendação passaram. Não houve chamada real à API ou alteração de produção.

## Busca vetorial de marcas e inbox (2026-12-29)

- Busca semântica é descoberta pela prontidão real do Atlas; a ausência do índice, incompatibilidade ou erro mantém disponível o fallback textual. O índice de inbox filtra por `userScope`, com validação posterior de owner e consentimento existentes.
- Marcas recebem fingerprint SHA-256 do texto de busca. Criação, edição relevante e sincronização Business atualizam o vetor automaticamente; leases e comparação de `updatedAt` evitam duplicação e gravações baseadas em conteúdo obsoleto.
- Backfill executado em lote não toca embeddings válidos da inbox. O estado operacional e os números desta execução estão em `docs/PROGRESS.md`.

## Worker persistente de embeddings da inbox Max (2026-12-29)

- O agendador existente executa no boot e a cada cinco minutos. A conta é protegida por lease Mongo de dez minutos; cada análise tem lease independente de dois minutos, estado `pending/processing/succeeded/failed`, tentativas, código sanitizado e `nextAttemptAt` com backoff de cinco minutos até seis horas.
- A fila de embeddings consulta diretamente análises do owner e versão atual, faz lookup das mensagens inbound dentro da janela Max e só então aplica o limite do lote. Não depende de uma amostra fixa das primeiras cem mensagens. Falha do Voyage preserva a análise OpenAI e a agenda para retry; não volta a classificar a mesma mensagem.
- O endpoint de settings do Creator Manager expõe contagens por conta de embeddings pendentes, concluídos e falhos, além do estado/horários do agendador. A consulta respeita consentimento, início da elegibilidade Max e isolamento do usuário.
- A análise OpenAI permanece no cursor durável principal. Uma resposta parcial que não persiste todas as análises solicitadas agora falha o lote e mantém o cursor para recuperação.

## Integração de análise, categorização e workflows da inbox (2026-12-29)

- `AiEmailAnalysis` guarda separadamente a versão da análise semântica e um fingerprint da decisão de categoria, calculado com categorias disponíveis e permissão de criação. Mudanças nesse contexto pedem uma decisão de categoria usando os metadados persistidos, sem reanalisar o corpo completo do email.
- Indexador e classificador coordenam cada análise por lease Mongo no registro já existente, identificado por owner, mensagem, hash do conteúdo e versão. Concorrentes aguardam a persistência ou retomam após lease expirar; embeddings não leem placeholders de análise pendentes.
- `Auto Categorize` desativado bloqueia gravação automática mesmo que Inbox Reply, Brand Opportunity ou Outreach Follow-up estejam ativos. Uma categorização explicitamente solicitada no Hub ainda pode gravar quando a permissão de escrita estiver ativa. Atualizações automáticas continuam limitadas a conversas sem categoria ou com categoria AI própria marcada para revisão, preservando etiquetas manuais.

## Escopos diretos de Collabs (2026-12-31)

- A descoberta, schemas e dispatch aplicam escopo no backend. `account_request` usa a projeção allowlisted do perfil e cada chat declara os campos de leitura e escrita permitidos; `inbox_request` limita operações e intenção, e `template_request` limita operação e tipo também na confirmação pendente.
- Draft/Reach/Pippa podem usar templates `initial`; Nudge/Echo usam `followup` e `opened_noreply`; Quill administra templates de email sem assinatura; Signet mantém o domínio `signature`. Nudge e Compose não podem enviar. Echo usa a busca elegível do workflow de follow-up, não pesquisa geral da inbox.
- Link usa o snapshot account-scoped existente em modo de leitura pura, sem criar códigos ausentes nem fazer backfill de comissão. Creator Support exige código presente na mensagem atual e confirmação vinculada à ação; saque e escrita de comissão não são expostos. Scout pode consultar histórico de outreach bem-sucedido da conta sem carregar corpos ou destinatários.
- Maven analisa threads da inbox própria (com consentimento e ownership) ou termos fornecidos pelo creator, marcando a origem. Não existe serviço persistente para salvar uma resposta de inbox vinculada à conversa. O endpoint autenticado de candidatura Radar usa delivery ID estável e marca a notificação concluída, mas não vincula os campos exatos do formulário, mensagem e taxa a uma confirmação pendente do Hub; por isso, o Hub só prepara drafts e não chama o endpoint.
- Validação determinística cobre descoberta de tools, enumerações de escopo, limites de inbox e templates, perfil seletivo e confirmação pendente. Sem chamadas reais, envios, candidaturas ou alterações de dados.
