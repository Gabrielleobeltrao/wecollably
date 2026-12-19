import { useOutletContext } from "react-router-dom"
import Brands from "./Brands"
import type { TalentWorkspaceOverview } from "../lib/api"

export default function TalentBrandsPage() {
  const { workspace } = useOutletContext<{ workspace: TalentWorkspaceOverview }>()
  const creators = workspace.manager?.status === "active" ? (workspace.manager.creators || []).map((row) => row.creator) : []
  return <div className="min-h-full"><Brands talentCreators={creators} /></div>
}
