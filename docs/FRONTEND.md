# Frontend

React 19, TypeScript, Vite 7, React Router 7; Tailwind CSS 3, lucide-react, Tiptap e React Joyride. Entrada `src/main.tsx`, rotas/composição `src/App.tsx`; páginas em `src/pages/`, componentes em `src/components/`, estado/utilidades conforme subpastas existentes. A área AI Studio do admin permanece em `src/pages/admin/ai-team` e mantém os caminhos `/adm/ai-team*` por compatibilidade. O catálogo/overview e execution list usam resumos; detalhe carrega o trace administrativo. Ver `docs/AI_ARCHITECTURE.md` para limites e campos indisponíveis.

Scripts: `npm --prefix frontend run dev|build|lint|preview`. API base vem de `VITE_API_URL` (README) e consumo deve ser confirmado no código antes de alterar contratos. Não há inventário central de design tokens documentado; inspecione CSS/Tailwind e componentes pertinentes.

O perfil público e a prévia de perfil de creator compartilham `src/pages/CreatorPublicProfile.tsx`. A experiência combina banner/foto e identidade do perfil com introdução, audiência por canal e portfólio de mídia. Vídeos/postagens em destaque aceitam uma descrição curta, editável no modal de gerenciamento e renderizada junto ao embed.

No popup do Creator Manager, a espera preserva as três bolinhas e mostra uma legenda curta com tempo decorrido. O feedback por execução usa ícones compactos; ao salvar, a interface informa sucesso ou falha.
