# Implementation plan

Execute sequencialmente. Antes de cada fase leia os documentos relevantes e PROGRESS.md, inspecione código e mudanças locais. Ao final rode testes relevantes, typecheck/lint/build conforme scripts reais, registre evidências e atualize documentação. Avance automaticamente se critérios atendidos. Bloqueios reais ou decisões materiais não documentadas exigem pausa. Não declarar sucesso sem evidência.

## 1 — Identity & hierarchy
Inventariar agentes/managers/tools, tracing, AI Studio, permissões, chat. Mapear IDs antigos para Collabs; classificar Lead/Manager/Specialist; substituir nomes humanos visíveis por identidades fictícias consistentes, avatares preparados para animação. Registro compartilhado, preservar IDs e histórico, tools internas intactas. Atualizar interfaces e administração. Não criar novos managers nesta fase.

## 2 — Routing
Adaptar orquestração e capability registry. Distinguir escrita, pesquisa, processo completo, envio de texto pronto e recorrência. Roteamento direto quando possível, fallback para comportamento existente se manager ainda não disponível. Testar ambiguidades e autorização; limitar loops/delegação; preservar tracing.

## 3 — Managers
Implementar Reach, Echo, Scout e adaptar Sort conforme inventário. Reutilizar especialistas e tools; escopo explícito, validação backend, código determinístico onde possível. Testar pelo chat, sem recorrência nem envio real. Integrar novos managers ao routing.

## 4 — Workflow engine
Implementar Assignments persistentes, gatilhos manuais/agendados/eventos, fila, scheduler, recuperação, aprovação, pause/resume, quotas, billing e permissões conforme ARCHITECTURE. Implementar workflows iniciais Reach/Echo/Scout/Sort, preservando categorização existente. Distribuir envios por agenda real. Introduzir eventos persistentes e tracing compartilhado já nesta fase para suportar a UI. Migrations compatíveis e testadas localmente. Automação de envio desativada por padrão até configuração/autorização.

## 5 — Workspace
Criar página Collabs Max, navegação e proteção server-side. Cards de personagens, detalhes, configuração de assignments, status, próxima execução, histórico, aprovações e pausa global. Dados reais, estados vazios/loading/error, responsividade e acessibilidade. Não usar métricas fictícias em produção.

## 6 — Live activity & animation
Expandir eventos da fase 4 para atualizações ao vivo e reconexão. Mostrar etapas reais, especialistas, erros, resultados, próximas ações. Animações leves associadas a estado real, opção de desativar e reduced motion. Não simular atividade nem progresso. Testar offline/reconnect e isolamento.

## 7 — Individual chats
Integrar chats persistentes por Collab configurável ao sistema existente. Escopo, routing, histórico, resultados e mensagens proativas deduplicadas, frequência/resumos, ações autorizadas entre Collabs. Confirmar mudanças persistentes; não ativar automação invisível. Testar isolamento e ausência de spam.

## 8 — Presence
Overlay visual orientado por eventos reais, começar Inbox/Sort. Cursor virtual, nome/avatar, destaque, alteração contextual. IDs estáveis, sem mouse real, foco/scroll/navegação forçada ou bloqueio. Se entidade não visível, histórico/aviso. Suporte mobile, reduced motion e desligamento. Preparar extensão a outras páginas sem implementações especulativas.

## Finalização
Executar regressão integrada, validar critérios, revisar segurança, billing, migrations, performance e acessibilidade. Documentar instruções de operação, configuração, rollback e limitações. Não fazer deploy/push/merge. Entregar resumo de arquivos, testes, pendências e riscos.
