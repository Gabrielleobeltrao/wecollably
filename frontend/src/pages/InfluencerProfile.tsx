import { useEffect, useRef, useState } from "react"
import { useNavigate } from "react-router-dom"
import {
  User as UserIcon, CreditCard, RefreshCw, Crown,
  Mail, Phone, MapPin, Calendar as CalendarIcon, Building2, AlertCircle, XCircle, LogOut,
  Sparkles, Instagram, Youtube, Music2,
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
  followupSettings?: {
    enabled?: boolean
    delayDays?: number
    maxCount?: number
    monthlyLimit?: number | null
  }
  followupTemplates?: { body: string }[]
}

type Tab = "personal" | "social" | "billing"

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

  // ===== Social accounts (modo MANUAL) =====
  // Creator preenche os números — alimenta variáveis {{instagramFollowers}},
  // {{tiktokHandle}}, etc. nos templates. Não tem selo "Verified" (esse é só OAuth).
  type PlatformKey = "instagram" | "tiktok" | "youtube"
  type ManualSocial = {
    handle: string
    followers: string         // string pra input controlado, convertemos no save
    avgViews: string
    engagementRate: string
    topCountry: string
    ageRange: string
    genderSplit: string
  }
  const emptyManual: ManualSocial = {
    handle: "", followers: "", avgViews: "", engagementRate: "",
    topCountry: "", ageRange: "", genderSplit: "",
  }
  function hydrateManual(src: any): ManualSocial {
    if (!src) return { ...emptyManual }
    return {
      handle:         String(src.handle ?? ""),
      followers:      src.followers      != null ? String(src.followers)      : "",
      avgViews:       src.avgViews       != null ? String(src.avgViews)       : "",
      engagementRate: src.engagementRate != null ? String(src.engagementRate) : "",
      topCountry:     String(src.topCountry  ?? ""),
      ageRange:       String(src.ageRange    ?? ""),
      genderSplit:    String(src.genderSplit ?? ""),
    }
  }
  const [socialForm, setSocialForm] = useState<Record<PlatformKey, ManualSocial>>(() => {
    const s = (user as any)?.socialAccounts || {}
    return {
      instagram: hydrateManual(s.instagram),
      tiktok:    hydrateManual(s.tiktok),
      youtube:   hydrateManual(s.youtube),
    }
  })
  const socialAutoState = useAutoSave(
    socialForm,
    async (f) => {
      const updated = await saveProfile({
        socialAccounts: {
          instagram: f.instagram,
          tiktok:    f.tiktok,
          youtube:   f.youtube,
        },
      })
      if (updated) localStorage.setItem("user", JSON.stringify(updated))
    },
    { enabled: tab === "social", delay: 900 },
  )

  function setSocialField(p: PlatformKey, field: keyof ManualSocial, value: string) {
    setSocialForm((prev) => ({ ...prev, [p]: { ...prev[p], [field]: value } }))
  }

  // ===== (legacy oauth bloco — não tocar; mantido pra restaurar quando reativar) =====
  // Descomenta tudo abaixo (state + creator profile auto-save + OAuth callback handler)
  // quando liberar as integrações de Instagram/TikTok/YouTube.
  /*
  type Accounts = { instagram: SocialAccount; tiktok: SocialAccount; youtube: SocialAccount }
  const emptyAcc: SocialAccount = { connected: false, source: null, verified: false, handle: null, followers: 0 }
  const [socialAccounts, setSocialAccounts] = useState<Accounts>(() => {
    const s = (user as any)?.socialAccounts || {}
    return {
      instagram: { ...emptyAcc, ...(s.instagram || {}) },
      tiktok:    { ...emptyAcc, ...(s.tiktok    || {}) },
      youtube:   { ...emptyAcc, ...(s.youtube   || {}) },
    }
  })

  // ===== Creator profile (niche, content style, bio, languages) — auto-save =====
  const initialCP = (user as any)?.creatorProfile || {}
  const [creatorProfile, setCreatorProfile] = useState({
    niche:        initialCP.niche        || "",
    contentStyle: initialCP.contentStyle || "",
    bio:          initialCP.bio          || "",
    languagesStr: Array.isArray(initialCP.languages) ? initialCP.languages.join(", ") : "",
  })
  const creatorAutoState = useAutoSave(
    creatorProfile,
    async (p) => {
      const updated = await saveProfile({
        creatorProfile: {
          niche:        p.niche,
          contentStyle: p.contentStyle,
          bio:          p.bio,
          languages:    p.languagesStr.split(",").map((s: string) => s.trim()).filter(Boolean),
        },
      })
      if (updated) localStorage.setItem("user", JSON.stringify(updated))
    },
    { enabled: tab === "social", delay: 900 },
  )
  async function refreshSocialAccounts() {
    const u = await fetchCurrentUser()
    if (u) {
      localStorage.setItem("user", JSON.stringify(u))
      const s = u.socialAccounts || {}
      setSocialAccounts({
        instagram: { ...emptyAcc, ...(s.instagram || {}) },
        tiktok:    { ...emptyAcc, ...(s.tiktok    || {}) },
        youtube:   { ...emptyAcc, ...(s.youtube   || {}) },
      })
    }
  }
  // Detecta retorno do OAuth callback (?social=connected|error)
  useEffect(() => {
    const params = new URLSearchParams(location.search)
    const status = params.get("social")
    const platform = params.get("platform")
    if (status === "connected" && platform) {
      setToast({ type: "success", message: `${platform[0].toUpperCase() + platform.slice(1)} connected ✓` })
      setTab("social")
      refreshSocialAccounts()
      window.history.replaceState({}, "", window.location.pathname)
    } else if (status === "error") {
      setToast({ type: "error", message: `Failed to connect ${platform || "account"}. Try again.` })
      setTab("social")
      window.history.replaceState({}, "", window.location.pathname)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  */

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

  // ===== Addresses (multi — por país) =====
  // Creators usam mailbox forwarders em outros países. Cada entry é
  // self-contained com seu próprio country/city. Migra do legado (address +
  // city + country no topo) em entries[0] na primeira hidratação.
  type AddressEntry = {
    _id?: string
    label:        string
    country:      string
    city:         string
    street:       string
    number:       string
    complement:   string
    neighborhood: string
    state:        string
    zipCode:      string
    isPrimary:    boolean
  }
  const emptyEntry = (): AddressEntry => ({
    label: "", country: "", city: "", street: "", number: "",
    complement: "", neighborhood: "", state: "", zipCode: "",
    isPrimary: false,
  })
  const [addresses, setAddresses] = useState<AddressEntry[]>(() => {
    const fromServer = (user as any)?.addresses
    if (Array.isArray(fromServer) && fromServer.length > 0) {
      return fromServer.map((a: any, i: number) => ({
        _id:          a._id ? String(a._id) : undefined,
        label:        String(a.label        ?? ""),
        country:      String(a.country      ?? ""),
        city:         String(a.city         ?? ""),
        street:       String(a.street       ?? ""),
        number:       String(a.number       ?? ""),
        complement:   String(a.complement   ?? ""),
        neighborhood: String(a.neighborhood ?? ""),
        state:        String(a.state        ?? ""),
        zipCode:      String(a.zipCode      ?? ""),
        isPrimary:    !!a.isPrimary || (i === 0 && !fromServer.some((x: any) => x.isPrimary)),
      }))
    }
    // Migra legado: address + city + country do topo → entries[0]
    const hasLegacy = !!(user?.address?.street || user?.address?.zipCode || user?.city || user?.country)
    if (hasLegacy) {
      return [{
        ...emptyEntry(),
        label:        "Primary",
        country:      user?.country ?? "",
        city:         user?.city ?? "",
        street:       user?.address?.street ?? "",
        number:       user?.address?.number ?? "",
        complement:   user?.address?.complement ?? "",
        neighborhood: user?.address?.neighborhood ?? "",
        state:        user?.address?.state ?? "",
        zipCode:      user?.address?.zipCode ?? "",
        isPrimary:    true,
      }]
    }
    return []
  })
  function updateAddress(idx: number, field: keyof AddressEntry, value: any) {
    setAddresses((prev) => prev.map((a, i) => i === idx ? { ...a, [field]: value } : a))
  }
  function addAddress() {
    setAddresses((prev) => [...prev, { ...emptyEntry(), isPrimary: prev.length === 0 }])
  }
  function removeAddress(idx: number) {
    setAddresses((prev) => {
      const next = prev.filter((_, i) => i !== idx)
      // Se removeu o primary, marca o primeiro restante
      if (prev[idx]?.isPrimary && next.length > 0 && !next.some((a) => a.isPrimary)) {
        next[0] = { ...next[0], isPrimary: true }
      }
      return next
    })
  }
  function setPrimary(idx: number) {
    setAddresses((prev) => prev.map((a, i) => ({ ...a, isPrimary: i === idx })))
  }
  const addressesAutoState = useAutoSave(
    addresses,
    async (list) => {
      const updated = await saveProfile({ addresses: list })
      if (updated) localStorage.setItem("user", JSON.stringify(updated))
    },
    { enabled: tab === "personal", delay: 900 },
  )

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
        <TabButton active={tab === "social"}    onClick={() => setTab("social")}    icon={<Sparkles size={14} />}>Social accounts</TabButton>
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
            title="Addresses"
            subtitle="Add multiple shipping addresses — useful when brands ship from different countries (e.g. a US mailbox forwarder)."
            actions={
              <div className="flex items-center gap-2">
                <AutoSaveIndicator state={addressesAutoState} />
                <button
                  type="button"
                  onClick={addAddress}
                  className="text-xs font-bold text-[#5e51a8] hover:text-[#bf2d99] inline-flex items-center gap-1"
                >
                  + Add address
                </button>
              </div>
            }
          >
            {addresses.length === 0 ? (
              <div className="rounded-2xl border-2 border-dashed border-[#e6e8ec] bg-[#fafbfc] px-5 py-8 text-center">
                <p className="text-xs text-[#64748b]">No addresses yet. Add one so brands can ship products to you.</p>
                <button
                  type="button"
                  onClick={addAddress}
                  className="mt-4 inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-full gradient-brand text-white text-xs font-bold hover:opacity-90"
                >
                  + Add first address
                </button>
              </div>
            ) : (
              <div className="flex flex-col gap-4">
                {addresses.map((addr, idx) => (
                  <AddressEntryCard
                    key={addr._id || `idx-${idx}`}
                    index={idx}
                    addr={addr}
                    onChange={(field, v) => updateAddress(idx, field, v)}
                    onRemove={() => removeAddress(idx)}
                    onSetPrimary={() => setPrimary(idx)}
                    canRemove={addresses.length > 1}
                  />
                ))}
              </div>
            )}
          </SectionCard>

        </div>
      )}

      {/* ===== Social accounts (manual entry — alimenta variáveis de template) ===== */}
      {tab === "social" && (
        <div className="mt-4 flex flex-col gap-4">
          <div className="flex justify-end -mb-2 h-5">
            <AutoSaveIndicator state={socialAutoState} />
          </div>

          <SectionCard
            icon={<Sparkles size={14} />}
            title="Your social presence"
            subtitle="Fill in your numbers to use them as variables in your templates (auto-saves as you type)."
          >
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <SocialManualCard
                icon={<Instagram size={16} />}
                name="Instagram"
                gradient="from-pink-500 to-purple-500"
                handlePrefix="@"
                value={socialForm.instagram}
                onChange={(field, v) => setSocialField("instagram", field, v)}
              />
              <SocialManualCard
                icon={<Music2 size={16} />}
                name="TikTok"
                gradient="from-[#2f2b54] to-[#6f6aa1]"
                handlePrefix="@"
                value={socialForm.tiktok}
                onChange={(field, v) => setSocialField("tiktok", field, v)}
              />
              <SocialManualCard
                icon={<Youtube size={16} />}
                name="YouTube"
                gradient="from-red-500 to-red-600"
                handlePrefix=""
                handleLabel="Channel"
                followersLabel="Subscribers"
                value={socialForm.youtube}
                onChange={(field, v) => setSocialField("youtube", field, v)}
              />
            </div>

            <div className="mt-5 rounded-xl border border-[#e6e8ec] bg-[#f8f9fb] p-4 text-xs text-[#64748b] flex items-start gap-2.5">
              <Sparkles size={14} className="shrink-0 mt-0.5 text-[#6f6aa1]" />
              <div>
                These numbers become variables in your email templates — e.g.{" "}
                <code className="px-1 py-0.5 rounded bg-white border border-[#e6e8ec] text-[#2f2b54]">{"{{instagramFollowers}}"}</code>,{" "}
                <code className="px-1 py-0.5 rounded bg-white border border-[#e6e8ec] text-[#2f2b54]">{"{{tiktokHandle}}"}</code>,{" "}
                <code className="px-1 py-0.5 rounded bg-white border border-[#e6e8ec] text-[#2f2b54]">{"{{totalReach}}"}</code>. Empty fields are skipped silently in the email.
              </div>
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

// fmtFollowers + Stat removidos junto com SocialCard.

// SocialAccountsTab + SocialCard + CreatorProfileForm + PLATFORM_META + NumStat/StrStat/ManualField:
// removidos enquanto as
// integrações de Instagram/TikTok/YouTube estão como "coming soon".
// Pra restaurar: `git show 522ad88:frontend/src/pages/InfluencerProfile.tsx`
// (commit "Profile: Social accounts tab + Creator pitch fields").
//
// Componentes pequenos abaixo (TabButton/SectionCard/etc.) continuam usados.


function TabButton({
  active, onClick, icon, children, badge,
}: {
  active: boolean
  onClick: () => void
  icon: React.ReactNode
  children: React.ReactNode
  badge?: string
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
      {badge && (
        <span className={`text-[9px] font-bold rounded-full px-1.5 py-0.5 uppercase tracking-wider ${
          active ? "bg-white/20 text-white" : "bg-amber-100 text-amber-700"
        }`}>
          {badge}
        </span>
      )}
    </button>
  )
}

// Card editável de social manual — handle + métricas básicas que viram
// variáveis de template. Renderiza um por plataforma.
// Card de um endereço no array `addresses[]`. Auto-save fica no parent.
function AddressEntryCard({
  index, addr, onChange, onRemove, onSetPrimary, canRemove,
}: {
  index: number
  addr: {
    label: string; country: string; city: string; street: string; number: string;
    complement: string; neighborhood: string; state: string; zipCode: string; isPrimary: boolean;
  }
  onChange: (field: keyof typeof addr, v: any) => void
  onRemove: () => void
  onSetPrimary: () => void
  canRemove: boolean
}) {
  return (
    <div className={`rounded-2xl border p-4 lg:p-5 transition ${
      addr.isPrimary ? "border-[#5e51a8]/40 bg-gradient-to-br from-[#f7f3ff] to-white" : "border-[#e6e8ec] bg-white"
    }`}>
      {/* Header: label + country (prominent) + actions */}
      <div className="flex items-start justify-between gap-3 mb-4 flex-wrap">
        <div className="flex-1 min-w-0 grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label={`Label · #${index + 1}`}>
            <TextInput
              value={addr.label}
              onChange={(v) => onChange("label", v)}
              placeholder="e.g. Brazil home, US forwarder"
            />
          </Field>
          <Field label="Country" icon={<MapPin size={12} />}>
            <TextInput
              value={addr.country}
              onChange={(v) => onChange("country", v)}
              placeholder="Brazil"
            />
          </Field>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onSetPrimary}
            disabled={addr.isPrimary}
            className={`h-8 px-3 rounded-full text-[10px] font-bold uppercase tracking-wider transition ${
              addr.isPrimary
                ? "bg-[#5e51a8] text-white cursor-default"
                : "border border-[#e6e8ec] text-[#64748b] hover:bg-[#f0f2f6]"
            }`}
            title={addr.isPrimary ? "This is your primary address" : "Mark as primary"}
          >
            {addr.isPrimary ? "★ Primary" : "Set primary"}
          </button>
          {canRemove && (
            <button
              type="button"
              onClick={onRemove}
              aria-label="Remove address"
              className="w-8 h-8 rounded-full text-[#98a2b3] hover:text-red-500 hover:bg-red-50 flex items-center justify-center"
              title="Remove"
            >
              <XCircle size={16} />
            </button>
          )}
        </div>
      </div>

      {/* Fields grid */}
      <div className="grid grid-cols-1 sm:grid-cols-6 gap-4">
        <div className="sm:col-span-2">
          <Field label="Zip / Postal code">
            <TextInput value={addr.zipCode} onChange={(v) => onChange("zipCode", v)} placeholder="01310-100" />
          </Field>
        </div>
        <div className="sm:col-span-4">
          <Field label="Street">
            <TextInput value={addr.street} onChange={(v) => onChange("street", v)} placeholder="Av. Paulista" />
          </Field>
        </div>
        <div className="sm:col-span-2">
          <Field label="Number">
            <TextInput value={addr.number} onChange={(v) => onChange("number", v)} placeholder="1000" />
          </Field>
        </div>
        <div className="sm:col-span-4">
          <Field label="Complement">
            <TextInput value={addr.complement} onChange={(v) => onChange("complement", v)} placeholder="Apt 45" />
          </Field>
        </div>
        <div className="sm:col-span-3">
          <Field label="Neighborhood">
            <TextInput value={addr.neighborhood} onChange={(v) => onChange("neighborhood", v)} placeholder="Bela Vista" />
          </Field>
        </div>
        <div className="sm:col-span-3">
          <Field label="City" icon={<Building2 size={12} />}>
            <TextInput value={addr.city} onChange={(v) => onChange("city", v)} placeholder="São Paulo" />
          </Field>
        </div>
        <div className="sm:col-span-2">
          <Field label="State / Province">
            <TextInput value={addr.state} onChange={(v) => onChange("state", v)} placeholder="SP" />
          </Field>
        </div>
      </div>
    </div>
  )
}

function SocialManualCard({
  icon, name, gradient, handlePrefix = "@",
  handleLabel = "Handle", followersLabel = "Followers",
  value, onChange,
}: {
  icon: React.ReactNode
  name: string
  gradient: string
  handlePrefix?: string
  handleLabel?: string
  followersLabel?: string
  value: {
    handle: string; followers: string; avgViews: string; engagementRate: string;
    topCountry: string; ageRange: string; genderSplit: string;
  }
  onChange: (field: keyof typeof value, v: string) => void
}) {
  const connected = !!value.handle.trim()
  return (
    <div className="rounded-2xl border border-[#e6e8ec] bg-white p-4 flex flex-col gap-3">
      <div className="flex items-center gap-2.5">
        <div className={`w-9 h-9 rounded-full bg-gradient-to-br ${gradient} text-white flex items-center justify-center shrink-0`}>
          {icon}
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-sm font-bold text-[#2f2b54] truncate">{name}</div>
          <div className={`text-[10px] uppercase tracking-wider font-bold mt-0.5 ${
            connected ? "text-emerald-600" : "text-[#98a2b3]"
          }`}>
            {connected ? "✓ Set up" : "Not set"}
          </div>
        </div>
      </div>

      {/* Connect CTA — disabled placeholder. Quando OAuth reativar, o botão
          dispara o fluxo, mas os campos manuais abaixo continuam sendo a
          fonte das variáveis (OAuth só serve pra selo "Verified"). */}
      <button
        type="button"
        disabled
        className="w-full h-9 rounded-xl border border-dashed border-[#cbd5e1] bg-[#f8f9fb] text-[#98a2b3] text-xs font-bold inline-flex items-center justify-center gap-2 cursor-not-allowed"
      >
        Connect {name}
        <span className="text-[8px] font-bold rounded-full px-1.5 py-0.5 uppercase tracking-wider bg-amber-100 text-amber-700">
          Soon
        </span>
      </button>

      <div className="flex flex-col gap-2.5">
        <SocialField label={handleLabel} prefix={handlePrefix}>
          <input
            type="text"
            value={value.handle}
            onChange={(e) => onChange("handle", e.target.value.replace(/^@/, ""))}
            placeholder="yourname"
            className="w-full h-9 px-2.5 text-sm text-[#2f2b54] bg-transparent focus:outline-none"
          />
        </SocialField>

        <div className="grid grid-cols-2 gap-2">
          <SocialField label={followersLabel}>
            <input
              type="number"
              min={0}
              value={value.followers}
              onChange={(e) => onChange("followers", e.target.value)}
              placeholder="0"
              className="w-full h-9 px-2.5 text-sm text-[#2f2b54] bg-transparent focus:outline-none no-spinner"
            />
          </SocialField>
          <SocialField label="Avg views">
            <input
              type="number"
              min={0}
              value={value.avgViews}
              onChange={(e) => onChange("avgViews", e.target.value)}
              placeholder="0"
              className="w-full h-9 px-2.5 text-sm text-[#2f2b54] bg-transparent focus:outline-none no-spinner"
            />
          </SocialField>
        </div>

        <SocialField label="Engagement rate (%)">
          <input
            type="number"
            min={0}
            max={100}
            step={0.1}
            value={value.engagementRate}
            onChange={(e) => onChange("engagementRate", e.target.value)}
            placeholder="4.5"
            className="w-full h-9 px-2.5 text-sm text-[#2f2b54] bg-transparent focus:outline-none no-spinner"
          />
        </SocialField>

        <div className="grid grid-cols-2 gap-2">
          <SocialField label="Top country">
            <input
              type="text"
              value={value.topCountry}
              onChange={(e) => onChange("topCountry", e.target.value)}
              placeholder="US"
              maxLength={40}
              className="w-full h-9 px-2.5 text-sm text-[#2f2b54] bg-transparent focus:outline-none"
            />
          </SocialField>
          <SocialField label="Age range">
            <input
              type="text"
              value={value.ageRange}
              onChange={(e) => onChange("ageRange", e.target.value)}
              placeholder="18-34"
              maxLength={20}
              className="w-full h-9 px-2.5 text-sm text-[#2f2b54] bg-transparent focus:outline-none"
            />
          </SocialField>
        </div>

        <SocialField label="Gender split">
          <input
            type="text"
            value={value.genderSplit}
            onChange={(e) => onChange("genderSplit", e.target.value)}
            placeholder="70% F / 30% M"
            maxLength={40}
            className="w-full h-9 px-2.5 text-sm text-[#2f2b54] bg-transparent focus:outline-none"
          />
        </SocialField>
      </div>
    </div>
  )
}

function SocialField({
  label, prefix, children,
}: {
  label: string
  prefix?: string
  children: React.ReactNode
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[10px] uppercase tracking-wider font-bold text-[#98a2b3]">{label}</span>
      <div className="flex items-center rounded-xl border border-[#e6e8ec] bg-white focus-within:border-[#2f2b54]/40 focus-within:ring-2 focus-within:ring-[#2f2b54]/10">
        {prefix && <span className="pl-2.5 text-[#98a2b3] text-sm font-mono">{prefix}</span>}
        {children}
      </div>
    </label>
  )
}

function ComingSoonPlatform({
  icon, name, accent,
}: {
  icon: React.ReactNode
  name: string
  accent: string
}) {
  return (
    <div className="rounded-2xl border border-[#e6e8ec] bg-white p-4 flex items-center gap-3 opacity-90">
      <div className={`w-10 h-10 rounded-full bg-gradient-to-br ${accent} text-white flex items-center justify-center shrink-0`}>
        {icon}
      </div>
      <div className="flex-1 min-w-0">
        <div className="text-sm font-bold text-[#2f2b54] truncate">{name}</div>
        <div className="text-[10px] uppercase tracking-wider font-bold text-amber-700 mt-0.5">Coming soon</div>
      </div>
      <button
        type="button"
        disabled
        className="text-xs font-bold rounded-full px-3 py-1.5 bg-[#f0f2f6] text-[#98a2b3] cursor-not-allowed"
      >
        Connect
      </button>
    </div>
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

// NumberInput / ToggleRow removidos com a Follow-ups tab.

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
