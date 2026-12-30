import { TALENT_TEMPLATE_VARIABLES } from "./talentTemplateVars.js"

function normalizeVariableLabel(value: unknown) {
  return String(value || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "")
}

/** Convert model-style [first name] tokens to exact renderer keys. Only
 * registered variables are changed; ordinary bracketed prose stays intact. */
export function normalizeEmailPlaceholderSyntax(content: string, supportedKeys?: string[]) {
  const allowed = supportedKeys ? new Set(supportedKeys) : null
  const aliases = new Map<string, string>()
  for (const variable of TALENT_TEMPLATE_VARIABLES) {
    if (allowed && !allowed.has(variable.key)) continue
    aliases.set(normalizeVariableLabel(variable.key), variable.key)
    aliases.set(normalizeVariableLabel(variable.label), variable.key)
  }
  return String(content || "").replace(/\[\s*([^\[\]]{1,80}?)\s*\]/g, (token, label: string) => {
    const key = aliases.get(normalizeVariableLabel(label))
    return key ? `{{${key}}}` : token
  })
}
