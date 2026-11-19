import { useEffect, useMemo, useState } from "react"
import { Link, useNavigate, useSearchParams } from "react-router-dom"
import {
  Megaphone, Clock, Play, Pause, CheckCircle2, Mail, Inbox, AlertCircle, Sparkles,
  Search as SearchIcon, X, Repeat,
} from "lucide-react"
import {
  listCampaigns, getCampaign,
  type CampaignDetail, type CampaignEvent, type CampaignEventKind,
} from "../lib/api"

const KIND_CONFIG: Record<CampaignEventKind, { icon: React.ReactNode; color: string; bg: string; label: string }> = {
  created:   { icon: <Sparkles size={14} />,    color: "text-[#5e51a8]",   bg: "bg-[#f0eaff]",   label: "Created" },
  launched:  { icon: <Play size={14} />,        color: "text-emerald-700", bg: "bg-emerald-50",  label: "Launched" },
  paused:    { icon: <Pause size={14} />,       color: "text-amber-700",   bg: "bg-amber-50",    label: "Paused" },
  resumed:   { icon: <Play size={14} />,        color: "text-emerald-700", bg: "bg-emerald-50",  label: "Resumed" },
  completed: { icon: <CheckCircle2 size={14} />, color: "text-[#5e51a8]",   bg: "bg-[#f0eaff]",   label: "Completed" },
  sent:      { icon: <Mail size={14} />,        color: "text-[#5e51a8]",   bg: "bg-[#f0eaff]",   label: "Sent" },
  reply:     { icon: <Inbox size={14} />,       color: "text-[#bf2d99]",   bg: "bg-[#fff1f8]",   label: "Reply" },
  skipped:   { icon: <AlertCircle size={14} />, color: "text-[#98a2b3]",   bg: "bg-[#f0f2f6]",   label: "Skipped" },
  swapped:   { icon: <Repeat size={14} />, color: "text-[#bf2d99]", bg: "bg-[#fdf2fa]", label: "Contact updated" },
  contact_paused:  { icon: <Pause size={14} />, color: "text-amber-700", bg: "bg-amber-50", label: "Contact paused" },
  contact_resumed: { icon: <Play size={14} />, color: "text-emerald-700", bg: "bg-emerald-50", label: "Contact resumed" },
  contacts_paused:  { icon: <Pause size={14} />, color: "text-amber-700", bg: "bg-amber-50", label: "All contacts paused" },
  contacts_resumed: { icon: <Play size={14} />, color: "text-emerald-700", bg: "bg-emerald-50", label: "All contacts resumed" },
  contact_removed: { icon: <X size={14} />, color: "text-red-600", bg: "bg-red-50", label: "Contact removed" },
  contact_added:   { icon: <Sparkles size={14} />, color: "text-[#5e51a8]", bg: "bg-[#f0eaff]", label: "Contact added" },
}

const KIND_LIST: CampaignEventKind[] = ["created", "launched", "paused", "resumed", "completed", "sent", "reply", "skipped", "swapped", "contact_paused", "contact_resumed", "contact_removed", "contact_added", "contacts_paused", "contacts_resumed"]

// Mascara qualquer email-like substring numa string. Eventos do backend trazem
// emails completos embutidos no text/detail (ex: "Sent to BrandX"
// detail="jo***@brand.com"); aqui escondemos pra UX consistente com o resto
// da app (que sempre mascara contatos de brands).
const EMAIL_RE = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g
function maskEmail(email: string): string {
  if (!email.includes("@")) return "***"
  const [local, domain] = email.split("@")
  const visible = local.length > 2 ? local.slice(0, 2) : local.slice(0, 1)
  return `${visible}***@${domain}`
}
function maskEmailsInText(s: string | null | undefined): string {
  if (!s) return ""
  return s.replace(EMAIL_RE, (m) => maskEmail(m))
}

function fmtLongDate(iso: string): string {
  const d = new Date(iso)
  return d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" }) +
    " · " + d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })
}

function dayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

export default function CampaignLogs() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const campaignId = searchParams.get("campaign")
  const [campaign, setCampaign] = useState<CampaignDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)
  const [query, setQuery] = useState("")
  const [activeKinds, setActiveKinds] = useState<Set<CampaignEventKind>>(new Set())

  useEffect(() => {
    let alive = true
    setLoading(true)
    listCampaigns()
      .then(async (items) => {
        if (!alive) return
        const order: Record<string, number> = {
          active: 0, paused: 1, draft: 2, completed: 3, archived: 4,
        }
        const sorted = [...items].sort((a, b) =>
          (order[a.status] ?? 99) - (order[b.status] ?? 99),
        )
        const top = campaignId
          ? items.find((item) => item._id === campaignId)
          : sorted[0]
        if (!top) {
          if (alive) {
            setCampaign(null)
            setErr(campaignId ? "Campaign not found." : null)
            setLoading(false)
          }
          return
        }
        try {
          const detail = await getCampaign(top._id)
          if (alive) setCampaign(detail)
        } catch (e: any) {
          if (alive) setErr(e?.message || "Failed to load campaign")
        }
      })
      .catch((e) => alive && setErr(e?.message || "Failed to load"))
      .finally(() => alive && setLoading(false))
    return () => { alive = false }
  }, [campaignId])

  // Filtra + agrupa por dia
  const events: CampaignEvent[] = campaign?.events || []
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return [...events]
      .filter((e) => {
        if (activeKinds.size > 0 && !activeKinds.has(e.kind)) return false
        if (!q) return true
        // Hay inclui versão mascarada (= o que o user vê) E raw (pra ainda
        // permitir busca por domínio completo se quiser)
        const txt = `${e.text} ${e.detail || ""}`
        const hay = `${txt} ${maskEmailsInText(txt)} ${KIND_CONFIG[e.kind]?.label || e.kind}`.toLowerCase()
        return hay.includes(q)
      })
      .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
  }, [events, query, activeKinds])

  // Agrupa eventos por dia pra dar headers de seção
  const grouped = useMemo(() => {
    const groups: Array<{ day: string; label: string; items: CampaignEvent[] }> = []
    const today = dayKey(new Date())
    const yesterday = (() => {
      const d = new Date(); d.setDate(d.getDate() - 1); return dayKey(d)
    })()
    let currentKey = ""
    for (const e of filtered) {
      const d = new Date(e.at)
      const k = dayKey(d)
      if (k !== currentKey) {
        currentKey = k
        const label = k === today ? "Today"
          : k === yesterday ? "Yesterday"
          : d.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" })
        groups.push({ day: k, label, items: [] })
      }
      groups[groups.length - 1].items.push(e)
    }
    return groups
  }, [filtered])

  // Contadores por kind pra mostrar nos filtros
  const counts = useMemo(() => {
    const map = new Map<CampaignEventKind, number>()
    for (const e of events) map.set(e.kind, (map.get(e.kind) || 0) + 1)
    return map
  }, [events])

  function toggleKind(k: CampaignEventKind) {
    setActiveKinds((prev) => {
      const next = new Set(prev)
      if (next.has(k)) next.delete(k); else next.add(k)
      return next
    })
  }
  function clearFilters() {
    setActiveKinds(new Set())
    setQuery("")
  }
  const filtering = activeKinds.size > 0 || !!query.trim()

  return (
    <main className="flex flex-col w-full px-4 lg:px-10 pb-10">
      {/* Header — segue padrão da Configure page */}
      <div className="mt-10 flex items-center gap-3 flex-wrap">
        <div className="w-9 h-9 rounded-full bg-[#f0eaff] text-[#5e51a8] flex items-center justify-center shrink-0">
          <Clock size={16} />
        </div>
        <div className="flex-1 min-w-0">
          <h1 className="text-lg font-bold text-[#2f2b54] flex items-center gap-2 truncate">
            <Megaphone size={18} className="text-[#5e51a8]" /> {campaign?.name ? `${campaign.name} log` : "Campaign log"}
          </h1>
          <p className="text-xs text-[#64748b] mt-1">
            Full history of events: launches, pauses, sends, replies, skips. Append-only.
          </p>
        </div>
        <Link
          to="/campaigns"
          className="h-10 px-4 rounded-full border border-[#e6e8ec] text-sm font-bold text-[#64748b] hover:bg-[#f0f2f6] inline-flex items-center"
        >
          Back to dashboard
        </Link>
      </div>

      {/* Loading / Error */}
      {loading && <p className="mt-8 text-sm text-[#64748b] text-center py-12">Loading…</p>}
      {err && (
        <div className="mt-6 rounded-2xl border border-red-100 bg-red-50 p-4 text-sm text-red-700">{err}</div>
      )}
      {!loading && !err && !campaign && (
        <div className="mt-8 rounded-2xl border-2 border-dashed border-[#e6e8ec] bg-[#fafbfc] p-8 text-center">
          <p className="text-sm text-[#64748b]">No campaign yet. Start one to see its activity here.</p>
          <button
            onClick={() => navigate("/campaigns")}
            className="mt-4 text-xs font-bold text-[#5e51a8] hover:underline"
          >
            → Go to campaigns
          </button>
        </div>
      )}

      {!loading && campaign && (
        <>
          {/* Toolbar: search + kind filters */}
          <div className="mt-6 flex flex-col gap-3">
            <div className="flex items-center gap-3 flex-wrap">
              <div className="relative flex-1 min-w-[200px]">
                <SearchIcon size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#98a2b3]" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search events…"
                  className="w-full h-10 pl-9 pr-9 rounded-full border border-[#e6e8ec] bg-white text-sm text-[#2f2b54] focus:outline-none focus:border-[#5e51a8]/40 focus:ring-2 focus:ring-[#5e51a8]/10"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery("")}
                    className="absolute right-2 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full hover:bg-[#f0f2f6] flex items-center justify-center text-[#98a2b3]"
                    aria-label="Clear search"
                  >
                    <X size={12} />
                  </button>
                )}
              </div>
              <span className="text-xs text-[#98a2b3] tabular-nums shrink-0">
                {filtered.length} of {events.length} events
              </span>
              {filtering && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="text-[11px] font-bold text-[#5e51a8] hover:underline shrink-0"
                >
                  Clear filters
                </button>
              )}
            </div>
            {/* Kind chips */}
            <div className="flex items-center gap-1.5 flex-wrap">
              {KIND_LIST.map((k) => {
                const cfg = KIND_CONFIG[k]
                const count = counts.get(k) || 0
                const active = activeKinds.has(k)
                const isDim = !active && count === 0
                return (
                  <button
                    key={k}
                    type="button"
                    onClick={() => count > 0 && toggleKind(k)}
                    disabled={isDim}
                    className={`h-7 px-3 rounded-full text-[11px] font-bold inline-flex items-center gap-1.5 transition ${
                      active
                        ? `${cfg.bg} ${cfg.color} ring-2 ring-current/20`
                        : isDim
                          ? "bg-[#fafbfc] text-[#cbd5e1] cursor-not-allowed"
                          : "bg-white border border-[#e6e8ec] text-[#64748b] hover:border-[#5e51a8]/40 hover:text-[#5e51a8]"
                    }`}
                  >
                    <span className={active ? "" : cfg.color}>{cfg.icon}</span>
                    {cfg.label}
                    <span className="text-[10px] tabular-nums opacity-70">{count}</span>
                  </button>
                )
              })}
            </div>
          </div>

          {/* Timeline */}
          <section className="mt-6">
            {events.length === 0 ? (
              <div className="rounded-2xl border-2 border-dashed border-[#e6e8ec] bg-[#fafbfc] p-12 text-center">
                <Clock size={28} className="mx-auto text-[#cbd5e1]" />
                <p className="mt-3 text-sm text-[#64748b]">No events yet.</p>
                <p className="mt-1 text-[11px] text-[#98a2b3]">
                  Status changes and sends will be logged here automatically.
                </p>
              </div>
            ) : filtered.length === 0 ? (
              <div className="rounded-2xl border border-[#e6e8ec] bg-white p-8 text-center">
                <p className="text-sm text-[#64748b]">No events match your filters.</p>
                <button
                  type="button"
                  onClick={clearFilters}
                  className="mt-2 text-xs font-bold text-[#5e51a8] hover:underline"
                >
                  Clear filters
                </button>
              </div>
            ) : (
              <div className="flex flex-col gap-5">
                {grouped.map((g) => (
                  <div key={g.day}>
                    <div className="text-[10px] font-bold text-[#98a2b3] uppercase tracking-wider mb-2 sticky top-0 bg-[#fafbfc] py-1 z-10">
                      {g.label} <span className="text-[#cbd5e1] font-normal normal-case">· {g.items.length} event{g.items.length === 1 ? "" : "s"}</span>
                    </div>
                    <ul className="rounded-2xl border border-[#e6e8ec] bg-white divide-y divide-[#f0f2f6] overflow-hidden">
                      {g.items.map((e, i) => {
                        const cfg = KIND_CONFIG[e.kind] || KIND_CONFIG.created
                        return (
                          <li key={i} className="flex items-center gap-3 px-4 py-3 hover:bg-[#fafbfc] transition">
                            <span className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${cfg.bg} ${cfg.color}`}>
                              {cfg.icon}
                            </span>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-baseline gap-2 flex-wrap">
                                <span className="text-sm font-semibold text-[#2f2b54]">{maskEmailsInText(e.text)}</span>
                                <span className={`text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ${cfg.bg} ${cfg.color}`}>
                                  {cfg.label}
                                </span>
                              </div>
                              {e.detail && (
                                <div className="text-[11px] text-[#64748b] mt-0.5 truncate">{maskEmailsInText(e.detail)}</div>
                              )}
                            </div>
                            <time className="text-[10px] text-[#98a2b3] tabular-nums shrink-0 text-right" dateTime={e.at}>
                              {fmtLongDate(e.at)}
                            </time>
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </main>
  )
}
