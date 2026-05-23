/**
 * Heurística simples pra remover o histórico citado de emails de reply.
 * Não cobre 100% dos clientes, mas pega os casos comuns: Gmail, Apple Mail,
 * Outlook, e o pattern universal "On <date>, <name> wrote:".
 *
 * Os patterns são aplicados na ordem mais específica → mais genérica,
 * truncando o conteúdo na primeira ocorrência.
 */

const HTML_QUOTE_PATTERNS: RegExp[] = [
  // Gmail
  /<div[^>]*class=["'][^"']*gmail_quote[^"']*["'][\s\S]*$/i,
  /<div[^>]*class=["'][^"']*gmail_extra[^"']*["'][\s\S]*$/i,
  // Apple Mail
  /<div[^>]*class=["']gmail_attr["'][\s\S]*$/i,
  // Outlook
  /<div[^>]*id=["']?(?:divRplyFwdMsg|OLK_SRC_BODY_SECTION)["']?[\s\S]*$/i,
  // Outlook plain header
  /<font[^>]*>[\s\S]*From:\s*[^<]+<[\s\S]*$/i,
  // Generic blockquote (catch-all — última tentativa)
  /<blockquote[\s\S]*$/i,
]

const TEXT_QUOTE_PATTERNS: RegExp[] = [
  /\n?On\s+[^\n]+wrote:[\s\S]*$/i,
  /\n?Em\s+[^\n]+escreveu:[\s\S]*$/i,         // português
  /\n?Le\s+[^\n]+a écrit\s*:[\s\S]*$/i,        // francês
  /\n?-{2,}\s*Original Message\s*-{2,}[\s\S]*$/i,
  /\n?From:\s*[^\n]+\nSent:[\s\S]*$/i,         // outlook header
  /\n?_{5,}[\s\S]*$/,                          // outros separators
]

export function stripQuotedHtml(html: string): string {
  if (!html) return ""
  let out = html
  for (const re of HTML_QUOTE_PATTERNS) {
    out = out.replace(re, "")
  }
  return out.trim()
}

export function stripQuotedText(text: string): string {
  if (!text) return ""
  let out = text
  for (const re of TEXT_QUOTE_PATTERNS) {
    out = out.replace(re, "")
  }
  return out.trim()
}
