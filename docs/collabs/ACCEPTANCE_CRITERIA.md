# Acceptance criteria

Marcar somente com evidência verificável (teste, comando, arquivo ou inspeção de UI). Falha ou teste indisponível deve ser explicitado.

- [x] F1: IDs/histórico preservados; três roles; nomes/avatares consistentes em chat/tracing/admin; tools e chat existentes funcionam.
- [x] F2: escrever pitch não envia; criar/enviar pitch usa processo autorizado; texto pronto não chama writer; recorrência não ativa silenciosamente; ambiguidade de ação externa pede esclarecimento; ciclos bloqueados.
- [x] F3: Reach/Echo/Scout coordenam capacidades existentes; Sort independente quando adequado; tracing mostra delegações; sem especialistas duplicados.
- [ ] F4: jobs funcionam sem browser e após restart; timezone, retry, dedupe, concorrência, aprovação, pause/resume e downgrade testados; créditos mensais antes de extras; sem compra automática; resposta/opt-out impede follow-up; envio incerto não duplica; isolamento por creator; testes sem e-mails reais.
- [ ] F5: Max protegido no backend; recursos anteriores preservados; configurações persistem; cards refletem backend; aprovações, histórico e pausa global funcionam; desktop/mobile/PWA e estados vazios/erro.
- [ ] F6: eventos reais atualizam UI, reconexão recupera histórico, sem eventos de outro creator; animações refletem estado e respeitam reduced motion; sem progresso fictício.
- [ ] F7: chats individuais persistem e respeitam escopo; mensagens proativas deduplicadas e configuráveis; alterações persistentes confirmadas; isolamento validado.
- [ ] F8: Presence reage a alteração real no Inbox, não interfere no usuário, não depende de DOM para executar; funciona com elemento ausente, mobile e efeitos desligados.
- [ ] Final: regressão, typecheck, lint, build e testes aplicáveis executados; migrations verificadas localmente; documentação operacional e rollback; limitações explícitas; nenhuma ação de produção não autorizada.

## Evidência atual (2026-12-15)

- F1–F3 estão marcadas como concluídas com base na revisão dos contratos/caminhos descrita em `PROGRESS.md` e nos builds do backend/frontend. Não houve envio real.
- F4–F8 seguem abertas: há cobertura em banco efêmero para isolamento, pause/resume, claim concorrente, lease vencido, downgrade, persistência de chats e replay seguro de eventos. A idempotência do follow-up e a reserva de add-on também foram exercitadas em banco efêmero. Ainda faltam reinício efetivo de processo, reconciliação de aceitação do provider após perda de resposta, quota mensal antes de extras, supressão após resposta/opt-out, matriz HTTP completa, SSE de ponta a ponta e inspeção visual desktop/mobile/PWA.
- O host de browser do CUA não estava disponível. `CreatorCollabs.tsx` passa ESLint direcionado; `Inbox.tsx` mantém 25 erros legados (`no-explicit-any`/`no-empty`) fora do trecho novo; o lint geral do repositório permanece com centenas de falhas pré-existentes.
