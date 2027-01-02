const EMAIL_HTML_TAG = /<\/?(?:p|div|span|br|strong|b|em|i|u|s|a|img|table|thead|tbody|tfoot|tr|td|th|ul|ol|li|h[1-4]|blockquote|hr)\b/i

function escapeHtml(value: unknown) {
  return String(value || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\"/g, "&quot;").replace(/'/g, "&#39;")
}

export function safeEmailDraftHtml(value: unknown, maxLength = 12_000) {
  let html = String(value || "").slice(0, maxLength)
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|iframe|object|embed|svg|math|form|input|button|video|audio|link|meta|base|head|html|body)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<(script|style|iframe|object|embed|svg|math|form|input|button|video|audio|link|meta|base|head|html|body)\b[^>]*\/?\s*>/gi, "")
  const allowedTags = new Set(["p", "div", "span", "br", "strong", "b", "em", "i", "u", "s", "a", "img", "table", "thead", "tbody", "tfoot", "tr", "td", "th", "ul", "ol", "li", "h1", "h2", "h3", "h4", "blockquote", "hr"])
  const voidTags = new Set(["br", "img", "hr"])
  const allowedAttributes = new Set(["style", "href", "src", "alt", "title", "width", "height", "align", "valign", "border", "cellpadding", "cellspacing", "target"])
  html = html.replace(/<\/?([a-z0-9-]+)\b([^>]*)>/gi, (token, rawTag: string, rawAttributes: string) => {
    const tag = String(rawTag).toLowerCase()
    if (!allowedTags.has(tag)) return ""
    const closing = /^<\//.test(token)
    if (closing) return voidTags.has(tag) ? "" : `</${tag}>`
    const attrs: string[] = []
    const attrPattern = /([^\s=\/]+)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/g
    let match: RegExpExecArray | null
    while ((match = attrPattern.exec(String(rawAttributes)))) {
      const name = String(match[1]).toLowerCase()
      if (!allowedAttributes.has(name) || name.startsWith("on")) continue
      let attrValue = String(match[2] || "").replace(/^['"]|['"]$/g, "").trim().slice(0, 2000)
      if (name === "href") {
        if (!/^(https:\/\/|mailto:)/i.test(attrValue) || /[\u0000-\u0020]|&#|%0[0-9a-f]/i.test(attrValue)) continue
      } else if (name === "src") {
        if (!/^https:\/\//i.test(attrValue) || /[\u0000-\u0020]|&#|%0[0-9a-f]/i.test(attrValue)) continue
      } else if (name === "target") {
        if (attrValue !== "_blank") continue
      } else if (name === "style" && /url\s*\(|expression\s*\(|@import|behavior\s*:|-moz-binding/i.test(attrValue)) continue
      attrValue = attrValue.replace(/&/g, "&amp;").replace(/\"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      attrs.push(`${name}="${attrValue}"`)
    }
    return `<${tag}${attrs.length ? ` ${attrs.join(" ")}` : ""}>`
  })
  return html.trim().slice(0, maxLength)
}

export function emailHtmlToPlainText(value: unknown, maxLength = 6000) {
  return String(value || "")
    .replace(/<\s*br\s*\/?\s*>/gi, "\n")
    .replace(/<\s*\/(?:p|div|li|h[1-4]|blockquote)\s*>/gi, "\n\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;|&#160;/gi, " ").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, "\"").replace(/&#39;/gi, "'")
    .replace(/[ \t]+\n/g, "\n").replace(/\n[ \t]+/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, maxLength)
}

export function plainTextEmailHtml(value: unknown) {
  return String(value || "").trim().split(/\n{2,}/).map((paragraph) => `<p>${escapeHtml(paragraph).replace(/\n/g, "<br>")}</p>`).join("")
}

/** Canonical storage format for manual and AI-generated drafts. Plain text,
 * including legacy records passed here, becomes safe paragraph HTML. */
export function normalizeEmailDraftContent(value: unknown, maxLength = 6000) {
  const raw = String(value || "").trim().slice(0, maxLength)
  const html = EMAIL_HTML_TAG.test(raw) ? safeEmailDraftHtml(raw, maxLength) : plainTextEmailHtml(raw)
  return { html, text: emailHtmlToPlainText(html, maxLength) }
}

export function normalizeEmailDraftHtml(value: unknown, maxLength = 6000) {
  return normalizeEmailDraftContent(value, maxLength).html
}
