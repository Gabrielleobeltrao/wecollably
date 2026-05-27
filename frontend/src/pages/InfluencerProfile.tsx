import { useEffect, useRef, useState } from "react"
import { useNavigate } from "react-router-dom"
import {
  User as UserIcon, Repeat, CreditCard, RefreshCw, Crown,
  Mail, Phone, MapPin, Calendar as CalendarIcon, Building2, Bell, AlertCircle, XCircle, LogOut,
} from "lucide-react"
import {
  saveProfile,
  getBillingInfo,
  openBillingPortal,
  createProCheckoutSession,
  cancelAtPeriodEnd,
  checkUsernameAvailable,
} from "../lib/api"
import type { BillingInfo } from "../lib/api"
import { authClient } from "../lib/authClient"
import SimpleEmailEditor from "../components/SimpleEmailEditor"
import UpgradePlan from "../components/UpgradePlan"
import Toast from "../components/Toast"

const MAIL_DOMAIN = "wecollably.com"

type AddressForm = {
  street?: string
  number?: string
  complement?: string
  neighborhood?: string
  state?: string
  zipCode?: string
}

type User = {
  firstName?: string
  lastName?: string
  username?: string
  birthday?: string
  phone?: string
  email?: string
  country?: string
  city?: string
  address?: AddressForm
  role?: string
  plan?: string
  monthEmailsSent?: number
  emailsPerMonthLimit?: number
  notifications?: { forwardReplies?: boolean }
  followupSettings?: {
    enabled?: boolean
    delayDays?: number
    maxCount?: number
    monthlyLimit?: number | null
  }
  followupTemplates?: { body: string }[]
}

type Tab = "personal" | "followups" | "billing"

const DEFAULT_FU_BODY = `<p>Hi {{firstName}},</p>
<p></p>
<p>I hope this message finds you well!</p>
<p></p>
<p>I wanted to follow up on my previous email to see if you had a chance to consider my proposal and the possibility of being included in your PR list. I understand how busy things can get and wanted to reiterate my enthusiasm for your brand. I'm truly excited about the potential of collaborating with {{companyName}}.</p>
<p></p>
<p>Looking forward to hearing from you soon!</p>`

// Auto-save: dispara `save(value)` 700ms (default) após qualquer mudança em `value`.
// Estado idle → saving → saved (volta a idle em 1.5s) | error. Pula a 1ª render
// pra não salvar o snapshot inicial vindo do localStorage.
type AutoSaveState = "idle" | "saving" | "saved" | "error"
function useAutoSave<T>(
  value: T,
  save: (v: T) => Promise<void>,
  opts?: { delay?: number; enabled?: boolean },
): AutoSaveState {
  const delay = opts?.delay ?? 700
  const enabled = opts?.enabled !== false
  const [state, setState] = useState<AutoSaveState>("idle")
  const firstRun = useRef(true)
  // Stringify pra comparação estrutural barata (objetos rasos)
  const key = JSON.stringify(value)

  useEffect(() => {
    if (firstRun.current) { firstRun.current = false; return }
    if (!enabled) return
    const t = setTimeout(async () => {
      setState("saving")
      try {
        await save(value)
        setState("saved")
        setTimeout(() => setState((s) => (s === "saved" ? "idle" : s)), 1500)
      } catch {
        setState("error")
      }
    }, delay)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled, delay])

  return state
}

function AutoSaveIndicator({ state }: { state: AutoSaveState }) {
  if (state === "idle") return null
  const cfg =
    state === "saving" ? { text: "Saving…", cls: "text-[#64748b] bg-[#f0f2f6]" }
    : state === "saved" ? { text: "✓ Saved",   cls: "text-emerald-700 bg-emerald-50" }
    :                     { text: "✗ Save failed", cls: "text-red-700 bg-red-50" }
  return (
    <span className={`text-[10px] font-bold rounded-full px-2.5 py-1 ${cfg.cls}`}>
      {cfg.text}
    </span>
  )
}

export default function InfluencerProfile() {
  const user: User = JSON.parse(localStorage.getItem("user") ?? "null") || {}
  const navigate = useNavigate()

  const [tab, setTab] = useState<Tab>("personal")
  const [showUpgrade, setShowUpgrade] = useState(false)
  const [toast, setToast] = useState<{ type: "success" | "error" | "info"; message: string } | null>(null)

  async function handleLogout() {
    try { await authClient.signOut() } catch {}
    localStorage.removeItem("user")
    navigate("/login", { replace: true })
  }

  // ===== Personal form =====
  const [form, setForm] = useState<User>({
    firstName: user?.firstName ?? "",
    lastName:  user?.lastName ?? "",
    username:  user?.username ?? "",
    birthday:  user?.birthday ?? "",
    phone:     user?.phone ?? "",
    email:     user?.email ?? "",
    country:   user?.country ?? "",
    city:      user?.city ?? "",
    address: {
      street:       user?.address?.street       ?? "",
      number:       user?.address?.number       ?? "",
      complement:   user?.address?.complement   ?? "",
      neighborhood: user?.address?.neighborhood ?? "",
      state:        user?.address?.state        ?? "",
      zipCode:      user?.address?.zipCode      ?? "",
    },
  })
  const [savingPersonal, setSavingPersonal] = useState(false)

  // Username availability check — manual via botão
  const [usernameStatus, setUsernameStatus] = useState<{ state: "idle" | "checking" | "available" | "taken" | "invalid"; reason?: string }>({ state: "idle" })
  // Reset status quando o input muda (evita mostrar resultado obsoleto)
  useEffect(() => {
    setUsernameStatus({ state: "idle" })
  }, [form.username])

  async function handleCheckUsername() {
    const candidate = (form.username || "").trim().toLowerCase()
    if (!candidate) {
      setUsernameStatus({ state: "invalid", reason: "empty" })
      return
    }
    if (candidate === (user?.username || "").toLowerCase()) {
      setUsernameStatus({ state: "idle" })
      setToast({ type: "info", message: "That's your current username." })
      return
    }
    setUsernameStatus({ state: "checking" })
    const r = await checkUsernameAvailable(candidate)
    if (r.available) setUsernameStatus({ state: "available" })
    else if (r.reason === "username_taken") setUsernameStatus({ state: "taken" })
    else setUsernameStatus({ state: "invalid", reason: r.reason })
  }

  function setField<K extends keyof User>(k: K, v: User[K]) {
    setForm((p) => ({ ...p, [k]: v }))
  }

  function setAddr<K extends keyof AddressForm>(k: K, v: AddressForm[K]) {
    setForm((p) => ({ ...p, address: { ...(p.address || {}), [k]: v } }))
  }

  // ===== Auto-save dos campos pessoais (tudo menos username) =====
  // Username fica fora por causa do conflito de unicidade (409) — exige Check + Apply manual.
  const personalAutoState = useAutoSave(
    {
      firstName: form.firstName ?? "",
      lastName:  form.lastName ?? "",
      birthday:  form.birthday ?? "",
      phone:     form.phone ?? "",
      country:   form.country ?? "",
      city:      form.city ?? "",
      address:   form.address ?? {},
    },
    async (payload) => {
      const updated = await saveProfile(payload)
      localStorage.setItem("user", JSON.stringify(updated))
    },
    { enabled: tab === "personal" },
  )

  // Apply username explícito — só funciona se o Check retornou "available"
  async function handleApplyUsername() {
    const candidate = (form.username || "").trim()
    if (!candidate || candidate === (user?.username || "")) return
    if (usernameStatus.state !== "available") {
      setToast({ type: "error", message: "Click Check first to confirm availability." })
      return
    }
    setSavingPersonal(true)
    try {
      const updated = await saveProfile({ username: candidate })
      localStorage.setItem("user", JSON.stringify(updated))
      setForm((p) => ({ ...p, ...updated }))
      setUsernameStatus({ state: "idle" })
      setToast({ type: "success", message: "Username updated." })
    } catch (e: any) {
      setToast({ type: "error", message: e?.message || "Failed to update username" })
    } finally {
      setSavingPersonal(false)
    }
  }

  // ===== Notifications =====
  const [forwardReplies, setForwardReplies] = useState<boolean>(!!user?.notifications?.forwardReplies)
  const [savingNotif, setSavingNotif] = useState(false)

  async function handleToggleForward(next: boolean) {
    setForwardReplies(next)
    setSavingNotif(true)
    try {
      const updated = await saveProfile({ notifications: { forwardReplies: next } })
      localStorage.setItem("user", JSON.stringify(updated))
    } catch (e: any) {
      setForwardReplies(!next)
      setToast({ type: "error", message: e?.message || "Failed to update notification setting" })
    } finally {
      setSavingNotif(false)
    }
  }

  // ===== Follow-ups =====
  // Limites espelhados do backend (backend/src/lib/followupLimits.ts)
  const FU_LIMITS = {
    delayDays:    { min: 3,  max: 30,   default: 7 },
    maxCount:     { min: 1,  max: 3,    default: 2 },
    monthlyLimit: { min: 10, max: 5000 },  // null = unlimited
  } as const
  function clamp(n: number, min: number, max: number) {
    if (!Number.isFinite(n)) return min
    return Math.min(max, Math.max(min, Math.floor(n)))
  }
  const [fuEnabled, setFuEnabled] = useState<boolean>(!!user?.followupSettings?.enabled)
  const [fuDelayDays, setFuDelayDays] = useState<number>(
    clamp(user?.followupSettings?.delayDays ?? FU_LIMITS.delayDays.default, FU_LIMITS.delayDays.min, FU_LIMITS.delayDays.max),
  )
  const [fuMaxCount, setFuMaxCount] = useState<number>(
    clamp(user?.followupSettings?.maxCount ?? FU_LIMITS.maxCount.default, FU_LIMITS.maxCount.min, FU_LIMITS.maxCount.max),
  )
  const [fuMonthlyLimit, setFuMonthlyLimit] = useState<number | null>(
    user?.followupSettings?.monthlyLimit == null
      ? null
      : clamp(user.followupSettings.monthlyLimit, FU_LIMITS.monthlyLimit.min, FU_LIMITS.monthlyLimit.max),
  )
  // N templates personalizados — 1 body por step (FU#1, FU#2, FU#3)
  const [fuBodies, setFuBodies] = useState<string[]>(() => {
    const existing = Array.isArray(user?.followupTemplates) ? user.followupTemplates : []
    const out: string[] = []
    const initialMax = clamp(user?.followupSettings?.maxCount ?? FU_LIMITS.maxCount.default,
                             FU_LIMITS.maxCount.min, FU_LIMITS.maxCount.max)
    for (let i = 0; i < initialMax; i++) {
      out.push(existing[i]?.body || (i === 0 ? DEFAULT_FU_BODY : ""))
    }
    return out
  })
  function setFuBodyAt(i: number, v: string) {
    setFuBodies(prev => {
      const copy = [...prev]
      copy[i] = v
      return copy
    })
  }
  // Quando user muda maxCount, ajusta o array de bodies (cresce com vazio, encolhe descartando)
  useEffect(() => {
    setFuBodies(prev => {
      if (prev.length === fuMaxCount) return prev
      if (prev.length < fuMaxCount) {
        return [...prev, ...Array(fuMaxCount - prev.length).fill("")]
      }
      return prev.slice(0, fuMaxCount)
    })
  }, [fuMaxCount])
  // ===== Auto-save dos follow-ups (settings + bodies) — só pra Pro =====
  // Bodies são HTML longos → debounce maior (1500ms) pra não disparar a cada tecla.
  const fuAutoState = useAutoSave(
    {
      followupSettings: {
        enabled:      fuEnabled,
        delayDays:    clamp(Number(fuDelayDays), FU_LIMITS.delayDays.min, FU_LIMITS.delayDays.max),
        maxCount:     clamp(Number(fuMaxCount),  FU_LIMITS.maxCount.min,  FU_LIMITS.maxCount.max),
        monthlyLimit: fuMonthlyLimit == null
          ? null
          : clamp(Number(fuMonthlyLimit), FU_LIMITS.monthlyLimit.min, FU_LIMITS.monthlyLimit.max),
      },
      followupTemplates: fuBodies
        .map((b) => ({ body: (b || "").trim() }))
        .filter((t) => t.body.length > 0),
    },
    async (payload) => {
      const updated = await saveProfile(payload)
      localStorage.setItem("user", JSON.stringify(updated))
    },
    { enabled: tab === "followups" && user?.plan === "pro", delay: 1500 },
  )

  // ===== Billing =====
  const [billing, setBilling] = useState<BillingInfo | null>(null)
  const [billingLoading, setBillingLoading] = useState(false)
  const [billingErr, setBillingErr] = useState<string | null>(null)

  async function loadBilling() {
    if (billingLoading) return
    setBillingLoading(true)
    setBillingErr(null)
    try {
      const data = await getBillingInfo()
      setBilling(data)
    } catch (e: any) {
      setBillingErr(e?.message || "Failed to load billing info")
    } finally {
      setBillingLoading(false)
    }
  }

  useEffect(() => {
    if (tab === "billing") loadBilling()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab])

  // ===== Render =====
  const fullName = [form.firstName, form.lastName].filter(Boolean).join(" ").trim() || user?.email || "Profile"
  const initial = (fullName || "?").charAt(0).toUpperCase()
  const isPro = user?.plan === "pro"

  return (
    <main className="flex flex-col w-full px-4 lg:px-10 pb-10">
      {/* ===== Header card ===== */}
      <section className="mt-10 rounded-3xl bg-white border-2 border-[#6f6aa1] p-4 lg:p-7 shadow-sm">
        <div className="flex items-start gap-3 lg:gap-5">
          <div className="w-12 h-12 lg:w-20 lg:h-20 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] flex items-center justify-center text-white text-lg lg:text-3xl font-bold shrink-0">
            {initial}
          </div>
          <div className="flex-1 min-w-0">
            <h1 className="text-base lg:text-2xl font-bold text-[#2f2b54] truncate">{fullName}</h1>
            <p className="text-xs lg:text-sm text-[#64748b] truncate">{user?.email}</p>
            <div className="mt-2 flex items-center gap-1.5 flex-wrap">
              {user?.role && (
                <span className="text-[9px] lg:text-[10px] font-bold rounded-full px-2 py-0.5 lg:px-2.5 lg:py-1 bg-[#f0f2f6] text-[#2f2b54] uppercase tracking-wider">{user.role}</span>
              )}
              {isPro ? (
                <span className="text-[9px] lg:text-[10px] font-bold rounded-full px-2 py-0.5 lg:px-2.5 lg:py-1 bg-gradient-to-r from-amber-400 to-pink-500 text-white inline-flex items-center gap-1 uppercase tracking-wider">
                  <Crown size={10} /> Pro
                </span>
              ) : (
                <span className="text-[9px] lg:text-[10px] font-bold rounded-full px-2 py-0.5 lg:px-2.5 lg:py-1 bg-[#f0f2f6] text-[#64748b] uppercase tracking-wider">Free plan</span>
              )}
            </div>
          </div>
          {/* Desktop: botão na mesma linha à direita */}
          {!isPro && (
            <div className="hidden lg:block">
              <UpgradeButton onClick={() => setShowUpgrade(true)} />
            </div>
          )}
        </div>
        {/* Mobile: botão full-width abaixo */}
        {!isPro && (
          <div className="lg:hidden mt-4">
            <button
              type="button"
              onClick={() => setShowUpgrade(true)}
              className="w-full h-10 rounded-full bg-gradient-to-r from-amber-400 to-pink-500 text-white text-sm font-bold inline-flex items-center justify-center gap-2 hover:opacity-90 shadow-sm"
            >
              <Crown size={14} /> Upgrade to Pro
            </button>
          </div>
        )}
      </section>

      {/* ===== Tabs ===== */}
      <nav className="mt-4 rounded-2xl border border-[#e6e8ec] bg-white p-1 flex items-center overflow-x-auto">
        <TabButton active={tab === "personal"}  onClick={() => setTab("personal")}  icon={<UserIcon size={14} />}>Personal info</TabButton>
        <TabButton active={tab === "followups"} onClick={() => setTab("followups")} icon={<Repeat size={14} />}>Follow-ups{!isPro && " (PRO)"}</TabButton>
        <TabButton active={tab === "billing"}   onClick={() => setTab("billing")}   icon={<CreditCard size={14} />}>Billing & Payments</TabButton>
      </nav>

      {/* ===== Personal info ===== */}
      {tab === "personal" && (
        <div className="mt-4 flex flex-col gap-4">
          <div className="flex justify-end -mb-2 h-5">
            <AutoSaveIndicator state={personalAutoState} />
          </div>
          <SectionCard
            icon={<UserIcon size={14} />}
            title="Identity"
            subtitle="The basics — how brands see you."
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="First name">
                <TextInput value={form.firstName ?? ""} onChange={(v) => setField("firstName", v)} placeholder="Your first name" />
              </Field>
              <Field label="Last name">
                <TextInput value={form.lastName ?? ""} onChange={(v) => setField("lastName", v)} placeholder="Your last name" />
              </Field>
              <Field label="Birthday" icon={<CalendarIcon size={12} />} hint="MM/DD/YYYY">
                <MaskedInput value={form.birthday ?? ""} onChange={(v) => setField("birthday", v)} placeholder="MM/DD/YYYY" />
              </Field>
              <Field label="Phone number" icon={<Phone size={12} />}>
                <TextInput value={form.phone ?? ""} onChange={(v) => setField("phone", v)} type="tel" placeholder="(11) 99999-9999" />
              </Field>
            </div>
          </SectionCard>

          <SectionCard
            icon={<Mail size={14} />}
            title="Email handle"
            subtitle="Brands receive your emails from this address — and replies route back here."
          >
            <Field
              label="Username"
              hint={
                usernameStatus.state === "checking" ? "Checking…"
                : usernameStatus.state === "available" ? "✓ Available — click Apply to confirm"
                : usernameStatus.state === "taken" ? "✗ Already taken — try another"
                : usernameStatus.state === "invalid" ? `✗ Invalid (${usernameStatus.reason || "format"})`
                : "3–30 chars · lowercase, numbers, hyphens"
              }
            >
              <div className="flex items-stretch gap-2">
                <div className="flex flex-1 min-w-0 items-center rounded-full border border-[#e6e8ec] bg-white overflow-hidden focus-within:ring-2 focus-within:ring-[#2f2b54]/20 focus-within:border-[#2f2b54]/40">
                  <input
                    value={form.username ?? ""}
                    onChange={(e) => setField("username", e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))}
                    placeholder="your-name"
                    maxLength={30}
                    className="flex-1 min-w-0 h-10 px-4 text-sm text-[#2f2b54] bg-transparent focus:outline-none"
                  />
                  <span className="pr-4 pl-2 text-sm text-[#98a2b3] font-mono whitespace-nowrap">
                    @{MAIL_DOMAIN}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleCheckUsername}
                  disabled={usernameStatus.state === "checking" || !form.username?.trim()}
                  className={`h-10 px-4 rounded-full text-xs font-bold transition shrink-0 inline-flex items-center gap-1.5 ${
                    usernameStatus.state === "available"
                      ? "bg-emerald-100 text-emerald-700"
                      : usernameStatus.state === "taken" || usernameStatus.state === "invalid"
                        ? "bg-red-100 text-red-700"
                        : "bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white hover:opacity-90"
                  } disabled:opacity-50 disabled:cursor-not-allowed`}
                >
                  {usernameStatus.state === "checking" ? "Checking…"
                    : usernameStatus.state === "available" ? "✓ Free"
                    : usernameStatus.state === "taken" ? "✗ Taken"
                    : usernameStatus.state === "invalid" ? "✗ Invalid"
                    : "Check"}
                </button>
                {usernameStatus.state === "available" && (
                  <button
                    type="button"
                    onClick={handleApplyUsername}
                    disabled={savingPersonal}
                    className="h-10 px-4 rounded-full text-xs font-bold transition shrink-0 inline-flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50"
                  >
                    {savingPersonal ? "Applying…" : "Apply"}
                  </button>
                )}
              </div>
            </Field>
            <div className={`mt-3 rounded-xl border px-3 py-2 text-xs flex items-center gap-2 ${
              usernameStatus.state === "taken" || usernameStatus.state === "invalid"
                ? "border-red-200 bg-red-50 text-red-700"
                : "border-[#e6e8ec] bg-[#f8f9fb] text-[#64748b]"
            }`}>
              <Mail size={12} className="shrink-0" />
              <span>Your email will be: <b className="text-[#2f2b54]">{(form.username || user?.username || "your-name").trim() || "your-name"}@{MAIL_DOMAIN}</b></span>
            </div>
          </SectionCard>

          <SectionCard
            icon={<Mail size={14} />}
            title="Contact"
            subtitle="How brands reach you."
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Email" icon={<Mail size={12} />} hint="Used for login and reply forwarding">
                <TextInput value={form.email ?? ""} onChange={(v) => setField("email", v)} type="email" placeholder="you@email.com" />
              </Field>
            </div>
          </SectionCard>

          <SectionCard
            icon={<MapPin size={14} />}
            title="Address"
            subtitle="Where you are based — used for tax docs and partnerships."
          >
            <div className="grid grid-cols-1 sm:grid-cols-6 gap-4">
              <div className="sm:col-span-2">
                <Field label="Zip code">
                  <TextInput value={form.address?.zipCode ?? ""} onChange={(v) => setAddr("zipCode", v)} placeholder="01310-100" />
                </Field>
              </div>
              <div className="sm:col-span-4">
                <Field label="Street">
                  <TextInput value={form.address?.street ?? ""} onChange={(v) => setAddr("street", v)} placeholder="Av. Paulista" />
                </Field>
              </div>
              <div className="sm:col-span-2">
                <Field label="Number">
                  <TextInput value={form.address?.number ?? ""} onChange={(v) => setAddr("number", v)} placeholder="1000" />
                </Field>
              </div>
              <div className="sm:col-span-4">
                <Field label="Complement">
                  <TextInput value={form.address?.complement ?? ""} onChange={(v) => setAddr("complement", v)} placeholder="Apt 45" />
                </Field>
              </div>
              <div className="sm:col-span-3">
                <Field label="Neighborhood">
                  <TextInput value={form.address?.neighborhood ?? ""} onChange={(v) => setAddr("neighborhood", v)} placeholder="Bela Vista" />
                </Field>
              </div>
              <div className="sm:col-span-3">
                <Field label="City" icon={<Building2 size={12} />}>
                  <TextInput value={form.city ?? ""} onChange={(v) => setField("city", v)} placeholder="São Paulo" />
                </Field>
              </div>
              <div className="sm:col-span-2">
                <Field label="State / Province">
                  <TextInput value={form.address?.state ?? ""} onChange={(v) => setAddr("state", v)} placeholder="SP" />
                </Field>
              </div>
              <div className="sm:col-span-4">
                <Field label="Country" icon={<MapPin size={12} />}>
                  <TextInput value={form.country ?? ""} onChange={(v) => setField("country", v)} placeholder="Brazil" />
                </Field>
              </div>
            </div>
          </SectionCard>

          <SectionCard
            icon={<Bell size={14} />}
            title="Notifications"
            subtitle="Choose how you get pinged when brands reply."
          >
            <ToggleRow
              title="Forward replies to my email"
              description={`When a brand replies, also send a copy to ${form.email || "your email"}`}
              checked={forwardReplies}
              onChange={handleToggleForward}
              loading={savingNotif}
            />
          </SectionCard>

        </div>
      )}

      {/* ===== Follow-ups ===== */}
      {tab === "followups" && (
        <div className="mt-4 flex flex-col gap-4">
          {isPro && (
            <div className="flex justify-end -mb-2 h-5">
              <AutoSaveIndicator state={fuAutoState} />
            </div>
          )}
          {/* Info banner */}
          <div className={`rounded-2xl border p-5 flex gap-4 ${
            isPro
              ? "bg-blue-50 border-blue-100"
              : "bg-gradient-to-br from-amber-50 via-orange-50 to-pink-50 border-pink-200"
          }`}>
            <div className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 shadow-sm ${
              isPro
                ? "bg-blue-500 text-white"
                : "bg-gradient-to-br from-amber-400 to-pink-500 text-white"
            }`}>
              {isPro ? <Repeat size={18} /> : <Crown size={18} />}
            </div>
            <div className="flex-1 min-w-0 text-sm text-[#2f2b54]">
              <div className="font-bold mb-1">{isPro ? "How follow-ups work" : "Pro feature"}</div>
              {isPro ? (
                <p className="text-[#64748b] leading-relaxed">
                  Follow-ups are sent automatically <b>after your initial email</b>. Each one counts against your monthly email limit.
                  If the recipient <b>replies at any time</b>, the follow-up flow stops automatically for that thread.
                </p>
              ) : (
                <>
                  <p className="text-[#64748b] leading-relaxed mb-3">
                    Automatic follow-ups are part of the Pro plan. Upgrade to enable them.
                  </p>
                  <UpgradeButton onClick={() => setShowUpgrade(true)} size="sm" />
                </>
              )}
            </div>
          </div>

          {/* Settings card */}
          <SectionCard
            icon={<Repeat size={14} />}
            title="Cadence settings"
            subtitle="When and how often to chase a reply. Limits below are enforced — anti-spam."
            disabled={!isPro}
          >
            <ToggleRow
              title="Enable automatic follow-ups"
              description="When off, no follow-ups are scheduled."
              checked={fuEnabled}
              onChange={setFuEnabled}
            />
            <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-4">
              <Field label="Delay (days)" hint={`Min ${FU_LIMITS.delayDays.min}, max ${FU_LIMITS.delayDays.max} · weeklong cadence recommended`}>
                <NumberInput
                  value={fuDelayDays}
                  onChange={(v) => setFuDelayDays(clamp(v, FU_LIMITS.delayDays.min, FU_LIMITS.delayDays.max))}
                  min={FU_LIMITS.delayDays.min}
                  max={FU_LIMITS.delayDays.max}
                />
              </Field>
              <Field label="Max per contact" hint={`Hard cap ${FU_LIMITS.maxCount.max} (after this, brands stop responding)`}>
                <NumberInput
                  value={fuMaxCount}
                  onChange={(v) => setFuMaxCount(clamp(v, FU_LIMITS.maxCount.min, FU_LIMITS.maxCount.max))}
                  min={FU_LIMITS.maxCount.min}
                  max={FU_LIMITS.maxCount.max}
                />
              </Field>
              <Field label="Monthly limit" hint={fuMonthlyLimit == null
                ? "Unlimited — sending across many brands is fine"
                : `${FU_LIMITS.monthlyLimit.min}–${FU_LIMITS.monthlyLimit.max} follow-ups / month`}>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={FU_LIMITS.monthlyLimit.min}
                    max={FU_LIMITS.monthlyLimit.max}
                    value={fuMonthlyLimit ?? ""}
                    disabled={fuMonthlyLimit == null}
                    placeholder="—"
                    onChange={(e) => {
                      const v = e.target.value
                      setFuMonthlyLimit(v === "" ? null : clamp(Number(v), FU_LIMITS.monthlyLimit.min, FU_LIMITS.monthlyLimit.max))
                    }}
                    className="flex-1 min-w-0 h-10 px-4 rounded-full border border-[#e6e8ec] bg-white text-sm text-[#2f2b54] focus:outline-none focus:ring-2 focus:ring-[#2f2b54]/20 focus:border-[#2f2b54]/40 disabled:bg-[#f0f2f6] disabled:text-[#98a2b3] no-spinner"
                  />
                  <label className="flex items-center gap-1.5 text-[11px] font-semibold text-[#64748b] cursor-pointer shrink-0 select-none">
                    <input
                      type="checkbox"
                      checked={fuMonthlyLimit == null}
                      onChange={(e) => setFuMonthlyLimit(e.target.checked ? null : FU_LIMITS.monthlyLimit.min)}
                      className="w-3.5 h-3.5 accent-[#2f2b54] cursor-pointer"
                    />
                    No limit
                  </label>
                </div>
              </Field>
            </div>

            {/* Anti-spam summary */}
            <div className="mt-4 rounded-2xl bg-amber-50 border border-amber-100 p-3 flex items-start gap-2.5">
              <AlertCircle size={14} className="text-amber-600 shrink-0 mt-0.5" />
              <div className="text-[11px] text-amber-900 leading-relaxed">
                <b>Anti-spam rules:</b> max <b>{FU_LIMITS.maxCount.max} follow-ups per contact</b> and at least
                <b> {FU_LIMITS.delayDays.min} days</b> between sends — enforced on save and at send-time. If a brand
                replies, follow-ups stop automatically. The monthly limit is just an optional safety cap.
              </div>
            </div>
          </SectionCard>

          {/* Body editors — one per follow-up step */}
          <SectionCard
            icon={<Mail size={14} />}
            title="Follow-up messages"
            subtitle={`One message per step. Steps without a custom body will reuse the previous one.`}
            disabled={!isPro}
          >
            <div className="flex flex-col gap-5">
              {fuBodies.map((body, i) => (
                <div key={i} className="flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] uppercase tracking-wider font-bold text-[#6f6aa1] flex items-center gap-1.5">
                      <Repeat size={11} /> Follow-up #{i + 1}
                      <span className="text-[#98a2b3] font-semibold normal-case tracking-normal">
                        · sends ~{fuDelayDays * (i + 1)} days after the initial email
                      </span>
                    </span>
                    {body.trim() === "" && i > 0 && (
                      <span className="text-[10px] font-bold text-[#98a2b3]">empty → reuses #{i}</span>
                    )}
                  </div>
                  <SimpleEmailEditor value={body} onChange={(v) => setFuBodyAt(i, v)} />
                </div>
              ))}
            </div>
          </SectionCard>
        </div>
      )}

      {/* ===== Billing ===== */}
      {tab === "billing" && (
        <div className="mt-4 flex flex-col gap-4">
          {billingErr && (
            <div className="rounded-2xl border border-red-100 bg-red-50 p-4 text-sm text-red-700 flex items-center gap-2">
              <AlertCircle size={16} /> {billingErr}
            </div>
          )}

          {/* Summary cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <BillingTile
              label="Current plan"
              value={billing?.plan ? <span className="capitalize">{billing.plan}</span> : "—"}
              hint={billing?.status ? `Status: ${billing.status}` : "Loading…"}
              accent={billing?.plan === "pro" ? "pro" : undefined}
            />
            <BillingTile
              label="Paid through"
              value={fmtDate(billing?.paidThrough)}
              hint={billing ? "Period end" : "—"}
            />
            <BillingTile
              label="Next charge"
              value={fmtDate(billing?.nextChargeAt)}
              hint={billing?.cancelAtPeriodEnd ? "Will cancel at period end" : "Auto-renew"}
              accent={billing?.cancelAtPeriodEnd ? "warning" : undefined}
            />
          </div>

          {/* Past due alert */}
          {billing?.status === "past_due" && (
            <div className="rounded-2xl border border-red-100 bg-red-50 p-4 text-sm text-red-700 flex items-start gap-3">
              <AlertCircle size={18} className="shrink-0 mt-0.5" />
              <div>
                <div className="font-bold">Payment failed</div>
                <p className="mt-1 text-red-600">Please update your card in the Billing Portal to restore Pro access.</p>
              </div>
            </div>
          )}

          {/* Actions card */}
          <SectionCard
            icon={<CreditCard size={14} />}
            title="Manage subscription"
            subtitle="Change plan, update payment method or cancel."
            actions={
              <button
                onClick={loadBilling}
                disabled={billingLoading}
                className="text-xs font-bold text-[#64748b] hover:text-[#2f2b54] inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <RefreshCw size={12} className={billingLoading ? "animate-spin" : undefined} />
                {billingLoading ? "Refreshing…" : "Refresh"}
              </button>
            }
          >
            {billingLoading && !billing ? (
              <p className="text-sm text-[#64748b]">Loading billing info…</p>
            ) : billing ? (
              <div className="flex items-center gap-3 flex-wrap">
                {billing.plan === "free" && (
                  <UpgradeButton
                    onClick={() =>
                      createProCheckoutSession().catch((e) =>
                        setToast({ type: "error", message: e?.message || "Failed to start checkout." }),
                      )
                    }
                  />
                )}
                {billing.plan === "pro" && (
                  <button
                    type="button"
                    onClick={() =>
                      openBillingPortal().catch((e) =>
                        setToast({ type: "error", message: e?.message || "Failed to open billing portal." }),
                      )
                    }
                    className="h-10 px-6 rounded-full bg-[#2f2b54] text-white text-sm font-bold hover:opacity-90 inline-flex items-center gap-2"
                  >
                    <CreditCard size={14} /> Open billing portal
                  </button>
                )}
                {billing.plan === "pro" && !billing.cancelAtPeriodEnd && (
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await cancelAtPeriodEnd()
                        await loadBilling()
                        setToast({ type: "success", message: "Cancellation at period end activated." })
                      } catch (e: any) {
                        setToast({ type: "error", message: e?.message || "Failed to cancel." })
                      }
                    }}
                    className="h-10 px-5 rounded-full border border-red-200 text-red-500 text-sm font-bold hover:bg-red-50 inline-flex items-center gap-2 ml-auto"
                  >
                    <XCircle size={14} /> Cancel at period end
                  </button>
                )}
              </div>
            ) : (
              <p className="text-sm text-[#64748b]">No billing info available.</p>
            )}
          </SectionCard>
        </div>
      )}

      {/* ===== Sign out (sempre visível, abaixo das tabs) ===== */}
      <div className="mt-8 flex justify-center">
        <button
          type="button"
          onClick={handleLogout}
          className="inline-flex items-center gap-2 h-10 px-5 rounded-full border border-[#e6e8ec] bg-white text-[#64748b] text-sm font-bold hover:text-red-500 hover:border-red-200 hover:bg-red-50 transition"
        >
          <LogOut size={14} /> Sign out
        </button>
      </div>

      <UpgradePlan
        open={showUpgrade}
        onClose={() => setShowUpgrade(false)}
        user={{
          plan: user?.plan === "pro" ? "pro" : "free",
          monthEmailsSent: user?.monthEmailsSent,
          emailsPerMonthLimit: user?.emailsPerMonthLimit,
        }}
        reason="You need the Pro plan to use this feature. Upgrade to continue."
        ctaLabel="Upgrade to Pro"
      />

      <Toast
        open={!!toast}
        type={toast?.type}
        message={toast?.message || ""}
        onClose={() => setToast(null)}
      />
    </main>
  )
}

// ===== Helpers =====

function UpgradeButton({
  onClick, label = "Upgrade to Pro", size = "md",
}: {
  onClick: () => void
  label?: string
  size?: "sm" | "md"
}) {
  const sizeCls = size === "sm" ? "h-9 px-4 text-xs gap-1.5" : "h-10 px-6 text-sm gap-2"
  return (
    <button
      type="button"
      onClick={onClick}
      className={`${sizeCls} rounded-full bg-gradient-to-r from-amber-400 to-pink-500 text-white font-bold hover:opacity-90 transition inline-flex items-center shadow-sm shrink-0`}
    >
      <Crown size={size === "sm" ? 12 : 14} /> {label}
    </button>
  )
}

function fmtDate(d?: string | null): string {
  if (!d) return "—"
  const dt = new Date(d)
  if (isNaN(+dt)) return "—"
  return dt.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })
}

function TabButton({
  active, onClick, icon, children,
}: {
  active: boolean
  onClick: () => void
  icon: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex-1 sm:flex-none flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold whitespace-nowrap rounded-xl transition ${
        active
          ? "bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white shadow-sm"
          : "text-[#64748b] hover:bg-[#f0f2f6] hover:text-[#2f2b54]"
      }`}
    >
      {icon}
      {children}
    </button>
  )
}

function SectionCard({
  icon, title, subtitle, children, disabled, actions,
}: {
  icon: React.ReactNode
  title: string
  subtitle?: string
  children: React.ReactNode
  disabled?: boolean
  actions?: React.ReactNode
}) {
  return (
    <section className={`rounded-2xl border border-[#e6e8ec] bg-white p-5 lg:p-6 ${disabled ? "opacity-60" : ""}`}>
      <header className="flex items-start justify-between gap-3 mb-4">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-9 h-9 rounded-full bg-[#f0f2f6] text-[#6f6aa1] flex items-center justify-center shrink-0">
            {icon}
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-[#2f2b54]">{title}</h2>
            {subtitle && <p className="text-xs text-[#64748b] mt-0.5">{subtitle}</p>}
          </div>
        </div>
        {actions}
      </header>
      <div className={disabled ? "pointer-events-none" : ""}>
        {children}
      </div>
    </section>
  )
}

function Field({
  label, icon, hint, children,
}: {
  label: string
  icon?: React.ReactNode
  hint?: string
  children: React.ReactNode
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-[11px] uppercase tracking-wider font-bold text-[#98a2b3] flex items-center gap-1.5">
        {icon} {label}
      </span>
      {children}
      {hint && <span className="text-[10px] text-[#98a2b3]">{hint}</span>}
    </label>
  )
}

function TextInput({
  value, onChange, type = "text", placeholder,
}: {
  value: string
  onChange: (v: string) => void
  type?: string
  placeholder?: string
}) {
  return (
    <input
      type={type}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className="w-full h-10 px-4 rounded-full border border-[#e6e8ec] bg-white text-sm text-[#2f2b54] placeholder:text-[#98a2b3] focus:outline-none focus:ring-2 focus:ring-[#2f2b54]/20 focus:border-[#2f2b54]/40"
    />
  )
}

function MaskedInput({
  value, onChange, placeholder,
}: {
  value: string
  onChange: (v: string) => void
  placeholder?: string
}) {
  // Aplica máscara MM/DD/YYYY na digitação (10 chars máx)
  function apply(raw: string) {
    const digits = raw.replace(/\D/g, "").slice(0, 8)
    let out = digits
    if (digits.length > 2) out = `${digits.slice(0, 2)}/${digits.slice(2)}`
    if (digits.length > 4) out = `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`
    return out
  }
  return (
    <input
      type="text"
      inputMode="numeric"
      value={value}
      onChange={(e) => onChange(apply(e.target.value))}
      placeholder={placeholder}
      maxLength={10}
      className="w-full h-10 px-4 rounded-full border border-[#e6e8ec] bg-white text-sm text-[#2f2b54] placeholder:text-[#98a2b3] focus:outline-none focus:ring-2 focus:ring-[#2f2b54]/20 focus:border-[#2f2b54]/40"
    />
  )
}

function NumberInput({
  value, onChange, min, max,
}: {
  value: number
  onChange: (v: number) => void
  min?: number
  max?: number
}) {
  return (
    <input
      type="number"
      min={min}
      max={max}
      value={value}
      onChange={(e) => onChange(Number(e.target.value || 0))}
      className="w-full h-10 px-4 rounded-full border border-[#e6e8ec] bg-white text-sm text-[#2f2b54] focus:outline-none focus:ring-2 focus:ring-[#2f2b54]/20 focus:border-[#2f2b54]/40 no-spinner"
    />
  )
}

function ToggleRow({
  title, description, checked, onChange, loading,
}: {
  title: string
  description?: string
  checked: boolean
  onChange: (v: boolean) => void
  loading?: boolean
}) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-2xl bg-[#f8f9fb] border border-[#e6e8ec] p-4">
      <div className="min-w-0">
        <div className="text-sm font-bold text-[#2f2b54]">{title}</div>
        {description && <div className="text-xs text-[#64748b] mt-0.5 truncate">{description}</div>}
      </div>
      <button
        type="button"
        onClick={() => onChange(!checked)}
        disabled={loading}
        aria-pressed={checked}
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition disabled:opacity-50 ${
          checked ? "bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1]" : "bg-gray-300"
        }`}
      >
        <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transform transition ${checked ? "translate-x-5" : "translate-x-0.5"}`} />
      </button>
    </div>
  )
}

function BillingTile({
  label, value, hint, accent,
}: {
  label: string
  value: React.ReactNode
  hint?: string
  accent?: "pro" | "warning"
}) {
  const accentCls =
    accent === "pro"     ? "from-amber-50 to-pink-50 border-amber-200"
    : accent === "warning" ? "from-amber-50 to-amber-100 border-amber-200"
    : "from-white to-white border-[#e6e8ec]"
  return (
    <div className={`rounded-2xl border bg-gradient-to-br ${accentCls} p-5`}>
      <div className="text-[10px] uppercase tracking-wider font-bold text-[#98a2b3]">{label}</div>
      <div className="mt-1 text-lg font-bold text-[#2f2b54] tabular-nums">{value}</div>
      {hint && <div className="text-[11px] text-[#64748b] mt-1">{hint}</div>}
    </div>
  )
}
