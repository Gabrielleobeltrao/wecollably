# Segurança e isolamento

`backend/src/lib/auth.ts` configura Better Auth; `middleware/requireAuth.ts` protege rotas e há guards específicos como `requireBusiness`, `requireBusinessFeature`, `ensurePro`. Rotas administrativas aplicam `requireAdm` em handlers/routers. A autorização também pode ocorrer nos controllers/services: validar cada caminho de leitura e escrita.

OAuth tokens sociais têm criptografia AES-256-GCM implementada (README e `lib/socialTokens.ts`); anexos passam por GridFS. Helmet, CORS e rate limit de auth são configurados em `app.ts`. Webhooks têm validação específica por integração; verificar handler e segredo por ambiente. Nunca registrar ou documentar valores secretos. Isolamento business/creator depende dos filtros dos modelos/serviços e deve ser revisto em cada endpoint.
