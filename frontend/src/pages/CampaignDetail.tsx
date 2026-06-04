import { useEffect, useState } from "react"
import { useParams, Link } from "react-router-dom"
import {
  Megaphone, ArrowLeft, Play, Pause, Trash2, Mail, Repeat, Calendar, FileText,
  CheckCircle2, AlertCircle,
} from "lucide-react"
import Toast from "../components/Toast"
import {
  getCampaign, launchCampaign, pauseCampaign, resumeCampaignAction, deleteCampaign,
  type CampaignDetail,
} from "../lib/api"

function fmtDate(iso?: string | null): string {
  if (!iso) return "—"
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })
}

export default function CampaignDetailPage() {
  const { id } = useParams<{ id: string }>()
  const [c, setC] = useState<CampaignDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [toast, setToast] = useState<{ type: "success" | "error" | "info"; message: string } | null>(null)

  useEffect(() => {
    if (!id) return
    let alive = true
    getCampaign(id)
      .then((r) => alive && setC(r))
      .catch((e) => alive && setErr(e?.message || "Failed to load"))
      .finally(() => alive && setLoading(false))
    return () => { alive = false }
  }, [id])

  async function handleAction(action: "launch" | "pause" | "resume" | "delete") {
    if (!id) return
    setBusy(true)
    try {
      if (action === "launch") {
        const u = await launchCampaign(id); setC(u)
        setToast({ type: "success", message: "Campaign launched" })
      } else if (action === "pause") {
        const u = await pauseCampaign(id); setC(u)
        setToast({ type: "success", message: "Campaign paused" })
      } else if (action === "resume") {
        const u = await resumeCampaignAction(id); setC(u)
        setToast({ type: "success", message: "Campaign resumed" })
      } else if (action === "delete") {
        if (!confirm("Delete this campaign? Drafts are removed; active/paused are archived.")) return
        await deleteCampaign(id)
        setToast({ type: "success", message: "Done" })
        setTimeout(() => { window.location.href = "/campaigns" }, 500)
      }
    } catch (e: any) {
      setToast({ type: "error", message: e?.message || "Action failed" })
    } finally {
      setBusy(false)
    }
  }

  if (loading) return <p className="p-8 text-sm text-[#64748b]">Loading…</p>
  if (err)     return <p className="p-8 text-sm text-red-500">{err}</p>
  if (!c)      return null

  const totalBrands = c.brandIds.length
  const sentCount = c.queue.filter((q) => q.status === "sent" || q.status === "replied" || q.status === "completed").length

  return (
    <main className="flex flex-col w-full px-4 lg:px-10 pb-10">
      <div className="mt-10 flex items-center gap-3 flex-wrap">
        <Link to="/campaigns" className="w-9 h-9 rounded-full hover:bg-[#f0f2f6] flex items-center justify-center text-[#64748b]">
          <ArrowLeft size={16} />
        </Link>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <Megaphone size={18} className="text-[#5e51a8]" />
            <h1 className="text-lg font-bold text-[#2f2b54] truncate">{c.name}</h1>
            <span className={`text-[10px] font-bold rounded-full px-2 py-0.5 uppercase tracking-wider ${
              c.status === "active"    ? "bg-emerald-100 text-emerald-700 border border-emerald-200" :
              c.status === "paused"    ? "bg-amber-100 text-amber-700 border border-amber-200" :
              c.status === "draft"     ? "bg-[#f0f2f6] text-[#64748b] border border-[#e6e8ec]" :
              c.status === "completed" ? "bg-[#f0eaff] text-[#5e51a8] border border-[#e9e3ff]" :
                                          "bg-[#f8f9fb] text-[#98a2b3] border border-[#e6e8ec]"
            }`}>{c.status}</span>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {c.status === "draft" && (
            <button onClick={() => handleAction("launch")} disabled={busy}
              className="h-10 px-4 rounded-full gradient-brand text-white text-sm font-bold inline-flex items-center gap-2 hover:opacity-90 disabled:opacity-50">
              <Play size={14} /> Launch
            </button>
          )}
          {c.status === "active" && (
            <button onClick={() => handleAction("pause")} disabled={busy}
              className="h-10 px-4 rounded-full border border-[#e6e8ec] text-sm font-bold text-[#2f2b54] hover:bg-[#f0f2f6] inline-flex items-center gap-2">
              <Pause size={14} /> Pause
            </button>
          )}
          {c.status === "paused" && (
            <button onClick={() => handleAction("resume")} disabled={busy}
              className="h-10 px-4 rounded-full gradient-brand text-white text-sm font-bold inline-flex items-center gap-2 hover:opacity-90 disabled:opacity-50">
              <Play size={14} /> Resume
            </button>
          )}
          <button onClick={() => handleAction("delete")} disabled={busy}
            className="h-10 w-10 rounded-full border border-[#e6e8ec] text-[#64748b] hover:text-red-500 hover:border-red-200 hover:bg-red-50 inline-flex items-center justify-center">
            <Trash2 size={14} />
          </button>
        </div>
      </div>

      {/* Scheduler not active yet */}
      {c.status === "active" && (
        <div className="mt-6 rounded-2xl border border-amber-200 bg-amber-50 p-4 flex items-start gap-3 text-sm text-amber-900">
          <AlertCircle size={16} className="shrink-0 mt-0.5" />
          <div>
            <strong>Heads up:</strong> the automatic scheduler isn't wired yet — the campaign
            is saved as active, but actual sends will start once we ship the scheduler job.
            Until then, you can pause/resume/edit the config here.
          </div>
        </div>
      )}

      <div className="mt-6 grid grid-cols-2 sm:grid-cols-4 gap-3">
        <StatTile label="Brands"        value={String(totalBrands)} icon={<Mail size={14} />} />
        <StatTile label="Sent"          value={`${sentCount}/${totalBrands}`} icon={<CheckCircle2 size={14} />} />
        <StatTile label="Replies"       value={String(c.stats.totalReplied)} icon={<Mail size={14} />} />
        <StatTile label="Contacts/week" value={String(c.schedule.contactsPerWeek)} icon={<Calendar size={14} />} hint="Initial only — follow-ups don't count" />
      </div>

      <div className="mt-4 grid grid-cols-1 lg:grid-cols-2 gap-3">
        <InfoCard icon={<FileText size={14} />} title="Initial template">
          <code className="text-xs text-[#64748b]">{c.initialTemplateId}</code>
        </InfoCard>
        <InfoCard icon={<Repeat size={14} />} title="Follow-ups">
          {c.followup.enabled ? (
            <div className="text-xs text-[#64748b]">
              {c.followup.templateIds.length} step{c.followup.templateIds.length === 1 ? "" : "s"} ·
              {" "}{c.followup.delayDays}d delay
            </div>
          ) : (
            <span className="text-xs text-[#98a2b3]">Off</span>
          )}
        </InfoCard>
        <InfoCard icon={<Calendar size={14} />} title="Schedule">
          <div className="text-xs text-[#64748b]">
            {c.schedule.contactsPerWeek}/week · starts {fmtDate(c.schedule.startDate)}
          </div>
          <div className="text-[11px] text-[#98a2b3] mt-1">
            Days: {c.schedule.sendDays.map((d) => "SMTWTFS"[d]).join(" ")}
          </div>
        </InfoCard>
        <InfoCard icon={<CheckCircle2 size={14} />} title="Stops">
          {c.stops.onReplyCount ? (
            <div className="text-xs text-[#64748b]">Pause at {c.stops.onReplyCount} replies</div>
          ) : (
            <span className="text-xs text-[#98a2b3]">When all sent</span>
          )}
        </InfoCard>
      </div>

      <Toast open={!!toast} type={toast?.type} message={toast?.message || ""} onClose={() => setToast(null)} />
    </main>
  )
}

function StatTile({ label, value, icon, hint }: { label: string; value: string; icon: React.ReactNode; hint?: string }) {
  return (
    <div className="rounded-2xl border border-[#e6e8ec] bg-white p-4">
      <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider font-bold text-[#98a2b3]">
        {icon} {label}
      </div>
      <div className="text-lg font-bold text-[#2f2b54] tabular-nums mt-1">{value}</div>
      {hint && <div className="text-[10px] text-[#98a2b3] mt-0.5">{hint}</div>}
    </div>
  )
}

function InfoCard({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-[#e6e8ec] bg-white p-4">
      <div className="text-[10px] uppercase tracking-wider font-bold text-[#98a2b3] flex items-center gap-1.5 mb-2">
        {icon} {title}
      </div>
      {children}
    </div>
  )
}
