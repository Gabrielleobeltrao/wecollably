import { useCallback, useEffect, useState } from "react"
import { Link, useNavigate, useParams } from "react-router-dom"
import { ArrowLeft } from "lucide-react"
import Toast from "../components/Toast"
import ConfirmDialog from "../components/ConfirmDialog"
import CampaignNew from "./CampaignNew"
import { RunningCampaignDashboard } from "./Campaigns"
import {
  deleteCampaign, getCampaign, launchCampaign, pauseCampaign, resumeCampaignAction,
  type CampaignDetail as CampaignDetailType,
} from "../lib/api"

export default function CampaignDetailPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const [campaign, setCampaign] = useState<CampaignDetailType | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [configOpen, setConfigOpen] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [toast, setToast] = useState<{ type: "success" | "error" | "info"; message: string } | null>(null)

  const refresh = useCallback(async () => {
    if (!id) return
    const result = await getCampaign(id)
    setCampaign(result)
    return result
  }, [id])

  useEffect(() => {
    let alive = true
    setLoading(true)
    setError(null)
    if (!id) {
      setError("Campaign not found")
      setLoading(false)
      return
    }
    getCampaign(id)
      .then((result) => alive && setCampaign(result))
      .catch((e: any) => alive && setError(e?.message || "Could not load this campaign"))
      .finally(() => alive && setLoading(false))
    return () => { alive = false }
  }, [id])

  async function handleAction(action: "launch" | "pause" | "resume" | "delete") {
    if (!id) return
    if (action === "delete") {
      setConfirmDelete(true)
      return
    }
    setBusy(true)
    try {
      const updated = action === "launch" ? await launchCampaign(id)
        : action === "pause" ? await pauseCampaign(id)
        : await resumeCampaignAction(id)
      setCampaign(updated)
      setToast({ type: "success", message: action === "launch" ? "Campaign launched" : action === "pause" ? "Campaign paused" : "Campaign resumed" })
    } catch (e: any) {
      setToast({ type: "error", message: e?.message || "Campaign action failed" })
    } finally {
      setBusy(false)
    }
  }

  async function confirmRemoveCampaign() {
    if (!id) return
    setBusy(true)
    try {
      await deleteCampaign(id)
      setConfirmDelete(false)
      navigate("/campaigns", { replace: true })
    } catch (e: any) {
      setToast({ type: "error", message: e?.message || "Could not remove campaign" })
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="flex w-full flex-col px-4 pb-10 lg:px-10">
      <div className="mt-8">
        <Link to="/campaigns" className="inline-flex h-9 items-center gap-2 rounded-full border border-[#e6e8ec] px-3 text-xs font-bold text-[#64748b] transition hover:bg-[#f0f2f6]">
          <ArrowLeft size={13} /> All campaigns
        </Link>
      </div>

      {loading && <div className="mt-6 rounded-2xl border border-[#e6e8ec] bg-white p-6 text-sm text-[#64748b]">Loading campaign…</div>}
      {!loading && error && <div role="alert" className="mt-6 rounded-2xl border border-red-100 bg-red-50 p-4 text-sm text-red-700">{error}</div>}
      {!loading && campaign && (
        <RunningCampaignDashboard
          campaign={campaign}
          busy={busy}
          onAction={handleAction}
          onCampaignChange={setCampaign}
          onConfigure={() => setConfigOpen(true)}
        />
      )}

      {confirmDelete && campaign && (
        <ConfirmDialog
          open
          title={campaign.status === "draft" || campaign.status === "archived" ? "Delete this campaign?" : "Stop and archive this campaign?"}
          description={campaign.status === "draft" || campaign.status === "archived"
            ? "This campaign will be removed permanently."
            : "This campaign will stop sending and move to your archive. Existing conversations remain in your inbox."}
          note={campaign.status === "draft" || campaign.status === "archived" ? "This cannot be undone." : "Replies will continue arriving in your inbox."}
          confirmLabel={busy ? "Updating…" : campaign.status === "draft" || campaign.status === "archived" ? "Delete campaign" : "Stop and archive"}
          cancelLabel="Keep campaign"
          busy={busy}
          onCancel={() => { if (!busy) setConfirmDelete(false) }}
          onConfirm={confirmRemoveCampaign}
        />
      )}

      {configOpen && campaign && (
        <CampaignNew
          key={campaign._id}
          modal
          campaignId={campaign._id}
          onClose={() => setConfigOpen(false)}
          onSaved={async () => {
            setConfigOpen(false)
            try { await refresh() } catch (e: any) {
              setToast({ type: "error", message: e?.message || "Could not refresh campaign" })
            }
          }}
        />
      )}

      <Toast open={!!toast} type={toast?.type} message={toast?.message || ""} onClose={() => setToast(null)} />
    </main>
  )
}
