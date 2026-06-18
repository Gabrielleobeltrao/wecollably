import { useEffect, useRef, useState } from "react"
import { useNavigate } from "react-router-dom"
import {
  X, Search as SearchIcon, ChevronLeft, ChevronRight, CheckCircle2, AlertCircle,
  Mail, MapPin, Phone, MessageCircle, Send, Inbox as InboxIcon, FileText, RefreshCw,
  User as UserIcon, Settings, Plus, Trash2, Clock, Gift,
  Megaphone, AlertTriangle, Instagram, Youtube, Building2,
} from "lucide-react"
import Portal from "../components/Portal"
import Toast from "../components/Toast"
import {
  isAdmin,
  listAdminUsers, getAdminUser, updateAdminUser, getAdminConversation,
  toPublicUrl, planLabel,
  type AdminUserRow, type AdminUserDetail, type AdminTemplate, type AdminConversationView,
} from "../lib/api"

type Tab = "account" | "templates" | "inbox" | "settings"

function useDebounced<T>(value: T, delay = 300): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const id = setTimeout(() => setV(value), delay)
    return () => clearTimeout(id)
  }, [value, delay])
  return v
}

function fmt(iso?: string) {
  if (!iso) return "—"
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })
}

export default function AdmUsers() {
  const navigate = useNavigate()

  // List state
  const [q, setQ] = useState("")
  const debouncedQ = useDebounced(q, 300)
  const [role, setRole] = useState<"" | "Creator" | "Adm">("")
  // "gifted" é filtro sintético: planGrantedAt != null AND plan != free
  const [plan, setPlan] = useState<"" | "free" | "pro" | "plus" | "max" | "gifted">("")
  const [page, setPage] = useState(1)
  const [perPage, setPerPage] = useState<number>(() => {
    const saved = Number(localStorage.getItem("admUsers.perPage"))
    return [10, 20, 50, 100].includes(saved) ? saved : 20
  })

  const [rows, setRows] = useState<AdminUserRow[]>([])
  const [total, setTotal] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)

  // Detail modal
  const [openId, setOpenId] = useState<string | null>(null)
  const [detail, setDetail] = useState<AdminUserDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [editing, setEditing] = useState<Partial<AdminUserDetail["user"]>>({})
  const [planModalOpen, setPlanModalOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [tab, setTab] = useState<Tab>("account")
  const [editingTemplate, setEditingTemplate] = useState<AdminTemplate | null>(null)
  const [viewConv, setViewConv] = useState<AdminConversationView | null>(null)
  const [viewConvLoading, setViewConvLoading] = useState(false)
  const [toast, setToast] = useState<{ type: "success" | "error" | "info"; message: string } | null>(null)

  async function openConversation(convId: string) {
    try {
      setViewConvLoading(true)
      const d = await getAdminConversation(convId)
      setViewConv(d)
    } catch (e: any) {
      setToast({ type: "error", message: e?.message || "Failed to load conversation" })
    } finally {
      setViewConvLoading(false)
    }
  }

  const listRef = useRef<HTMLDivElement>(null)

  // Gate admin
  useEffect(() => {
    let alive = true
    ;(async () => {
      const ok = await isAdmin().catch(() => false)
      if (!ok && alive) navigate("/HomeCreator", { replace: true })
    })()
    return () => { alive = false }
  }, [navigate])

  useEffect(() => { setPage(1) }, [debouncedQ, role, plan, perPage])
  useEffect(() => { localStorage.setItem("admUsers.perPage", String(perPage)) }, [perPage])

  // Load list
  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        setLoading(true)
        const resp = await listAdminUsers({ q: debouncedQ, role, plan, page, limit: perPage })
        if (!alive) return
        setRows(resp.data)
        setTotal(resp.total)
        setTotalPages(resp.totalPages)
      } catch (e: any) {
        if (alive) setErr(e?.message || "Failed to load")
      } finally {
        if (alive) setLoading(false)
      }
    })()
    return () => { alive = false }
  }, [debouncedQ, role, plan, page, perPage])

  // Load detail when openId changes
  useEffect(() => {
    if (!openId) { setDetail(null); setEditing({}); setTab("account"); return }
    let alive = true
    ;(async () => {
      try {
        setDetailLoading(true)
        const d = await getAdminUser(openId)
        if (!alive) return
        setDetail(d)
        // Nota: `role` propositadamente fora do editing — campo é informativo,
        // não editável pela UI pra evitar promoção acidental pra Adm. Pra mudar
        // role precisa direto no DB ou via endpoint dedicado com confirmação.
        setEditing({
          firstName: d.user.firstName,
          lastName:  d.user.lastName,
          plan:      d.user.plan,
          planExpiresAt: d.user.planExpiresAt || null,
          emailVerified: d.user.emailVerified,
          phone:     d.user.phone,
          country:   d.user.country,
          city:      d.user.city,
          timezone:  d.user.timezone || "",
          address:   {
            street:       d.user.address?.street       || "",
            number:       d.user.address?.number       || "",
            complement:   d.user.address?.complement   || "",
            neighborhood: d.user.address?.neighborhood || "",
            state:        d.user.address?.state        || "",
            zipCode:      d.user.address?.zipCode      || "",
          },
          followupSettings: d.user.followupSettings || {},
          templates:        d.user.templates        || [],
        })
      } catch (e: any) {
        if (alive) setToast({ type: "error", message: e?.message || "Failed to load user" })
      } finally {
        if (alive) setDetailLoading(false)
      }
    })()
    return () => { alive = false }
  }, [openId])

  async function handleSave() {
    if (!openId || !detail) return
    try {
      setSaving(true)
      await updateAdminUser(openId, editing as any)
      setToast({ type: "success", message: "User updated." })
      // refresh detail + list row
      const d = await getAdminUser(openId)
      setDetail(d)
      setRows(prev => prev.map(r =>
        r.id === openId
          ? { ...r, ...d.user, name: d.user.name }
          : r,
      ))
    } catch (e: any) {
      setToast({ type: "error", message: e?.message || "Failed to update" })
    } finally {
      setSaving(false)
    }
  }

  return (
    <main className="flex flex-col w-full px-4 lg:px-10 pb-10">
      {/* Header */}
      <div className="mt-10 flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-lg font-bold text-[#2f2b54]">Users</h1>
          <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-[#f0f2f6] text-[#2f2b54]">
            {total} total
          </span>
        </div>
      </div>

      {/* Toolbar: search + filters */}
      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1 min-w-0">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search name or email…"
            className="w-full h-[40px] pl-10 pr-4 rounded-2xl border-2 border-[#e6e8ec] bg-white text-[#2f2b54] text-sm font-bold placeholder:text-[#98a2b3] focus:outline-none focus:border-[#2f2b54]/40"
          />
          <SearchIcon size={14} className="absolute left-4 top-1/2 -translate-y-1/2 text-[#98a2b3] pointer-events-none" />
        </div>
        <div className="flex items-center gap-2 sm:gap-3">
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as any)}
            className="appearance-none flex-1 sm:flex-none h-[40px] pl-4 pr-9 rounded-2xl border-2 border-[#e6e8ec] bg-white text-[#2f2b54] text-sm font-bold cursor-pointer focus:outline-none"
          >
            <option value="">All roles</option>
            <option value="Creator">Creator</option>
            <option value="Adm">Admin</option>
          </select>
          <select
            value={plan}
            onChange={(e) => setPlan(e.target.value as any)}
            className="appearance-none flex-1 sm:flex-none h-[40px] pl-4 pr-9 rounded-2xl border-2 border-[#e6e8ec] bg-white text-[#2f2b54] text-sm font-bold cursor-pointer focus:outline-none"
          >
            <option value="">All plans</option>
            <option value="free">Free</option>
            <option value="pro">Pro</option>
            <option value="plus">Plus</option>
            <option value="max">Max</option>
            {/* "Gifted" não é um plano — é filtro sintético pra ver só users
                com grant manual do admin. */}
            <option value="gifted">🎁 Gifted (admin grants)</option>
          </select>
        </div>
      </div>

      {/* Table-list */}
      <div ref={listRef} className="mt-6 rounded-2xl border border-[#e6e8ec] bg-white overflow-hidden">
        {loading && rows.length === 0 ? (
          <div className="p-8 text-sm text-[#64748b] text-center">Loading…</div>
        ) : err ? (
          <div className="p-8 text-sm text-red-500 text-center">{err}</div>
        ) : rows.length === 0 ? (
          <div className="p-8 text-sm text-[#64748b] text-center">No users found.</div>
        ) : (
          <ul className="divide-y divide-[#e6e8ec]">
            {rows.map((u) => (
              <li key={u.id}>
                <button
                  onClick={() => setOpenId(u.id)}
                  className="w-full flex items-center gap-3 px-5 py-3 text-left hover:bg-[#f8f9fb] transition"
                >
                  <div className="w-9 h-9 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] flex items-center justify-center text-white text-xs font-bold shrink-0">
                    {(u.name || u.email).charAt(0).toUpperCase()}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-[#2f2b54] truncate">{u.name}</span>
                      {u.role === "Adm" && <Badge text="ADMIN" tone="purple" />}
                      {u.plan !== "free" && <PlanBadge plan={u.plan} />}
                      {/* Ícone de presente quando o plano veio de grant do admin
                          (não Stripe). Mostra ao lado do PlanBadge pra dar
                          contexto rápido — não conta como receita real. */}
                      {u.isGifted && (
                        <span
                          title="Granted by admin — not a paid Stripe subscription"
                          className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-[#f7f3ff] border border-[#e9e3ff] text-[#5e51a8]"
                        >
                          <Gift size={10} />
                        </span>
                      )}
                      {u.planExpiresAt && (
                        <span
                          title={`Expires ${new Date(u.planExpiresAt).toLocaleDateString()} — then reverts to free`}
                          className="text-[9px] font-bold rounded px-1.5 py-0.5 bg-amber-100 text-amber-700 border border-amber-200 inline-flex items-center gap-1"
                        >
                          <Clock size={9} />
                          {Math.max(0, Math.ceil((new Date(u.planExpiresAt).getTime() - Date.now()) / 86400000))}d
                        </span>
                      )}
                      {!u.emailVerified && <Badge text="UNVERIFIED" tone="amber" />}
                    </div>
                    <div className="text-xs text-[#64748b] truncate">{u.email}</div>
                  </div>
                  <div className="hidden sm:flex flex-col items-end gap-0.5 shrink-0 text-xs">
                    <span className="text-[#64748b]">{fmt(u.createdAt)}</span>
                    <span className="text-[#98a2b3]">{u.totalEmailsSent} sent</span>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Pagination */}
      {rows.length > 0 && (
        <div className="mt-4 mb-10 flex flex-col-reverse sm:flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-[#64748b]">
            <span>
              Showing <span className="font-bold text-[#2f2b54]">{(page - 1) * perPage + 1}</span>
              {" – "}
              <span className="font-bold text-[#2f2b54]">{Math.min(page * perPage, total)}</span>
              {" of "}
              <span className="font-bold text-[#2f2b54]">{total}</span>
            </span>
            <span className="text-[#e6e8ec]">|</span>
            <label className="flex items-center gap-1.5">
              <span>Per page</span>
              <select
                value={perPage}
                onChange={(e) => setPerPage(Number(e.target.value))}
                className="appearance-none h-8 pl-3 pr-7 rounded-full border border-[#e6e8ec] bg-white text-xs font-bold text-[#2f2b54] cursor-pointer focus:outline-none"
              >
                {[10, 20, 50, 100].map(n => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
          </div>

          {totalPages > 1 && (
            <div className="flex items-center gap-1.5">
              <button
                disabled={page <= 1 || loading}
                onClick={() => setPage(p => Math.max(1, p - 1))}
                aria-label="Previous page"
                className="w-8 h-8 rounded-full border border-[#e6e8ec] flex items-center justify-center hover:bg-[#f0f2f6] disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <ChevronLeft size={14} />
              </button>
              {getPageWindow(page, totalPages).map((p, i) =>
                p === "…" ? (
                  <span key={`dots-${i}`} className="px-1 text-xs text-[#98a2b3]">…</span>
                ) : (
                  <button
                    key={p}
                    onClick={() => setPage(p as number)}
                    disabled={loading}
                    className={`min-w-8 h-8 px-2.5 rounded-full text-xs font-bold transition ${
                      p === page
                        ? "bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white"
                        : "border border-[#e6e8ec] text-[#2f2b54] hover:bg-[#f0f2f6]"
                    }`}
                  >
                    {p}
                  </button>
                ),
              )}
              <button
                disabled={page >= totalPages || loading}
                onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                aria-label="Next page"
                className="w-8 h-8 rounded-full border border-[#e6e8ec] flex items-center justify-center hover:bg-[#f0f2f6] disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <ChevronRight size={14} />
              </button>
            </div>
          )}
        </div>
      )}

      {/* ===== Detail modal ===== */}
      {openId && (
        <Portal>
          <div
            className="fixed inset-0 z-[1000] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => setOpenId(null)}
          >
            <div
              onClick={e => e.stopPropagation()}
              className="relative flex flex-col w-full max-w-3xl max-h-[95dvh] sm:max-h-[92vh] bg-white rounded-[24px] overflow-hidden shadow-2xl"
            >
              {/* Header */}
              <div className="flex items-center justify-between px-5 py-4 border-b border-[#e6e8ec] shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] flex items-center justify-center text-white text-sm font-bold shrink-0">
                    {((detail?.user.name || detail?.user.email) ?? "?").charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-base font-bold text-[#2f2b54] truncate">{detail?.user.name || "…"}</h2>
                    <p className="text-xs text-[#64748b] truncate">{detail?.user.email}</p>
                  </div>
                </div>
                <button
                  onClick={() => setOpenId(null)}
                  aria-label="Close"
                  className="w-9 h-9 rounded-full hover:bg-[#f0f2f6] flex items-center justify-center text-[#64748b] shrink-0"
                >
                  <X size={18} />
                </button>
              </div>

              {/* Stats strip */}
              {detail && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 px-5 pt-4 pb-3 border-b border-[#e6e8ec] shrink-0">
                  <StatPill icon={<MessageCircle size={12} />} label="Conversations" value={detail.stats.conversations} />
                  <StatPill icon={<Send size={12} />}          label="Sent"          value={detail.stats.outbound} />
                  <StatPill icon={<InboxIcon size={12} />}     label="Received"      value={detail.stats.inbound} />
                  <StatPill icon={<FileText size={12} />}      label="Templates"     value={detail.stats.templates} />
                </div>
              )}

              {/* Tabs */}
              <div className="flex border-b border-[#e6e8ec] px-2 shrink-0 overflow-x-auto">
                <TabButton active={tab === "account"} onClick={() => setTab("account")} icon={<UserIcon size={14} />}>Account</TabButton>
                <TabButton active={tab === "templates"} onClick={() => setTab("templates")} icon={<FileText size={14} />}>
                  Templates{detail ? ` (${detail.user.templates?.length || 0})` : ""}
                </TabButton>
                <TabButton active={tab === "inbox"} onClick={() => setTab("inbox")} icon={<InboxIcon size={14} />}>
                  Inbox{detail ? ` (${detail.stats.conversations})` : ""}
                </TabButton>
                <TabButton active={tab === "settings"} onClick={() => setTab("settings")} icon={<Settings size={14} />}>Settings</TabButton>
              </div>

              {/* Body */}
              <div className="flex-1 min-h-0 overflow-y-auto">
                {detailLoading || !detail ? (
                  <p className="p-8 text-sm text-[#64748b] text-center">Loading…</p>
                ) : (
                  <div className="flex flex-col gap-5 p-5">
                    {tab === "account" && (
                      <>
                        <section>
                          <Label>Identity</Label>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <Field label="First name">
                              <TextInput value={editing.firstName ?? ""} onChange={(v) => setEditing(p => ({ ...p, firstName: v }))} />
                            </Field>
                            <Field label="Last name">
                              <TextInput value={editing.lastName ?? ""} onChange={(v) => setEditing(p => ({ ...p, lastName: v }))} />
                            </Field>
                            <Field label="Role (read-only)">
                              <div className="h-9 px-3 rounded-full border border-[#e6e8ec] bg-[#f8f9fb] flex items-center">
                                {detail.user.role === "Adm" ? (
                                  <span className="text-[10px] font-bold rounded px-2 py-0.5 bg-[#2f2b54] text-white">ADMIN</span>
                                ) : (
                                  <span className="text-[10px] font-bold rounded px-2 py-0.5 bg-[#f0f2f6] text-[#64748b]">CREATOR</span>
                                )}
                              </div>
                            </Field>
                            <Field label="Plan">
                              <PlanTriggerButton
                                plan={(editing.plan as any) ?? "free"}
                                expiresAt={editing.planExpiresAt ?? null}
                                onClick={() => setPlanModalOpen(true)}
                              />
                            </Field>
                          </div>
                          <div className="mt-3 flex items-center justify-between rounded-2xl border border-[#e6e8ec] p-3">
                            <div className="flex items-center gap-2 text-sm text-[#2f2b54]">
                              {editing.emailVerified ? <CheckCircle2 size={16} className="text-emerald-500" /> : <AlertCircle size={16} className="text-amber-500" />}
                              <span className="font-semibold">Email verified</span>
                            </div>
                            <Toggle checked={!!editing.emailVerified} onChange={(v) => setEditing(p => ({ ...p, emailVerified: v }))} />
                          </div>
                        </section>

                        <section>
                          <Label>Contact</Label>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <Field label="Phone"   icon={<Phone size={12} />}>
                              <TextInput value={editing.phone ?? ""} onChange={(v) => setEditing(p => ({ ...p, phone: v }))} />
                            </Field>
                          </div>
                        </section>

                        <section>
                          <Label>Address</Label>
                          <div className="grid grid-cols-1 sm:grid-cols-6 gap-3">
                            <div className="sm:col-span-2">
                              <Field label="Zip code">
                                <TextInput value={editing.address?.zipCode ?? ""} onChange={(v) => setEditing(p => ({ ...p, address: { ...(p.address || {}), zipCode: v } }))} />
                              </Field>
                            </div>
                            <div className="sm:col-span-4">
                              <Field label="Street">
                                <TextInput value={editing.address?.street ?? ""} onChange={(v) => setEditing(p => ({ ...p, address: { ...(p.address || {}), street: v } }))} />
                              </Field>
                            </div>
                            <div className="sm:col-span-2">
                              <Field label="Number">
                                <TextInput value={editing.address?.number ?? ""} onChange={(v) => setEditing(p => ({ ...p, address: { ...(p.address || {}), number: v } }))} />
                              </Field>
                            </div>
                            <div className="sm:col-span-4">
                              <Field label="Complement">
                                <TextInput value={editing.address?.complement ?? ""} onChange={(v) => setEditing(p => ({ ...p, address: { ...(p.address || {}), complement: v } }))} />
                              </Field>
                            </div>
                            <div className="sm:col-span-3">
                              <Field label="Neighborhood">
                                <TextInput value={editing.address?.neighborhood ?? ""} onChange={(v) => setEditing(p => ({ ...p, address: { ...(p.address || {}), neighborhood: v } }))} />
                              </Field>
                            </div>
                            <div className="sm:col-span-3">
                              <Field label="City">
                                <TextInput value={editing.city ?? ""} onChange={(v) => setEditing(p => ({ ...p, city: v }))} />
                              </Field>
                            </div>
                            <div className="sm:col-span-2">
                              <Field label="State">
                                <TextInput value={editing.address?.state ?? ""} onChange={(v) => setEditing(p => ({ ...p, address: { ...(p.address || {}), state: v } }))} />
                              </Field>
                            </div>
                            <div className="sm:col-span-4">
                              <Field label="Country" icon={<MapPin size={12} />}>
                                <TextInput value={editing.country ?? ""} onChange={(v) => setEditing(p => ({ ...p, country: v }))} />
                              </Field>
                            </div>
                            <div className="sm:col-span-8">
                              <Field label="Timezone (IANA)" icon={<Clock size={12} />}>
                                <TextInput
                                  value={editing.timezone ?? ""}
                                  onChange={(v) => setEditing(p => ({ ...p, timezone: v }))}
                                />
                              </Field>
                              <p className="text-[10px] text-[#98a2b3] mt-1">
                                Auto-detected on login via browser Intl. Used by marketing emails in "user local time" mode. Empty = falls back to server scheduler timezone.
                              </p>
                            </div>
                          </div>
                        </section>

                        <section>
                          <Label>Usage</Label>
                          <div className="rounded-2xl border border-[#e6e8ec] p-4 grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                            <UsageRow label="Total contacts (lifetime)" value={detail.user.totalEmailsSent} />
                            <UsageRow label="Follow-ups sent (lifetime)" value={detail.user.totalFollowupEmailsSent} />
                            <UsageRow label="Contacts this period" value={detail.user.emailUsage?.sent || 0} />
                            {detail.user.aiCredits && (
                              <UsageRow
                                label="AI credits used / limit"
                                value={`${detail.user.aiCredits.used} / ${detail.user.aiCredits.limit}`}
                              />
                            )}
                            {detail.user.aiCredits && (
                              <UsageRow
                                label="AI credits remaining"
                                value={detail.user.aiCredits.remaining}
                              />
                            )}
                            {detail.user.aiCredits?.resetAt && (
                              <UsageRow
                                label={detail.user.plan !== "free" ? "Quotas reset (billing date)" : "Quotas reset (1st of month)"}
                                value={fmt(detail.user.aiCredits.resetAt)}
                              />
                            )}
                            <UsageRow label="Account created" value={fmt(detail.user.createdAt)} />
                            <UsageRow label="Last updated" value={fmt(detail.user.updatedAt)} />
                          </div>
                        </section>

                        {/* Billing — qualquer plano pago com Stripe data */}
                        {detail.user.plan !== "free" && detail.user.stripe && (
                          <section>
                            <Label>{planLabel(detail.user.plan)} plan / billing</Label>
                            <div className="rounded-2xl border border-amber-200 bg-gradient-to-br from-amber-50 to-pink-50 p-4 grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                              <UsageRow
                                label="Subscription status"
                                value={detail.user.stripe.status || "—"}
                              />
                              <UsageRow
                                label="Period start"
                                value={fmt(detail.user.stripe.currentPeriodStart || "")}
                              />
                              <UsageRow
                                label="Next renewal"
                                value={fmt(detail.user.stripe.currentPeriodEnd || "")}
                              />
                              <UsageRow
                                label="Cancel at period end"
                                value={detail.user.stripe.cancelAtPeriodEnd ? "Yes" : "No"}
                              />
                              <UsageRow
                                label="First active at"
                                value={fmt(detail.user.stripe.firstActiveAt || "")}
                              />
                            </div>
                          </section>
                        )}

                        {/* ===== Email validity stats ===== */}
                        {detail.emailStats && (
                          <section>
                            <Label>Email validity</Label>
                            <EmailStatsCard stats={detail.emailStats} />
                          </section>
                        )}

                        {/* ===== Campaign info ===== */}
                        <section>
                          <Label>Campaign</Label>
                          {detail.campaign ? (
                            <CampaignSummaryCard c={detail.campaign} />
                          ) : (
                            <p className="text-xs text-[#64748b] rounded-2xl border border-dashed border-[#e6e8ec] bg-[#fafbfc] p-4 text-center italic">
                              No campaign created yet.
                            </p>
                          )}
                        </section>

                        {/* ===== Access log (Better Auth sessions) ===== */}
                        {detail.accessLog && (
                          <section>
                            <Label>Access log</Label>
                            <AccessLogCard log={detail.accessLog} />
                          </section>
                        )}

                        {/* ===== Profile counts (addresses + socials) ===== */}
                        {detail.profileCounts && (
                          <section>
                            <Label>Profile</Label>
                            <ProfileCountsCard counts={detail.profileCounts} />
                          </section>
                        )}

                        <section>
                          <Label>Recent outbound (last 10)</Label>
                          {detail.recentMessages.length === 0 ? (
                            <p className="text-xs text-[#64748b]">Nothing yet.</p>
                          ) : (
                            <ul className="rounded-2xl border border-[#e6e8ec] divide-y divide-[#e6e8ec]">
                              {detail.recentMessages.map(m => (
                                <li key={m.id} className="flex items-center gap-3 px-4 py-2.5 text-xs">
                                  <Mail size={12} className="text-[#98a2b3] shrink-0" />
                                  <div className="flex-1 min-w-0">
                                    <div className="font-semibold text-[#2f2b54] truncate">{m.subject || "(no subject)"}</div>
                                    <div className="text-[#64748b] truncate">
                                      {m.brandName ? `${m.brandName} · ` : ""}{m.to}
                                    </div>
                                  </div>
                                  <StatusBadge status={m.status} />
                                  <span className="text-[#98a2b3] shrink-0">{fmt(m.createdAt)}</span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </section>
                      </>
                    )}

                    {tab === "templates" && (() => {
                      const allTpls   = editing.templates || []
                      const initialTpls = allTpls
                        .map((t, idx) => ({ t, idx }))
                        .filter(({ t }) => (t.type || "initial") === "initial")
                      const followupTpls = allTpls
                        .map((t, idx) => ({ t, idx }))
                        .filter(({ t }) => t.type === "followup")
                      const renderRow = ({ t, idx }: { t: AdminTemplate; idx: number }) => (
                        <li key={t.id || `idx-${idx}`} className="flex items-center gap-3 px-4 py-3">
                          <FileText size={14} className="text-[#98a2b3] shrink-0" />
                          <div className="flex-1 min-w-0">
                            <div className="text-sm font-semibold text-[#2f2b54] truncate">{t.name || "(no name)"}</div>
                            {t.title && <div className="text-xs text-[#64748b] truncate">{t.title}</div>}
                          </div>
                          <button
                            onClick={() => setEditingTemplate(t)}
                            className="text-xs font-bold text-[#2f2b54] hover:underline"
                          >Edit</button>
                          <button
                            onClick={() => setEditing(p => ({ ...p, templates: (p.templates || []).filter((_, i) => i !== idx) }))}
                            aria-label="Delete"
                            className="w-7 h-7 rounded-full text-red-500 hover:bg-red-50 flex items-center justify-center"
                          >
                            <Trash2 size={12} />
                          </button>
                        </li>
                      )
                      return (
                        <section className="flex flex-col gap-5">
                          {/* Initial */}
                          <div className="flex flex-col gap-2">
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-2">
                                <Label>Initial outreach</Label>
                                <span className="text-[10px] font-bold rounded-full px-2 py-0.5 bg-[#f0eaff] text-[#5e51a8] border border-[#e9e3ff] tabular-nums">
                                  {initialTpls.length}
                                </span>
                              </div>
                              <button
                                onClick={() => setEditingTemplate({ id: "", name: "", title: "", body: "<p></p>", type: "initial" })}
                                className="flex items-center gap-1 text-xs font-bold text-[#2f2b54] hover:underline"
                              >
                                <Plus size={12} strokeWidth={2.5} /> New initial
                              </button>
                            </div>
                            {initialTpls.length === 0 ? (
                              <p className="text-xs text-[#64748b]">No initial templates.</p>
                            ) : (
                              <ul className="rounded-2xl border border-[#e6e8ec] divide-y divide-[#e6e8ec]">
                                {initialTpls.map(renderRow)}
                              </ul>
                            )}
                          </div>

                          {/* Follow-up */}
                          <div className="flex flex-col gap-2">
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-2">
                                <Label>Follow-ups</Label>
                                <span className="text-[10px] font-bold rounded-full px-2 py-0.5 bg-pink-100 text-pink-700 border border-pink-200 tabular-nums">
                                  {followupTpls.length}
                                </span>
                              </div>
                              <button
                                onClick={() => setEditingTemplate({ id: "", name: "", title: "", body: "<p></p>", type: "followup" })}
                                className="flex items-center gap-1 text-xs font-bold text-[#2f2b54] hover:underline"
                              >
                                <Plus size={12} strokeWidth={2.5} /> New follow-up
                              </button>
                            </div>
                            {followupTpls.length === 0 ? (
                              <p className="text-xs text-[#64748b]">No follow-up templates.</p>
                            ) : (
                              <ul className="rounded-2xl border border-[#e6e8ec] divide-y divide-[#e6e8ec]">
                                {followupTpls.map(renderRow)}
                              </ul>
                            )}
                          </div>

                          <p className="text-[11px] text-[#98a2b3]">
                            Changes are applied when you click <b>Save changes</b>.
                          </p>
                        </section>
                      )
                    })()}

                    {tab === "inbox" && (
                      <section>
                        <Label>Recent conversations (last 10)</Label>
                        {(detail.recentConversations || []).length === 0 ? (
                          <p className="text-xs text-[#64748b]">No conversations yet.</p>
                        ) : (
                          <ul className="rounded-2xl border border-[#e6e8ec] divide-y divide-[#e6e8ec]">
                            {(detail.recentConversations || []).map(c => (
                              <li key={c.id}>
                                <button
                                  onClick={() => openConversation(c.id)}
                                  className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-[#f8f9fb] transition"
                                >
                                  <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] flex items-center justify-center text-white text-[10px] font-bold shrink-0">
                                    {c.brandName.charAt(0).toUpperCase()}
                                  </div>
                                  <div className="flex-1 min-w-0">
                                    <div className="text-sm font-semibold text-[#2f2b54] truncate">{c.brandName}</div>
                                    <div className="text-xs text-[#64748b] truncate">{c.subject || "(no subject)"}</div>
                                  </div>
                                  {c.unreadCount > 0 && (
                                    <span className="text-[10px] font-bold rounded px-1.5 py-0.5 bg-[#2f2b54] text-white">{c.unreadCount}</span>
                                  )}
                                  <StatusBadge status={c.status} />
                                  <span className="text-[11px] text-[#98a2b3] shrink-0">{fmt(c.lastMessageAt)}</span>
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}
                      </section>
                    )}

                    {tab === "settings" && (
                      <>
                        <section>
                          <Label>Follow-ups (PRO)</Label>
                          <div className="rounded-2xl border border-[#e6e8ec] p-4 flex flex-col gap-3">
                            <div className="flex items-center justify-between">
                              <span className="text-sm text-[#2f2b54] font-semibold">Enabled</span>
                              <Toggle
                                checked={!!editing.followupSettings?.enabled}
                                onChange={(v) => setEditing(p => ({ ...p, followupSettings: { ...p.followupSettings, enabled: v } }))}
                              />
                            </div>
                            <div className="grid grid-cols-3 gap-3">
                              <Field label="Delay (days)">
                                <input
                                  type="number" min={1}
                                  value={editing.followupSettings?.delayDays ?? 7}
                                  onChange={(e) => setEditing(p => ({ ...p, followupSettings: { ...p.followupSettings, delayDays: Number(e.target.value) || 7 } }))}
                                  className="w-full h-9 px-3 rounded-full border border-[#e6e8ec] text-sm focus:outline-none"
                                />
                              </Field>
                              <Field label="Max count">
                                <input
                                  type="number" min={0}
                                  value={editing.followupSettings?.maxCount ?? 0}
                                  onChange={(e) => setEditing(p => ({ ...p, followupSettings: { ...p.followupSettings, maxCount: Number(e.target.value) || 0 } }))}
                                  className="w-full h-9 px-3 rounded-full border border-[#e6e8ec] text-sm focus:outline-none"
                                />
                              </Field>
                              <Field label="Monthly limit">
                                <input
                                  type="number" min={0}
                                  value={editing.followupSettings?.monthlyLimit ?? ""}
                                  onChange={(e) => setEditing(p => ({
                                    ...p,
                                    followupSettings: {
                                      ...p.followupSettings,
                                      monthlyLimit: e.target.value === "" ? null : Number(e.target.value),
                                    },
                                  }))}
                                  placeholder="—"
                                  className="w-full h-9 px-3 rounded-full border border-[#e6e8ec] text-sm focus:outline-none"
                                />
                              </Field>
                            </div>
                          </div>
                        </section>

                      </>
                    )}
                  </div>
                )}
              </div>

              {/* Footer */}
              <div className="shrink-0 border-t border-[#e6e8ec] px-5 py-4 flex items-center justify-between gap-3">
                <button
                  onClick={() => openId && getAdminUser(openId).then(setDetail)}
                  className="flex items-center gap-1 h-9 px-3 text-xs font-semibold text-[#64748b] hover:text-[#2f2b54]"
                >
                  <RefreshCw size={14} /> Refresh
                </button>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setOpenId(null)}
                    className="px-4 h-10 rounded-full text-sm font-semibold text-[#64748b] hover:bg-[#f0f2f6]"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleSave}
                    disabled={saving || !detail}
                    className="flex items-center gap-2 h-10 px-5 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white text-sm font-bold hover:opacity-90 disabled:opacity-50"
                  >
                    {saving ? "Saving…" : "Save changes"}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </Portal>
      )}

      {/* ===== Plan change popup (custom modal) ===== */}
      <PlanChangeModal
        open={planModalOpen}
        initialPlan={(editing.plan as any) ?? "free"}
        initialExpiresAt={editing.planExpiresAt ?? null}
        onCancel={() => setPlanModalOpen(false)}
        onSave={({ plan, expiresAt }) => {
          setEditing(p => ({ ...p, plan: plan as any, planExpiresAt: expiresAt }))
          setPlanModalOpen(false)
        }}
      />

      {/* ===== Nested: edit template ===== */}
      {editingTemplate && (
        <Portal>
          <div
            className="fixed inset-0 z-[1100] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => setEditingTemplate(null)}
          >
            <div
              onClick={e => e.stopPropagation()}
              className="relative flex flex-col w-full max-w-xl max-h-[95dvh] sm:max-h-[90vh] bg-white rounded-[24px] overflow-hidden shadow-2xl"
            >
              <div className="flex items-center justify-between px-5 py-4 border-b border-[#e6e8ec]">
                <h3 className="text-base font-bold text-[#2f2b54]">
                  {editingTemplate.id ? `Edit "${editingTemplate.name || "untitled"}"` : "New template"}
                </h3>
                <button
                  onClick={() => setEditingTemplate(null)}
                  className="w-9 h-9 rounded-full hover:bg-[#f0f2f6] flex items-center justify-center text-[#64748b]"
                  aria-label="Close"
                >
                  <X size={18} />
                </button>
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto p-5 flex flex-col gap-4">
                <Field label="Template name">
                  <TextInput value={editingTemplate.name} onChange={(v) => setEditingTemplate(t => t && ({ ...t, name: v }))} />
                </Field>
                <Field label="Email subject">
                  <TextInput value={editingTemplate.title} onChange={(v) => setEditingTemplate(t => t && ({ ...t, title: v }))} />
                </Field>
                <Field label="Body (HTML)">
                  <textarea
                    value={editingTemplate.body}
                    onChange={(e) => setEditingTemplate(t => t && ({ ...t, body: e.target.value }))}
                    className="w-full min-h-[200px] rounded-2xl border border-[#e6e8ec] p-3 text-sm font-mono text-[#2f2b54] focus:outline-none focus:ring-2 focus:ring-[#2f2b54]/20 resize-y"
                  />
                </Field>
                <p className="text-[11px] text-[#98a2b3]">
                  Variables: <code className="font-mono">{"{{firstName}}"}</code>{" "}
                  <code className="font-mono">{"{{companyName}}"}</code>
                </p>
              </div>
              <div className="border-t border-[#e6e8ec] px-5 py-3 flex justify-end gap-2">
                <button
                  onClick={() => setEditingTemplate(null)}
                  className="px-4 h-10 rounded-full text-sm font-semibold text-[#64748b] hover:bg-[#f0f2f6]"
                >Cancel</button>
                <button
                  onClick={() => {
                    if (!editingTemplate.name.trim()) {
                      setToast({ type: "info", message: "Give the template a name." })
                      return
                    }
                    const isNew = !editingTemplate.id
                    const tpl: AdminTemplate = {
                      id:    editingTemplate.id || `t_${Math.random().toString(36).slice(2, 10)}`,
                      name:  editingTemplate.name.trim(),
                      title: editingTemplate.title.trim(),
                      body:  editingTemplate.body,
                    }
                    setEditing(p => {
                      const list = [...(p.templates || [])]
                      if (isNew) list.push(tpl)
                      else {
                        const idx = list.findIndex(x => x.id === tpl.id)
                        if (idx >= 0) list[idx] = tpl
                        else list.push(tpl)
                      }
                      return { ...p, templates: list }
                    })
                    setEditingTemplate(null)
                  }}
                  className="flex items-center gap-2 h-10 px-5 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white text-sm font-bold hover:opacity-90"
                >
                  {editingTemplate.id ? "Update template" : "Add template"}
                </button>
              </div>
            </div>
          </div>
        </Portal>
      )}

      {/* ===== Nested: read conversation thread ===== */}
      {(viewConvLoading || viewConv) && (
        <Portal>
          <div
            className="fixed inset-0 z-[1100] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => setViewConv(null)}
          >
            <div
              onClick={e => e.stopPropagation()}
              className="relative flex flex-col w-full max-w-2xl max-h-[95dvh] sm:max-h-[92vh] bg-white rounded-[24px] overflow-hidden shadow-2xl"
            >
              {viewConvLoading || !viewConv ? (
                <p className="p-8 text-sm text-[#64748b] text-center">Loading…</p>
              ) : (
                <>
                  {/* Header */}
                  <div className="flex items-center justify-between px-5 py-4 border-b border-[#e6e8ec] shrink-0">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] overflow-hidden flex items-center justify-center shrink-0">
                        {viewConv.conversation.brandImageUrl ? (
                          <img src={toPublicUrl(viewConv.conversation.brandImageUrl)} alt={viewConv.conversation.brandName} className="w-full h-full object-cover" />
                        ) : (
                          <span className="text-white text-sm font-bold">{viewConv.conversation.brandName.charAt(0)}</span>
                        )}
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-base font-bold text-[#2f2b54] truncate">{viewConv.conversation.brandName}</h3>
                        <p className="text-xs text-[#64748b] truncate">
                          {viewConv.conversation.subject || "(no subject)"}
                          {viewConv.owner ? ` · owned by ${viewConv.owner.name || viewConv.owner.email}` : ""}
                        </p>
                      </div>
                    </div>
                    <button
                      onClick={() => setViewConv(null)}
                      aria-label="Close"
                      className="w-9 h-9 rounded-full hover:bg-[#f0f2f6] flex items-center justify-center text-[#64748b] shrink-0"
                    >
                      <X size={18} />
                    </button>
                  </div>

                  {/* Read-only banner */}
                  <div className="px-5 py-2 bg-amber-50 border-b border-amber-100 text-[11px] text-amber-700 font-semibold flex items-center gap-2 shrink-0">
                    <AlertCircle size={12} /> Read-only — admin view
                  </div>

                  {/* Thread */}
                  <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4 bg-[#f8f9fb]">
                    {viewConv.messages.length === 0 ? (
                      <p className="text-sm text-[#64748b] text-center py-10">No messages.</p>
                    ) : viewConv.messages.map(m => {
                      const isOut = m.direction === "outbound"
                      return (
                        <div key={m.id} className={`flex flex-col ${isOut ? "items-end" : "items-start"}`}>
                          <div className={`max-w-[80%] rounded-2xl px-4 py-3 ${
                            isOut
                              ? "bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white"
                              : "bg-white border border-[#e6e8ec] text-[#2f2b54]"
                          }`}>
                            <div className={`text-xs mb-1 ${isOut ? "opacity-80" : "text-[#64748b]"} flex items-center flex-wrap gap-2`}>
                              <span>
                                {isOut ? (viewConv.owner?.name || "Creator") : (m.fromName || "Brand")} · {fmt(m.createdAt)}
                              </span>
                              {m.isFollowup && (
                                <span className={`text-[9px] font-bold rounded px-1.5 py-0.5 ${isOut ? "bg-white/20" : "bg-[#2f2b54]/10 text-[#2f2b54]"}`}>
                                  FU #{m.followupIndex}
                                </span>
                              )}
                            </div>
                            {m.html ? (
                              <div
                                className={`prose prose-sm max-w-none ${isOut ? "prose-invert" : ""}`}
                                dangerouslySetInnerHTML={{ __html: m.html }}
                              />
                            ) : (
                              <div className="text-sm whitespace-pre-wrap">{m.text}</div>
                            )}
                          </div>
                          {isOut && (
                            <div className="text-xs text-[#98a2b3] mt-1 mr-1 flex items-center gap-2">
                              <StatusBadge status={m.status} />
                              {m.openCount > 0 && <span>· opened {m.openCount}x</span>}
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </>
              )}
            </div>
          </div>
        </Portal>
      )}

      <Toast open={!!toast} type={toast?.type} message={toast?.message || ""} onClose={() => setToast(null)} />
    </main>
  )
}

function TabButton({ active, onClick, icon, children }: {
  active: boolean
  onClick: () => void
  icon: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <button
      onClick={onClick}
      className={`flex items-center gap-1.5 px-4 py-2.5 text-xs font-bold whitespace-nowrap border-b-2 -mb-px transition ${
        active
          ? "text-[#2f2b54] border-[#2f2b54]"
          : "text-[#64748b] border-transparent hover:text-[#2f2b54]"
      }`}
    >
      {icon}
      {children}
    </button>
  )
}

// ====== Helpers ======

function getPageWindow(current: number, total: number): (number | "…")[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1)
  const out: (number | "…")[] = [1]
  const start = Math.max(2, current - 1)
  const end   = Math.min(total - 1, current + 1)
  if (start > 2) out.push("…")
  for (let i = start; i <= end; i++) out.push(i)
  if (end < total - 1) out.push("…")
  out.push(total)
  return out
}

// ====== Sub-components ======

function Badge({ text, tone }: { text: string; tone: "purple" | "gold" | "amber" }) {
  const cls = tone === "gold"
    ? "bg-gradient-to-r from-amber-400 to-pink-500 text-white"
    : tone === "amber"
      ? "bg-amber-100 text-amber-700"
      : "bg-[#2f2b54] text-white"
  return <span className={`text-[9px] font-bold rounded px-1.5 py-0.5 ${cls}`}>{text}</span>
}

function Label({ children }: { children: React.ReactNode }) {
  return <h3 className="text-xs font-bold text-[#2f2b54] mb-2 uppercase tracking-wide">{children}</h3>
}

function Field({ label, icon, children }: { label: string; icon?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-[11px] text-[#64748b] mb-1 flex items-center gap-1">{icon}{label}</div>
      {children}
    </div>
  )
}

function TextInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <input
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="w-full h-9 px-3 rounded-full border border-[#e6e8ec] bg-white text-sm text-[#2f2b54] focus:outline-none focus:ring-2 focus:ring-[#2f2b54]/20"
    />
  )
}

function Toggle({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      aria-pressed={checked}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition ${
        checked ? "bg-[#2f2b54]" : "bg-gray-300"
      }`}
    >
      <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transform transition ${checked ? "translate-x-5" : "translate-x-0.5"}`} />
    </button>
  )
}

// ===== Plan trigger button (mostra estado atual + abre modal) =====
function PlanTriggerButton({
  plan, expiresAt, onClick,
}: {
  plan: "free" | "pro" | "plus" | "max"
  expiresAt: string | null
  onClick: () => void
}) {
  const daysLeft = expiresAt
    ? Math.max(0, Math.ceil((new Date(expiresAt).getTime() - Date.now()) / 86400000))
    : null
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full h-9 px-3 rounded-full border border-[#e6e8ec] bg-white text-left flex items-center justify-between hover:border-[#2f2b54]/40 transition"
    >
      <span className="flex items-center gap-2 min-w-0">
        <span className="text-sm font-semibold text-[#2f2b54] capitalize">{plan}</span>
        {expiresAt && (
          <span
            title={`Reverts to free on ${new Date(expiresAt).toLocaleDateString()}`}
            className="text-[10px] font-bold text-amber-700 bg-amber-100 border border-amber-200 rounded-full px-1.5 py-0.5 inline-flex items-center gap-1"
          >
            <Clock size={9} /> {daysLeft}d left
          </span>
        )}
      </span>
      <span className="text-[10px] font-bold text-[#6f6aa1]">Change ›</span>
    </button>
  )
}

// ===== Plan change modal — popup customizado =====
// Plan radio + duration radio + reset preview ("Resets monthly on the Xth").
// Save aplica em editing state local; Cancel descarta.
type PlanModalState = {
  plan: "free" | "pro" | "plus" | "max"
  expiresAt: string | null
}
function PlanChangeModal({
  open, initialPlan, initialExpiresAt, onCancel, onSave,
}: {
  open: boolean
  initialPlan: "free" | "pro" | "plus" | "max"
  initialExpiresAt: string | null
  onCancel: () => void
  onSave: (state: PlanModalState) => void
}) {
  const [plan, setPlan] = useState<PlanModalState["plan"]>(initialPlan)
  const [expiresAt, setExpiresAt] = useState<string | null>(initialExpiresAt)

  useEffect(() => {
    if (open) { setPlan(initialPlan); setExpiresAt(initialExpiresAt) }
  }, [open, initialPlan, initialExpiresAt])

  if (!open) return null

  type Mode = "permanent" | "7d" | "30d" | "90d" | "custom"
  const currentMode: Mode = (() => {
    if (!expiresAt) return "permanent"
    const days = Math.round((new Date(expiresAt).getTime() - Date.now()) / 86400000)
    if (days === 7)  return "7d"
    if (days === 30) return "30d"
    if (days === 90) return "90d"
    return "custom"
  })()

  function setMode(m: Mode) {
    if (m === "permanent") return setExpiresAt(null)
    const presets = { "7d": 7, "30d": 30, "90d": 90 } as const
    if (m in presets) {
      const d = new Date(Date.now() + presets[m as keyof typeof presets] * 86400000)
      return setExpiresAt(d.toISOString())
    }
    // custom — se já tem valor mantém, senão chuta +30d
    if (m === "custom" && !expiresAt) {
      const d = new Date(Date.now() + 30 * 86400000)
      setExpiresAt(d.toISOString())
    }
  }

  const customDate = expiresAt ? new Date(expiresAt).toISOString().slice(0, 10) : ""
  function onCustomChange(yyyymmdd: string) {
    if (!yyyymmdd) return setExpiresAt(null)
    setExpiresAt(new Date(`${yyyymmdd}T23:59:59`).toISOString())
  }

  // Preview do próximo reset — mostra como subscription real
  const isPaid = plan !== "free"
  const hasGrant = isPaid && !!expiresAt
  const grantedAt = new Date() // assume agora pra preview
  const grantDay = grantedAt.getDate()
  const nextResetPreview = hasGrant
    ? new Date(grantedAt.getFullYear(), grantedAt.getMonth() + 1, grantDay)
    : null
  const daysLeft = expiresAt
    ? Math.max(0, Math.ceil((new Date(expiresAt).getTime() - Date.now()) / 86400000))
    : null

  const PLAN_OPTS: Array<{ k: PlanModalState["plan"]; label: string; color: string }> = [
    { k: "free", label: "Free", color: "bg-[#f0f2f6] text-[#64748b]" },
    { k: "pro",  label: "Pro",  color: "bg-[#e9e3ff] text-[#5e51a8]" },
    { k: "plus", label: "Plus", color: "bg-gradient-to-r from-amber-300 to-pink-400 text-white" },
    { k: "max",  label: "Max",  color: "bg-gradient-to-r from-[#1a1834] to-[#5e51a8] text-white" },
  ]

  return (
    <Portal>
      <div
        className="fixed inset-0 z-[1100] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
        onClick={onCancel}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-md rounded-3xl bg-white shadow-2xl overflow-hidden"
          role="dialog"
          aria-modal="true"
        >
          {/* Header */}
          <div className="px-6 py-4 border-b border-[#e6e8ec] flex items-center justify-between">
            <h2 className="text-base font-bold text-[#2f2b54]">Change plan</h2>
            <button onClick={onCancel} aria-label="Close" className="text-[#98a2b3] hover:text-[#2f2b54]">
              <X size={18} />
            </button>
          </div>

          <div className="px-6 py-5 flex flex-col gap-5">
            {/* Plan selector */}
            <section>
              <div className="text-[10px] uppercase tracking-wider font-bold text-[#98a2b3] mb-2">Plan</div>
              <div className="grid grid-cols-2 gap-2">
                {PLAN_OPTS.map((opt) => {
                  const active = plan === opt.k
                  return (
                    <button
                      key={opt.k}
                      type="button"
                      onClick={() => {
                        setPlan(opt.k)
                        if (opt.k === "free") setExpiresAt(null)
                      }}
                      className={`relative rounded-2xl border-2 p-3 transition flex items-center justify-between ${
                        active ? "border-[#2f2b54] bg-[#f8f9fb]" : "border-[#e6e8ec] hover:border-[#2f2b54]/40"
                      }`}
                    >
                      <span className={`text-[10px] font-bold rounded px-2 py-0.5 ${opt.color}`}>
                        {opt.label.toUpperCase()}
                      </span>
                      {active && <CheckCircle2 size={16} className="text-[#2f2b54]" />}
                    </button>
                  )
                })}
              </div>
            </section>

            {/* Duration — só se plano pago */}
            {isPaid && (
              <section>
                <div className="text-[10px] uppercase tracking-wider font-bold text-[#98a2b3] mb-2">Duration</div>
                <div className="flex flex-wrap gap-1.5">
                  {([
                    { k: "permanent", label: "Permanent" },
                    { k: "7d",  label: "7 days" },
                    { k: "30d", label: "30 days" },
                    { k: "90d", label: "90 days" },
                    { k: "custom", label: "Custom" },
                  ] as Array<{ k: Mode; label: string }>).map(({ k, label }) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setMode(k)}
                      className={`text-xs font-bold px-3 h-9 rounded-full transition ${
                        currentMode === k
                          ? "bg-[#2f2b54] text-white"
                          : "bg-white border border-[#e6e8ec] text-[#64748b] hover:border-[#2f2b54]/40"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {currentMode === "custom" && (
                  <div className="mt-3 flex items-center gap-2">
                    <input
                      type="date"
                      value={customDate}
                      min={new Date(Date.now() + 86400000).toISOString().slice(0, 10)}
                      onChange={(e) => onCustomChange(e.target.value)}
                      className="h-9 px-3 rounded-full border border-[#e6e8ec] text-sm text-[#2f2b54] focus:outline-none focus:ring-2 focus:ring-[#2f2b54]/20"
                    />
                    <span className="text-[11px] text-[#64748b]">expires at 23:59</span>
                  </div>
                )}
              </section>
            )}

            {/* Preview do que vai acontecer */}
            <section className="rounded-2xl bg-gradient-to-br from-[#f7f3ff] to-[#fff1f8] border border-[#e9e3ff] p-4 flex flex-col gap-1.5">
              <div className="text-[10px] uppercase tracking-wider font-bold text-[#5e51a8]">Subscription preview</div>
              {plan === "free" ? (
                <p className="text-sm text-[#2f2b54] leading-snug">
                  User goes back to <strong>Free</strong>. Quotas reset on the 1st of each month.
                </p>
              ) : hasGrant ? (
                <>
                  <p className="text-sm text-[#2f2b54] leading-snug">
                    Granted <strong className="capitalize">{plan}</strong> today.
                    Monthly quotas reset on the <strong>{ordinal(grantDay)}</strong> of each month.
                  </p>
                  <p className="text-[11px] text-[#64748b]">
                    First reset on {nextResetPreview?.toLocaleDateString(undefined, { day: "numeric", month: "short" })}.
                    Reverts to Free in <strong>{daysLeft} day{daysLeft === 1 ? "" : "s"}</strong>{" "}
                    ({new Date(expiresAt!).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}).
                  </p>
                </>
              ) : (
                <p className="text-sm text-[#2f2b54] leading-snug">
                  Granted <strong className="capitalize">{plan}</strong> permanently (no expiry).
                  Quotas reset on the 1st of each month (no Stripe billing anchor).
                </p>
              )}
            </section>
          </div>

          {/* Footer */}
          <div className="px-6 py-4 bg-[#fafbfc] border-t border-[#f0f2f6] flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onCancel}
              className="h-10 px-4 rounded-full text-sm font-bold text-[#64748b] hover:bg-[#f0f2f6]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => onSave({ plan, expiresAt })}
              className="h-10 px-5 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white text-sm font-bold hover:opacity-90"
            >
              Apply changes
            </button>
          </div>
        </div>
      </div>
    </Portal>
  )
}

function ordinal(n: number): string {
  const s = ["th", "st", "nd", "rd"]
  const v = n % 100
  return n + (s[(v - 20) % 10] || s[v] || s[0])
}

function StatPill({ icon, label, value }: { icon: React.ReactNode; label: string; value: number | string }) {
  return (
    <div className="rounded-xl bg-[#f8f9fb] border border-[#e6e8ec] p-3 flex flex-col gap-1">
      <div className="text-[10px] uppercase tracking-wider font-bold text-[#98a2b3] flex items-center gap-1">{icon}{label}</div>
      <div className="text-base font-bold text-[#2f2b54] tabular-nums">{value}</div>
    </div>
  )
}

function UsageRow({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <div className="text-[10px] uppercase tracking-wider text-[#98a2b3] font-bold">{label}</div>
      <div className="text-sm font-bold text-[#2f2b54] tabular-nums">{value}</div>
    </div>
  )
}

function StatusBadge({ status }: { status: string }) {
  const s = status.toLowerCase()
  const cls = s === "sent" || s === "delivered"
    ? "bg-emerald-100 text-emerald-700"
    : s === "failed" || s === "bounced"
      ? "bg-red-100 text-red-700"
      : "bg-[#f0f2f6] text-[#64748b]"
  return <span className={`text-[9px] font-bold rounded px-1.5 py-0.5 uppercase ${cls}`}>{s}</span>
}

// ===== Plan badge ===== (4-tier color-coded)
function PlanBadge({ plan }: { plan: AdminUserRow["plan"] }) {
  if (plan === "free") return null
  const cfg = {
    pro:  { label: "PRO",  cls: "bg-[#e9e3ff] text-[#5e51a8] border border-[#d4c5fc]" },
    plus: { label: "PLUS", cls: "bg-gradient-to-r from-amber-300 to-pink-400 text-white" },
    max:  { label: "MAX",  cls: "bg-gradient-to-r from-[#1a1834] to-[#5e51a8] text-white" },
  }[plan as "pro" | "plus" | "max"]
  if (!cfg) return null
  return (
    <span className={`text-[10px] font-bold tracking-wider rounded px-1.5 py-0.5 ${cfg.cls}`}>
      {cfg.label}
    </span>
  )
}

// ===== Email validity stats card =====
function EmailStatsCard({ stats }: { stats: NonNullable<AdminUserDetail["emailStats"]> }) {
  const total = stats.outbound || 0
  const pct = (n: number) => total > 0 ? Math.round((n / total) * 100) : 0
  const deliveryRate = pct(stats.delivered)
  const bounceRate   = pct(stats.bounced)
  const openRate     = pct(stats.opened)
  const replyRate    = pct(stats.replied)
  return (
    <div className="rounded-2xl border border-[#e6e8ec] p-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <UsageRow label="Outbound (total)"           value={stats.outbound} />
        <UsageRow label={`Delivered (${deliveryRate}%)`} value={stats.delivered} />
        <UsageRow label={`Bounced (${bounceRate}%)`}     value={stats.bounced} />
        <UsageRow label={`Opened (${openRate}%)`}        value={stats.opened} />
        <UsageRow label={`Replied (${replyRate}%)`}      value={stats.replied} />
      </div>
      {/* Bounce rate alert se >5% — sinal de lista ruim ou conteúdo spammy */}
      {total >= 10 && bounceRate > 5 && (
        <div className="mt-3 flex items-start gap-2 rounded-xl bg-red-50 border border-red-200 p-2.5 text-[11px] text-red-700">
          <AlertTriangle size={13} className="shrink-0 mt-0.5" />
          <span><strong>High bounce rate.</strong> {bounceRate}% is above the 5% sender-reputation threshold. Consider auditing this user's contact list.</span>
        </div>
      )}
    </div>
  )
}

// ===== Campaign summary card =====
function CampaignSummaryCard({ c }: { c: NonNullable<AdminUserDetail["campaign"]> }) {
  const statusCfg: Record<string, { label: string; cls: string }> = {
    draft:     { label: "DRAFT",     cls: "bg-[#f0f2f6] text-[#64748b]" },
    active:    { label: "ACTIVE",    cls: "bg-emerald-100 text-emerald-700" },
    paused:    { label: "PAUSED",    cls: "bg-amber-100 text-amber-700" },
    completed: { label: "COMPLETED", cls: "bg-[#f0eaff] text-[#5e51a8]" },
    archived:  { label: "ARCHIVED",  cls: "bg-[#f8f9fb] text-[#98a2b3]" },
  }
  const s = statusCfg[c.status] || statusCfg.draft
  const replyRate = c.stats.totalSent > 0 ? Math.round((c.stats.totalReplied / c.stats.totalSent) * 100) : 0
  return (
    <div className="rounded-2xl border border-[#e9e3ff] bg-gradient-to-br from-[#faf7ff] to-white p-4">
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#5e51a8] to-[#bf2d99] text-white flex items-center justify-center shrink-0">
            <Megaphone size={14} />
          </div>
          <span className="text-sm font-bold text-[#2f2b54] truncate">{c.name || "Untitled campaign"}</span>
        </div>
        <span className={`text-[10px] font-bold rounded-full px-2 py-0.5 uppercase tracking-wider shrink-0 ${s.cls}`}>
          {s.label}
        </span>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <UsageRow label="Brands"          value={c.brandIds.length} />
        <UsageRow label="Contacts queued" value={c.queueSize} />
        <UsageRow label="Sent"            value={c.stats.totalSent} />
        <UsageRow label={`Replied (${replyRate}%)`} value={c.stats.totalReplied} />
        <UsageRow label="Opened"          value={c.stats.totalOpened} />
        {c.launchedAt && <UsageRow label="Launched at" value={fmt(c.launchedAt)} />}
        {c.pausedAt   && <UsageRow label="Paused at"   value={fmt(c.pausedAt)} />}
        {c.stats.lastSentAt && <UsageRow label="Last sent" value={fmt(c.stats.lastSentAt)} />}
      </div>
    </div>
  )
}

// ===== Access log =====
// Derivado das `sessions` do Better Auth. Sem instrumentação extra:
//   createdAt = login; updatedAt = última atividade; expiresAt > now = ativa.
// Logout não é registrado, então "Total time" é estimativa pelo updatedAt.
function fmtDateTime(iso?: string | null) {
  if (!iso) return "—"
  return new Date(iso).toLocaleString(undefined, {
    day: "numeric", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit",
  })
}
function fmtDuration(ms: number) {
  if (!ms || ms < 0) return "0m"
  const s = Math.floor(ms / 1000)
  const d = Math.floor(s / 86400)
  const h = Math.floor((s % 86400) / 3600)
  const m = Math.floor((s % 3600) / 60)
  if (d > 0) return `${d}d ${h}h`
  if (h > 0) return `${h}h ${m}m`
  if (m > 0) return `${m}m`
  return "<1m"
}
function AccessLogCard({ log }: { log: NonNullable<AdminUserDetail["accessLog"]> }) {
  return (
    <div className="rounded-2xl border border-[#e6e8ec] p-4 flex flex-col gap-4">
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
        <UsageRow label="Total logins" value={log.totalSessions} />
        <UsageRow label="Active sessions" value={log.activeSessions} />
        <UsageRow label="Total time on platform" value={fmtDuration(log.totalTimeMs)} />
        <UsageRow label="First login" value={fmtDateTime(log.firstLoginAt)} />
        <UsageRow label="Last login" value={fmtDateTime(log.lastLoginAt)} />
        <UsageRow label="Last activity" value={fmtDateTime(log.lastActivityAt)} />
      </div>
      {log.recent.length > 0 && (
        <div className="border-t border-[#f0f2f6] pt-3">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#98a2b3] mb-2">
            Recent sessions (last {log.recent.length})
          </div>
          <ul className="divide-y divide-[#f0f2f6]">
            {log.recent.map((s, i) => (
              <li key={i} className="flex items-center gap-3 py-2 text-xs">
                <Clock size={12} className="text-[#98a2b3] shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-[#2f2b54] truncate">
                    {fmtDateTime(s.loginAt)}
                  </div>
                  <div className="text-[#64748b] truncate">
                    Last activity {fmtDateTime(s.lastActivityAt)} · {fmtDuration(s.durationMs)}
                  </div>
                </div>
                {s.active ? (
                  <span className="text-[9px] font-bold rounded px-1.5 py-0.5 bg-emerald-100 text-emerald-700 uppercase shrink-0">Active</span>
                ) : (
                  <span className="text-[9px] font-bold rounded px-1.5 py-0.5 bg-[#f0f2f6] text-[#98a2b3] uppercase shrink-0">Ended</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-[10px] text-[#98a2b3] italic">
        Logout time isn't recorded — sessions end when they expire. Total time is an estimate based on last activity.
      </p>
    </div>
  )
}

// ===== Profile counts (addresses + socials) =====
function ProfileCountsCard({ counts }: { counts: NonNullable<AdminUserDetail["profileCounts"]> }) {
  const socials = [
    { key: "instagram" as const, label: "Instagram", icon: <Instagram size={13} /> },
    { key: "tiktok"    as const, label: "TikTok",    icon: <MessageCircle size={13} /> },
    { key: "youtube"   as const, label: "YouTube",   icon: <Youtube size={13} /> },
  ]
  function socialPill(state: "none" | "manual" | "oauth") {
    if (state === "oauth")  return <span className="text-[9px] font-bold rounded px-1.5 py-0.5 bg-emerald-100 text-emerald-700 uppercase">Verified</span>
    if (state === "manual") return <span className="text-[9px] font-bold rounded px-1.5 py-0.5 bg-[#e9e3ff] text-[#5e51a8] uppercase">Manual</span>
    return <span className="text-[9px] font-bold rounded px-1.5 py-0.5 bg-[#f0f2f6] text-[#98a2b3] uppercase">Empty</span>
  }
  return (
    <div className="rounded-2xl border border-[#e6e8ec] p-4 flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <div className="w-9 h-9 rounded-xl bg-[#f0eaff] text-[#5e51a8] flex items-center justify-center shrink-0">
          <Building2 size={15} />
        </div>
        <div className="flex-1">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#98a2b3]">Shipping addresses</div>
          <div className="text-sm font-bold text-[#2f2b54] tabular-nums">{counts.addresses} on file</div>
        </div>
      </div>
      <div className="border-t border-[#f0f2f6] pt-3">
        <div className="text-[10px] font-bold uppercase tracking-wider text-[#98a2b3] mb-2">Social accounts</div>
        <ul className="flex flex-col gap-1.5">
          {socials.map((s) => (
            <li key={s.key} className="flex items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 text-[#2f2b54] font-semibold">
                {s.icon} {s.label}
              </span>
              {socialPill(counts.socials[s.key])}
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
