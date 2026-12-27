# WeCollably — guia para agentes

## Regras permanentes
- Consulte somente os documentos pertinentes à tarefa; use o índice abaixo como mapa e evite leituras amplas sem necessidade.
- Use a documentação para localizar os arquivos e valide cada afirmação relevante no código antes de implementar.
- Após mudanças significativas, atualize os documentos afetados e mantenha-os concisos e sincronizados com o sistema.
- Se o trabalho ficar incompleto, registre checkpoint, pendências e próximo passo em `docs/PROGRESS.md`.
- Nunca armazene credenciais, tokens ou segredos na documentação.
- Nesta base, não presuma que o README substitui a verificação no código.

## Índice
- Visão/organização: `docs/ARCHITECTURE.md`
- Produto/regras: `docs/FEATURES.md`
- Mongo e modelos: `docs/DATABASE.md`
- Rotas: `docs/API.md`
- Hub, agentes e Collabs: `docs/AI_ARCHITECTURE.md`
- Interface: `docs/FRONTEND.md`
- Execução/deploy: `docs/INFRASTRUCTURE.md`
- Acesso e isolamento: `docs/SECURITY.md`
- Validação: `docs/TESTING.md`
- Decisões registradas: `docs/DECISIONS.md`
- Estado/checkpoint: `docs/PROGRESS.md`

## Convenções verificadas
Node 20.19+; TypeScript/ESM. Backend Express 5, frontend React 19/Vite. Backend build: `npm --prefix backend run build`; testes Node via `npm --prefix backend test`. Frontend build/lint conforme scripts em `frontend/package.json`.
