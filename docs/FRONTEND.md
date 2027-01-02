# Frontend

React 19, TypeScript, Vite 7, React Router 7; Tailwind CSS 3, lucide-react, Tiptap e React Joyride. Entrada `src/main.tsx`, rotas/composição `src/App.tsx`; páginas em `src/pages/`, componentes em `src/components/`, estado/utilidades conforme subpastas existentes. A área AI Studio do admin permanece em `src/pages/admin/ai-team` e mantém os caminhos `/adm/ai-team*` por compatibilidade. Learning Center usa `AILearningCenter.tsx` e endpoints administrativos reais. O detalhe de Creators separa Profile Context somente leitura, Core Preferences por agente e Discovered Preferences dinâmicas; busca e filtros usam os metadados existentes de memória. No chat Draft, o painel de Learning permite ao creator autorizar/revogar separadamente personalização pessoal e uso compartilhado, exibindo versão e data. Ver `docs/AI_ARCHITECTURE.md` para consentimento, orçamento e campos indisponíveis.

Creator Planner está em `/planner`, com navegação Creator, calendário mensal/semanal, listas por tipo, seletor visual de criação, editor compartilhado e dados lidos/escritos pela API real. A Home Creator exibe quatro indicadores do resumo Planner quando `planFeatures.creatorPlanner` está habilitado; cada indicador abre o filtro correspondente. Referências do formulário carregam sem bloquear a abertura. A página oferece a chamada de upgrade para contas sem entitlement.

Scripts: `npm --prefix frontend run dev|build|lint|preview`. API base vem de `VITE_API_URL` (README) e consumo deve ser confirmado no código antes de alterar contratos. Não há inventário central de design tokens documentado; inspecione CSS/Tailwind e componentes pertinentes.

Na Home Creator e no detalhe de usuário do Admin, créditos de IA são apresentados como consumo `usados / limite`; a barra acompanha os créditos gastos. O saldo restante continua disponível nos dados de billing, sem inverter o sentido visual da cota.

O perfil público e a prévia de perfil de creator compartilham `src/pages/CreatorPublicProfile.tsx`. A experiência combina banner/foto e identidade do perfil com introdução, audiência por canal e portfólio de mídia. Vídeos/postagens em destaque aceitam uma descrição curta, editável no modal de gerenciamento e renderizada junto ao embed.

Brand drafts abrindo pelo Inbox usam o evento global `wecollably:open-brand-draft`, atendido pelo Hub montado no layout autenticado. O composer abre como overlay na rota atual; `/brands?draftId=...` permanece como caminho compatível para links antigos. Endereços salvos no draft e contatos elegíveis explicitamente mencionados ao Hub são restaurados como selecionados, sem envio automático.

No popup do Creator Manager, a espera preserva as três bolinhas e mostra uma legenda curta com tempo decorrido. O feedback por execução usa ícones compactos; ao salvar, a interface informa sucesso ou falha.
