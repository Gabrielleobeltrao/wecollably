export type InboxSelectionOperation = "read" | "reply" | "archive" | "unarchive" | "trash" | "categorize"

function normalizePrompt(prompt: string) {
  return String(prompt || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
}

export function inferInboxSelectionOperation(prompt: string): InboxSelectionOperation {
  const value = normalizePrompt(prompt)
  if (/\b(?:categorize|categorise|categorizar|classificar|aplicar categoria)\b/.test(value)) return "categorize"
  if (/\b(?:unarchive|move back to inbox|desarquivar|tirar do arquivo)\b/.test(value)) return "unarchive"
  if (/\b(?:archive|arquivar)\b/.test(value)) return "archive"
  if (/\b(?:trash|delete|deletar|apagar|excluir|lixeira)\b/.test(value)) return "trash"
  const asksToReply = /\b(?:reply|respond|answer|awnser|anwser|answear|responder|responda|responde|resposta)\b/.test(value)
  const refersToMessage = /\b(?:email|e mail|message|mensagem|conversation|conversa|thread|last|latest|most recent|ultimo|ultima|this|that|it|isso|essa|esse|esta|este|ela|ele)\b/.test(value)
  return asksToReply && refersToMessage ? "reply" : "read"
}
