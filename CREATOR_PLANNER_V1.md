# WeCollably — Creator Planner V1
Plano de execução para Codex · Escopo fechado · 02/01/2027

## 1. Objetivo
Implementar uma página funcional de organização profissional para creators: calendário, tarefas, parcerias, PR/produtos, conteúdo e pagamentos. O usuário deve conseguir criar, consultar, editar, concluir e excluir seus registros, com persistência real no MongoDB e uma interface coerente com a WeCollably.

Entregar **uma primeira versão simples e utilizável**, sem IA, sem automações complexas e sem refatorar módulos existentes.

## 2. Regras de execução
- Trabalhar na branch `developer`, preservando mudanças alheias. Ler este arquivo e apenas os arquivos do projeto necessários à implementação; não fazer auditoria ampla.
- Usar a arquitetura atual: frontend React/TypeScript, componentes e estilos existentes, backend Node/Express, modelos Mongoose, autenticação e client API existentes.
- Reutilizar layout, navegação, modal/drawer, inputs, feedback e contratos de autorização já existentes. Verificar se há código Planner prévio e reaproveitar se aplicável.
- Escopo Creator; acesso proposto para assinantes Pro, Plus e Max ativos. Centralizar a permissão no catálogo existente e aplicar no backend. Free pode ver uma chamada para upgrade, sem acessar dados restritos. Respeitar regras de plano, grants e expiração já existentes. Não alterar preços, créditos, Stripe ou outros benefícios. Se as regras de produto existentes forem incompatíveis, reportar sem criar exceções.
- Não modificar Hub, agentes, Learning, inbox, campanhas, outreach ou Talent Management além de referências de leitura estritamente necessárias.
- Não fazer chamadas de IA, enviar emails, acessar dados de produção, executar migrações destrutivas, commit, merge ou deploy.
- Sem pesquisa de mercado, benchmarks, redesign global ou ciclos indefinidos de melhoria. Executar as fases abaixo uma vez; corrigir falhas relacionadas ao diff e parar ao atender os critérios de aceite. Se houver bloqueio real, registrar o motivo.

## 3. Interface e navegação
Adicionar a página Creator Planner (rota proposta `/planner`) ao menu do Creator, com ícone de calendário e as mesmas regras de acesso no desktop e mobile. Usar inglês na UI, seguindo a localização atual do produto, sem criar um sistema novo de tradução.

Página:
- Título Planner, botão **New item**, navegação de data e botão Today.
- Resumo compacto derivado dos dados reais: Due soon (próximos 7 dias), Active collaborations, Awaiting PR, Pending payments (separar moedas; não somar moedas diferentes).
- Abas: Calendar (padrão), Tasks, Collaborations, PR & Shipments, Content, Payments.
- Calendário mensal e semanal, com cores por tipo, eventos clicáveis, navegação e filtro por tipo. Datas sem horário são dias locais; itens sem data continuam visíveis nas listas.
- Listas por aba com busca, filtro de status e ordenação por prazo. Empty states com ação para criar; loading, erro recuperável e confirmação de exclusão.
- Um modal/drawer compartilhado de criação e edição, com formulário adaptado ao tipo; apenas título e tipo são universalmente obrigatórios. Cada item abre detalhes, editar, concluir/reabrir quando aplicável e excluir.
- Layout responsivo: no celular, abas roláveis e calendário mensal compacto com lista dos itens do dia selecionado. Sem tabelas largas obrigatórias.
- Não incluir dashboard na Home nesta etapa.

Estilo: usar a paleta, tipografia e componentes WeCollably existentes. Calendário e listas são visões dos mesmos registros, não bases separadas. Não usar dados fictícios na interface final.

## 4. Funcionalidades por tipo
Todos os tipos têm título, notas opcionais, data ou prazo opcional, status, marca opcional e vínculo opcional com uma colaboração. Campos específicos aparecem somente quando relevantes.

| Tipo | Campos adicionais | Status propostos |
|---|---|---|
| Task | prioridade (low/normal/high), checklist simples | To do, In progress, Done |
| Collaboration | modalidade (paid, gifted, PR, UGC, other), marca, conversa de inbox opcional, valor acordado/moeda opcional, checklist de entregáveis com prazo e conclusão | Planned, In progress, Awaiting approval, Completed, Cancelled |
| PR & Shipment | produto, tracking number/link opcional, data prevista/recebida | Awaiting shipment, In transit, Received, Completed, Cancelled |
| Content | plataforma (Instagram, TikTok, YouTube, Other), formato, data de publicação, ideia/roteiro em notas, link publicado opcional | Idea, Planned, In production, Awaiting approval, Scheduled, Published |
| Payment | valor positivo, moeda, vencimento, data de recebimento opcional, colaboração opcional, notas | Pending, Paid, Cancelled |
| Event | início/fim opcionais, compromisso pessoal/profissional | Planned, Completed, Cancelled |

- Task: marcar e desmarcar checklist; conclusão rápida na lista.
- Collaboration: exibir entregáveis e progresso calculado; mostrar itens vinculados (PR, conteúdo, pagamentos, tarefas). Permitir criá-los a partir da ficha já com vínculo preenchido.
- PR: marcar recebido manualmente. Não integrar transportadoras.
- Content: mudar status e marcar publicado manualmente; não publicar nas redes.
- Payment: marcar pago manualmente; overdue é derivado de vencimento passado e status pending. Não processar pagamentos, emitir invoices ou acessar Stripe.
- Event: criado pelo calendário; aparece no calendário e no filtro de tipos, sem exigir aba separada.
- Due soon/overdue são estados visuais derivados. Nesta V1, lembretes são somente indicadores dentro do Planner, sem notificações push ou email.
- Vincular marcas do diretório ou informar nome livre (para marcas fora do diretório); vincular thread própria existente, com link para a inbox. Não copiar corpos de email ou dados de contato para o Planner.

## 5. Backend e persistência
Modelo de dados proposto: `CreatorPlannerItem` ou equivalente compatível com a convenção atual. Um modelo simples com tipo discriminado e campos específicos validados é suficiente.
- `userId` (owner obtido da sessão, nunca do body), type, title, notes, status, priority opcional, brandId opcional, brandName opcional, conversationId opcional, collaborationId opcional, datas, timezone quando aplicável, campos do tipo, checklist/entregáveis com IDs estáveis, createdAt, updatedAt.
- Valores monetários em unidades menores inteiras e currency; usar convenção monetária existente se disponível. Sem conversão cambial.
- Datas all-day preservam dia local (YYYY-MM-DD); compromissos com horário usam instante e timezone, exibidos no fuso local. Validar intervalos e datas.
- Validar tipos, status por tipo, campos permitidos, limites de texto/checklist, links HTTP(S), montantes e IDs. Evitar HTML arbitrário em notas. Não sobrescrever campos não informados em edição.
- Índices por owner + data, owner + tipo/status e owner + collaborationId, somente os necessários. Sem migração de dados preexistentes.
- Validar referências a marcas visíveis e conversas/colaborações pertencentes ao creator. Nunca permitir vínculo ou mutação de registros de outra conta. Um item filho não pode gerar ciclos; collaborationId referencia somente uma colaboração própria.
- Exclusão de colaboração: confirmar na UI, desvincular itens filhos preservando-os; não apagar pagamentos, conteúdos ou tarefas em cascata.
- Não duplicar registros de deals, inbox ou campanhas existentes se houver serviço reaproveitável. Planner é organização manual independente; não modifica estados de outras áreas.
- Deixar ownership e links extensíveis para futuro Talent Planner, mas não implementar acesso multi-creator nesta fase.

Rotas propostas (adaptar prefixos às convenções reais):
- GET /creator/planner/items — listagem paginada com filtros por intervalo, tipo, status, busca e colaboração.
- POST /creator/planner/items — criar.
- GET /creator/planner/items/:id — detalhes.
- PATCH /creator/planner/items/:id — edição parcial e mudanças de status/checklist.
- DELETE /creator/planner/items/:id — exclusão confirmada com regra de desvinculação.
- GET /creator/planner/summary — contadores e valores por moeda calculados no servidor (ou reaproveitar consulta existente equivalente).

Aplicar autenticação, entitlement e ownership em todas as rotas. Respostas claras de erro (400/403/404 conforme convenções). Usar serializers e tipos compartilhados no client API; não expor campos sensíveis. Evitar múltiplas chamadas desnecessárias ao abrir a página.

## 6. Ordem de execução
[ ] 1 — Localizar rotas, layout/menu Creator, catálogo de planos, API client e modelos existentes. Definir reaproveitamento; iniciar implementação sem produzir outro plano longo.
[ ] 2 — Implementar modelo, validação, autorização, CRUD, referências, filtros e resumo.
[ ] 3 — Implementar a página, calendário, abas, listas, modal/drawer e navegação responsiva. Conectar ao backend real.
[ ] 4 — Adicionar testes direcionados e validar builds. Registrar um checkpoint curto em documentação existente.
[ ] 5 — Apresentar resultado e parar. Não iniciar V2.

## 7. Critérios objetivos de aceite
- Creator autorizado consegue abrir o Planner pelo menu e criar cada tipo de item.
- Registro criado aparece na lista e, se tem data, no calendário correto. Recarregar a página preserva os dados.
- Editar, concluir/reabrir, filtrar e excluir funcionam com persistência real.
- Colaboração aceita entregáveis com checklist e prazos; conteúdos, PR, pagamentos e tarefas podem ser vinculados e aparecem na ficha.
- Pagamentos pendentes/pagos/atrasados e resumo refletem dados reais sem misturar moedas.
- Nenhum creator pode ler, editar, apagar ou vincular registros de outro creator; usuário sem entitlement não executa CRUD.
- Calendário não desloca datas all-day por timezone; views não duplicam registros; referências deletadas são tratadas com segurança.
- Interface funcional em desktop e mobile, sem tela branca ou erros de console nos fluxos testados.
- Testes: backend com Mongo isolado para CRUD, validações, ownership, acesso por plano e referências; Playwright usando infraestrutura existente para criar, editar, salvar e reabrir item, alternar calendário/lista, concluir tarefa e validar contexto mobile. Usar fixtures sintéticas; nenhum teste depende de API paga.
- Executar testes direcionados do Planner, suíte backend completa, builds backend/frontend e git diff --check. Não repetir benchmarks de IA. Se algum teste preexistente falhar, informar com evidência e não alterar módulo alheio para mascará-lo.

## 8. Fora do escopo (não implementar)
Home widgets, Talent Planner, IA/Hub, automação de follow-ups, sincronização de calendários externos, integrações sociais, tracking de transportadora, lembretes push/email, cobranças, invoices, integração Stripe, upload de arquivos novo, recorrência, drag-and-drop avançado, analytics sofisticados, compartilhamento entre usuários, redesign global.

## 9. Entrega
Reportar de forma breve: arquivos/módulos alterados, funcionalidades concluídas, testes/builds executados e limitações reais. Não dizer que algo funciona sem validação. Manter o working tree em developer, sem commit/push/merge/deploy. Aguardar revisão do usuário.
