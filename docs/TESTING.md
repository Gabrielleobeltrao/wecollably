# Testes e validação

Backend: `npm --prefix backend test` executa `tsx --test test/*.test.ts`; build: `npm --prefix backend run build`. Frontend: `npm --prefix frontend run build` e `npm --prefix frontend run lint`. Há testes de auth, follow-up, contratos Collabs e vários fluxos AI Team em `backend/test/`. Avaliação Hub: `npm --prefix backend run eval:hub` (ver `backend/evals/README.md`).

Para mudanças, escolha testes existentes que cubram o domínio e confira scripts no package correspondente; testes podem depender de mocks/env e não equivalem a validação de produção.
