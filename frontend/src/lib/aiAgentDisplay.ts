export type AiAgentDisplayIdentity = { name: string; function: string; role: "LEAD" | "MANAGER" | "SPECIALIST" | "WORKFLOW" }
export type AiAgentAvatarIdentity = { initials: string; palette: "violet" | "teal" | "rose" | "amber" }

/** Avatar identities mirror the initials and colors used for Collabs in the workflow UI. */
export const AI_AGENT_AVATAR_IDENTITIES: Record<string, AiAgentAvatarIdentity> = {
  "general-manager": { initials: "HB", palette: "violet" },
  "creator-experience-manager": { initials: "HB", palette: "violet" },
  "creator-account-manager": { initials: "CO", palette: "teal" },
  "creator-account-service": { initials: "OR", palette: "amber" },
  "creator-template-tools": { initials: "ST", palette: "rose" },
  "creator-affiliate-tools": { initials: "LG", palette: "violet" },
  "affiliate-specialist": { initials: "LK", palette: "teal" },
  "creator-writing-manager": { initials: "RE", palette: "rose" },
  "pitch-writer": { initials: "DR", palette: "violet" },
  "brand-intelligence-manager": { initials: "SC", palette: "violet" },
  "brand-enrichment-specialist": { initials: "BE", palette: "amber" },
  "inbox-classifier": { initials: "LN", palette: "violet" },
  "inbox-operations-manager": { initials: "TH", palette: "teal" },
  "follow-up-operations-manager": { initials: "EC", palette: "rose" },
  "follow-up-writer": { initials: "NU", palette: "teal" },
  "reply-draft-assistant": { initials: "CM", palette: "teal" },
  "platform-knowledge-service": { initials: "AT", palette: "amber" },
  "platform-marketing-writer": { initials: "BR", palette: "rose" },
  "template-content-writer": { initials: "QU", palette: "rose" },
  "email-signature-designer": { initials: "SG", palette: "amber" },
  "profile-bio-writer": { initials: "VO", palette: "amber" },
  "pulse-specialist": { initials: "PL", palette: "teal" },
  "maven-specialist": { initials: "MV", palette: "rose" },
  "radar-specialist": { initials: "RA", palette: "amber" },
  "workflow:max-inbox-auto-index": { initials: "CH", palette: "violet" },
  "workflow:inbox-auto-categorize": { initials: "PR", palette: "teal" },
}

/** Fallback identities for local UI previews and older responses without catalog metadata. */
export const AI_AGENT_DISPLAY_IDENTITIES: Record<string, AiAgentDisplayIdentity> = {
  "general-manager": { name: "Hub", role: "LEAD", function: "routes requests across the enabled Collabs" },
  "creator-experience-manager": { name: "Hub", role: "LEAD", function: "routes requests across the enabled Collabs" },
  "creator-account-manager": { name: "Compass", role: "MANAGER", function: "interprets profile and account requests" },
  "creator-account-service": { name: "Orbit", role: "SPECIALIST", function: "reads and updates creator profile details" },
  "creator-template-tools": { name: "Stencil", role: "SPECIALIST", function: "manages email templates and signatures" },
  "profile-bio-writer": { name: "Voice", role: "SPECIALIST", function: "writes creator bios" },
  "pulse-specialist": { name: "Pulse", role: "SPECIALIST", function: "interprets creator commercial performance" },
  "maven-specialist": { name: "Maven", role: "SPECIALIST", function: "analyzes brand deals and prepares negotiation drafts" },
  "radar-specialist": { name: "Radar", role: "SPECIALIST", function: "discovers and evaluates WeCollably campaigns" },
  "affiliate-specialist": { name: "Link", role: "SPECIALIST", function: "answers affiliate questions" },
  "creator-affiliate-tools": { name: "Ledger", role: "SPECIALIST", function: "checks affiliate account data" },
  "creator-writing-manager": { name: "Reach", role: "MANAGER", function: "coordinates authorized brand outreach" },
  "pitch-writer": { name: "Draft", role: "SPECIALIST", function: "writes brand pitches" },
  "brand-intelligence-manager": { name: "Scout", role: "MANAGER", function: "searches the brand directory" },
  "brand-enrichment-specialist": { name: "Beacon", role: "SPECIALIST", function: "researches current brand information" },
  "inbox-classifier": { name: "Lens", role: "SPECIALIST", function: "classifies messages and reply risks" },
  "inbox-operations-manager": { name: "Thread", role: "MANAGER", function: "coordinates account-scoped inbox workflows" },
  "follow-up-operations-manager": { name: "Echo", role: "MANAGER", function: "coordinates eligible creator follow-up drafts" },
  "follow-up-writer": { name: "Nudge", role: "SPECIALIST", function: "writes follow-up drafts" },
  "reply-draft-assistant": { name: "Compose", role: "SPECIALIST", function: "drafts inbox replies" },
  "platform-knowledge-service": { name: "Atlas", role: "SPECIALIST", function: "retrieves published platform guides" },
  "platform-marketing-writer": { name: "Broadcast", role: "SPECIALIST", function: "writes platform email drafts" },
  "template-content-writer": { name: "Quill", role: "SPECIALIST", function: "writes email templates" },
  "email-signature-designer": { name: "Signet", role: "SPECIALIST", function: "designs creator email signatures" },
  "workflow:max-inbox-auto-index": { name: "Cache", role: "WORKFLOW", function: "prepares inbox data for reliable search" },
  "workflow:inbox-auto-categorize": { name: "Prism", role: "WORKFLOW", function: "keeps conversation categories accurate as messages change" },
}

export function aiAgentDisplayName(agentId: string, fallback = "WeCollably Agent") {
  return AI_AGENT_DISPLAY_IDENTITIES[agentId]?.name || fallback
}

export function aiAgentAvatar(agentId: string): AiAgentAvatarIdentity {
  const known = AI_AGENT_AVATAR_IDENTITIES[agentId]
  if (known) return known
  const name = aiAgentDisplayName(agentId, agentId.replaceAll("-", " "))
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "AI"
  return { initials, palette: "violet" }
}

export function aiAgentFunction(agentId: string, fallback = "team task") {
  return AI_AGENT_DISPLAY_IDENTITIES[agentId]?.function || fallback
}

export function aiAgentType(kind: string) {
  if (kind === "manager" || kind === "General Manager") return "Manager"
  if (kind === "department_manager" || kind === "Department Manager") return "Department Manager"
  if (kind === "specialist" || kind === "Specialist") return "Specialist"
  if (kind === "workflow" || kind === "Workflow Service") return "Workflow"
  return "Agent"
}

export function aiCollabRoleLabel(role: string) {
  if (role === "LEAD") return "Lead Collab"
  if (role === "MANAGER") return "Manager Collab"
  if (role === "SPECIALIST") return "Specialist Collab"
  if (role === "WORKFLOW") return "Workflow Agent"
  return "Collab"
}
