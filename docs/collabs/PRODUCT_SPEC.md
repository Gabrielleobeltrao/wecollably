# Product specification

## Identidade
Uma equipe, uma identidade, dois modos de trabalho: chat sob demanda e automação persistente. Todos os agentes visíveis são Collabs, com nome curto fictício, avatar, especialidade e identidade consistente. Tools continuam internas e não precisam ser renomeadas. Preserve IDs técnicos. Três categorias: Lead Collab (orquestração geral), Manager Collab (responsável por processo completo, delega a especialistas), Specialist Collab (tarefa específica). Automatizável é uma capacidade independente da categoria. Especialistas compartilhados, não duplicados.

## Equipe inicial
Nomes sugeridos, validar colisões e capacidades atuais: Hub (Lead existente); Reach (Outreach Manager: pesquisa, contato, pitch, envio); Echo (Follow-up Manager: elegibilidade, contexto, escrita delegada, envio); Scout (Discovery Manager: compatibilidade e recomendações); Sort (Inbox Specialist: categorização por evento). Especialistas existentes incluem Brand Finder, Email Finder, Pitch Writer, Follow-up Writer, Email Composer, conforme inventário real. Não criar LLM para operação determinística.

## Experiência Max
Página Collabs: workspace premium, minimalista, personagens suaves e animados, sem gamificação. Cards mostram nome, especialidade, status real, atividade atual, próxima execução, assignments, resultados e controles. Priorizar managers; especialistas somente quando autonomamente úteis. Configuração de múltiplos Assignments por Collab: objetivo, categorias, limites, frequência, timezone, horários, aprovação, pausa/retomada. Área de aprovações, histórico, atividade ao vivo e pausa global. Responsivo desktop/mobile/PWA; seguir design system existente. Preservar recursos já oferecidos a outros planos; Max exclusivo para novos workflows autônomos e workspace.

## Trabalho visível
Estados: Available, Searching, Writing, Reviewing, Sending, Waiting for approval, Scheduled, Standby, Completed, Paused, Error. Mostrar etapas reais, especialistas envolvidos, resultados e próximos jobs. Sem progresso inventado, raciocínio privado ou atrasos artificiais. Animações leves CSS/SVG ou tecnologia existente; respeitar reduced motion e opção de desativar. Outreach pode distribuir envios por horários reais; Inbox reage imediatamente; Echo verifica periodicamente; Scout pesquisa em sessões programadas. Não manter LLM ativo esperando.

## Chats
Reutilizar múltiplas conversas existentes. Lead no chat geral; conversa persistente individual por Collab configurável, com escopo limitado. Perguntas, tarefas pontuais, resultados, propostas de alteração de preferências. Mensagens proativas baseadas em eventos reais (Scout recomenda marca e permite solicitar pitch ao Reach). Frequência configurável, resumos, deduplicação. Mudanças persistentes e ações externas exigem autorização conforme política; não criar automação invisível.

## Presence
Cursor virtual com nome/cor/avatar, destaque temporário e animação contextual quando ação real afeta página aberta. Começar Inbox: Sort altera categoria, interface mostra alteração. Backend executa; cursor é representação visual, nunca mouse real, DOM automation ou cliques falsamente apresentados como execução. Não roubar foco, scroll ou navegação. Se entidade não visível, histórico ou aviso discreto. Preparar extensão a Brands e Planner. Funciona offline sem animação.
