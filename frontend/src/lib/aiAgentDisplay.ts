export type AiAgentDisplayIdentity = { name: string; function: string }

/** User-facing names shown in Manager activity. These are display aliases only. */
export const AI_AGENT_DISPLAY_IDENTITIES: Record<string, AiAgentDisplayIdentity> = {
  "general-manager": { name: "Nina", function: "routes your request" },
  "creator-account-manager": { name: "Sofia", function: "handles account questions" },
  "creator-account-service": { name: "Ravi", function: "reads and updates profile details" },
  "profile-bio-writer": { name: "Maya", function: "writes creator bios" },
  "affiliate-specialist": { name: "Luca", function: "answers affiliate questions" },
  "creator-affiliate-tools": { name: "Iris", function: "checks affiliate account data" },
  "creator-writing-manager": { name: "Lia", function: "prepares pitch context" },
  "pitch-writer": { name: "Theo", function: "writes brand pitches" },
  "brand-intelligence-manager": { name: "Clara", function: "finds matching brands" },
  "brand-enrichment-specialist": { name: "Noah", function: "researches brand information" },
  "inbox-classifier": { name: "Bia", function: "classifies messages and reply risks" },
  "inbox-operations-manager": { name: "Davi", function: "handles inbox workflows" },
  "follow-up-writer": { name: "Elena", function: "writes follow-up drafts" },
  "reply-draft-assistant": { name: "Caio", function: "drafts email replies" },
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
