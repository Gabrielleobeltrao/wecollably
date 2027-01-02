# Progresso e checkpoints

## Creator Planner Home, criação e dados de demonstração (2027-01-02)

- Home agora lê o resumo Planner pelo endpoint existente, exibe quatro indicadores responsivos somente com entitlement `creatorPlanner` e direciona aos filtros correspondentes. O Planner não duplica os indicadores; o novo seletor abre cada formulário e abas de tipo abrem diretamente o formulário específico. Marcas/conversas carregam em segundo plano e campos mantêm dimensões estáveis.
- Seed `seed:planner-demo` tem **14 itens fictícios marcados** exclusivamente para `demo@wecollably.com` em `wecollably_dev`. Exige `NODE_ENV=development`, aceita `--dry-run`, `--apply`, `--remove`, mantém documentos marcados já existentes e remove apenas os próprios registros.
- Validação direcionada: Suíte backend **324/324**, builds backend/frontend e Playwright Planner/Home **16/16** em Chromium/WebKit passaram; E2E cobre desktop/mobile, filtros, seletor e estabilidade de dimensão. Uma reexecução posterior de dry-run não reconectou ao MongoDB Atlas por bloqueio de rede/IP; o banco de desenvolvimento já havia confirmado os 14 registros e a idempotência com zero itens novos. Sem merge ou deploy.

## Creator Planner V1 (2027-01-02)

- Finalizados os pontos da revisão: PATCH usa somente campos editáveis; valores monetários são exibidos em unidades normais e convertidos em centavos no client API; navegação semanal, filtros de calendário e horários locais/UTC foram corrigidos; listagem busca todas as páginas; vínculo abre a conversa correspondente; formulários incluem os campos documentados.
- Validação: suíte backend **324/324**, integração Planner com rotas reais **1/1**, Playwright Planner Chromium/WebKit **8/8**, builds backend/frontend e `git diff --check` passaram. Import dinâmico misto e chunks acima de 500 kB seguem como avisos do build frontend.
- Nesta correção, sem acesso a produção, IA, email, migração, merge ou deploy.

## Abertura global e destinatários preselecionados em drafts (2027-01-02)

- Drafts do Hub salvam apenas endereços que o creator mencionou explicitamente para aquele pitch e que ainda são contatos elegíveis da marca. Nenhum contato é adivinhado; envio ainda exige revisão e confirmação. Drafts recuperados do Inbox/Hub restauram destinatários salvos com comparação sem distinção de maiúsculas.
- O Inbox dispara abertura pelo composer global do Hub. A página atual permanece aberta; a rota `/brands?draftId=...` continua suportada para links antigos.
- Adicionados testes para normalização/isolamento dos emails elegíveis, persistência em Mongo isolado, destinatários preselecionados na interface e abertura de draft do Inbox sem trocar de página. Backend **323/323**, schemas **41/41** e Playwright **16/16** (Chromium/WebKit) passaram; builds backend/frontend e `git diff --check` passaram.
- PR #15 contém a implementação; nenhum email foi enviado ou chamada paga executada.

## Rótulo do botão de envio após alterar destinatários (2027-01-02)

- O print mostrou o texto do botão de envio visualmente sobreposto depois de selecionar e desmarcar endereços. O componente calcula um único rótulo; o texto agora fica isolado em um nó identificado por rótulo, limitado a uma linha, e a transição visual afeta apenas a opacidade.
- Regressão Playwright cobre seleção e remoção de dois destinatários e valida o rótulo em cada estado. Está incluída na suíte de 16 testes que passou em Chromium e WebKit.
- A correção do botão foi publicada em `85a9738`; nenhuma mensagem foi enviada durante a validação.

## Drafts de marcas: resolução em lote e composer (2027-01-01)

- O workflow de pitch resolve nomes, IDs e itens de resultado estruturado contra o diretório visível do creator, deduplica por ID e bloqueia a criação antes da persistência quando qualquer marca solicitada estiver ausente ou ambígua. A resposta relata as pendências sem classificar a seleção parcial como sucesso.
- Normalização HTML compartilhada entre drafts manuais, drafts do Pitch Writer, revisão/evaluation e serialização da API. A resposta de API também converte drafts legados de texto simples em HTML seguro para edição, sem migração destrutiva.
- Adicionados testes backend com MongoDB em memória e regressões Playwright para o cartão de draft do Hub, deep link da página de marcas, edição/salvamento/reabertura e conteúdo legado. Os cenários usam fixtures e interceptam todas as chamadas; não enviam e-mails.
- Reproduzida no Safari a falha ao abrir um segundo draft logo após fechar o primeiro. A exceção era `TypeError: null is not an object (evaluating 's.cached')` no `DOMSerializer.fromSchema` do ProseMirror: `SimpleEmailEditor` entregava configurações de extensão novas em cada render e consultava `getHTML()` se a instância já estivesse destruída.
- `SimpleEmailEditor` agora mantém as extensões configuradas estáveis e ignora operações quando a instância Tiptap está destruída. O harness roda sob `StrictMode`; a sequência dois drafts falha com o componente anterior e passa com a correção em Safari e Playwright WebKit. E2E local: WebKit **6/6** e Chromium **6/6**.
- Gate atualizado em `.github/workflows/pre-merge-ai-validation.yml` para instalar Chromium e WebKit e executar `frontend test:e2e`; traces Playwright são preservados como artefato em falhas. Nenhum pitch foi editado ou enviado durante a reprodução; o draft permaneceu intacto.

## Revisão de drafts existentes pelo Hub (2027-01-01)

- O Hub tem workflow dedicado `update_brand_pitch_draft`, com referências exatas a resultados criados/atualizados na mesma conversa. O Pitch Writer revisa o conteúdo e o backend atualiza no mesmo registro somente assunto e/ou corpo solicitados, mantendo destinatários, anexos e demais campos. Seleção é limitada a cinco; lote usa transação e concorrência otimista. Nenhum envio é executado.
- Regressões permanentes no grupo `pitch-templates`: referências legadas de draft único e coleções novas, roteamento separado de criação, IDs selecionados, isolamento por owner e preservação de campos não pedidos. Grupo direcionado **82/82**, suíte backend **320/320**, builds backend/frontend e `git diff --check` passaram. Nenhuma chamada paga foi executada.
- Rollback criado e enviado antes da publicação: `rollback/pre-hub-draft-revision-2027-01-01` → SHA de produção `61fefd7810fa7e8a01bbfdf9157ac7635cf19291`. O SHA ativo deve ser confirmado em `/health/runtime` após a integração/deploy.

## Auditoria e correções da Demo User (2027-01-01)

- Separação pelo SHA: recibos de templates e placeholder incompatível ocorreram em SHAs históricos; no `b362082`, a falha de budget antes do provider e a reserva Voyage `invalid_ai_credit_reservation` foram atuais. O log do envio posterior não comprova seleção formal do template, embora o Hub tenha informado seu nome.
- O Hub agora faz uma compactação mínima adicional preservando pedido atual, scope e estado operacional quando o contexto normal ainda impede a primeira chamada. O teto de turno não aumentou. Reserva de custo positivo abaixo de US$0,0000005 usa o mínimo de 1 micro-USD e liquida pelo custo medido; a busca expõe o motivo de falha da geração do embedding.
- Recomendações sem critério explícito priorizam o nicho conhecido antes de bio/estilo genéricos. O Hub inclui subject e pitch validados na resposta mesmo quando o avaliador retorna somente uma narração. Envios fixam template por ID e `updatedAt`; alterações posteriores são conflito explícito. Templates rejeitam respostas genéricas conhecidas de falha tanto ao preparar quanto na confirmação. O registry compartilhado de placeholders permanece a validação final.
- Regressões adicionadas aos grupos `pitch-templates` e `brands-batch`; Node 22.17.1. Validação final: backend **318/318**, grupos AI Evaluation diretamente afetados **100/100**, AI Evaluation completa **173/173**, builds backend/frontend e `git diff --check` passaram. Nenhuma chamada paga, alteração de produção, commit, merge ou deploy.

## Avaliação de mensagens e cota de email Admin (2027-01-01)

- O endpoint de avaliação recebia `outcome` vazio porque o frontend enviava JSON sem `Content-Type: application/json`; o parser Express não decodificava o corpo e a rota devolvia 400 (`ai_execution_feedback_invalid`). O helper agora envia o cabeçalho correto.
- O detalhe de uso no Admin separa a cota do plano (limitada ao teto publicado) dos envios excedentes debitados dos add-ons. O total real continua disponível para enforcement.
- Validação: backend **307/307**; AI Evaluation determinística completa e grupo de schemas passaram; builds backend/frontend e `git diff --check` passaram. O ajuste visual e o cabeçalho do feedback estão em `developer`; aguardam merge/publicação e confirmação runtime para aparecerem em produção.

## Responses schemas e AI Evaluation Suite (2027-01-01)

- Corrigido o schema `sourceResultCollection`: não envia string vazia; ausência é representada por `null`, inclusive quando a coleção permitida é limitada por workflow.
- Criada validação central aplicada no limite de rede de todas as quatro famílias de chamadas Responses API: loop do Hub (incluindo namespaces descobertos), avaliação de resposta, resumo e pesquisa de marcas com JSON Schema. Ela verifica funções estritas, propriedades obrigatórias, `additionalProperties`, enum contra tipo/padrão/limites e schemas de saída estruturada; rejeita incompatibilidades antes do fetch. Regressão inclui o payload inválido de produção.
- Adicionada `backend/evals/aiEvaluationSuite.ts`, com nove grupos determinísticos reutilizando testes simulados e relatórios locais `0600`; real mode permite somente o smoke único de schemas, com creator sintético, banco Mongo temporário exclusivo, capability effects desativados, uma chamada e limite configurável até US$ 0,05.
- Node 22.17.1: suíte backend completa **313/313**, grupos da AI Evaluation Suite **165/165**, builds de backend e frontend passaram. Smoke real de schemas: **1** request ao `gpt-6-luna`/low; estimativa reportada US$0,0000171 e teto conservador pré-request US$0,0002222, ambos abaixo de US$0,05; banco temporário removido. Nenhuma coleção de produção, email ou benchmark amplo foi usado. `git diff --check` passou.
- Para repetir: `npm --prefix backend run eval:ai -- --case all`; smoke autorizado individual: `npm --prefix backend run eval:ai -- --mode real --case schemas --budget-usd 0.05`. Detalhes em `backend/evals/README.md` e `docs/TESTING.md`.

## Pitch Writer, Quill e contratos de workflows (2027-01-01)

- `creator.templates` agora reconhece recibos de criação/edição de templates e assinaturas pela operação e tool exatas. Criações repetidas com o mesmo nome/tipo/conteúdo retornam o registro existente sem duplicar; conteúdo diferente com nome existente não sobrescreve e pede edição explícita ou novo nome.
- Hub encaminha geração, tradução, revisão e melhoria profissional de pitches à capability `creator.pitch.compose`. O handler usa o composer real do Draft, que passa pelo `callJsonModel` com a recuperação Learning existente, consentimento e isolamento por creator. A conversa direta do Draft pode usar o piloto individual com a reserva de créditos existente; o Hub geral continua exigindo o entitlement normal.
- Hub, Draft e Quill seguem o registry oficial de variáveis; aliases inequívocos em inglês/português são centralizados. Na conversão para template, placeholder sem correspondência inequívoca aciona Quill para naturalizar/omitir o texto antes da validação final.
- Contrato de referência de resultados é compartilhado entre schema e execução. Valores são validados sem coerções, coleções precisam estar registradas para a ação, e seletores de índice/ID conflitantes são rejeitados.
- Regressões determinísticas adicionadas para recibos exatos, retries, roteamento Draft, autorização do piloto, payload de Learning enviado ao provider simulado, aliases de placeholders e validação de source-result. Suíte completa backend **308/308**, build backend e build frontend passaram; `git diff --check` passou. Node 22.17.1 atende ao requisito do projeto. O build frontend mantém avisos existentes de import dinâmico misto e chunks acima de 500 kB. Nenhuma chamada paga foi feita.
- Publicação confirmada em 2027-01-01: commit de implementação `1a85751` integrado em `main` por `935125b05f444a3a399c5106c21b7c6532ed9794`; Coolify concluiu o webhook com sucesso e `/health/runtime` retornou esse SHA em cinco consultas seguidas. `/health` e frontend responderam HTTP 200. Rollback `rollback/pre-pitch-writer-workflows-2027-01-01` aponta para a versão anterior de produção `2f4e5689fd65afe2491d43eaf5c4eaadb096f38e`. Nenhuma conta real foi alterada e nenhum benchmark pago foi executado.

## Projeções de autorização AI Studio Access (2026-12-31)

- `createCreatorManagerConversation` buscava somente campos de afiliado antes de chamar `scopeAvailableForUser`, que depende também de plano/estado Stripe, validade do plano e `aiStudioAccess`. Uma projeção compartilhada agora é usada nos endpoints da lista de Collabs, lista/criação/abertura/renomeação/exclusão e no status de consentimento Learning; o caminho de execução continua carregando também créditos e timezone.
- O status de consentimento do Draft agora busca os dados necessários ao validador do entitlement, inclusive plano e Stripe. Não há bypass: a autorização customizada continua restringindo Max aos Collabs escolhidos; o piloto Plus/Pro/Free segue exclusivo ao Draft e o ledger mantém seu precheck.
- Regressões: Max defaults/customizado, Plus/Pro/Free + AI Credits, acesso negado a outros Collabs, lista frontend/backend, ciclo de conversas e revogação. Testes direcionados **15/15**, suíte completa **299/299**, builds backend/frontend e `git diff --check` passaram com Node 22.12.0. Continuação autorizada foi testada até a leitura da conversa sem invocar provider; continuação após revogação é bloqueada antes do provider. Nenhuma chamada paga foi feita.

## Learning Engine V1 — validação final de publicação (2026-12-31)

- A validação final em Node 22.12.0 aprovou a suíte backend completa (**292/292**), builds backend/frontend e `git diff --check`. O build frontend ainda informa import dinâmico misto e chunks maiores que 500 kB; a suíte imprime aviso Mongoose preexistente de índice duplicado em `relationshipId`.
- A inicialização agora garante os índices Learning. A migração de memórias é idempotente: preenche `agentId=general-manager` em documentos legados e troca o índice único `{userId,key}` por `{userId,agentId,key}`. Exercitada somente no banco `wecollably_dev`: 17 memórias preservadas, nenhuma chave duplicada e índice legado removido.
- O estado local contém cinco creators fictícios e registros relacionados no banco isolado `wecollably_dev`. A seed exige `NODE_ENV=development` e nome exato do banco; execução anterior confirmou exclusão de AI Credits, Learning Settings, relatórios operacionais e Context Engine para registros marcados.
- Código GitHub: commit `725e82b` em `developer`; merge `562ea6182744706f25d43e321a2e645d5f76db00` em `main`. Rollback remoto `rollback/pre-learning-engine-v1-2026-12-31` aponta para o SHA pré-publicação `31dd818aeb23445ad43bd7b6a0e7f92a28d1b004`. Após o push, `/health/runtime` ainda retorna esse SHA antigo e `/health` está `ok`; o GET do frontend expirou, portanto os assets novos também não estão confirmados. O host de navegador Coolify está indisponível e não há CLI/token Coolify acessível neste ambiente. **Deploy não confirmado**. Próximo passo operacional: implantar `main` pelo Coolify e verificar `/health/runtime`, `/health` e os assets servidos.
- O piloto continua manual: apenas Draft tem Learning ativo por padrão; nenhum creator é incluído automaticamente. Iniciar pelo Admin Users Management (AI Studio Access e concessão individual do Draft/piloto) e concluir o consentimento compartilhado do creator no Draft antes de disponibilizar material para revisão ou exemplos compartilhados.

## Seed visual de Learning Center (2026-12-31)

- Criada `backend/scripts/seedLearningDemo.ts` com modos `--dry-run`, `--apply`, `--verify` e `--remove`, IDs/seed keys determinísticos e exclusão de registros apenas pelo marcador de demo. Exige `NODE_ENV=development` e banco `wecollably_dev`.
- No banco local foram aplicados cinco creators fictícios, 25 gerações em 30 dias, 17 feedbacks, 17 memórias, sete exemplos e dois avaliadores fictícios. Há quatro pitches sem avaliação de conteúdo; 16 memórias aparecem com uso referenciado. Review endpoints confirmaram Draft como único agente ativo e Settings lidos sem alteração.
- O Learning Overview separa totais da workspace do resumo demo (11 positivos, 5 negativos, 9 sem avaliação, 18.466 tokens e custo sintético de US$ 0,005153); dados de demonstração estão identificados. Execuções demo têm tokens/custo/credits zerados e não aparecem em AI Usage/Execution Logs. `AiLearningExample` e usuários demo são excluídos do Context Engine; não houve chamada a LLM, embedding, email ou ledger.
- Validação: endpoints Overview/Agents/Creators/Feedback/Examples + Settings read-only verificados no DB isolado; teste dirigido Learning/acesso/consentimento **22/22**; builds backend/frontend e `git diff --check` passaram. Vite mantém avisos do ambiente Node inferior ao requisito e dos chunks/imports existentes. Seed confirmada idempotente por segunda aplicação.

## Detalhe de preferências Learning por creator (2026-12-31)

- Creators agora separa Profile Context (perfil existente, somente leitura), Core Preferences (catálogo extensível por agente, incluindo defaults existentes e memória individual) e Discovered Preferences (qualquer chave dinâmica presente em `AiCreatorMemory`).
- Busca e filtros cobrem agente, categoria, origem e status. Registros exibem valor, categoria/agente, origem administrativa/explicit/inferred, confiança/evidências, criação/atualização, revisões, uso quando referenciado na telemetria, e ações de corrigir, desativar/restaurar e esquecer.
- Endpoint retorna valores de memória só sob consentimento pessoal vigente e limita creators a contas com papel Creator no piloto. Perfil e defaults vêm dos campos reais existentes; não criam itens de memória. A memória mantém categorias enumeradas e key/value dinâmico.
- Testes direcionados Learning + consentimento + acesso AI Studio **21/21**; builds backend/frontend e `git diff --check` passaram. Vite reporta Node 18.20.5 abaixo do requisito e os avisos existentes de chunks/import misto.

## Learning Center: visão geral entre agentes (2026-12-31)

- Overview agora agrega gerações, avaliações e exemplos do catálogo oficial de agentes e informa quantos agentes têm Learning ativo. O piloto atual continua restrito ao Draft / Pitch Writer; a página de um agente mostra os respectivos feedbacks, exemplos e policy.
- A interface explica que creator piloto é uma conta habilitada pelo admin, separada da autorização individual; feedback é uma avaliação humana de conteúdo, separada de falha técnica; exemplos são pitches profissionais revisados e publicados explicitamente.
- A contagem de autorização compartilhada é mostrada separadamente da habilitação administrativa.
- Learning Agents expande um agente inline com overview por agente (gerações, feedback, exemplos publicados e versão da policy) e mantém link para os detalhes completos. A navegação superior considera `/learning/...` como Learning, sem ativar simultaneamente Agents.
- Validação após o ajuste visual: suíte backend **290/290**, builds backend/frontend e `git diff --check` passaram; Vite mantém aviso de chunks grandes e o aviso de requisito de Node registrado acima.

## Integração do Context Engine do Draft (2026-12-31)

- As gerações unitárias e em lote do Pitch Writer passam pelo composer compartilhado com Learning consultivo; o escopo Draft direto do Hub também recebe contexto. Somente Draft consulta Learning. Preferências vêm da memória persistente do creator/agente; solicitações atuais prevalecem.
- Contexto é limitado pelo policy efetivo a até três exemplos publicados e 600 tokens adicionais. Exemplos sanitizados/relevantes usam embeddings Voyage existentes quando compatíveis e ranking lexical como fallback. Negative examples derivados de feedback exigem mínimo de evidências e avaliadores configurados.
- Acesso Draft, personalização individual e compartilhamento Learning estão separados. O creator autoriza/revoga na conversa Draft; consentimento guarda versão e datas. O feedback compartilhado requer autorização vigente; revogação remove exemplos derivados e desativa os respectivos feedbacks. Detalhes administrativos deixam de retornar conteúdo de pitches após revogação.
- `AiTeamExecution` registra policy, referências, estimativa de tokens, fallback, latência, tokens/cache/custo; chamadas continuam usando reserva/liquidação de AI Credits existente. Não há chamada LLM adicional para persistência de feedback ou preferências.
- Validação concluída: testes direcionados Learning/consentimento/acesso **20/20**, suíte backend **290/290**, build backend e build frontend passaram, `git diff --check` passou. Os testes de integração usam provider simulado e verificam o payload realmente enviado, isolamento entre creators, consentimento revogado e ausência de Learning nos demais agentes.
- Limitação do ambiente de build: o frontend compilou, mas Vite avisou que esta sessão está em Node 18.20.5, abaixo do requisito do projeto (20.19+ ou 22.12+). Também aparecem os avisos preexistentes de import misto e chunks grandes. Nenhum benchmark pago, commit, merge ou deploy foi executado.

## AI Studio Learning Center (2026-12-31)

- Criado o Learning Center administrativo com Overview, catálogo oficial de Agents e páginas individuais, Creators, Feedback, Examples e Settings, conectado aos registros e serviços existentes.
- Overview agrega participação no piloto, gerações Draft, feedback positivo/negativo, avaliações simples/ponderadas e histórico de feedback com tokens/créditos/custos quando disponíveis. Feedback tem filtros por campos persistidos, inspeção da solicitação e mensagem avaliadas, revisão administrativa e encaminhamento manual de exemplos.
- Exemplos manuais ou derivados de avaliações começam como drafts; aprovação explícita precede publicação. Edições versionam o registro, publicação pode ser arquivada/restaurada e falhas técnicas ficam separadas de avaliações de conteúdo. Settings registra snapshots, pesos, thresholds e budgets globais/por agente; somente Draft pode ser habilitado.
- Creators exibe feedback e preferências do piloto; correção, desativação e esquecimento chamam os controles administrativos existentes. Endpoints do Learning Center exigem autenticação e papel admin. A recuperação de contexto foi conectada na etapa seguinte, registrada acima.
- Validação: testes direcionados Learning + acesso AI Studio **11/11** passaram; build backend passou; build frontend passou (Vite mantém os avisos existentes de import dinâmico misto e chunks grandes); `git diff --check` passou. A suíte completa backend **281/281** passou antes dos ajustes finais de documentação/UX; executar a validação consolidada novamente antes do fechamento.

## Preservação de respostas longas e Markdown (2026-12-30)

- Removidos os cortes de 1.200 caracteres no normalizador e 6.000 no controller/schema de mensagens. Campos operacionais, argumentos, contexto e limites de tokens continuam delimitados.
- O Responses Hub agora registra `status` e motivo seguro de incompletude; uma resposta `incomplete` não é concluída como sucesso. `max_output_tokens` segue a recuperação compacta existente ou é apresentada como saída incompleta, sem afirmar que ações anteriores não ocorreram. Especialistas que usam Chat Completions também tratam `finish_reason=length` como falha.
- O renderer do chat suporta títulos, parágrafos, ênfase, listas e tabelas GFM responsivas por elementos React, sem interpretar HTML arbitrário. O mesmo renderer serve respostas do Hub e chats escopados.
- A leitura somente de metadados em produção encontrou a mensagem de 21:51:53 EST com exatamente 1.200 caracteres e final “Para facilitar a produção: escol”. O execution foi marcado `succeeded`, com Sol Medium e 434 tokens de saída. O código cortava a resposta em 1.200; a telemetria antiga não guardava o status do objeto Responses, portanto não é possível excluir truncamento adicional no provider.
- Regressões: preservação >6.000 caracteres através de normalização, controller e persistência; estado incompleto; parser seguro/estruturado. Suíte backend 263/263 passou. Builds backend e frontend passaram em Node 20.20.2; permanecem avisos existentes do Vite sobre import dinâmico e chunk grande.

## Finalização conversacional após capabilities auxiliares (2026-12-30)

- O budget operacional permanece em 12.000 tokens e é separado do ledger de AI Credits. Estimativas do input usam telemetria anterior `usage.input_tokens` com margem de segurança. A reserva inclui o input compacto de finalização e até 900 tokens de saída.
- Quando a continuação com schemas/ferramentas não cabe, o Hub usa uma chamada sem ferramentas com contexto compacto e recibos reais. Uma posição do limite configurado de chamadas fica para a finalização. Se ainda não couber, o bloqueio preserva a evidência e não repete o handler.
- O Workflow Registry declara efeitos por operação do handler account; recibos de leitura podem fundamentar resposta sem virar uma tarefa operacional. Interações pendentes e recibos de escrita preservam sua disposição, confirmação e reconciliação.
- Regressões direcionadas: cenário aritmético 5.646 consumidos / 6.174 estimados / reserva 900, finalização depois de leitura de perfil, busca de marcas, inbox e referência estruturada, idempotência do handler, confirmação pendente, task lifecycle e grounding.
- Um smoke real isolado com creator e banco temporários produziu um planejamento semanal em duas chamadas `gpt-6-luna`/low: 5.120 input + 358 output (1.927 input em cache), custo tarifário estimado US$ 0,000597, teto US$ 0,10. Nenhum envio externo ou dado real foi usado; o banco temporário foi descartado.
- Build backend, 71 testes direcionados e suíte completa do backend (**257/257**) passaram; `git diff --check` também passou. O build usa o script existente de identidade. Sem merge, deploy, alterações em produção ou mudança de modelo.

## Validação de chats diretos Maven e Radar (2026-12-30)

- Corrigido o scope direto do Maven para expor busca somente de leitura da inbox, com consentimento e janela elegível revalidados; a projeção do usuário agora inclui `role`, necessário para a descoberta segura das tools do Radar.
- Recibos concluídos de capabilities diretas são preservados se uma chamada posterior do Hub falhar. Maven retorna o assunto da conversa junto aos termos sustentados pela proposta; Radar apresenta nome, remuneração e vagas/estado somente dos registros estruturados do handler.
- Smoke isolado em Mongo temporário com Node `v20.20.2`: Maven localizou a proposta, passou o `conversationId` exato à revisão no mesmo turno e concluiu; Radar encontrou a campanha sintética e apresentou `Copper Pine Ceramics`, `USD 425–475`, aberta com 2 vagas restantes. Nenhum email ou candidatura foi enviado.
- Suíte backend **254/254** e build backend passaram. No smoke final foram reconciliadas 7/7 chamadas pagas (Hub e especialistas), 17.946 tokens de entrada (12.737 cache), 1.590 de saída, US$ 0,012889 e 1,2889 créditos; zero reservas pendentes. Estimativa acumulada das tentativas isoladas desta etapa: US$ 0,083889, abaixo do limite de US$ 0,10. Bancos temporários descartados.
- Commit `8be4852` em `developer`, merge enviado a `main` como `d1a96a2`. Rollback preservado no tag `rollback-prod-3c9d056-2026-12-30` (`3c9d0569cd8ddc9e881db58025086c55fbc79a16`).
- **Deploy pendente:** após o push, `/health/runtime` ainda retorna `3c9d0569cd8ddc9e881db58025086c55fbc79a16`, não `d1a96a2`. O host de navegação Coolify não está disponível e não há CLI/token de deploy neste ambiente. Não declarar as alterações ativas em produção; próximo passo é implantar pelo Coolify e confirmar `/health/runtime` em `d1a96a2`.

## Exibição de Pulse, Maven e Radar em Collabs (2026-12-30)

- Corrigida a lacuna entre `AI_TEAM_CATALOG` e `AI_TEAM_CHAT_SCOPES`: Pulse, Maven e Radar agora possuem scopes próprios visíveis ao creator, usados pelo endpoint do diretório de Collabs.
- Os chats diretos descobrem somente as capabilities de seu especialista. Maven continua condicionado à permissão de leitura da inbox; as operações de Radar permanecem limitadas às campanhas visíveis e drafts não submetidos.
- Regressão cobre presença no diretório e isolamento de tools por scope. Suíte completa backend: **251/251**; build backend e `git diff --check` passaram.

## Publicação AI LLM-first e Credits (2026-12-30)

- Alterações consolidadas em `05b1ed4`, publicadas em `developer` e integradas a `main` em `7489dc3`. Rollback anterior à release preservado no tag `rollback-prod-e1db1aa-2026-12-30` (`e1db1aa2b143123cad6042214a302c5a406d0f71`).
- Backend: suíte completa **250/250** e build passaram com Node `v20.20.2`. Frontend: build passou com Node `v20.20.2`; avisos existentes de importação dinâmica/estática e chunks grandes permanecem.
- A leitura do inventário de produção não encontrou assinantes Stripe ativos Plus/Max; há uma assinatura Pro (franquia IA zero). O impacto remanescente é em grants/testes Max (cinco contas ultrapassaram 900 unidades legadas no ciclo atual), sem conversão nem cobrança retroativa.
- O push de `main` não atualizou `/health/runtime`: a última resposta válida ainda reportou `e1db1aa2b143123cad6042214a302c5a406d0f71`; posteriormente `/health/runtime` e `/health` expiraram. O painel Coolify não está acessível nesta sessão e não há CLI/token de deploy disponível. **Deploy pendente**: recuperar acesso ao Coolify, implantar `main` e confirmar `7489dc3` e saúde dos endpoints antes de declarar a release ativa.
- Antes da indisponibilidade, consulta somente de leitura confirmou índices Atlas vetoriais `READY` (1024/cosine), cobertura de 619/619 marcas e 502/502 análises de inbox, worker sem pendências/leasing/falhas naquele instante e ausência esperada do ledger v2 no runtime antigo. Não houve reprocessamento, geração de embeddings, envio ou alteração em contas/Stripe.

## Complemento de cobertura e apresentação de AI Credits (2026-12-29)

- Auditoria dos providers: geração direta de pitch, follow-up, opened-no-reply e assinatura chama o especialista do catálogo e reserva/liquida uma vez; Hub, especialistas, análises da inbox, embeddings atribuíveis e transcrição usam o ledger. Embeddings/manutenção compartilhada do diretório e geração administrativa permanecem custo da plataforma.
- A UI do creator arredonda apenas a apresentação e sinaliza saldo positivo inferior a 1 crédito. Saldo persistido, autorização e barra usam valores fracionários reais, incluindo reservas em andamento.
- Regressões: fluxo direto Plus/Max com provider simulado para os quatro tipos de escrita, acumulação de frações, saldo abaixo de 1, bloqueio por reserva insuficiente, concorrência, idempotência, arredondamento, ausência de dupla liquidação e comprimento do pitch em lote. Suíte completa: **249/249**.
- Build backend e frontend concluídos. O frontend executou sob Node 18.20.5 e Vite avisou que requer Node 20.19+ ou 22.12+; também manteve avisos de import dinâmico/estático e chunks grandes. ESLint global reporta 586 problemas em várias áreas (544 erros, 42 warnings); o build TypeScript/Vite passou.
- Smoke real com `gpt-6-luna` / low, DB isolado, dados sintéticos e sem envio: conversa natural, mudança de assunto e retomada passaram na segunda execução; a recuperação de resultado estruturado persistido chamou o resolver, mas o turno de resposta falhou antes da chamada final à LLM por `ai_turn_token_budget_exceeded` (limite interno 12k). O teste integrado não chegou às etapas de pitch, Pulse, Maven, Radar, inbox, chamadas Sol, crédito insuficiente ou ajuste admin. Custo estimado conjunto das duas tentativas: aproximadamente **US$ 0,0033–0,0038** (cerca de **0,33–0,38 créditos** de custo); wrapper não capturou cache-write na primeira tentativa, por isso o intervalo é estimado.
- O catálogo tinha duas descrições operacionais obsoletas: indexação de inbox dizia que Max não debitava créditos, e busca semântica referia a uma flag de ativação removida. Ambas foram alinhadas ao runtime e ganharam regressão. A instrução de pitches em lote também foi alinhada ao prompt compartilhado: respeita comprimento pedido e não impõe mais um teto de 55 palavras/1.600 caracteres.
- Verificação somente de leitura em `wecollably_prod` (2026-12-30), correlacionada com `/health/runtime` em `e1db1aa2b143123cad6042214a302c5a406d0f71`: 23 registros Plus/Max (18 Plus e 3 Max com grant administrativo; 2 Max de teste/admin). Não há assinaturas Stripe ativas em Plus/Max; há uma assinatura Pro ativa, cujo limite de IA é zero. Não existem contas pagantes Plus/Max com saldo legado. Entre os grants, 5 contas Max excederam 900 unidades de uso legado no ciclo atual (maior valor 11.171); 10 contas Plus têm 953 unidades legadas restantes agregadas. Esses contadores token-era não são convertidos nem cobrados retroativamente. A migração v2 começa com a franquia do plano e uso v2, com ledger separado.
- O catálogo de produção ainda anunciava Max ilimitado antes desta publicação. Como não há assinantes pagantes Plus/Max ativos no inventário, a mudança para Plus 450/Max 900 não reduz franquia de assinante pagante ativo; altera a capacidade futura dos grants/testes Max descritos acima. Nenhuma assinatura, conta, crédito ou configuração foi alterada no banco; não houve comunicação nem alteração no Stripe.

## AI Credits baseadas em custo (2026-12-29)

- Em `developer`, foi introduzido esquema v2: Free/Pro 0, Plus 450, Max 900; crédito = US$0,01, custo fracionário em micro-USD. Catálogo de tarifa versionado por provider/modelo, cache e operações metered. Reasoning não é cobrado duas vezes.
- Hub e chamadas de modelo/geração diretas usam reservas e reconciliação idempotentes; embeddings de inbox e classificação automática atribuíveis à conta passam pelo saldo. Custos globais de marca e chamadas de marketing de plataforma ficam fora do saldo de creators. Nenhum caminho rebaixa silenciosamente o modelo; tarifa ausente bloqueia a chamada.
- Criado ledger `AiCreditEvent`, saldo privado na conta, ajustes admin auditados, status de saldo no creator dashboard e painel por categoria/provider/modelo em AdmUsers/AI Studio. Mudanças não alteram permissões de plano. Contadores token-era permanecem históricos, sem conversão/cobrança retroativa.
- Revisão encontrou e removeu bypass de crédito no worker Max Inbox; corrigidos carryover de reservas em mudança de entitlement, `charged` compatível, e grant admin que poderia migrar contagem legada para saldo v2. Testes específicos cobrem tarifas, cache, saldo, concorrência, reconciliação, permissões, suspensão e ausência de migração retroativa.
- Franquias e cópias de produto foram atualizadas, inclusive remoção de Unlimited AI. Como Max já era anunciado ilimitado, produto precisa comunicar a franquia aos assinantes existentes e revisar termos/avisos antes de produção. Não foi enviada comunicação e não houve alteração de billing/contas de produção.
- Regressões direcionadas de créditos/carryover: 8/8 passaram. Suíte completa do backend: 245/245 passaram. Builds backend e frontend passaram; Vite mantém avisos existentes de import misto e chunks grandes, e a suíte mostra aviso Mongoose preexistente de índice duplicado em `relationshipId`. `git diff --check` passou.
- Não houve API paga, operação de billing, mutação de conta em produção, commit, merge ou deploy. Próximo passo: revisão de produto/comunicação aos assinantes Max antes de publicar a nova franquia.

## Falhas de capability, etapas do Hub e orçamento de contexto (2026-12-29)

- Na branch `developer`, falhas de handlers passam ao recibo do Hub com causa sanitizada, estágio, código, correlação por `callId`/índice e resumo seguro de argumentos; campos ausentes e inválidos ficam distinguíveis. Recibos concluídos são preservados diante de falha posterior e a execução fica parcial; falha obrigatória sem evidência fica `failed` ou `blocked`. Estados `awaiting_confirmation` e `awaiting_input` permanecem explícitos em `workflowStatus` sem confirmar ou executar automaticamente a ação.
- Cada chamada real do Responses Hub e cada capability/handler com evidência aparece nas etapas persistidas. O frontend apresenta falha/parcial mesmo sem etapas e lista ferramentas observadas; os recibos de fallback ficam atribuídos ao Hub, sem agentes sintéticos.
- O orçamento interno continua em 12.000 tokens. O loop reserva até 900 tokens para finalizar após ferramentas, estima schemas deferred pelo diretório de descoberta em vez de contar schemas que não foram enviados, e compacta contexto/repetições entre chamadas preservando tarefa e resultados estruturados ordenados. Uma falha de orçamento após escrita conserva o recibo e contabilização observada e não repete a operação.
- Regressões simuladas: erro de capability após chamada à API, falha do provider com etapa persistida, orçamento excedido após handler bem-sucedido, retomada/mudança de assunto com envio pendente, recibos de marca, conteúdo estruturado mantido após compactação com endereço redigido e ausência de sucesso sem evidência. Suíte completa backend: **216/216**; builds backend e frontend passaram; `git diff --check` passou. O frontend ainda mostra avisos existentes de import dinâmico/chunk grande e a suíte mostra aviso Mongoose preexistente de índice duplicado. Nenhuma chamada real, envio, merge ou deploy foi realizado.

## Busca semântica e configuração de runtime — 2026-12-29

- `/health/runtime` confirmou em produção o merge `9ddb60274d139638bcb6ecc72817116b6d8377d1`, `status=ok`, arquitetura `llm-first-v1`.
- Na branch `developer`, removidos os gates de ambiente para busca vetorial de marcas/inbox e o fallback de modelo por variável de ambiente. O Hub mantém catálogo central e overrides temporários de conta; indexação de inbox continua condicionada à permissão, plano e consentimento já existentes.
- Busca semântica agora inspeciona o índice Atlas e valida readiness, path, dimensões do índice, dimensão/modelo da query e cobertura compatível. Se faltar infraestrutura, usa busca textual e expõe o motivo sanitizado.
- Verificação read-only do Atlas de produção em `brands` e `aiemailanalyses`: `listSearchIndexes` retornou zero índices; há 13 embeddings de marca e 500 de inbox, todos registrados como Voyage `voyage-4-lite`/1024 dimensões. Sem índice, a busca semântica permanece indisponível até a infraestrutura ser provisionada; nenhum índice foi criado e nenhum embedding foi regenerado.
- Regressões direcionadas: 23/23; suíte completa backend: 189/189; builds backend e frontend passaram. O build frontend reporta avisos existentes de divisão de chunks/import dinâmico.
- Alterações apresentadas na `developer`; sem commit, merge, push ou novo deploy nesta etapa.

## Correções direcionadas Demo User — 2026-12-29

- O caminho de contato preparado agora preserva o recibo de envio mesmo se a persistência do status final da ação falhar; a ação já reivindicada continua bloqueando replay e a falha de persistência gera evento sanitizado.
- Erros inesperados do turno registram stage, tipo/código e identidade do runtime sem mensagem livre, prompt ou endereços. Isso permite diagnosticar falhas sem expor contexto sensível.
- Tokens, custo e modelo são contabilizados por chamada do Hub e do evaluator sem somar novamente os totais agregados; especialistas de pesquisa de marcas também entram em `modelCalls`. O custo Sol inclui taxas Standard e tokens de cache reportados pelo provider.
- A policy atual já preserva tarefas ativas em turnos `conversation`/`query`; regressão cobre revisão de conteúdo/idioma preservando objetivo, tarefa e `requestedContentLanguage`. O Context Engine não foi alterado.
- Validação focada: `aiTeamResponsesHubController.test.ts`, `aiTeamConversationPolicy.test.ts`, `aiTeamModelConfig.test.ts`, `aiTeamResponsesHubDirectAdapter.test.ts` e `aiTeamManagerConversation.test.ts`. Não houve chamadas reais, envio de email ou uso de dados da Jessica.
- Build backend e suíte completa ainda serão executados antes do commit/push. Nenhum merge ou deploy está autorizado nesta etapa.

## Falhas de bio na conta demo (2026-12-29)

- As duas mensagens de 06:52 EST foram persistidas na conversa `6b339efb3936da8996485c95`; runtime registrado `86d05940-6bae-480e-8d2e-c5f229b62b38`, SHA `748b27daa7b6bd52e2ba883935b6166ab453bffa`, arquitetura `llm-first-v1`.
- Ambas falharam na primeira chamada Responses (`gpt-6.1-sol` / `medium`, `http_400`, zero tokens). Nenhuma ferramenta foi descoberta/chamada; Bio Writer, handler e Workflow Engine não executaram. Os traces não guardam o corpo 400 do provider, então o parâmetro rejeitado não foi comprovado.
- Corrigido o erro comprovado no fallback: a falha do provider agora propaga `ai_provider_error` ao execution record e a resposta genérica usa o idioma da mensagem, sem texto de email. Não alterado o payload do provider nem a configuração de modelo.
- Testes focados de Responses Hub/controller passaram (12/12); build backend passou. Sem chamadas de API, benchmarks, merge ou deploy.

## Consolidação Hub — deploy pendente (2026-12-29)

- Commit consolidado `50994fc` e correção da identificação Coolify `12a7443` foram enviados para `development` e `main`; rollback preservado em `rollback-before-session-consolidation-2026-12-28` (`a39c0be`).
- Testes backend 163/163 e builds backend/frontend passaram. Lint global do frontend reporta 532 erros distribuídos pelo repositório; nos trechos de interface alterados, os erros reportados estão fora das linhas novas.
- O push não atualizou `/health/runtime`: continua `status=ok`, `runtimeId=44f655ab-e1cb-49db-812c-ffc856af3804`, `commitSha=unknown`, `architectureVersion=llm-first-v1`. Não declarar deploy concluído.
- Bloqueio: painel/browser Coolify indisponível nesta sessão e não há CLI/token de deploy no ambiente. Próximo passo é implantar `main` em Coolify e confirmar `commitSha=12a7443` no endpoint.

## Nomes curtos e valores de perfil reaproveitados (2026-12-28)

- `tokenize` agora mantém palavras curtas por padrão; chamadas de ranking textual declaram explicitamente o mínimo de 3. A detecção de entidade/send usa tokens completos, e testes cobrem LG, HP, GE e 3M em termos, correspondência exata e IDs anteriores.
- Valores de perfil ainda passam por igualdade exata. Uma capability pode reutilizar um valor presente em mensagem anterior do Hub quando o turno seleciona explicitamente o campo; uma confirmação pendente fica limitada ao draft da tarefa de perfil ativa.
- Build backend passou e 31 testes focados de Manager/Responses Hub passaram. Execução direta via `node --test` não suporta estes testes TypeScript; foram rodados com `tsx`. Nenhuma chamada real à API.
- Identificação de runtime ajustada para consumir `SOURCE_COMMIT`, que o Coolify expõe no container; adicionada regressão para `/health/runtime` não responder `unknown` quando esse SHA está disponível.

## Execução de capabilities (2026-12-28)

- A ação de envio individual persiste a decisão de “todos os contatos”; uma confirmação curta agora reutiliza a lista elegível salva na mesma ação, em vez de procurar uma nova seleção. A revalidação de contatos, permissão e idempotência continua no envio.
- Expostas capabilities diretas de atualizar perfil com valores exatos e aplicar uma bio aprovada, ambas sobre o handler/Registry existentes. A aplicação valida o draft pendente exato; alterações simples continuam sujeitas a autorização e validação server-side.
- Build do backend passou; testes direcionados de Manager, adapter e workflow passaram (35/35). Aviso Mongoose preexistente de índice duplicado `relationshipId`; sem chamadas reais à API.

## Revisão estática de heurísticas conversacionais (2026-12-28)

- Removida a releitura lexical do prompt para idioma, modo de escrita de template, operação seguinte da inbox e intenção de imagem em template; esses dados agora vêm de campos estruturados do Hub. Categorias sem correspondência exata no catálogo permanecem critérios semânticos de busca.
- Mantidas as validações de autorização, escopo, confirmação, destinatários, valores exatos, URLs e datas. A política ainda bloqueia mutações quando o Hub classifica o turno como conversa/consulta; isso continua sendo uma barreira operacional.
- Build do backend passou; testes focados de policy, Manager e adapter: 36/36 passaram. Sem chamadas reais à API ou benchmarks. Commit/deploy não realizados.

## Correções de continuidade/observabilidade do Hub (2026-12-28)

- Corrigida a leitura determinística falsa de identidade de email que interceptava pedidos de conteúdo para uso próprio; perguntas reais sobre identidade continuam na leitura account-scoped.
- O contexto LLM-first agora carrega os campos de conteúdo de resultados estruturados recentes; aplicação de bio só reutiliza o texto exato de um draft persistido com fluxo de confirmação pendente correspondente. A descoberta da capability de templates permanece ligada ao Registry.
- O adapter da capability propaga workflowId e recibos bem-sucedidos efetivamente devolvidos pelo handler; a validação de evidência do Registry permanece ativa.
- Incluídos endpoint `/health/runtime`, metadados de runtime por execução e telemetria de chamadas/capabilities/contexto sem prompts ou argumentos. O chat agora renderiza Markdown seguro.
- Build backend e frontend passaram; testes focados passaram (43/43) e suíte backend passou (144/144). Há aviso Mongoose preexistente de índice duplicado em `relationshipId`.
- Não houve acesso a logs de produção nem chamada real à LLM; o relato da execução Armani não está disponível como trace verificável nesta sessão. Causa da interceptação foi reproduzida pelo código e teste local. Commit, push e deploy ainda pendentes de verificação final.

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
## Experimento LLM-first isolado do Responses Hub (2026-12-28)

- Branch `experiment/llm-first-hub`, baseada em `5ef4561`. O caminho atual do baseline chama `createResponsesHubTurn` com builder de contexto, schemas de ação e política reais; `executeRoute` é sandbox injetado. O caminho LLM-first usa o loop de ferramentas diretamente, contexto segmentado com orçamento e store em memória isolado por conversa/usuário. Nenhum handler real, Mongo, email ou escrita de produção participou.
- Os seis casos (Luna low/medium, Sol medium × arquitetura) foram chamados com os modelos reais. Uma rodada com avaliador fixo `gpt-6.1-sol`/medium marcou pass original 7/21 no baseline e 18/21 no LLM-first; após revisão textual única, 21/21 em ambos. O scorer não consegue chamar ferramentas. Resultado detalhado e limitações em `docs/AI_ARCHITECTURE.md` e procedimento reproduzível em `backend/evals/README.md`.
- Baseline: 234.310 tokens, 51 chamadas API e 27 tool calls; LLM-first: 58.518 tokens, 30 chamadas API e 6 tool calls. Custo aproximado com Standard Short publicado: US$ 0,167691 vs US$ 0,044979. Os resultados usam fixtures de marcas/bio e uma conversa de sete turnos; não demonstram precisão de conteúdo real nem segurança integrada do executor.
- Acrescentado override opcional de modelo/reasoning apenas para avaliações; sem override, a arquitetura atual continua usando o catálogo central. Busca semântica de marca agora persiste um motivo não sensível para indisponibilidade/fallback. Não houve alteração do roteamento default, permissões ou execução real.
- Validação final: build backend passou; suíte completa **130/130 passou**; `git diff --check` passou. Telemetria por chamada foi exercitada num replay adicional de sete turnos. O warning Mongoose de índice duplicado `relationshipId` é preexistente e não falha a suíte. Remover fixture/relatórios privados temporários de `/tmp` antes de encerrar. Recomendação: ampliar conversas, fazer ao menos três repetições pareadas e validar adapters reais em segurança antes de recomendar migração.

## Fase dois de validação LLM-first (2026-12-28)

- Branch confirmada: `experiment/llm-first-hub`; alterações anteriores preservadas. Criado conjunto sintético sem dados da Jessica: 18 conversas, 31 turnos, cobrindo continuidade, assunto novo/retomado, referências estruturadas, idioma, revisão, marcas, recomendação, Bio Writer, analytics, ferramenta, operação protegida, falha, confirmação/cancelamento, ambiguidade, correção e conversa longa.
- O scorer agora é `gpt-6.2-sol`/medium, separado das seis configurações candidatas. Avalia somente a primeira resposta e recebe recibos de ferramenta; gates determinísticos reprovam rota ausente/indevida, recibo esperado ausente e qualquer efeito externo. Não há revisão textual na pontuação.
- Adicionado `createLlmFirstResponsesHubTools`, adapter experimental para capabilities existentes. A schema não exige `turnIntent`, domínio ou decisão de tarefa do modelo; o adapter filtra pelo Registry/feature gates e injeta o envelope server-side antes do dispatcher atual. Testes validam schema, gates e vínculo de confirmação à tarefa/ação pendente. Não está conectado ao runtime nem invoca handlers reais no replay.
- O result store tem uma fronteira de repository injetável e regressões de reidratação/isolamento, mas o repository implementado é em memória; recuperação entre reinícios e adapter persistente do controller seguem pendentes.
- Um piloto de uma rodada LLM-first Luna/low marcou 18/31; 54.782 tokens de entrada, 6.216 de saída, 46 chamadas API incluindo avaliador e loops, 14 chamadas de ferramentas, custo estimado US$ 0,006214 e 101.716 ms de latência agregada. Serve para depurar o harness, não para comparar configurações nem aprovar migração.
- As seis combinações × três repetições foram iniciadas. As chamadas da API pararam com HTTP 429 `credit_balance_exhausted`; não há relatórios finais para a matriz e não houve uso de handlers/DB de produção. Reexecutar após restabelecer o saldo do provedor.
- Build backend passou; suíte completa passou **133/133**; teste focado do adapter passou **3/3** e `git diff --check` passou. Próximo passo: rerodar as 18 rodadas após restabelecer saldo e validar integração direta com handlers reais usando storage/provider isolados e bloqueio de efeitos irreversíveis.

## Runtime LLM-first funcional (2026-12-28)

- O adapter direto agora é usado por `createResponsesManagerRoute` no runtime do Hub. O callback de capability chama `executeCreatorManagerRequest` e os serviços/handlers existentes; recibos voltam ao loop para interpretação e resposta final. Bio Writer aparece como capability opcional.
- Resultados estruturados são recuperados das mensagens persistidas da mesma conversa autenticada. Não foi introduzido banco nem schema novo. Memória persistente, conversa, conhecimento e estado operacional permanecem categorias separadas no contexto.
- Os controles de workflow, escopo, permissões, confirmação e execução seguem server-side. Campos operacionais enviados pelo modelo são removidos; IDs de workflow pausado são validados contra a conversa.
- Backend build passou. Suíte completa passou **139/139** após alinhar a regressão de segurança aos controles sanitizados pelo servidor.
- Smoke mínimo passou com `gpt-6-luna/low` e um banco temporário derivado do URI local `wecollably_dev`, removido no encerramento. Passaram conversa/mudança/retomada, busca real de marca, recuperação do resultado estruturado após novo load, update de bio em conta sintética, proposta de template e cancelamento. `brandChatSendEnabled=false`; nenhum envio ocorreu.
- Backend build e testes passaram **139/139**; frontend build passou. `frontend lint` permanece com 532 erros `no-explicit-any` e 41 warnings em arquivos não tocados; não bloqueou o build. Nenhum benchmark amplo foi repetido.

## Remoção de interceptações semânticas pré-Hub (2026-12-28)

- Branch de trabalho: `experiment/llm-first-hub`. Mensagens normais passam pelo Hub antes de escolher ferramenta. Removidos atalhos por conteúdo para saudação/data, identidade de email, busca e organização de inbox, follow-up, afiliados e criação de categoria; removida também a inferência no controller que convertia uma frase curta em resposta ao último email aberto.
- Organização e drafts de follow-up foram expostos como operações de `inbox_request` selecionáveis pelo Hub, reutilizando os serviços existentes e suas verificações. Seleção explícita de UI e confirmação/cancelamento vinculados a ações pendentes permanecem server-side.
- Removidas substituições semânticas pós-Hub para edição de template e alguns parâmetros de busca; o modelo mantém a decisão, enquanto escopo, permissão e validações de execução permanecem determinísticos. Dados de login/recuperação não são capability do Hub.
- Adicionada regressão simulada para “cria um template ... com esse email”: confirma que o corpo gerado anteriormente está no contexto, que a capability `creator.templates` é disponibilizada e que os argumentos chegam ao handler.
- Validação: `npm --prefix backend run build` passou; `npm --prefix backend test` passou **145/145**; aviso de índice Mongoose duplicado `relationshipId` continua preexistente. Não houve chamada real à API, acesso/escrita em produção, commit, push ou deploy.
# Checkpoint — Hub demo fixes (2026-12-28)

- Implementação e testes direcionados concluídos no commit `a39c0be69a52799d482445f4dc5a3155d0154d72`; push feito para `developer`, `development` e `main`.
- Rollback preparado em `rollback-before-hub-demo-fixes-2026-12-28` (`cf5a465`).
- Pendência operacional: `https://api.wecollably.com/health/runtime` respondeu `status=ok`, mas `commitSha=unknown`; não foi possível confirmar o deploy do SHA novo. Não declarar as correções ativas até o endpoint retornar `a39c0be69a52799d482445f4dc5a3155d0154d72`.
- A configuração temporária da conta demo está salva como `gpt-6.1-sol` / `medium`, com expiração em 2027-01-05 03:25 UTC. Só terá efeito após o runtime novo estar ativo.
- Próximo passo: executar o deploy pelo painel Render (indisponível nesta sessão) e verificar `/health/runtime`; depois confirmar que uma chamada real da conta demo registra Sol/medium.

## Confirmation at Commit (2026-12-28)

- Hub decisions for confirm/cancel/revise are semantic and only apply to the server-owned pending action ID. Permission remains an independent server check.
- Template create/update and exact profile writes now apply directly after validation because they are reversible; destructive deletion, protected settings, and external email retain a final confirmation.
- Brand email preparation saves the exact message and recipient set. Textual recipient selection returns a review instead of sending; one natural Hub confirmation commits the saved version. The review card displays message content and eligible recipients. Content/recipient changes require a new pending review.
- Validation: backend build passed; focused tests passed **57/57**; frontend build passed. No live API calls, external sends, production changes, commit, push, or deploy.

## Creator Manager popup feedback (2026-12-28)

- Kept the three-dot typing animation and added a short status caption plus elapsed seconds; copy stays generic because the current message API does not stream backend tool progress.
- Removed the long feedback question from the message footer. Compact thumbs buttons remain, and feedback save now displays success or retryable failure. The authenticated feedback endpoint persists the selected outcome by execution ID.
- Frontend build passed; existing Vite chunk/import warnings remain. No commit or deploy.

## Hub identity and context (2026-12-28)

- Added a single versioned `HUB_SYSTEM_PROMPT` for Creator Manager identity, compact WeCollably product grounding, semantic platform references, proactive tool use, continuity, and existing Confirmation at Commit/security rules.
- Context is grouped into creator, platform, conversation, and execution payloads; identity is the fifth component in the system prompt. Dynamic creator memory, retrieved knowledge, task/results/scope, and available capability names remain separated; full deferred schemas stay on native tool search.
- Account profile details are not copied by default; an authorized account capability is the source when relevant. Registry inspection found no Hub capability named Creator Planner, so the prompt records that limit instead of inventing a feature.
- Backend build passed and the focused context/Manager tests passed **29/29**. No live API calls, production data, commit, push, or deploy.

## Typed conversation result references (2026-12-29)

- Working branch: `developer`, based on `985a29d`. Capabilities now accept exact persisted-result references with explicit whole-result, all-items, index, or ID selection. Registry contracts declare compatible result kinds and collection fields; the resolver rejects cross-owner, missing, mismatched-type, and fabricated selections.
- Context includes compact collection counts/indexes/IDs; detailed rows and generated content are retrieved only when needed through the scoped result tool. Selected brand search/recommendation results bind to existing draft/outreach paths; an explicit batch saves unsent pitch drafts. Inbox results can return to Hub analysis, and template/pitch content references populate existing handlers.
- Email body format: a shared formatter distinguishes plain Pitch Writer copy from sanitized HTML templates when moving content into drafts, template saves, and individual/batch outreach. This prevents HTML tags from being displayed as literal text and preserves safe markup across the existing flow.
- Validation: backend build passed; focused resolver/Hub/Registry/workflow and pending-outreach regression tests passed **67/67**; frontend build passed under Node 20.20.2. Existing Vite chunk/import warnings remain. No live provider call, production data access, commit, push, merge, or deploy.

## Demo result grounding and execution reconciliation (2026-12-29)

- Working branch: `developer`, starting at `f262b9d`; working tree contains uncommitted targeted changes. Production read-only traces on SHA `453f5c0` showed a recommendation answer naming four brands absent from the five structured rows; the third request resolved the first three row IDs, while the database lookup returned those brands in a different order.
- Responses for brand search/recommendation and pitch-draft receipts now use the exact structured row list and order. Selected brand IDs are restored to resolver order after the database query. A repeated capability call without new Registry inputs reuses the completed receipt instead of dispatching again.
- Recommendation candidates now use explicit conversation criteria without mixing in generic profile bio/style terms. Semantic brand retrieval was disabled in the trace, so this static fix removes the unrelated-profile candidates but cannot translate criteria across languages; that remains dependent on the existing semantic search service being available.
- Failed executions now retain sanitized exception fields. Model-call count is monotonic, up to 64 per-call receipts are retained, and earlier successful receipts survive later failures as partial execution evidence. Production did not persist the original exception details for the 15:25 `ai_execution_failed`, so its precise exception cannot be recovered retroactively.
- Current traces reconcile: 15:24 = 9,755 input / 403 output tokens and $0.0172052; 15:25 = 17,761 / 334 and $0.0208412; 15:26 = 41,288 / 1,764 and $0.0441425. The two Terra enrichment calls were for distinct brands without reusable current cache; the third selected brand reused stored context. No separate unnecessary enrichment duplicate was found.
- Validation: full backend suite **186/186**, backend build and `git diff --check` passed. Tests used mocks/fixtures; the production configuration investigation was read-only.
# Atlas Vector Search — índices e embeddings (2026-12-29)

- Em `developer`, implementados leases e fingerprint de fonte para manutenção automática dos vetores de marcas em criação, edição relevante e sincronização de Business. Adicionados os comandos `backfill:brand-vectors` e `verify:atlas-vectors`.
- Produção: índices `brand_ai_context_vector` (brands) e `ai_email_analysis_vector` (aiemailanalyses) ficaram `READY`, ambos com 1024 dimensões/cosine; o segundo inclui filtro `userScope`. Nenhum Search Node ou plano foi alterado.
- Backfill incremental: 606 faltantes iniciais; 605 gravados no primeiro passe e 1 descartado porque o documento mudou durante a geração; o passe seguinte gravou esse único faltante. Resultado final: 619/619 marcas visíveis com vetor válido. Os 13 vetores existentes e 500 embeddings válidos da inbox não foram regenerados.
- Uso medido no backfill: 57.157 tokens Voyage e custo estimado de US$ 0,00114314 no preço configurado de US$ 0,02/M tokens. Verificação de busca/isolation: 31 tokens, US$ 0,00000062; duas consultas semânticas de marca levaram 954 ms (pt) e 557 ms (en). Uma consulta de inbox consentida retornou 20/20 resultados dentro do mesmo owner. Custo combinado registrado: US$ 0,00114376.
- Testes direcionados de fingerprint, indisponibilidade do índice/fallback e readiness: 6/6 passaram; suíte completa do backend depois das regressões: 191/191 passou. Build do backend passou.
- Código integrado: commit `653dbe0` em `developer`, merge `4568249` em `main`; rollback `rollback-before-brand-embedding-maintenance-2026-12-29` aponta para `7eba519`. Os índices e vetores já estão em produção.
- Deploy pendente: `/health/runtime` permaneceu em `7eba519` após o push. Não há Render CLI, credencial, hook ou painel acessível nesta sessão para iniciar/verificar o deploy. Próximo passo: acionar o deploy de `main` no Render e confirmar `commitSha=4568249` em `/health/runtime`; então a manutenção automática estará ativa. O fallback textual segue disponível até lá.

## Auditoria do worker de embeddings da inbox Max (2026-12-29)

- Causa comprovada: a rotina de embeddings limitava primeiro as mensagens elegíveis às 100 mais antigas. Após percorrer esse prefixo, análises pendentes mais recentes podiam nunca ser vistas. Falhas Voyage não tinham estado persistido e repetiam o mesmo prefixo. O cursor principal de análises era persistido no Mongo e mantinha a posição após falhas OpenAI; leases de conta de 10 minutos e o cron de cinco minutos retomavam o trabalho no boot/reinício.
- Correção em `developer`: fila de embeddings consulta documentos de análise pendentes diretamente; o `$lookup` verifica owner, inbound e data de elegibilidade antes do limite. Acrescentados lease por análise, estados e tentativas persistentes, retry exponencial (5 min até 6 h), códigos de erro sanitizados e contagens por conta no endpoint de settings.
- Falha Voyage não volta a disparar OpenAI: a análise já salva continua completa para a classificação e somente o embedding é retentado. A gravação é idempotente por owner, contentHash e lease. Análises OpenAI incompletas agora fazem o lote falhar sem avançar o cursor.
- Regressões simuladas: lote com histórico de 2.500 mensagens, filtro de owner/janela, falha HTTP 429, retry/backoff, lease expirado após reinício, não reclassificação após falha Voyage e métricas isoladas — 6/6 passaram. Build backend passou e suíte completa passou 197/197.
- Nenhuma inbox foi reprocessada e nenhuma alteração foi implantada. O trabalho permanece não commitado em `developer`; próximo passo, após revisão, é publicar e acompanhar métricas. Uma falha de processo após a API responder mas antes da gravação pode repetir a chamada Voyage após expirar o lease (entrega externa at-least-once); a persistência Mongo permanece idempotente.

## Integração do indexador, categorização e workflows da inbox (2026-12-29)

- Em `developer`, validade semântica e validade da decisão de categoria estão separadas. A decisão é vinculada às categorias atuais e à permissão de criação; quando muda, o classificador usa o resumo, intenção, ação e entidades já persistidos, sem repetir a análise integral do email.
- Leases Mongo por registro impedem indexador e classificador de chamar OpenAI simultaneamente para a mesma mensagem/hash/versão. Registros placeholders não entram na fila nem nas métricas de embeddings. Erros liberam o lease; falha do processo permite retomada após expiração.
- Auto Categorize desligado impede criação e atribuição por automação, sem afetar workflows habilitados. A categorização explícita pelo Hub continua autorizada quando a permissão de escrita permite. A proteção existente de categorias manuais foi mantida; Inbox Reply, Brand Opportunity e Outreach Follow-up continuam roteados por suas próprias configurações.
- Regressões direcionadas cobrem mudança de categorias/permissão, concorrência simulada, escrita automática versus explícita, rótulos manuais, roteamento dos três workflows e reutilização de análises/embeddings válidos. `npm --prefix backend run build` passou; suíte completa `npm --prefix backend test`: **203/203 passou**. Permanecem avisos Mongoose preexistentes sobre índice duplicado de `relationshipId`.
- Nenhuma inbox foi reprocessada, nenhum email foi enviado e nenhum deploy/merge foi feito. As alterações Talent preexistentes em `frontend/src/components/talent/TalentWorkspaceLayout.tsx` e `frontend/src/pages/TalentManagerWorkspace.tsx` foram preservadas sem edição adicional.

## Falhas do Hub e Execution Trace (2026-12-29)

- Em `developer`, a trilha correlacionada usa `traceId` no registro de execução existente e cobre controller/preflight, contexto, Registry, chamadas ao provider, especialistas, handlers/adapters, Workflow Engine, RAG/embeddings e persistência. Eventos têm limite de 64 por execução e 8 KiB por evento; detalhes ficam disponíveis apenas na resposta administrativa de detalhe do AI Studio. Nenhuma tela foi adicionada.
- Erros incluem estágio/componente, categoria/código sanitizados, causa, HTTP/provider request ID, recuperabilidade/retry e stack limitado para diagnóstico administrativo. Logs de aplicação omitem stack e resumos estruturados removem texto de prompt/conteúdo, emails, URLs, credenciais, IDs e caminhos. `requestSummary` passou a ser descritivo, sem copiar a mensagem inteira.
- Chamadas principais, resumo e avaliação registram modelo/reasoning, uso/cache/custo/duração e IDs de requisição quando fornecidos; falhas de preflight também persistem evidência mesmo sem chamada à LLM.
- Validação direcionada: 69/69 testes focados passaram. Suíte backend completa: **218/218**; build backend e build frontend passaram; `git diff --check` passou. O frontend mantém avisos de import dinâmico/chunk grande e os testes avisam sobre índice Mongoose duplicado já existente. Sem chamadas reais ao provider, envios, merge ou deploy. Aguardando revisão antes de merge; trabalho permanece em `developer`.

## AI Studio admin and execution visibility (2026-12-29)

- Reused the existing `/adm/ai-team*` pages, admin endpoints, `AiTeamExecution`, and route protections; the UI is labeled AI Studio while existing URLs remain stable. The LLM-first Hub remains the sole conversational runtime; specialists and backend workflows are shown according to their actual roles.
- Overview and execution views now surface runtime identity, status distinctions, model/reasoning per recorded call, input/output/cache tokens, estimated cost, latency, errors, capability evidence, and sanitized step timelines. Historical records without trace/model-call data are marked unavailable. Dynamic prompts and generated/email-derived step content are omitted from admin responses.
- Usage avoids double-counting step and model-call records. Per-model call detail is capped at the 16 most recent calls stored per execution; aggregate call totals are cumulative. Capability-level cost allocation, worker heartbeat/queue state where not persisted, and Atlas/provider live health remain unavailable and are labeled as such. Existing trace retention limits are documented; no new TTL or cleanup behavior was introduced.
- Added focused admin tests for filters, malformed account IDs, route authorization, model/cache aggregation, and sanitized partial/awaiting-confirmation outcomes. Backend suite: **223/223 passed**. Backend and frontend builds passed. `git diff --check` passed. Frontend build reports existing API chunking and large-chunk warnings; repository-wide lint remains known to fail on pre-existing issues and was not treated as a release gate.
- Changes are pending on `developer`; no merge or deploy has been performed in this checkpoint. Next: inspect final diff, commit/push AI Studio separately from Hub trace commit `64c5c73`, then preserve rollback, merge/push `main`, and verify the deployed `/health/runtime` SHA if deployment completes.

## Publicação do AI Studio e bloqueio do deploy (2026-12-29)

- Commit de UI/API/admin `0de63894b3e704c04156076d73a05b43a3afcd40` foi publicado em `developer`, junto do trace Hub `64c5c73`; a sincronização incorporou as alterações Talent que já estavam em `main`. A validação da árvore combinada passou: backend **223/223**, build backend e frontend aprovados.
- Rollback `rollback-ai-studio-pre-main-2026-12-29` aponta para o SHA previamente servido `1c3e1812daee271fec8943175745252c51372cad`.
- O merge foi enviado para `main` como `362dec5d68d60616b3a9e7def64cbb197f4e4d89`. Consultas após o push, separadas por 20 segundos, ainda retornaram `/health/runtime` com o SHA `1c3e1812daee271fec8943175745252c51372cad`; portanto, a nova versão **não está confirmada em produção**.
- Não há CLI/token de deploy no ambiente e o host de navegador está indisponível; não foi possível acessar Coolify para disparar/verificar o deploy. Próximo passo: realizar o deploy do `main` pela sessão administrativa Coolify autorizada e confirmar que `/health/runtime` retorna o SHA publicado. Não anunciar disponibilidade até essa checagem passar.

## Especialistas e contexto compartilhado (2026-12-29)

- Em `developer`, o contexto efetivamente enviado a chamadas model-backed passou a usar `wecollably-agent-context-v1.0.0`: Core, responsabilidade do agente, projeção allowlisted do creator, contexto da tarefa e excertos de conhecimento publicados quando o chamador já os fornece. `callJsonModel` e três caminhos diretos de geração usam o composer. Não foi adicionada consulta RAG por especialista; o Hub mantém a recuperação seletiva atual.
- Catálogo e contratos administrativos foram alinhados ao runtime Hub-first, sem tratar descrições do AI Studio como prompt efetivo. Permanecem IDs históricos do Hub para identidade/telemetria, não como camada de classificação.
- Adicionados Pulse (métricas account-scoped calculadas no backend), Maven (análise fundamentada de proposta e contraproposta não enviada) e Radar (busca paginada de campanhas, detalhe, histórico e draft validado do formulário). Radar não submete aplicação; essa etapa continua na rota autenticada já existente. Nenhuma automação foi ativada.
- Lens ganhou campos comerciais e de prioridade para análises futuras sem alterar a versão de análise nem reprocessar a inbox. Registros antigos podem não conter esses metadados.
- Modelos no catálogo central: Pulse Luna/low, Maven Sol/medium, Radar Luna/low; Lens e overrides existentes preservados.
- Testes focados de contexto/Hub/Registry: 39/39 passaram. Suíte backend completa: **231/231**; builds backend e frontend passaram; `git diff --check` e lint do arquivo frontend alterado passaram. O lint global do frontend permanece reprovado por 540 erros/41 avisos em vários arquivos pré-existentes, não no arquivo alterado. O build frontend avisou que o ambiente local está em Node 18.20.5 apesar de Vite recomendar Node 20.19+ (convenção do repo); terminou com sucesso e emitiu avisos existentes de chunks/imports. Sem chamadas reais, alterações de dados, merge ou deploy.

## Auditoria dos coordinators de Collabs (2026-12-29)

- Hub continua o único manager conversacional model-backed e usa o runtime LLM-first com scope de domínio. Compass, Reach, Scout e Echo preservam IDs, avatares, scopes e conversas.
- Removida a passagem obrigatória do chat Compass pela segunda chamada a Creator Account Manager: uma operação estruturada do Hub segue diretamente ao serviço determinístico account-scoped. A chamada opcional permanece apenas quando a operação não foi resolvida. Scout agora permite `recommend_brands` em seu scope.
- Reach e Echo continuam workflows determinísticos; Pitch Writer/Follow-up Writer são chamados sob demanda para redação. Scout reutiliza busca, recomendação e pesquisa existentes; Beacon (Brand Enrichment Specialist) segue complementar. Sem vínculo artificial a Pulse/Maven/Radar: as capacidades permanecem no Hub global ou no fluxo Brand Opportunity apropriado.
- A composição compartilhada continua aplicada às chamadas model-backed; serviços determinísticos não recebem prompt. Nenhuma identidade ou operação foi removida.
- Validação desta revisão: testes focados Hub/scope/Compass/Registry passaram **41/41**; suíte backend completa **233/233**; build backend passou. Build frontend da etapa anterior passou e o arquivo de apresentação alterado passou no lint isolado. Sem chamadas reais ou operações externas.

### Contexto conversacional por nível (complemento)

- O runtime compartilhado envia ao Hub o diretório compacto (Hub e Collabs visíveis, função/escopo e aviso explícito de que isso não concede permissão). Compass, Reach, Scout e Echo recebem missão e método profissional no scope, com tools filtradas pelo Registry e pelas permissões existentes. Mudança fora do scope é decidida no turno LLM; a fronteira server-side bloqueia dispatch incompatível, sugere Hub/colaborador sem transferência e conserva o checkpoint de tarefa anterior.
- Os contextos dos especialistas foram aprofundados por profissão sem replicar histórico ou prompt integral do Hub. O composer continua sem novas chamadas RAG implícitas; conhecimento só entra quando o chamador fornece excertos publicados. Conteúdo de contexto e tarefas seguem projeções compactas.
- Regressões adicionais cobrem diretório sem autoridade, contexto profissional dos coordenadores/especialistas, Scout recommendation, orientação fora de escopo com tarefa pendente e ausência de interpretação extra de Compass quando o Hub já resolve a operação.
- Validação atualizada: foco **65/65**, suíte backend **236/236**, build backend e `git diff --check` passaram. A suíte mantém o aviso Mongoose existente de índice duplicado de `relationshipId`. Os testes são simulados; não medem qualidade/latência de LLM ao vivo. Nenhum envio, alteração de dados, merge ou deploy foi feito.

### Inputs opcionais dos especialistas (2026-12-29)

- O composer compartilhado agora explicita que tone, length, style, format, emoji, idioma e objetivo editorial extra são preferências opcionais; aplica preferência explícita/salva quando fornecida, usa default profissional flexível quando não, e em revisão altera só os aspectos pedidos. Context version: `wecollably-agent-context-v1.1.0`.
- Os contratos de Bio, Pitch, Follow-up, Template, Signature, Pulse, Maven e Radar distinguem tarefa/contexto indispensável de configuração opcional. O adapter Hub-first deixa preferências e filtros opcionais fora dos `required` semânticos das capabilities; o serializer estrito converte propriedades opcionais em nullable, e `null` é removido antes do dispatch. O idioma de resposta é um controle inferido da conversa, não uma preferência de idioma de conteúdo. Handoff, seleção de campanha e conteúdo aprovado continuam exigindo os dados necessários nas operações em que se aplicam.
- Radar consegue reutilizar fatos allowlisted do creator ao preparar respostas de formulário quando não foram enviados no argumento; mantém vazios e lista campos de formulário realmente indispensáveis que não têm fonte. Maven pode analisar/preparar uma contraproposta não numérica sem inventar taxa nem bloquear para pedir uma preferência opcional.
- Regressões focadas: **69/69**; suíte backend completa: **237/237**; build backend e `git diff --check` passaram. Permanecem avisos Mongoose preexistentes do índice duplicado `relationshipId`. Tudo foi testado com mocks/fixtures; sem chamadas reais ao provider, merge, deploy ou operações externas.

## Finalização após recuperação de resultado estruturado (2026-12-30)

- Causa: a primeira chamada já consumia os tokens efetivos; a próxima repetia contexto do Hub, histórico e recibos estruturados completos. A estimativa baseada no payload acumulado deixava menos de 128 tokens antes da reserva de 900 para resposta final, então o guardrail interno de 12.000 bloqueava a chamada antes do provider (`providerRequestAttempted=false`). Não era saldo mensal de AI Credits. Um selector `result` com campos de coleção irrelevantes também podia provocar uma chamada de ferramenta inválida e retry.
- Correção: orçamento fixo preservado em 12.000, sem aumentar a cota. Histórico anterior agora tem um teto estimado explícito de 2.200 tokens e pode ser resumido por trechos; continuações cortam conhecimento e perfil já enviados, mantêm solicitação, tarefa, referências compactas e só os recibos anteriores resumidos. Conteúdo integral permanece na Conversation Result Store e no recibo interno; preview para o modelo é limitado. Campos de seleção alheios ao modo `result` são ignorados com segurança, sem ampliar a seleção escolhida.
- Regressão direcionada comprova recuperação de 30 resultados, resposta final sob o limite, um dispatch efetivo e recibo completo persistido. Testes focados: **34/34**; suíte backend: **250/250**; builds backend e frontend concluídos. O frontend ainda emite avisos conhecidos de Node 18.20.5 (Vite pede Node 20.19+) e tamanho/imports de chunks; build concluiu.
- Smoke isolado real do caso que falhava passou com Luna Low: 7.119 tokens de entrada e 64 de saída totais, 2 chamadas, 30 itens fonte preservados, sem ação externa; débito sintético de 0,0478 AI Credits e reserva zerada. Smoke restante também passou: Pitch Writer direto (Luna Low), Pulse (Luna Low), Radar (Luna Low), Maven (Sol Medium) e busca de inbox pelo Hub (Luna Low). Resposta do Radar encontrou 1 campanha sintética, Maven citou mensagens de origem, inbox encontrou 1 thread e não houve mensagens outbound; créditos sintéticos totalizaram 1,1511, reservas zeradas.
- O guard de custo de provider registrou aproximadamente **US$ 0,01394** em todas as tentativas ao vivo desta etapa, abaixo do teto de US$ 0,50. O guard agrupou cache-write com input não cacheado; aplicar o pior ajuste de tarifa observado (+25%) mantém a estimativa abaixo de **US$ 0,0175**. Ledgers sintéticos usaram tarifas internas versionadas e reconciliaram as operações concluídas. Todos os bancos temporários foram descartados no `finally`; nenhum dado de conta real foi alterado. Sem merge ou deploy.

## Fechamento conversacional após leitura de perfil (2026-12-30)

- A continuação Sol Medium consultou o perfil sintético via `read_creator_profile` e iniciou/concluiu uma chamada final sem tools. O turno ficou dentro do orçamento operacional de 12 mil tokens. Três requisições Sol Medium foram conciliadas pelo ledger, sem reservas pendentes; custo estimado **US$ 0,035105** (3,5105 AI Credits), abaixo do guard de **US$ 0,10**.
- O resultado de validação foi **inconclusivo**, não uma falha comprovada do runtime: o harness anterior lançou `turn_2_assertion_failed` sem guardar qual condição falhou nem a resposta final. O relatório existente comprova a leitura e a finalização, mas grounding textual e estado operacional final continuam pendentes de validação prática.
- O harness foi corrigido para registrar cada condição, resposta final sanitizada, chamadas, tokens, custos, recibos e reconciliação antes de descartar o banco. Build TypeScript e suíte determinística completa passaram sob Node **20.20.2**; **258/258** testes passaram. Nenhuma nova chamada paga foi executada após aquele smoke. Aguardando testes naturais na plataforma.

## Variáveis de templates e escopo do Draft (2026-12-30)

- Unificado o contrato de placeholders em `emailTemplateVariables.ts`: geração direta, Pitch Writer, Template Writer e revisão do Hub usam chaves canônicas `{{camelCase}}`. O contexto Creator expõe somente valores preenchidos não sensíveis e runtime variables de outreach; o normalizador padrão não canonicaliza chaves exclusivas de Talent. Variáveis Creator oficiais já presentes em conteúdo reutilizado podem ser preservadas ao revisar ou traduzir.
- Assuntos e corpos gerados são validados contra as variáveis suportadas antes da apresentação ou gravação. Sintaxe desconhecida/não canônica falha sem persistir. Draft tem list/read/create/update restritos a templates `initial`, inclusive na resolução de seleção e confirmação; Quill conserva o escopo geral de templates.
- Regressões determinísticas cobrem separação Creator/Talent, perfil incompleto, variáveis reais vs dados privados, tradução com placeholders preservados, sintaxe inventada e pitch anterior → template no chat Draft. Incluídas na suíte final de 270/270; sem chamadas pagas, merge ou deploy.

## Revisão consolidada de escopos Collabs (2026-12-31)

- Escopo no servidor foi aplicado em descoberta, schemas, dispatch e ações pendentes: leitura de perfil por projeção allowlisted, operações de inbox/tipo de template por chat e confirmação vinculada ao tipo exato.
- Reach agora pode usar templates initial; Echo/Nudge têm follow-up elegível e templates de follow-up, com envio bloqueado para Nudge. Compose pode localizar e ler threads, mas não há serviço existente que persista rascunho de resposta associado à conversa.
- Link foi ligado ao snapshot account-scoped existente no runtime LLM-first. A leitura direta não cria códigos ausentes nem executa backfill de comissões; Creator Support exige código exato da mensagem atual e confirmação. Scout pode consultar histórico próprio de outreach sem mensagens nem endereços. Maven aceita termos do chat ou thread com consentimento; não há persistência para um rascunho de reply ligado à conversa. Radar permanece em draft porque o endpoint autenticado não vincula os dados exatos do formulário a uma confirmação pendente do Hub. A rota usa um delivery ID estável e marca a notificação concluída; isso não substitui o ciclo de revisão/commit do Hub.
- A revisão preserva as alterações anteriores de respostas longas/Markdown e placeholders do Draft. Validação final: **33/33** testes focados; suíte backend **270/270**; build backend e build frontend passaram sob Node 20.20.2. O Vite emitiu avisos existentes de importação mista e chunks acima de 500 kB; a suíte mantém o aviso Mongoose existente de índice duplicado `relationshipId`. Sem modelos reais, envios, candidaturas, alterações de dados, commit, merge ou deploy.
