# Funcionalidades e domínios

Funcionalidades visíveis no código incluem descoberta/listagem de marcas e contatos, outreach por email e follow-ups, inbox/threading e anexos, perfis de creator e integrações sociais, campanhas e workspaces business, billing Stripe, afiliados, marketing, administração e AI Team.

O perfil público do creator combina identidade visual, apresentação pessoal, dados de audiência por canal e portfólio de vídeos/postagens. Cada item de destaque aceita uma descrição curta para explicar a peça ou a contribuição do creator. Os canais e itens respeitam os controles de visibilidade existentes.

Mapa do backend: `src/routes/` e `src/controllers/` por domínio; regras auxiliares e integrações em `src/services/`; tarefas agendadas em `src/scheduler/`. Telas principais em `frontend/src/pages/`; AI Team admin em `pages/admin/ai-team/`, business em `pages/business/`. Planos/entitlements e limites são implementados em `backend/src/config/`, `services/creatorPlanEntitlement.ts` e middleware. Regras específicas devem ser confirmadas no serviço/controller correspondente antes de alteração.

## AI Credits

- A franquia unificada deriva do catálogo central: Free 0, Pro 0, Plus 450 e Max 900 créditos por ciclo. 1 crédito equivale a US$ 0,01 de custo estimado de provider; uso fracionário é preservado. Créditos não concedem features do plano: `aiWriting`, Hub e workflows continuam sujeitos aos entitlements existentes.
- A geração direta de pitches, follow-ups, templates e assinaturas usa os mesmos créditos e especialistas do Hub, sem uma chamada extra ao Hub. O saldo e ledger internos permanecem fracionários; a UI do creator arredonda valores apenas para apresentação e indica saldos positivos abaixo de um crédito sem mostrá-los como zero.
- Custos são calculados por provider/modelo efetivo, tokens faturáveis, entrada em cache e tarifas versionadas. Reasoning já incluído no output do provider não é somado de novo. Chamadas do Hub, especialistas, escrita direta, workflows da inbox, embeddings por conta e transcrição usam reserva e reconciliação; operações globais compartilhadas ficam como custo da plataforma.
- Uma chamada automática sem saldo não chama o provider. O worker preserva o cursor e o inbox continua recebendo mensagens; tarefas podem retomar quando há saldo. Operações determinísticas gratuitas não são bloqueadas pelo saldo de IA.
- A franquia renova no período de billing/admin grant calculado por `getQuotaPeriodKey`. Upgrade preserva uso v2 do ciclo e passa a usar o limite maior; downgrade usa o limite menor e bloqueia novas chamadas quando o uso já está acima dele. Trials seguem o plano/período ativo. Acesso administrativo é sujeito ao plano e pode ter limite/expiração explícitos.
- A nova contabilização não traduz contadores históricos de tokens para custo v2 e não cobra retrospectivamente. Uma concessão adicional é auditada e pode expirar; restaurar disponibilidade não apaga eventos do ledger.
- O Max anteriormente era anunciado como uso de IA ilimitado. Antes de ativar essa franquia em contas existentes, produto deve comunicar os novos limites e revisar avisos/termos aplicáveis aos assinantes atuais. Nenhuma comunicação ou mudança de billing foi feita nesta implementação.

## Afiliados e base de comissão

O webhook de invoice registra `invoice.amount_paid` em centavos como valor pago elegível e calcula a comissão pela taxa efetiva do referenciador (20% default, ou override administrativo) no momento da invoice. O evento guarda valor e taxa; o saldo disponível deriva de invoices confirmadas e withdrawals existentes. O programa de afiliados não modifica franquias de AI Credits. Essa base é valor pago do invoice, não margem líquida ou receita depois de custos de IA.
