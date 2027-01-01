# Testes e validação

Backend: `npm --prefix backend test` executa `tsx --test test/*.test.ts`; build: `npm --prefix backend run build`. Frontend: `npm --prefix frontend run build` e `npm --prefix frontend run lint`. Há testes de auth, follow-up, contratos Collabs e vários fluxos AI Team em `backend/test/`. Avaliação Hub: `npm --prefix backend run eval:hub` (ver `backend/evals/README.md`).

Para mudanças, escolha testes existentes que cubram o domínio e confira scripts no package correspondente; testes podem depender de mocks/env e não equivalem a validação de produção.

Na validação final do Learning Engine V1 (2026-12-31), Node 22.12.0 — dentro de `^20.19.0 || >=22.12.0` — executou a suíte backend completa (292/292), o build backend e o build frontend. `git diff --check` passou. O build frontend conclui com avisos existentes de import dinâmico misto e chunks acima de 500 kB.

O adapter experimental LLM-first tem regressões em `backend/test/aiTeamResponsesHubDirectAdapter.test.ts`. O replay sintético de fase dois usa `backend/evals/hub-phase-two-cases.json`; instruções estão em `backend/evals/README.md`. Rodadas live usam Responses API e custo do provedor, mas as ferramentas do replay são sandbox e não conectam ao banco nem executam operações externas.

Learning Center visual demo: a seed `backend/scripts/seedLearningDemo.ts` exige `NODE_ENV=development` e recusa qualquer banco cujo nome não seja `wecollably_dev`. Rode `NODE_ENV=development npm --prefix backend run seed:learning-demo -- --dry-run` para inspecionar; `--apply` cria/atualiza os fixtures, `--verify` valida os endpoints do Learning Center e `--remove` apaga somente os registros com o marcador `wecollably-learning-demo-v1`. Os fixtures não escrevem AI Credits nem Learning Settings, e o Context Engine/relatórios operacionais excluem registros marcados.

O smoke mínimo com modelo real e handlers/persistência isolados usa `HUB_SMOKE_USE_ISOLATED_DATABASE=true npm run eval:hub-minimal-live-smoke` executado em `backend/`. Ele exige `OPENAI_API_KEY` e `MONGO_URI`, substitui o nome do banco por um banco temporário e desabilita envio de email. Antes de remover o banco, grava um relatório sanitizado em `backend/evals/reports/` (ou no caminho indicado por `HUB_SMOKE_REPORT_PATH`), inclusive em falhas de asserção. O relatório guarda argumentos estruturados sanitizados, recibos, erro, chamadas/tokens/custos e reconciliação do ledger; os arquivos são criados com permissão `0600`.
