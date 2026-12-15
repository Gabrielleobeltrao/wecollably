# Acceptance criteria

Marcar somente com evidência verificável (teste, comando, arquivo ou inspeção de UI). Falha ou teste indisponível deve ser explicitado.

- [ ] F1: IDs/histórico preservados; três roles; nomes/avatares consistentes em chat/tracing/admin; tools e chat existentes funcionam.
- [ ] F2: escrever pitch não envia; criar/enviar pitch usa processo autorizado; texto pronto não chama writer; recorrência não ativa silenciosamente; ambiguidade de ação externa pede esclarecimento; ciclos bloqueados.
- [ ] F3: Reach/Echo/Scout coordenam capacidades existentes; Sort independente quando adequado; tracing mostra delegações; sem especialistas duplicados.
- [ ] F4: jobs funcionam sem browser e após restart; timezone, retry, dedupe, concorrência, aprovação, pause/resume e downgrade testados; créditos mensais antes de extras; sem compra automática; resposta/opt-out impede follow-up; envio incerto não duplica; isolamento por creator; testes sem e-mails reais.
- [ ] F5: Max protegido no backend; recursos anteriores preservados; configurações persistem; cards refletem backend; aprovações, histórico e pausa global funcionam; desktop/mobile/PWA e estados vazios/erro.
- [ ] F6: eventos reais atualizam UI, reconexão recupera histórico, sem eventos de outro creator; animações refletem estado e respeitam reduced motion; sem progresso fictício.
- [ ] F7: chats individuais persistem e respeitam escopo; mensagens proativas deduplicadas e configuráveis; alterações persistentes confirmadas; isolamento validado.
- [ ] F8: Presence reage a alteração real no Inbox, não interfere no usuário, não depende de DOM para executar; funciona com elemento ausente, mobile e efeitos desligados.
- [ ] Final: regressão, typecheck, lint, build e testes aplicáveis executados; migrations verificadas localmente; documentação operacional e rollback; limitações explícitas; nenhuma ação de produção não autorizada.
