import { useCallback, useEffect, useState } from "react"
import { getAdminAiTeamCatalog, type AiTeamAdminCatalog } from "../../../lib/api"

export function useAiTeamAdminCatalog() {
  const [catalog, setCatalog] = useState<AiTeamAdminCatalog | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const reload = useCallback(() => {
    setLoading(true)
    setError("")
    return getAdminAiTeamCatalog()
      .then(setCatalog)
      .catch((cause: any) => setError(cause?.message || "Could not load AI Team configuration."))
      .finally(() => setLoading(false))
  }, [])
  useEffect(() => { void reload() }, [reload])
  return { catalog, loading, error, reload }
}

export function agentColor(id: string) {
  const colors = ["from-[#5e51a8] to-[#9b78bd]", "from-[#297b83] to-[#60b8ae]", "from-[#b35b80] to-[#e295a8]", "from-[#bd7529] to-[#edb46b]"]
  let hash = 0
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return colors[hash % colors.length]
}

const collabAvatarColors = {
  violet: "from-[#5e51a8] to-[#9b78bd]",
  teal: "from-[#297b83] to-[#60b8ae]",
  rose: "from-[#b35b80] to-[#e295a8]",
  amber: "from-[#bd7529] to-[#edb46b]",
} as const

export function avatarAgent(agent: { id?: string; initials?: string; collabIdentity?: { avatar?: { initials?: string; palette?: keyof typeof collabAvatarColors } } } | null | undefined) {
  const id = agent?.id || "manager"
  const palette = agent?.collabIdentity?.avatar?.palette
  return {
    id,
    initials: agent?.collabIdentity?.avatar?.initials || agent?.initials || id.slice(0, 2).toUpperCase(),
    color: palette ? collabAvatarColors[palette] : agentColor(id),
  }
}

export function statusForCalls(calls: number, failures: number): "Active" | "Idle" | "Degraded" {
  if (calls === 0) return "Idle"
  return failures / calls >= 0.2 ? "Degraded" : "Active"
}

export function statusLabel(status: string) {
  return status ? status[0].toUpperCase() + status.slice(1) : "Unknown"
}
