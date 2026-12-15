export type AiAgentDisplayIdentity = { name: string; function: string; role: "LEAD" | "MANAGER" | "SPECIALIST" }

/** Fallback identities for local UI previews and older responses without catalog metadata. */
export const AI_AGENT_DISPLAY_IDENTITIES: Record<string, AiAgentDisplayIdentity> = {
  "general-manager": { name: "Hub", role: "LEAD", function: "routes requests across the enabled Collabs" },
  "creator-account-manager": { name: "Sofia", role: "MANAGER", function: "interprets profile and account requests" },
  "creator-account-service": { name: "Ravi", role: "SPECIALIST", function: "reads and updates creator profile details" },
  "creator-template-tools": { name: "Tessa", role: "SPECIALIST", function: "manages email templates and signatures" },
  "profile-bio-writer": { name: "Maya", role: "SPECIALIST", function: "writes creator bios" },
  "affiliate-specialist": { name: "Luca", role: "SPECIALIST", function: "answers affiliate questions" },
  "creator-affiliate-tools": { name: "Iris", role: "SPECIALIST", function: "checks affiliate account data" },
  "creator-writing-manager": { name: "Lia", role: "MANAGER", function: "coordinates authorized brand outreach" },
  "pitch-writer": { name: "Theo", role: "SPECIALIST", function: "writes brand pitches" },
  "brand-intelligence-manager": { name: "Clara", role: "SPECIALIST", function: "searches the brand directory" },
  "brand-enrichment-specialist": { name: "Noah", role: "SPECIALIST", function: "researches current brand information" },
  "inbox-classifier": { name: "Bia", role: "SPECIALIST", function: "classifies messages and reply risks" },
  "inbox-operations-manager": { name: "Davi", role: "MANAGER", function: "coordinates account-scoped inbox workflows" },
  "follow-up-writer": { name: "Elena", role: "SPECIALIST", function: "writes follow-up drafts" },
  "reply-draft-assistant": { name: "Caio", role: "SPECIALIST", function: "drafts inbox replies" },
  "platform-knowledge-service": { name: "Nico", role: "SPECIALIST", function: "retrieves published platform guides" },
  "platform-marketing-writer": { name: "Milo", role: "SPECIALIST", function: "writes platform email drafts" },
  "template-content-writer": { name: "Luna", role: "SPECIALIST", function: "writes email templates and signatures" },
}

export function aiAgentDisplayName(agentId: string, fallback = "WeCollably Agent") {
  return AI_AGENT_DISPLAY_IDENTITIES[agentId]?.name || fallback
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
  return "Collab"
}
