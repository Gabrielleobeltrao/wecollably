import { TALENT_TEMPLATE_VARIABLES } from "./talentTemplateVars.js"
import { buildSocialVars } from "./socialTemplateVars.js"

/** Creator email variables are the non-sensitive, non-Talent portion of the
 * renderer catalog. Recipient and brand variables are included because the
 * outreach renderer supplies them when a pitch is used. */
export const CREATOR_EMAIL_VARIABLES = TALENT_TEMPLATE_VARIABLES.filter((variable) =>
  !variable.sensitive && variable.key !== "creatorName" && variable.key !== "creatorFirstName"
  && variable.key !== "creatorLastName" && variable.key !== "creatorUsername"
  && variable.key !== "creatorInstagram" && variable.key !== "creatorTikTok" && variable.key !== "creatorYouTube",
)

const CREATOR_EMAIL_KEYS = new Set(CREATOR_EMAIL_VARIABLES.map((variable) => variable.key))
const TALENT_EMAIL_KEYS = new Set(TALENT_TEMPLATE_VARIABLES.map((variable) => variable.key))

export function isCreatorEmailVariableKey(key: string) {
  return CREATOR_EMAIL_KEYS.has(key) || /^signature_[a-z0-9_]{1,60}$/i.test(key)
}

export function creatorEmailVariableKeysInContent(content: unknown) {
  const result = new Set<string>()
  for (const match of String(content || "").matchAll(/\{\{\s*([A-Za-z][A-Za-z0-9_]*)\s*\}\}/g)) {
    const key = String(match[1] || "").trim()
    if (CREATOR_EMAIL_KEYS.has(key) || /^signature_[a-z0-9_]{1,60}$/i.test(key)) result.add(key)
  }
  return Array.from(result)
}

export function availableCreatorEmailVariableKeys(
  user: unknown,
  options: { includeOutreachDefaults?: boolean } = {},
): string[] {
  const vars = buildSocialVarsForEmailUser(user)
  const keys = Object.entries(vars)
    .filter(([key, value]) => CREATOR_EMAIL_KEYS.has(key) && String(value || "").trim())
    .map(([key]) => key)
  const userTemplates = Array.isArray((user as any)?.templates) ? (user as any).templates : []
  for (const template of userTemplates) {
    if (String(template?.type || "") !== "signature") continue
    const signatureKey = String(template?.signatureKey || "").trim()
    if (/^[a-z0-9_]{1,60}$/i.test(signatureKey)) keys.push(`signature_${signatureKey}`)
  }
  if (options.includeOutreachDefaults !== false) keys.push("firstName", "companyName")
  return Array.from(new Set(keys))
}

// Keep the registry module independent from profile formatting implementation
// details while using the same values as the final email renderer.
function buildSocialVarsForEmailUser(user: unknown): Record<string, string> {
  return buildSocialVars((user || {}) as any)
}

function normalizeVariableLabel(value: unknown) {
  return String(value || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "")
}

/** Convert model-style [first name] tokens to exact renderer keys. Only
 * registered variables are changed; ordinary bracketed prose stays intact. */
export function normalizeEmailPlaceholderSyntax(content: string, supportedKeys?: string[]) {
  const allowed = new Set((supportedKeys || Array.from(CREATOR_EMAIL_KEYS)).filter((key) => TALENT_EMAIL_KEYS.has(key) || /^signature_[a-z0-9_]{1,60}$/i.test(key)))
  const aliases = new Map<string, string>()
  for (const variable of TALENT_TEMPLATE_VARIABLES) {
    if (!allowed.has(variable.key)) continue
    aliases.set(normalizeVariableLabel(variable.key), variable.key)
    aliases.set(normalizeVariableLabel(variable.label), variable.key)
    for (const alias of variable.aliases || []) aliases.set(normalizeVariableLabel(alias), variable.key)
  }
  return String(content || "").replace(/\[\s*([^\[\]]{1,80}?)\s*\]/g, (token, label: string) => {
    const key = aliases.get(normalizeVariableLabel(label))
    return key ? `{{${key}}}` : token
  })
}

/** Return unsupported or non-canonical variable tokens without changing text. */
export function findInvalidEmailPlaceholders(content: string, supportedKeys: string[]) {
  const allowed = new Set(supportedKeys.filter((key) => TALENT_EMAIL_KEYS.has(key) || /^signature_[a-z0-9_]{1,60}$/i.test(key)))
  const invalid = new Set<string>()
  const text = String(content || "")
  for (const match of text.matchAll(/\{\{\s*([^{}]{1,80}?)\s*\}\}/g)) {
    const rawKey = String(match[1] || "").trim()
    if (!/^[A-Za-z][A-Za-z0-9]*$/.test(rawKey) || !allowed.has(rawKey)) invalid.add(rawKey)
  }
  // A saved email must not contain unresolved bracket-style variables. The
  // generator normalizes registered legacy labels first; anything left is not
  // part of the Creator/Talent renderer contract.
  for (const match of text.matchAll(/\[\s*([A-Za-z][A-Za-z0-9 _-]{0,78})\s*\]/g)) {
    const raw = String(match[1] || "").trim()
    const normalized = normalizeVariableLabel(raw)
    const knownAlias = TALENT_TEMPLATE_VARIABLES.some((item) => normalizeVariableLabel(item.key) === normalized
      || normalizeVariableLabel(item.label) === normalized
      || (item.aliases || []).some((alias) => normalizeVariableLabel(alias) === normalized))
    const placeholderShape = /(?:first|last|full|company|brand|creator|contact|email|handle|username|followers|views|engagement|metrics|social|location|language|profile|niche|bio|reach|link|url|rate|signature)/i.test(raw)
      || /^[a-z][A-Za-z0-9_]*$/.test(raw) && /[A-Z_]/.test(raw.slice(1))
    if (knownAlias || placeholderShape) invalid.add(`[${raw}]`)
  }
  for (const match of text.matchAll(/\(\s*([A-Za-z][A-Za-z0-9_]{1,40})\s*\)/g)) {
    const raw = String(match[1] || "")
    if (TALENT_EMAIL_KEYS.has(raw) || /[A-Z_]/.test(raw.slice(1)) || TALENT_TEMPLATE_VARIABLES.some((item) => normalizeVariableLabel(item.label) === normalizeVariableLabel(raw)) || /(?:first|last|full|company|brand|creator|contact|email|handle|username|followers|views|engagement|metrics|social|location|language|profile|niche|bio|reach|link|url|rate|signature)/i.test(raw)) invalid.add(`(${raw})`)
  }
  return Array.from(invalid)
}
