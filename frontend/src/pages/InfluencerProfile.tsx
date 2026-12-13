import { useEffect, useRef, useState, type ReactNode } from "react"
import { useNavigate, useSearchParams } from "react-router-dom"
import AppExperienceSettings from "../components/AppExperienceSettings"
import {
  User as UserIcon, CreditCard, RefreshCw, Crown, Globe2, Camera, Pencil, ExternalLink, LoaderCircle,
  Mail, Phone, MapPin, Building2, AlertCircle, XCircle, LogOut, Eye, EyeOff,
  Sparkles, Link2, Copy, Check, CheckCircle2, UsersRound, DollarSign, Wallet, Clock3, ArrowUpRight, CircleHelp, Heart, Tag, Settings as SettingsIcon, Play, Gift, Search, FileText, Inbox as InboxIcon, LockKeyhole, Palette, ChevronDown,
} from "lucide-react"
import {
  saveProfile,
  getBillingInfo,
  openBillingPortal,
  createProCheckoutSession,
  cancelAtPeriodEnd,
  checkUsernameAvailable,
  getAffiliateLink,
  getAffiliateCodes,
  getAffiliateTierStats,
  getAffiliateReferrals,
  getAffiliateSupport,
  applyAffiliateSupportCode,
  getAffiliatePayments,
  getMyAffiliateWithdrawals,
  createAffiliatePayoutOnboardingLink,
  requestAffiliateWithdrawal,
  fetchCurrentUser,
  uploadMyCreatorProfilePhoto,
  API_ORIGIN,
  updateFirstPitchTutorial,
  type TourKey,
  type AffiliatePaymentEntry,
  type AffiliateTierStats,
  type AffiliateReferralsResponse,
  type AffiliateReferralActivity,
  type AffiliateSupportState,
  type MyAffiliateWithdrawals,
  type AffiliateWithdrawalEntry,
} from "../lib/api"
import type { BillingInfo } from "../lib/api"
import { hasFollowups, planLabel, type PlanFeatures } from "../lib/api"
import { authClient } from "../lib/authClient"
import UpgradePlan from "../components/UpgradePlan"
import Toast from "../components/Toast"
import ModalShell from "../components/ModalShell"
import ProfilePhotoZoom from "../components/ProfilePhotoZoom"
import CreatorProfileBannerArtwork from "../components/CreatorProfileBannerArtwork"
import CreatorTierBannerEffects from "../components/CreatorTierBannerEffects"
import { CreatorDirectoryPreviewDialog, CreatorProfileOwnerView } from "./CreatorPublicProfile"
import { CREATOR_PROFILE_BANNERS, creatorProfileBannerPlanLabel, hasCreatorProfileBannerAccess, resolveCreatorProfileBanner, type CreatorProfileBannerId } from "../lib/creatorProfileThemes"
import { normalizeCreatorProfilePhoto } from "../lib/creatorProfilePhoto"

const MAIL_DOMAIN = "wecollably.com"

const REPLAY_TUTORIALS: Array<{
  key: Exclude<TourKey, "home">
  path: string
  title: string
  description: string
  icon: ReactNode
}> = [
  {
    key: "brands",
    path: "/brands",
    title: "Find and contact brands",
    description: "Search and filter brands, review contact details, choose an available email, and start an outreach message.",
    icon: <Search size={15} />,
  },
  {
    key: "templates",
    path: "/template",
    title: "Create email templates",
    description: "Explore blank and AI templates, personalize the message, and save reusable outreach copy.",
    icon: <FileText size={15} />,
  },
  {
    key: "inbox",
    path: "/inbox",
    title: "Manage your inbox",
    description: "Learn the mailbox tabs, search and filters, then open conversations and organize messages.",
    icon: <InboxIcon size={15} />,
  },
]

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
  platformEmailChangeCount?: number
  platformEmailChangesRemaining?: number
  phone?: string
  email?: string
  profilePhotoUrl?: string | null
  publicProfile?: { slug?: string | null; bannerTheme?: CreatorProfileBannerId }
  country?: string
  city?: string
  address?: AddressForm
  role?: string
  plan?: string
  planFeatures?: PlanFeatures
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

type Tab = "profile" | "affiliate" | "settings"
type AffiliateReferralStatus = "Active" | "Pending" | "Cancelled"
type AffiliateReferral = {
  id?: string
  name: string
  email: string
  joined: string
  status: AffiliateReferralStatus
  amount: string
  plan: string
  monthlyPriceCents: number
  monthlyCommissionCents: number
  currency?: string
}

const AFFILIATE_REFERRALS: AffiliateReferral[] = [
  { name: "Alex Morgan", email: "alex.m•••@mail.com", joined: "Nov 16, 2026", status: "Active", plan: "Plus", monthlyPriceCents: 2999, monthlyCommissionCents: 300, amount: "$3.00/mo" },
  { name: "Jamie Rivera", email: "jamie.r•••@mail.com", joined: "Nov 12, 2026", status: "Pending", plan: "Pro · trial", monthlyPriceCents: 999, monthlyCommissionCents: 0, amount: "No paid invoice" },
  { name: "Taylor Brooks", email: "taylor.b•••@mail.com", joined: "Nov 08, 2026", status: "Active", plan: "Max", monthlyPriceCents: 5999, monthlyCommissionCents: 600, amount: "$6.00/mo" },
  { name: "Morgan Ellis", email: "morgan.e•••@mail.com", joined: "Nov 04, 2026", status: "Cancelled", plan: "Plus", monthlyPriceCents: 2999, monthlyCommissionCents: 300, amount: "$3.00 earned" },
  { name: "Casey Jordan", email: "casey.j•••@mail.com", joined: "Oct 29, 2026", status: "Pending", plan: "Free", monthlyPriceCents: 0, monthlyCommissionCents: 0, amount: "No paid invoice" },
  { name: "Riley Bennett", email: "riley.b•••@mail.com", joined: "Oct 24, 2026", status: "Active", plan: "Pro", monthlyPriceCents: 999, monthlyCommissionCents: 100, amount: "$1.00/mo" },
  { name: "Avery Parker", email: "avery.p•••@mail.com", joined: "Oct 19, 2026", status: "Active", plan: "Plus", monthlyPriceCents: 2999, monthlyCommissionCents: 300, amount: "$3.00/mo" },
  { name: "Jordan Hayes", email: "jordan.h•••@mail.com", joined: "Oct 14, 2026", status: "Cancelled", plan: "Max", monthlyPriceCents: 5999, monthlyCommissionCents: 600, amount: "$6.00 earned" },
  { name: "Quinn Davis", email: "quinn.d•••@mail.com", joined: "Oct 09, 2026", status: "Pending", plan: "Pro · trial", monthlyPriceCents: 999, monthlyCommissionCents: 0, amount: "No paid invoice" },
  { name: "Skyler Reed", email: "skyler.r•••@mail.com", joined: "Oct 03, 2026", status: "Active", plan: "Max", monthlyPriceCents: 5999, monthlyCommissionCents: 600, amount: "$6.00/mo" },
  { name: "Reese Campbell", email: "reese.c•••@mail.com", joined: "Sep 27, 2026", status: "Active", plan: "Pro", monthlyPriceCents: 999, monthlyCommissionCents: 100, amount: "$1.00/mo" },
  { name: "Drew Foster", email: "drew.f•••@mail.com", joined: "Sep 21, 2026", status: "Cancelled", plan: "Plus", monthlyPriceCents: 2999, monthlyCommissionCents: 300, amount: "$3.00 earned" },
]

const DEMO_AFFILIATE_PAYMENTS: AffiliatePaymentEntry[] = (() => {
  const sampleInvoices = [
    { referralIndex: 0, daysAgo: 2, reason: "subscription_cycle" },
    { referralIndex: 2, daysAgo: 5, reason: "subscription_cycle" },
    { referralIndex: 3, daysAgo: 7, reason: "subscription_create" },
    { referralIndex: 5, daysAgo: 9, reason: "subscription_cycle" },
    { referralIndex: 6, daysAgo: 11, reason: "subscription_cycle" },
    { referralIndex: 7, daysAgo: 13, reason: "subscription_create" },
    { referralIndex: 9, daysAgo: 18, reason: "subscription_cycle" },
    { referralIndex: 10, daysAgo: 24, reason: "subscription_cycle" },
    { referralIndex: 11, daysAgo: 28, reason: "subscription_create" },
    { referralIndex: 2, daysAgo: 38, reason: "subscription_cycle" },
    { referralIndex: 0, daysAgo: 42, reason: "subscription_cycle" },
  ]
  return sampleInvoices.map((invoice, index) => {
    const referral = AFFILIATE_REFERRALS[invoice.referralIndex]
    return {
      id: `dev-preview-payment-${index + 1}`,
      referredUserId: `dev-preview-referral-${invoice.referralIndex + 1}`,
      referredName: referral.name,
      referredEmail: referral.email,
      stripeInvoiceId: `in_dev_preview_${String(index + 1).padStart(4, "0")}`,
      referralCode: "DEMO10",
      amountPaidCents: referral.monthlyPriceCents,
      currency: "usd",
      paidAt: new Date(Date.now() - invoice.daysAgo * 86_400_000).toISOString(),
      billingReason: invoice.reason,
      commissionRateBps: 2_000,
      commissionAmountCents: Math.round(referral.monthlyPriceCents * 0.2),
    }
  })
})()

const DEMO_AFFILIATE_COMMISSION_TOTALS = [{
  currency: "usd",
  amountCents: DEMO_AFFILIATE_PAYMENTS.reduce((total, payment) => total + payment.commissionAmountCents!, 0),
}]

// Auto-save: salva somente quando o valor muda enquanto a seção está ativa.
// Alternar de aba não reenvia os mesmos dados nem mostra um falso "Saved".
// Estado idle → saving → saved (volta a idle em 1.5s) | error.
type AutoSaveState = "idle" | "saving" | "saved" | "error"
function useAutoSave<T>(
  value: T,
  save: (v: T) => Promise<void>,
  opts?: { delay?: number; enabled?: boolean },
): AutoSaveState {
  const delay = opts?.delay ?? 700
  const enabled = opts?.enabled !== false
  const [state, setState] = useState<AutoSaveState>("idle")
  // Stringify pra comparação estrutural barata (objetos rasos)
  const key = JSON.stringify(value)
  const lastSavedKey = useRef(key)

  useEffect(() => {
    if (!enabled || lastSavedKey.current === key) return
    const t = setTimeout(async () => {
      setState("saving")
      try {
        await save(value)
        lastSavedKey.current = key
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
  const [searchParams] = useSearchParams()
  const user: User = JSON.parse(localStorage.getItem("user") ?? "null") || {}
  const isLocalAffiliateDemo = import.meta.env.DEV && /^demo@/i.test(user.email || "")
  const navigate = useNavigate()

  const [tab, setTab] = useState<Tab>(() => searchParams.get("section") === "affiliate" ? "affiliate" : searchParams.get("section") === "settings" ? "settings" : "profile")
  const [nameEditorOpen, setNameEditorOpen] = useState(false)
  const [nameDraft, setNameDraft] = useState({ firstName: user.firstName || "", lastName: user.lastName || "" })
  const [nameSaving, setNameSaving] = useState(false)
  const [tutorialRestarting, setTutorialRestarting] = useState(false)
  const [showUpgrade, setShowUpgrade] = useState(false)
  const [creatorPreviewOpen, setCreatorPreviewOpen] = useState(false)
  const [toast, setToast] = useState<{ type: "success" | "error" | "info"; message: string } | null>(null)
  const [affiliateLinkCopied, setAffiliateLinkCopied] = useState(false)
  const [affiliateLink, setAffiliateLink] = useState("")
  const [affiliateLinkLoading, setAffiliateLinkLoading] = useState(false)
  const [affiliateLinkError, setAffiliateLinkError] = useState<string | null>(null)
  const affiliateLinkRequestRef = useRef(false)
  const [affiliateAccessEnabled, setAffiliateAccessEnabled] = useState<boolean | null>(null)
  const [affiliateCodes, setAffiliateCodes] = useState<Array<{ code: string; label: string; createdAt: string }>>([])
  const [affiliateTierStats, setAffiliateTierStats] = useState<AffiliateTierStats | null>(null)
  const [affiliateTierStatsError, setAffiliateTierStatsError] = useState<string | null>(null)
  const [affiliateCommissionRateBps, setAffiliateCommissionRateBps] = useState(2_000)
  const [affiliateMinimumPayoutCents, setAffiliateMinimumPayoutCents] = useState(2_500)
  const [affiliateWithdrawals, setAffiliateWithdrawals] = useState<MyAffiliateWithdrawals | null>(null)
  const [affiliateWithdrawalsLoading, setAffiliateWithdrawalsLoading] = useState(false)
  const [payoutSetupOpen, setPayoutSetupOpen] = useState(false)
  const [payoutSetupCountry, setPayoutSetupCountry] = useState(/^[A-Za-z]{2}$/.test(user.country || "") ? user.country!.toUpperCase() : "US")
  const [payoutSetupEntityType, setPayoutSetupEntityType] = useState<"individual" | "company">("individual")
  const [payoutSetupSaving, setPayoutSetupSaving] = useState(false)
  const [payoutRequestOpen, setPayoutRequestOpen] = useState(false)
  const [payoutAmountInput, setPayoutAmountInput] = useState("")
  const [payoutRequestSaving, setPayoutRequestSaving] = useState(false)
  const [payoutActionError, setPayoutActionError] = useState<string | null>(null)
  const [affiliateSupport, setAffiliateSupport] = useState<AffiliateSupportState | null>(null)
  const [affiliateSupportCodeInput, setAffiliateSupportCodeInput] = useState("")
  const [affiliateSupportSaving, setAffiliateSupportSaving] = useState(false)
  const [affiliateSupportError, setAffiliateSupportError] = useState<string | null>(null)
  const [affiliateSupportChangeOpen, setAffiliateSupportChangeOpen] = useState(false)
  const [affiliateListOpen, setAffiliateListOpen] = useState(false)
  const [affiliateReferralResponse, setAffiliateReferralResponse] = useState<AffiliateReferralsResponse | null>(null)
  const [affiliateReferralsLoading, setAffiliateReferralsLoading] = useState(false)
  const [affiliateReferralsLoaded, setAffiliateReferralsLoaded] = useState(false)
  const [affiliateReferralsError, setAffiliateReferralsError] = useState<string | null>(null)
  const [affiliateReferralPage, setAffiliateReferralPage] = useState(1)
  const [affiliatePaymentsListOpen, setAffiliatePaymentsListOpen] = useState(false)
  const [affiliateHelpOpen, setAffiliateHelpOpen] = useState(false)
  const [affiliateStatusFilter, setAffiliateStatusFilter] = useState<"All" | AffiliateReferralStatus>("All")
  const [affiliatePayments, setAffiliatePayments] = useState<AffiliatePaymentEntry[]>([])
  const [affiliatePaymentsLoading, setAffiliatePaymentsLoading] = useState(false)
  const [affiliatePaymentsError, setAffiliatePaymentsError] = useState<string | null>(null)
  const [affiliatePaymentsPage, setAffiliatePaymentsPage] = useState(1)
  const [affiliatePaymentsTotal, setAffiliatePaymentsTotal] = useState(0)
  const [affiliatePaymentsTotalPages, setAffiliatePaymentsTotalPages] = useState(1)
  const [affiliateCommissionTotals, setAffiliateCommissionTotals] = useState<Array<{ currency: string; amountCents: number }>>([])

  async function restartFirstPitchTutorial() {
    if (tutorialRestarting) return
    setTutorialRestarting(true)
    try {
      const currentUser: any = await fetchCurrentUser()
      if (!currentUser) throw new Error("Could not load your account. Please try again.")
      await updateFirstPitchTutorial("pending")
      const userId = String(currentUser.id || currentUser._id || "")
      if (userId) localStorage.removeItem(`wecollably.firstPitchGuide:${userId}`)
      sessionStorage.removeItem("wecollably.firstPitchStep")
      sessionStorage.removeItem("wecollably.firstPitchBrand")
      sessionStorage.removeItem("wecollably.firstPitchAiReady")
      setTutorialRestarting(false)
      navigate("/HomeCreator", { replace: true })
    } catch (error: any) {
      setToast({ type: "error", message: error?.message || "Could not restart the tutorial." })
      setTutorialRestarting(false)
    }
  }

  function startReplayTutorial(key: Exclude<TourKey, "home">, path: string) {
    try {
      localStorage.setItem("wecollably.manualProductTour", key)
      navigate(path)
    } catch {
      setToast({ type: "error", message: "Could not start the tutorial. Please check your browser storage settings." })
    }
  }

  async function handleLogout() {
    try {
      const { error } = await authClient.signOut()
      if (error) throw new Error(error.message || "Sign out failed")
      localStorage.removeItem("user")
      navigate("/login", { replace: true })
    } catch {
      setToast({ type: "error", message: "We couldn't end your session. Check your connection and try signing out again." })
    }
  }

  // ===== Personal form =====
  const [form, setForm] = useState<User>({
    firstName: user?.firstName ?? "",
    lastName:  user?.lastName ?? "",
    username:  user?.username ?? "",
    platformEmailChangeCount: Number(user?.platformEmailChangeCount || 0),
    platformEmailChangesRemaining: Number.isFinite(Number(user?.platformEmailChangesRemaining))
      ? Number(user?.platformEmailChangesRemaining)
      : Math.max(0, 2 - Number(user?.platformEmailChangeCount || 0)),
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
  const [profilePhotoUrl, setProfilePhotoUrl] = useState<string | null>(user?.profilePhotoUrl ?? null)
  const [profilePublicSlug, setProfilePublicSlug] = useState<string>(user?.publicProfile?.slug ?? "")
  const [profileBannerTheme, setProfileBannerTheme] = useState<CreatorProfileBannerId>(resolveCreatorProfileBanner(user?.publicProfile?.bannerTheme, user?.planFeatures))
  const [bannerPickerOpen, setBannerPickerOpen] = useState(false)
  const [bannerSaving, setBannerSaving] = useState(false)
  const [headerPhotoSaving, setHeaderPhotoSaving] = useState(false)
  const headerPhotoInput = useRef<HTMLInputElement>(null)
  const [savingPersonal, setSavingPersonal] = useState(false)

  // Username availability check — manual via botão
  const [usernameStatus, setUsernameStatus] = useState<{ state: "idle" | "checking" | "available" | "taken" | "invalid"; reason?: string }>({ state: "idle" })
  // Reset status quando o input muda (evita mostrar resultado obsoleto)
  useEffect(() => {
    setUsernameStatus({ state: "idle" })
  }, [form.username])

  async function handleCheckUsername() {
    const candidate = (form.username || "").trim().toLowerCase()
    if (Number(form.platformEmailChangesRemaining ?? Math.max(0, 2 - Number(form.platformEmailChangeCount || 0))) <= 0) {
      setUsernameStatus({ state: "invalid", reason: "change_limit_reached" })
      setToast({ type: "info", message: "You’ve used both email changes. Contact support if you need another change." })
      return
    }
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
    showOnProfile: boolean
  }
  const emptyEntry = (): AddressEntry => ({
    label: "", country: "", city: "", street: "", number: "",
    complement: "", neighborhood: "", state: "", zipCode: "",
    isPrimary: false,
    showOnProfile: false,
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
        showOnProfile: a.showOnProfile === true,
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
        showOnProfile: false,
      }]
    }
    return []
  })
  const [expandedAddressIndexes, setExpandedAddressIndexes] = useState<number[]>([])
  function updateAddress(idx: number, field: keyof AddressEntry, value: any) {
    setAddresses((prev) => prev.map((a, i) => i === idx ? { ...a, [field]: value } : a))
  }
  function addAddress() {
    const index = addresses.length
    setAddresses((prev) => [...prev, { ...emptyEntry(), isPrimary: prev.length === 0 }])
    setExpandedAddressIndexes([index])
  }
  function removeAddress(idx: number) {
    setExpandedAddressIndexes((prev) => prev.filter((index) => index !== idx).map((index) => index > idx ? index - 1 : index))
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

  function syncProfileUser(updated: any) {
    if (!updated) return
    let storedUser: any = {}
    try {
      storedUser = JSON.parse(localStorage.getItem("user") || "{}")
    } catch {
      storedUser = {}
    }
    const hasPhotoUrl = Object.prototype.hasOwnProperty.call(updated, "profilePhotoUrl")
    const hasPhotoMime = Object.prototype.hasOwnProperty.call(updated, "profilePhotoMime")
    const updatedAt = updated.updatedAt ? new Date(updated.updatedAt).getTime() : Date.now()
    const nextPhotoUrl = hasPhotoUrl
      ? (updated.profilePhotoUrl || null)
      : hasPhotoMime
        ? (updated.profilePhotoMime ? `/user/me/profile-photo?v=${encodeURIComponent(String(Number.isFinite(updatedAt) ? updatedAt : Date.now()))}` : null)
        : (profilePhotoUrl || storedUser.profilePhotoUrl || null)
    const syncedUser = { ...storedUser, ...updated, profilePhotoUrl: nextPhotoUrl }
    localStorage.setItem("user", JSON.stringify(syncedUser))
    setProfilePhotoUrl(nextPhotoUrl)
    setForm((prev) => ({
      ...prev,
      firstName: updated.firstName ?? "",
      lastName: updated.lastName ?? "",
      username: updated.username ?? "",
      phone: updated.phone ?? "",
      email: updated.email ?? prev.email ?? "",
      city: updated.city ?? "",
      country: updated.country ?? "",
    }))
    const savedAddresses = Array.isArray(updated.addresses) ? updated.addresses : null
    if (savedAddresses) {
      setAddresses(savedAddresses.map((address: any) => ({
        _id: address?._id ? String(address._id) : undefined,
        label: String(address?.label || ""),
        country: String(address?.country || ""),
        city: String(address?.city || ""),
        street: String(address?.street || ""),
        number: String(address?.number || ""),
        complement: String(address?.complement || ""),
        neighborhood: String(address?.neighborhood || ""),
        state: String(address?.state || ""),
        zipCode: String(address?.zipCode || ""),
        isPrimary: Boolean(address?.isPrimary),
        showOnProfile: address?.showOnProfile === true,
      })))
    }
    setProfilePublicSlug(String(updated.publicProfile?.slug || ""))
      setProfileBannerTheme(resolveCreatorProfileBanner(updated.publicProfile?.bannerTheme, updated.planFeatures))
    setNameDraft({ firstName: String(updated.firstName || ""), lastName: String(updated.lastName || "") })
  }

  useEffect(() => {
    let active = true
    fetchCurrentUser({ globalLoading: false, timeoutMs: 15_000 })
      .then((fresh) => {
        if (active && fresh) syncProfileUser(fresh)
      })
      .catch(() => {})
    return () => { active = false }
    // syncProfileUser only writes the latest response into local page state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function saveHeaderPhoto(file?: File) {
    if (!file) return
    setHeaderPhotoSaving(true)
    try {
      const normalizedPhoto = await normalizeCreatorProfilePhoto(file)
      const uploaded = await uploadMyCreatorProfilePhoto(normalizedPhoto)
      if (!uploaded.photoUrl) throw new Error("Photo uploaded, but the server did not return its image URL.")
      // Use the versioned URL returned by the upload itself. A follow-up /me
      // request can be served with stale profile metadata briefly, which made
      // the new avatar disappear until the page was refreshed.
      const updated = {
        ...(user || {}),
        profilePhotoUrl: uploaded.photoUrl,
        profilePhotoMime: "image/webp",
      }
      localStorage.setItem("user", JSON.stringify(updated))
      syncProfileUser(updated)
      setToast({ type: "success", message: "Profile photo updated." })
    } catch (error: any) {
      setToast({ type: "error", message: error?.message || "Could not update your profile photo." })
    } finally {
      setHeaderPhotoSaving(false)
      if (headerPhotoInput.current) headerPhotoInput.current.value = ""
    }
  }

  async function copyPublicProfileLink() {
    if (!profilePublicSlug) return
    const url = `${window.location.origin}/creator/${profilePublicSlug}`
    try {
      await navigator.clipboard.writeText(url)
      setToast({ type: "success", message: "Public profile link copied." })
    } catch {
      setToast({ type: "error", message: "Could not copy the profile link." })
    }
  }

  async function selectProfileBanner(theme: CreatorProfileBannerId) {
    if (!hasCreatorProfileBannerAccess(theme, user?.planFeatures)) return
    if (bannerSaving) return
    setBannerSaving(true)
    try {
      const updated = await saveProfile({ publicProfile: { bannerTheme: theme } })
      if (!updated) throw new Error("Could not save your profile banner.")
      syncProfileUser(updated)
      setBannerPickerOpen(false)
      setToast({ type: "success", message: "Profile banner updated." })
    } catch (error: any) {
      setToast({ type: "error", message: error?.message || "Could not update your profile banner." })
    } finally {
      setBannerSaving(false)
    }
  }
  const addressesAutoState = useAutoSave(
    addresses,
    async (list) => {
      const updated = await saveProfile({ addresses: list })
      if (updated) localStorage.setItem("user", JSON.stringify(updated))
    },
    { enabled: tab === "settings", delay: 900 },
  )

  const settingsContactAutoState = useAutoSave(
    form.phone ?? "",
    async (phone) => {
      const updated = await saveProfile({ phone })
      localStorage.setItem("user", JSON.stringify(updated))
    },
    { enabled: tab === "settings" },
  )

  async function saveCreatorName(event: React.FormEvent) {
    event.preventDefault()
    if (nameSaving) return
    const firstName = nameDraft.firstName.trim()
    const lastName = nameDraft.lastName.trim()
    if (!firstName || !lastName) {
      setToast({ type: "error", message: "Enter both your first and last name." })
      return
    }
    setNameSaving(true)
    try {
      const updated = await saveProfile({ firstName, lastName })
      syncProfileUser(updated)
      setNameEditorOpen(false)
      setToast({ type: "success", message: "Profile name updated." })
    } catch (error: any) {
      setToast({ type: "error", message: error?.message || "Could not update your name." })
    } finally {
      setNameSaving(false)
    }
  }

  // Apply username explícito — só funciona se o Check retornou "available"
  async function handleApplyUsername() {
    const candidate = (form.username || "").trim()
    if (!candidate || candidate === (user?.username || "")) return
    if (Number(form.platformEmailChangesRemaining ?? Math.max(0, 2 - Number(form.platformEmailChangeCount || 0))) <= 0) {
      setToast({ type: "info", message: "You’ve used both email changes. Contact support if you need another change." })
      return
    }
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
      setToast({ type: e?.message === "platform_email_change_limit_reached" ? "info" : "error", message: e?.message === "platform_email_change_limit_reached"
        ? "You’ve used both email changes. Contact support if you need another change."
        : e?.message || "Failed to update username" })
    } finally {
      setSavingPersonal(false)
    }
  }

  // ===== Billing =====
  const [billing, setBilling] = useState<BillingInfo | null>(null)
  const [billingLoading, setBillingLoading] = useState(false)
  const [billingErr, setBillingErr] = useState<string | null>(null)
  const [supportSettingsLoading, setSupportSettingsLoading] = useState(false)
  const [supportSettingsError, setSupportSettingsError] = useState<string | null>(null)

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

  async function loadAffiliateSupport() {
    setSupportSettingsLoading(true)
    setSupportSettingsError(null)
    try {
      setAffiliateSupport(await getAffiliateSupport())
    } catch (error: any) {
      setSupportSettingsError(error?.message || "Could not load supporter settings.")
    } finally {
      setSupportSettingsLoading(false)
    }
  }

  useEffect(() => {
    if (tab === "settings") {
      loadBilling()
    }
    if (tab === "settings") {
      loadAffiliateSupport()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab])

  useEffect(() => {
    if (tab !== "affiliate") return
    let active = true
    setAffiliateAccessEnabled(null)
    getAffiliateCodes()
      .then((result) => {
        if (!active) return
        setAffiliateAccessEnabled(result.enabled)
        setAffiliateCodes(result.codes)
      })
      .catch((error: any) => {
        if (!active) return
        setAffiliateAccessEnabled(false)
        setAffiliateLinkError(error?.message || "Could not check affiliate access.")
      })
    return () => { active = false }
  }, [tab])

  useEffect(() => {
    if (tab !== "affiliate" || affiliateAccessEnabled !== true) return
    let active = true
    const refresh = () => {
      getAffiliateTierStats()
        .then((stats) => {
          if (!active) return
          setAffiliateTierStats(stats)
          setAffiliateTierStatsError(null)
        })
        .catch(() => {
          if (!active) return
          setAffiliateTierStats(null)
          setAffiliateTierStatsError("Could not load supporter-code activity.")
        })
    }
    refresh()
    const timer = window.setInterval(refresh, 60_000)
    return () => { active = false; window.clearInterval(timer) }
  }, [tab, affiliateAccessEnabled])

  useEffect(() => {
    if (tab !== "affiliate" || affiliateAccessEnabled !== true) return
    let active = true
    let inFlight = false
    const refresh = (showLoading: boolean) => {
      if (inFlight) return
      inFlight = true
      if (showLoading) setAffiliateReferralsLoading(true)
      getAffiliateReferrals(affiliateReferralPage, 10, affiliateStatusFilter)
        .then((response) => {
          if (!active) return
          setAffiliateReferralResponse(response)
          setAffiliateReferralsError(null)
        })
        .catch((error: any) => {
          if (!active) return
          setAffiliateReferralsError(error?.message || "Could not load affiliate referrals.")
          setAffiliateReferralResponse(null)
        })
        .finally(() => {
          inFlight = false
          if (!active) return
          setAffiliateReferralsLoaded(true)
          if (showLoading) setAffiliateReferralsLoading(false)
        })
    }
    refresh(true)
    const timer = window.setInterval(() => refresh(false), 60_000)
    const handleFocus = () => refresh(false)
    window.addEventListener("focus", handleFocus)
    return () => {
      active = false
      window.clearInterval(timer)
      window.removeEventListener("focus", handleFocus)
    }
  }, [tab, affiliateAccessEnabled, affiliateReferralPage, affiliateStatusFilter])

  useEffect(() => {
    if (tab !== "affiliate" || affiliateAccessEnabled !== true || affiliateLink || affiliateLinkError || affiliateLinkRequestRef.current) return
    affiliateLinkRequestRef.current = true
    setAffiliateLinkLoading(true)
    setAffiliateLinkError(null)
    getAffiliateLink()
      .then(({ link }) => {
        if (!link) throw new Error("The server returned an empty affiliate link.")
        setAffiliateLink(link)
      })
      .catch((error: any) => setAffiliateLinkError(error?.message || "Could not load your affiliate link."))
      .finally(() => {
        affiliateLinkRequestRef.current = false
        setAffiliateLinkLoading(false)
      })
  }, [tab, affiliateAccessEnabled, affiliateLink, affiliateLinkError])

  useEffect(() => {
    if (tab !== "affiliate" || affiliateAccessEnabled !== true) return
    let active = true
    setAffiliatePaymentsLoading(true)
    setAffiliatePaymentsError(null)
    getAffiliatePayments(affiliatePaymentsPage, 50)
      .then((response) => {
        if (!active) return
        setAffiliatePayments(response.data)
        setAffiliatePaymentsTotal(response.total)
        setAffiliatePaymentsTotalPages(response.totalPages)
        setAffiliateCommissionTotals(response.commissionTotalsByCurrency || [])
        setAffiliateCommissionRateBps(response.commissionRateBps ?? 2_000)
        setAffiliateMinimumPayoutCents(response.minimumPayoutCents ?? 2_500)
      })
      .catch((error: any) => {
        if (active) setAffiliatePaymentsError(error?.message || "Could not load confirmed payment history.")
      })
      .finally(() => { if (active) setAffiliatePaymentsLoading(false) })
    return () => { active = false }
  }, [tab, affiliateAccessEnabled, affiliatePaymentsPage])

  useEffect(() => {
    if (tab !== "affiliate" || affiliateAccessEnabled !== true) return
    let active = true
    setAffiliateWithdrawalsLoading(true)
    getMyAffiliateWithdrawals()
      .then((summary) => {
        if (!active) return
        setAffiliateWithdrawals(summary)
        setAffiliateMinimumPayoutCents(summary.settings.minimumWithdrawalCents)
      })
      .catch((error: any) => {
        if (active) setPayoutActionError(error?.message || "Could not load payout settings.")
      })
      .finally(() => { if (active) setAffiliateWithdrawalsLoading(false) })
    return () => { active = false }
  }, [tab, affiliateAccessEnabled, searchParams])

  const showLocalAffiliatePreview = isLocalAffiliateDemo
    && affiliateReferralsLoaded
    && !affiliateReferralsError
    && (affiliateReferralResponse?.counts.All || 0) === 0
    && affiliatePaymentsTotal === 0
    && (affiliateTierStats?.activePaidAffiliates || 0) === 0
  const localFilteredAffiliateReferrals = affiliateStatusFilter === "All"
    ? AFFILIATE_REFERRALS
    : AFFILIATE_REFERRALS.filter((referral) => referral.status === affiliateStatusFilter)
  const visibleAffiliateReferrals: AffiliateReferral[] = showLocalAffiliatePreview
    ? localFilteredAffiliateReferrals.slice((affiliateReferralPage - 1) * 10, affiliateReferralPage * 10)
    : (affiliateReferralResponse?.referrals || []).map((referral) => ({
        id: referral.id,
        name: referral.name,
        email: referral.email,
        joined: fmtDate(referral.joinedAt),
        status: referral.status,
        amount: referral.paymentCount > 0
          ? `${formatAffiliateCurrency(referral.lastCommissionCents, referral.currency)} commission`
          : "No payment yet",
        plan: referral.plan,
        monthlyPriceCents: referral.lastPaymentCents,
        monthlyCommissionCents: referral.lastCommissionCents,
        currency: referral.currency,
      }))
  const previewActivity: AffiliateReferralActivity[] = [
    ...AFFILIATE_REFERRALS.map((referral, index) => ({
      id: `preview-join-${index}`,
      referredUserId: `dev-preview-referral-${index + 1}`,
      name: referral.name,
      email: referral.email,
      action: "joined" as const,
      title: "Joined through your referral link",
      at: new Date(referral.joined).toISOString(),
    })),
    ...DEMO_AFFILIATE_PAYMENTS.map((payment, index) => ({
      id: `preview-payment-${index}`,
      referredUserId: payment.referredUserId,
      name: payment.referredName,
      email: payment.referredEmail,
      action: "payment_confirmed" as const,
      title: "Payment confirmed",
      at: payment.paidAt,
      amountPaidCents: payment.amountPaidCents,
      commissionAmountCents: payment.commissionAmountCents || 0,
      currency: payment.currency,
    })),
  ].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
  const visibleAffiliateActivity = showLocalAffiliatePreview ? previewActivity : affiliateReferralResponse?.activity || []
  const visibleAffiliatePayments = showLocalAffiliatePreview
    ? DEMO_AFFILIATE_PAYMENTS.slice((affiliatePaymentsPage - 1) * 50, affiliatePaymentsPage * 50)
    : affiliatePayments
  const visibleAffiliatePaymentTotal = showLocalAffiliatePreview ? DEMO_AFFILIATE_PAYMENTS.length : affiliatePaymentsTotal
  const visibleAffiliatePaymentsTotalPages = showLocalAffiliatePreview ? Math.max(1, Math.ceil(DEMO_AFFILIATE_PAYMENTS.length / 50)) : affiliatePaymentsTotalPages
  const visibleAffiliateCommissionTotals = showLocalAffiliatePreview ? DEMO_AFFILIATE_COMMISSION_TOTALS : affiliateCommissionTotals
  const visibleAffiliateTierStats = showLocalAffiliatePreview
    ? {
        activePaidAffiliates: 6,
        paidAffiliateCount: new Set(DEMO_AFFILIATE_PAYMENTS.map((payment) => payment.referredUserId)).size,
        expiringInSevenDays: 1,
        cycleDays: 30,
        pendingCodeSupporterCount: AFFILIATE_REFERRALS.filter((referral) => referral.status === "Pending").length,
        pendingCodeSupporters: AFFILIATE_REFERRALS.filter((referral) => referral.status === "Pending").map((referral, index) => ({
          id: `dev-preview-pending-${index + 1}`,
          name: referral.name,
          email: referral.email,
          code: "DEMO10",
          attributedAt: new Date(referral.joined).toISOString(),
        })),
      }
    : affiliateTierStats
  const visiblePendingCodeSupporters = visibleAffiliateTierStats?.pendingCodeSupporters || []
  const pendingCodeSupporterCount = visibleAffiliateTierStats?.pendingCodeSupporterCount || 0
  const filteredAffiliateReferrals = visibleAffiliateReferrals
  const affiliateStatusCounts = showLocalAffiliatePreview
    ? {
        All: AFFILIATE_REFERRALS.length,
        Active: AFFILIATE_REFERRALS.filter((referral) => referral.status === "Active").length,
        Pending: AFFILIATE_REFERRALS.filter((referral) => referral.status === "Pending").length,
        Cancelled: AFFILIATE_REFERRALS.filter((referral) => referral.status === "Cancelled").length,
      }
    : affiliateReferralResponse?.counts || { All: 0, Active: 0, Pending: 0, Cancelled: 0 }
  const visibleAffiliateReferralTotalPages = showLocalAffiliatePreview
    ? Math.max(1, Math.ceil(localFilteredAffiliateReferrals.length / 10))
    : affiliateReferralResponse?.totalPages || 1

  async function reloadAffiliateWithdrawals() {
    const summary = await getMyAffiliateWithdrawals()
    setAffiliateWithdrawals(summary)
    setAffiliateMinimumPayoutCents(summary.settings.minimumWithdrawalCents)
    return summary
  }

  async function startAffiliatePayoutSetup(event: React.FormEvent) {
    event.preventDefault()
    if (payoutSetupSaving) return
    setPayoutSetupSaving(true)
    setPayoutActionError(null)
    try {
      const { url } = await createAffiliatePayoutOnboardingLink(payoutSetupCountry, payoutSetupEntityType)
      window.location.assign(url)
    } catch (error: any) {
      setPayoutActionError(error?.message || "Could not open secure Stripe payout setup.")
      setPayoutSetupSaving(false)
    }
  }

  async function submitAffiliateWithdrawal(event: React.FormEvent) {
    event.preventDefault()
    if (!affiliateWithdrawals || payoutRequestSaving) return
    const amountCents = Math.round(Number(payoutAmountInput) * 100)
    const settings = affiliateWithdrawals.settings
    const feeCents = Math.round((amountCents * settings.affiliateFeeRateBps) / 10_000) + settings.affiliateFeeFixedCents
    if (!Number.isSafeInteger(amountCents) || amountCents < settings.minimumWithdrawalCents || amountCents > affiliateWithdrawals.availableCents || amountCents - feeCents <= 0) {
      setPayoutActionError(amountCents > affiliateWithdrawals.availableCents ? "The requested amount is higher than your available balance." : `Enter at least ${formatAffiliateCurrency(settings.minimumWithdrawalCents, "usd")} and a valid amount.`)
      return
    }
    setPayoutRequestSaving(true)
    setPayoutActionError(null)
    try {
      const idempotencyKey = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `withdrawal-${Date.now()}-${Math.random().toString(36).slice(2)}`
      await requestAffiliateWithdrawal(amountCents, idempotencyKey)
      await reloadAffiliateWithdrawals()
      setPayoutRequestOpen(false)
      setToast({ type: "success", message: "Withdrawal request submitted for review." })
    } catch (error: any) {
      setPayoutActionError(error?.message || "Could not submit your withdrawal request.")
    } finally {
      setPayoutRequestSaving(false)
    }
  }

  async function copyAffiliateLink() {
    try {
      await navigator.clipboard.writeText(affiliateLink)
      setAffiliateLinkCopied(true)
      setToast({ type: "success", message: "Affiliate link copied." })
      window.setTimeout(() => setAffiliateLinkCopied(false), 1800)
    } catch {
      setToast({ type: "error", message: "Could not copy the link. Please copy it manually." })
    }
  }

  async function submitAffiliateSupportCode(event: React.FormEvent) {
    event.preventDefault()
    const code = affiliateSupportCodeInput.trim()
    if (!code || affiliateSupportSaving) return
    setAffiliateSupportSaving(true)
    setAffiliateSupportError(null)
    try {
      await applyAffiliateSupportCode(code)
      setAffiliateSupportCodeInput("")
      await loadAffiliateSupport()
      setAffiliateSupportChangeOpen(false)
      setToast({ type: "success", message: "You’re now supporting that creator." })
    } catch (error: any) {
      setAffiliateSupportError(error?.message || "Could not apply supporter code.")
    } finally {
      setAffiliateSupportSaving(false)
    }
  }

  // ===== Render =====
  const fullName = [form.firstName, form.lastName].filter(Boolean).join(" ").trim() || "Creator"
  const initial = (fullName || "?").charAt(0).toUpperCase()
  const platformEmail = form.username
    ? `${form.username}@${MAIL_DOMAIN}`
    : user?.role === "Creator" ? "Platform email is being set up" : "Administrator account"
  const platformEmailChangesRemaining = Math.max(0, Number(form.platformEmailChangesRemaining ?? 2 - Number(form.platformEmailChangeCount || 0)))
  const publicProfileUrl = profilePublicSlug ? `${window.location.origin}/creator/${profilePublicSlug}` : ""
  // "isPro" é nome legado — na verdade significa "tem follow-ups habilitados",
  // o que hoje é Plus ou Max (Pro não tem follow-ups).
  // Pra display de badge usamos o plano específico via planLabel.
  const isPro = hasFollowups(user?.planFeatures as PlanFeatures | undefined)
  const isFree = (user?.plan || "free") === "free"
  const activeAffiliateCount = showLocalAffiliatePreview
    ? visibleAffiliateTierStats?.activePaidAffiliates || 0
    : affiliateReferralResponse?.counts.Active || 0
  const commissionTotalLabels = visibleAffiliateCommissionTotals.map((item) => formatAffiliateCurrency(item.amountCents, item.currency))
  const earnedTotalLabel = commissionTotalLabels.length ? commissionTotalLabels.join(" · ") : formatAffiliateCurrency(0, "usd")
  const paidOutTotalLabel = commissionTotalLabels.length
    ? visibleAffiliateCommissionTotals.map((item) => formatAffiliateCurrency(0, item.currency)).join(" · ")
    : formatAffiliateCurrency(0, "usd")
  const commissionPercent = affiliateCommissionRateBps / 100

  const avatarSrc = profilePhotoUrl
    ? (profilePhotoUrl.startsWith("http") ? profilePhotoUrl : new URL(profilePhotoUrl, API_ORIGIN).toString())
    : null
  const activeBannerTheme = resolveCreatorProfileBanner(profileBannerTheme, user?.planFeatures)
  const bannerTheme = CREATOR_PROFILE_BANNERS.find((option) => option.id === activeBannerTheme) || CREATOR_PROFILE_BANNERS[0]

  return (
    <main className="flex w-full min-w-0 max-w-full flex-col px-4 pb-10 lg:px-10">
      {/* ===== Persistent creator banner ===== */}
      <section className="relative mt-10 overflow-hidden rounded-3xl border border-[#6f6aa1]/45 bg-white shadow-[0_16px_45px_rgba(47,43,84,0.12)]">
        <div className={`relative h-32 overflow-hidden sm:h-40 ${bannerTheme.gradient}`}>
          <CreatorProfileBannerArtwork theme={activeBannerTheme} />
          <CreatorTierBannerEffects theme={activeBannerTheme} />
          <button type="button" onClick={() => setBannerPickerOpen(true)} title="Choose profile banner" aria-label="Choose profile banner" className="absolute right-4 top-4 z-20 inline-flex h-10 items-center gap-2 rounded-full border border-white/50 bg-[#211b35]/70 px-3 text-white shadow-md backdrop-blur transition hover:scale-105 hover:bg-[#211b35]/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#211b35]/40">
            <Pencil size={14} />
            <span className="text-[10px] font-extrabold">Edit banner</span>
          </button>
        </div>
        <div className="px-4 pb-4 sm:px-6 lg:px-7 lg:pb-6">
          <div className="-mt-6 flex flex-wrap items-end gap-3 sm:-mt-8 sm:gap-4 lg:-mt-9 lg:gap-5">
            <div className="relative h-[76px] w-[76px] shrink-0 rounded-[24px] border-4 border-white bg-gradient-to-br from-[#fff1cd] via-[#f5d8ee] to-[#c8bcf4] shadow-lg sm:h-24 sm:w-24 lg:h-28 lg:w-28">
              <div className="flex h-full w-full items-center justify-center overflow-hidden rounded-[19px] text-2xl font-black text-[#5e51a8] sm:text-3xl">
                {avatarSrc ? <ProfilePhotoZoom src={avatarSrc} alt={fullName} className="h-full w-full object-cover" /> : initial}
              </div>
              <input ref={headerPhotoInput} type="file" accept="image/*" className="hidden" onChange={(event) => void saveHeaderPhoto(event.target.files?.[0])} />
              <button type="button" onClick={() => headerPhotoInput.current?.click()} disabled={headerPhotoSaving} title="Edit profile photo" aria-label="Edit profile photo" className="absolute -bottom-2 -right-2 inline-flex h-8 w-8 items-center justify-center rounded-full border-[3px] border-white bg-gradient-to-br from-[#2f2b54] to-[#bf2d99] text-white shadow-md transition hover:scale-105 disabled:opacity-60">
                {headerPhotoSaving ? <LoaderCircle size={14} className="animate-spin" /> : <Camera size={14} />}
              </button>
            </div>

          <div className="min-w-0 flex-1 pb-1">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-5">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="max-w-full truncate text-lg font-black tracking-tight text-[#2f2b54] sm:text-2xl">{fullName}</h1>
                  {user?.role === "Creator" && <button type="button" onClick={() => { setNameDraft({ firstName: form.firstName || "", lastName: form.lastName || "" }); setNameEditorOpen(true) }} title="Edit your name" aria-label="Edit your name" className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[#e8e4f5] bg-white text-[#5e51a8] transition hover:bg-[#f8f5ff]"><Pencil size={12} /></button>}
                  {user?.role === "Creator" && <span className="inline-flex items-center gap-1 rounded-full border border-[#e8e4f5] bg-[#faf8ff] px-2.5 py-1 text-[9px] font-extrabold uppercase tracking-wide text-[#655393]"><Globe2 size={11} /> Public profile</span>}
                </div>
                <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="inline-flex min-w-0 items-center gap-1.5 truncate text-[11px] font-semibold text-[#5e5874] sm:text-xs"><Mail size={12} className="shrink-0 text-[#8a7db5]" />{platformEmail}</span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {user?.role && (user.role === "Adm" ? (
                      <button type="button" onClick={() => navigate("/adm")} title="Open Admin Overview" aria-label="Open Admin Overview" className="rounded-full bg-[#f0f2f6] px-2.5 py-1 text-[9px] font-bold uppercase tracking-wider text-[#2f2b54] transition-colors hover:bg-[#e7e8ef]">{user.role}</button>
                    ) : <span className="rounded-full bg-[#f0f2f6] px-2.5 py-1 text-[9px] font-bold uppercase tracking-wider text-[#2f2b54]">{user.role}</span>)}
                    {isFree ? <span className="rounded-full bg-[#f0f2f6] px-2.5 py-1 text-[9px] font-bold uppercase tracking-wider text-[#64748b]">Free plan</span> : <span className="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-amber-400 to-pink-500 px-2.5 py-1 text-[9px] font-bold uppercase tracking-wider text-white"><Crown size={10} /> {planLabel(user?.plan)}</span>}
                  </div>
                </div>
              </div>
            </div>
          </div>

            <div className="ml-auto flex shrink-0 items-center gap-2 pb-1">
              <button type="button" onClick={() => setCreatorPreviewOpen(true)} title="Preview your card and full profile as a brand sees them" aria-label="Preview your profile as a brand" className="inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-full border border-[#e5e0ef] bg-white px-3.5 text-[#5e51a8] transition hover:border-[#cfc6e5] hover:bg-[#faf8fe] sm:h-10 sm:px-4"><Eye size={15} /><span className="whitespace-nowrap text-[10px] font-bold">Preview as brand</span></button>
              {user?.role === "Creator" && <>
                <button type="button" onClick={() => void copyPublicProfileLink()} disabled={!profilePublicSlug} title="Copy public profile link" aria-label="Copy public profile link" className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#e5e0ef] bg-white text-[#5e51a8] transition hover:bg-[#f8f5ff] disabled:cursor-not-allowed disabled:opacity-40"><Copy size={14} /></button>
                {publicProfileUrl && <a href={publicProfileUrl} target="_blank" rel="noreferrer" title="Open public profile" aria-label="Open public profile" className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#e5e0ef] bg-white text-[#5e51a8] transition hover:bg-[#f8f5ff]"><ExternalLink size={14} /></a>}
              </>}
              {!isPro && <div className="hidden lg:block"><UpgradeButton onClick={() => setShowUpgrade(true)} /></div>}
            </div>
          </div>
          {!isPro && <button type="button" onClick={() => setShowUpgrade(true)} className="mt-4 inline-flex h-10 w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-amber-400 to-pink-500 text-sm font-bold text-white shadow-sm transition hover:opacity-90 lg:hidden"><Crown size={14} /> Upgrade to Plus</button>}
        </div>
      </section>

      {/* ===== Tabs ===== */}
      <nav className="mt-4 rounded-2xl border border-[#e6e8ec] bg-white p-1 flex items-center overflow-x-auto">
        <TabButton active={tab === "profile"} onClick={() => setTab("profile")} icon={<Globe2 size={14} />}>Profile</TabButton>
        <TabButton active={tab === "affiliate"} onClick={() => setTab("affiliate")} icon={<UsersRound size={14} />}>Affiliate</TabButton>
        <TabButton active={tab === "settings"}  onClick={() => setTab("settings")}  icon={<SettingsIcon size={14} />}>Settings</TabButton>
      </nav>

      {tab === "profile" && <>
        <CreatorProfileOwnerView onSaved={syncProfileUser} onManageAddresses={() => setTab("settings")} />
      </>}

      {tab === "settings" && (
        <div className="mt-4 flex flex-col gap-4">

          <SectionCard className="order-1" icon={<UserIcon size={14} />} title="Login & contact" subtitle="Private details used for your account and support." actions={<AutoSaveIndicator state={settingsContactAutoState} />}>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Login email" icon={<Mail size={12} />} hint="Private account email">
                <div className="flex h-10 items-center rounded-full border border-[#e6e8ec] bg-[#f8f9fb] px-4 text-sm text-[#64748b]">{form.email || user?.email || "—"}</div>
              </Field>
              <Field label="Phone number" icon={<Phone size={12} />} hint="Private contact information">
                <TextInput value={form.phone ?? ""} onChange={(value) => setField("phone", value)} type="tel" placeholder="Phone number" />
              </Field>
            </div>
          </SectionCard>

          <SectionCard
            className="order-3"
            icon={<MapPin size={14} />}
            title="Addresses"
            subtitle="Manage shipping addresses and choose whether each address’s city and country appear on your public profile. Street and delivery details stay private."
            actions={<div className="flex items-center gap-2"><AutoSaveIndicator state={addressesAutoState} /><button type="button" onClick={addAddress} className="text-xs font-bold text-[#5e51a8] hover:text-[#bf2d99] inline-flex items-center gap-1">+ Add address</button></div>}
          >
            <div className="mb-4 rounded-xl border border-[#e6e8ec] bg-[#f8f9fb] px-3 py-2.5 text-[10px] leading-5 text-[#64748b]">Public address visibility only shares the city and country. Street, number, apartment, postal code, and other delivery details are never sent to public profile visitors.</div>
            {addresses.length === 0 ? (
              <div className="rounded-2xl border-2 border-dashed border-[#e6e8ec] bg-[#fafbfc] px-5 py-8 text-center">
                <p className="text-xs text-[#64748b]">No addresses yet. Add one so brands can ship products to you.</p>
                <button type="button" onClick={addAddress} className="mt-4 inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-full gradient-brand text-white text-xs font-bold hover:opacity-90">+ Add first address</button>
              </div>
            ) : <div className="flex flex-col gap-4">{addresses.map((addr, idx) => <AddressEntryCard
              key={addr._id || `idx-${idx}`}
              index={idx}
              addr={addr}
              onChange={(field, value) => updateAddress(idx, field, value)}
              onRemove={() => removeAddress(idx)}
              onSetPrimary={() => setPrimary(idx)}
              onToggleVisibility={() => updateAddress(idx, "showOnProfile", !addr.showOnProfile)}
              expanded={expandedAddressIndexes.includes(idx)}
              onToggleExpand={() => setExpandedAddressIndexes((prev) => prev.includes(idx) ? prev.filter((index) => index !== idx) : [...prev, idx])}
              canRemove={addresses.length > 1}
            />)}</div>}
          </SectionCard>

          {tab === "settings" && (
          <SectionCard
            className="order-2"
            icon={<Mail size={14} />}
            title="Email handle"
            subtitle="Brands can contact you through this WeCollably™ address. Replies to your current and previous addresses reach this inbox."
          >
            <Field
              label="Username"
              hint={
                platformEmailChangesRemaining === 0 ? "No self-service changes left · contact support"
                : usernameStatus.state === "checking" ? "Checking…"
                : usernameStatus.state === "available" ? "✓ Available — click Apply to confirm"
                : usernameStatus.state === "taken" ? "✗ Already taken — try another"
                : usernameStatus.state === "invalid" ? `✗ Invalid (${usernameStatus.reason || "format"})`
                : "3–30 chars · lowercase, numbers, hyphens"
              }
            >
              <div className="flex flex-col sm:flex-row sm:items-stretch gap-2">
                <div className="flex flex-1 min-w-0 items-center rounded-full border border-[#e6e8ec] bg-white overflow-hidden focus-within:ring-2 focus-within:ring-[#2f2b54]/20 focus-within:border-[#2f2b54]/40">
                  <input
                    value={form.username ?? ""}
                    disabled={platformEmailChangesRemaining === 0}
                    onChange={(e) => setField("username", e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))}
                    placeholder="your-name"
                    maxLength={30}
                    className="flex-1 min-w-0 h-10 px-4 text-sm text-[#2f2b54] bg-transparent focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
                  />
                  <span className="pr-4 pl-2 text-sm text-[#98a2b3] font-mono whitespace-nowrap">
                    @{MAIL_DOMAIN}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleCheckUsername}
                  disabled={usernameStatus.state === "checking" || !form.username?.trim() || platformEmailChangesRemaining === 0}
                  className={`w-full sm:w-auto h-10 px-4 rounded-full text-xs font-bold transition shrink-0 inline-flex items-center justify-center gap-1.5 ${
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
                    disabled={savingPersonal || platformEmailChangesRemaining === 0}
                    className="w-full sm:w-auto h-10 px-4 rounded-full text-xs font-bold transition shrink-0 inline-flex items-center justify-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50"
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
              <span className="min-w-0 flex-1">Your email will be: <b className="break-all text-[#2f2b54]">{(form.username || user?.username || "your-name").trim() || "your-name"}@{MAIL_DOMAIN}</b></span>
            </div>
            <p className="mt-2 text-[10px] leading-5 text-[#89839a]">{platformEmailChangesRemaining} of 2 changes remaining. Previous addresses stay permanently linked to your account. Need another change? Contact support.</p>
          </SectionCard>
          )}

          {tab === "settings" && (
          <SectionCard
            className="order-4"
            icon={<Heart size={14} />}
            title="Creator support"
            subtitle="See which creator you support and choose another one for future subscription payments."
            actions={
              <button
                type="button"
                onClick={loadAffiliateSupport}
                disabled={supportSettingsLoading}
                title="Refresh creator support status"
                aria-label="Refresh creator support status"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#e6e8ec] text-[#64748b] transition hover:bg-[#f8f9fb] disabled:opacity-50"
              ><RefreshCw size={13} className={supportSettingsLoading ? "animate-spin" : ""} /></button>
            }
          >
            {supportSettingsError && <p className="mb-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{supportSettingsError}</p>}
            {supportSettingsLoading && !affiliateSupport ? (
              <p className="text-xs text-[#64748b]">Loading supporter settings…</p>
            ) : affiliateSupport?.current ? (
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <CheckCircle2 size={20} className="shrink-0 text-emerald-600" />
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold uppercase tracking-wide text-emerald-700">You’re supporting</div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-[#2f2b54]">{affiliateSupport.current.name}</span>
                      <code className="rounded-md bg-white px-2 py-1 text-[10px] font-bold text-[#5e51a8]">{affiliateSupport.current.code}</code>
                    </div>
                  </div>
                </div>
                <button type="button" onClick={() => setAffiliateSupportChangeOpen(open => !open)} className="h-8 shrink-0 rounded-full border border-emerald-300 bg-white px-3 text-[10px] font-bold text-emerald-800 transition hover:bg-emerald-100">
                  {affiliateSupportChangeOpen ? "Keep this creator" : "Change creator"}
                </button>
              </div>
            ) : (
              <p className="mb-3 text-xs text-[#64748b]">You’re not supporting a creator yet. Enter their code to choose them.</p>
            )}
            {affiliateSupport?.pendingSince && (
              <p className="mb-3 text-[10px] text-[#64748b]">
                This creator is selected for your next confirmed payment. {affiliateSupport.lastPaymentAt ? `Your previous payment was recorded on ${fmtDate(affiliateSupport.lastPaymentAt)}.` : "No subscription payment has been attributed yet."}
              </p>
            )}
            {affiliateSupport?.canChange !== false && (!affiliateSupport?.current || affiliateSupportChangeOpen) && (
              <form onSubmit={submitAffiliateSupportCode} className="min-w-0 rounded-xl border border-[#e8e4f5] bg-[#faf9ff] p-3 sm:p-4">
                <label htmlFor="creator-support-code" className="mb-2 block text-xs font-semibold text-[#475569]">Creator support code</label>
                <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
                  <input
                    id="creator-support-code"
                    value={affiliateSupportCodeInput}
                    onChange={(event) => setAffiliateSupportCodeInput(event.target.value.toUpperCase())}
                    placeholder="Enter a supporter code"
                    maxLength={20}
                    autoComplete="off"
                    className="h-12 w-full min-w-0 rounded-xl border border-[#e6e8ec] bg-white px-4 text-sm font-semibold uppercase tracking-wide text-[#2f2b54] outline-none placeholder:font-normal placeholder:tracking-normal focus:border-[#8175c6] focus:ring-2 focus:ring-[#8175c6]/15"
                  />
                  <button type="submit" disabled={!affiliateSupportCodeInput.trim() || affiliateSupportSaving} className="h-12 w-full rounded-xl bg-gradient-to-r from-[#2f2b54] to-[#6f4b9d] px-5 text-sm font-bold text-white transition hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto sm:min-w-[140px]">
                    {affiliateSupportSaving ? "Saving…" : affiliateSupport?.current ? "Change creator" : "Apply code"}
                  </button>
                </div>
              </form>
            )}
            {affiliateSupportError && <p className="mt-2 text-xs text-red-600">{affiliateSupportError}</p>}
          </SectionCard>
          )}

        </div>
      )}

      {/* ===== Affiliate dashboard; referral preview rows are sample data ===== */}
      {tab === "affiliate" && affiliateAccessEnabled === null && (
        <div className="mt-4 rounded-2xl border border-[#e6e8ec] bg-white p-6 text-center text-sm text-[#64748b]">Loading affiliate access…</div>
      )}
      {tab === "affiliate" && affiliateAccessEnabled === false && (
        <div className="mt-4 rounded-2xl border border-[#e6e8ec] bg-white p-6 text-center">
          <UsersRound size={22} className="mx-auto text-[#9a8bc7]" />
          <p className="mt-2 text-sm font-semibold text-[#2f2b54]">Affiliate access isn’t enabled for this account</p>
          <p className="mt-1 text-xs text-[#64748b]">If you believe this is a mistake, contact the WeCollably™ team.</p>
          {affiliateLinkError && <p className="mt-2 text-[10px] text-red-600">{affiliateLinkError}</p>}
        </div>
      )}
      {tab === "affiliate" && affiliateAccessEnabled === true && (
        <div className="mt-4 flex w-full min-w-0 max-w-full flex-col gap-4 overflow-x-clip">
          <section className="relative min-w-0 overflow-hidden rounded-2xl bg-gradient-to-br from-[#2f2b54] via-[#6f4b9d] to-[#bf2d99] p-4 text-white shadow-sm sm:p-5 lg:p-7">
            <div aria-hidden="true" className="pointer-events-none absolute -right-12 -top-14 h-48 w-48 rounded-full bg-[#f3bf3f]/20 blur-2xl" />
            <div className="relative z-10 grid min-w-0 gap-4 sm:gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(320px,0.85fr)] lg:items-center">
              <div>
                <div className="flex items-center justify-between gap-3">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-2.5 py-1 text-[9px] font-bold uppercase tracking-wider text-white/85">
                    <Link2 size={11} /> Your referral link &amp; codes
                  </span>
                  <div className="flex shrink-0 items-center gap-2">
                    {showLocalAffiliatePreview && <span className="rounded-full border border-white/20 bg-white/10 px-2 py-1 text-[8px] font-bold uppercase tracking-wide text-white/75">Dev sample</span>}
                    <button
                      type="button"
                      onClick={() => setAffiliateHelpOpen(true)}
                      aria-label="How affiliate tracking works"
                      title="How affiliate tracking works"
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/25 bg-white/10 text-white/90 transition hover:bg-white/20"
                    ><CircleHelp size={15} /></button>
                  </div>
                </div>
                <h2 className="mt-3 text-lg font-bold tracking-tight sm:text-xl lg:text-2xl">Share WeCollably™. Earn together.</h2>
                <p className="mt-1.5 max-w-lg text-xs leading-relaxed text-white/75">Share your link or any code below. They all identify your account and support you when someone signs up.</p>
              </div>
              <div className="w-full min-w-0 max-w-full overflow-hidden rounded-xl border border-white/15 bg-black/10 p-3 backdrop-blur-sm">
                <div className="flex w-full min-w-0 flex-col gap-2 sm:flex-row">
                  <div className="flex h-10 w-full min-w-0 max-w-full flex-1 items-center overflow-hidden rounded-lg border border-white/15 bg-white/10 px-3 sm:w-auto">
                    <Link2 size={13} className="mr-2 shrink-0 text-white/65" />
                    <span className="block min-w-0 flex-1 truncate font-mono text-[11px] text-white/90">{affiliateLinkLoading ? "Preparing your link…" : affiliateLink || "Affiliate link unavailable"}</span>
                  </div>
                  <button type="button" onClick={copyAffiliateLink} disabled={!affiliateLink || affiliateLinkLoading} className="inline-flex h-10 w-full shrink-0 items-center justify-center gap-2 rounded-lg bg-white px-4 text-xs font-bold text-[#4d3c7e] transition hover:bg-[#fff6e2] disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto">
                    {affiliateLinkCopied ? <Check size={14} /> : <Copy size={14} />}
                    {affiliateLinkCopied ? "Copied" : "Copy link"}
                  </button>
                </div>
                <p className="mt-2 text-[9px] leading-relaxed text-white/75">Earn {commissionPercent}% of each subscription payment confirmed by Stripe, regardless of the plan. Referral clicks are tracked for up to 30 days.</p>
                {affiliateLinkError && <button type="button" onClick={() => { setAffiliateLink(""); setAffiliateLinkError(null) }} className="mt-2 text-[10px] font-bold text-white underline underline-offset-2">Retry loading link</button>}
              </div>
            </div>
            <div className="relative z-10 mt-5 border-t border-white/15 pt-4">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-white/85">
                  <Tag size={12} /> Supporter codes
                </div>
                <span className="text-[9px] text-white/55">Link and codes work the same way</span>
              </div>
              {affiliateCodes.length ? (
                <div className="flex min-w-0 max-w-full flex-wrap gap-2">
                  {affiliateCodes.map((code) => (
                    <div key={code.code} className="inline-flex min-w-0 max-w-full items-center gap-2 rounded-lg border border-white/20 bg-white/10 px-3 py-2 backdrop-blur-sm">
                      <div className="min-w-0 truncate">
                        <code className="break-all text-xs font-extrabold tracking-wide text-white">{code.code}</code>
                        {code.label && <span className="ml-2 break-words text-[10px] text-white/65">{code.label}</span>}
                      </div>
                      <button type="button" aria-label={`Copy ${code.code}`} onClick={() => navigator.clipboard.writeText(code.code).then(() => setToast({ type: "success", message: "Supporter code copied." })).catch(() => setToast({ type: "error", message: "Could not copy supporter code." }))} className="rounded-md p-1 text-white/75 transition hover:bg-white/15 hover:text-white"><Copy size={12} /></button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-white/65">No supporter codes are available yet. Contact the WeCollably™ team.</p>
              )}
              <p className="mt-2 text-[9px] text-white/55">Codes identify you; they don’t apply a discount.</p>
            </div>
          </section>

          {showLocalAffiliatePreview && (
            <div className="rounded-xl border border-[#f2dfac] bg-[#fffaf0] px-3 py-2 text-[10px] leading-relaxed text-[#806323]">
              Local dev preview: 12 sample referrals across Free, Pro, Plus, and Max, with 11 example paid invoices. This data is simulated and is not saved to Stripe or the database.
            </div>
          )}

          <div className="grid min-w-0 grid-cols-1 gap-3 sm:gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(320px,0.9fr)] lg:items-stretch">
            <SectionCard
              icon={<Crown size={14} />}
              title="Creator tiers"
              subtitle="Creator rewards"
              className="order-3 min-w-0 flex flex-col self-stretch lg:row-span-2"
              bodyClassName="flex flex-1 flex-col"
            >
              <div className="relative flex min-h-[220px] flex-1 flex-col items-center justify-center overflow-hidden rounded-2xl border border-[#e8e1fb] bg-gradient-to-br from-[#f8f6ff] via-white to-[#fff9ec] px-5 py-8 text-center">
                <div aria-hidden="true" className="pointer-events-none absolute -right-10 -top-12 h-36 w-36 rounded-full bg-[#bf2d99]/10 blur-2xl" />
                <div aria-hidden="true" className="pointer-events-none absolute -bottom-12 -left-8 h-32 w-32 rounded-full bg-[#f3bf3f]/15 blur-2xl" />
                <span className="relative inline-flex items-center gap-1.5 rounded-full border border-[#e7defa] bg-white/90 px-3 py-1.5 text-[9px] font-extrabold uppercase tracking-wider text-[#7258a5] shadow-sm">
                  <Sparkles size={11} /> Coming soon
                </span>
                <h3 className="relative mt-4 text-base font-bold text-[#2f2b54]">Creator rewards are on the way</h3>
                <p className="relative mt-2 max-w-xs text-[11px] leading-relaxed text-[#64748b]">Milestones and prizes will appear here when the Creator Tiers program launches.</p>
              </div>
            </SectionCard>

            <div className="contents">
              <div className="order-1 col-span-full grid min-w-0 grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3 lg:grid-cols-5 lg:gap-4">
                <AffiliateMetric icon={<DollarSign size={15} />} label="Total earned" value={earnedTotalLabel} note="Commission from confirmed invoices" tone="purple" />
                <AffiliateMetric icon={<Clock3 size={15} />} label="Available" value={affiliateWithdrawals ? formatAffiliateCurrency(affiliateWithdrawals.availableCents, "usd") : earnedTotalLabel} note={`${formatAffiliateCurrency(affiliateWithdrawals?.reservedCents || 0, "usd")} reserved · ${formatAffiliateCurrency(affiliateMinimumPayoutCents, "usd")} minimum`} tone="amber" />
                <AffiliateMetric icon={<Wallet size={15} />} label="Paid out" value={affiliateWithdrawals ? formatAffiliateCurrency(affiliateWithdrawals.paidOutCents, "usd") : paidOutTotalLabel} note={`${affiliateWithdrawals?.paidCount || 0} confirmed withdrawals`} tone="green" />
                <AffiliateMetric
                  icon={<UsersRound size={15} />}
                  label="Active"
                  value={affiliateReferralsLoaded || showLocalAffiliatePreview ? String(activeAffiliateCount) : "—"}
                  note="People with a confirmed payment in their current 30-day cycle"
                  tone="pink"
                />
                <AffiliateMetric
                  icon={<CheckCircle2 size={15} />}
                  label="Paid all time"
                  value={visibleAffiliateTierStats ? String(visibleAffiliateTierStats.paidAffiliateCount) : "—"}
                  note="Unique people with at least one confirmed payment"
                  tone="green"
                />
              </div>

              <SectionCard
                icon={<UsersRound size={14} />}
                title="Referral activity"
                subtitle="Signups, confirmed payments and support changes stay in this running history."
                className="order-2 min-w-0"
                paddingClassName="p-5 lg:p-4"
                actions={
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <button type="button" onClick={() => { setAffiliateStatusFilter("Pending"); setAffiliateReferralPage(1); setAffiliateListOpen(true) }} className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[9px] font-bold text-amber-800 transition hover:bg-amber-100">
                      Pending <span className="tabular-nums">{showLocalAffiliatePreview ? affiliateStatusCounts.Pending : affiliateReferralResponse?.counts.Pending ?? "—"}</span>
                    </button>
                    <button type="button" onClick={() => { setAffiliateStatusFilter("All"); setAffiliateReferralPage(1); setAffiliateListOpen(true) }} className="inline-flex items-center gap-1 text-[10px] font-bold text-[#5e51a8] transition hover:text-[#bf2d99]">
                      View all <ArrowUpRight size={12} />
                    </button>
                  </div>
                }
              >
                {affiliateReferralsLoading && !affiliateReferralResponse && !showLocalAffiliatePreview ? (
                  <div className="rounded-xl bg-[#f8f9fb] px-4 py-8 text-center text-xs text-[#98a2b3]">Loading referral activity…</div>
                ) : affiliateReferralsError && !showLocalAffiliatePreview ? (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-5 text-center text-xs text-amber-800">{affiliateReferralsError}</div>
                ) : visibleAffiliateActivity.length ? (
                  <div className="divide-y divide-[#f0f2f6]">
                    {visibleAffiliateActivity.slice(0, 4).map((event) => (
                      <div key={event.id} className="flex min-w-0 items-center gap-3 py-3 first:pt-0 last:pb-0">
                        <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${event.action === "payment_confirmed" ? "bg-emerald-50 text-emerald-700" : event.action === "cancelled" ? "bg-[#f0f2f6] text-[#64748b]" : "bg-[#f0eaff] text-[#6f4b9d]"}`}>
                          {event.action === "payment_confirmed" ? <CheckCircle2 size={14} /> : event.action === "cancelled" ? <XCircle size={14} /> : <UsersRound size={14} />}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-[11px]">
                            <span className="max-w-[150px] truncate font-bold text-[#2f2b54]">{event.name}</span>
                            <span className="text-[#64748b]">{event.title.toLowerCase()}</span>
                          </div>
                          <div className="mt-0.5 truncate text-[9px] text-[#98a2b3]">{event.email || ""}{event.email ? " · " : ""}{fmtDate(event.at)}</div>
                        </div>
                        {event.commissionAmountCents != null && <span className="shrink-0 text-[9px] font-bold tabular-nums text-[#2f2b54]">+{formatAffiliateCurrency(event.commissionAmountCents, event.currency || "usd")}</span>}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed border-[#e6e8ec] bg-[#fafbfc] px-4 py-8 text-center text-xs text-[#98a2b3]">No referral activity yet. New signups and confirmed payments will appear here.</div>
                )}
              </SectionCard>
            </div>

          <SectionCard
            icon={<Tag size={14} />}
            title="Using your code"
            subtitle="These accounts currently support you with a code, but have not made a confirmed payment attributed to you since choosing it. They are not counted as paid affiliates or commission yet."
            className="order-4 min-w-0 lg:order-5 lg:col-span-full"
            actions={<span className="rounded-full bg-amber-50 px-2.5 py-1 text-[10px] font-bold text-amber-700">{visibleAffiliateTierStats ? `${pendingCodeSupporterCount} pending` : affiliateTierStatsError ? "Unavailable" : "Loading…"}</span>}
          >
            {affiliateTierStatsError && !visibleAffiliateTierStats ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-5 text-center text-xs text-amber-800">{affiliateTierStatsError}</div>
            ) : !visibleAffiliateTierStats ? (
              <div className="rounded-xl bg-[#f8f9fb] px-4 py-5 text-center text-xs text-[#98a2b3]">Loading supporter-code activity…</div>
            ) : visiblePendingCodeSupporters.length ? (
              <div className="divide-y divide-[#f0f2f6]">
                {visiblePendingCodeSupporters.map((supporter) => (
                  <div key={supporter.id} className="flex min-w-0 flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0">
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-[#2f2b54]">{supporter.name}</div>
                      <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[10px] text-[#98a2b3]">
                        {supporter.email && <span className="truncate">{supporter.email}</span>}
                        <span>Code {supporter.code}</span>
                        <span>Applied {fmtDate(supporter.attributedAt)}</span>
                      </div>
                    </div>
                    <span className="shrink-0 rounded-full bg-amber-50 px-2.5 py-1 text-[9px] font-bold text-amber-700">Awaiting payment</span>
                  </div>
                ))}
                {pendingCodeSupporterCount > visiblePendingCodeSupporters.length && (
                  <p className="pt-2 text-[10px] text-[#98a2b3]">Showing the 10 most recent. {pendingCodeSupporterCount} people are pending in total.</p>
                )}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-[#e6e8ec] bg-[#fafbfc] px-4 py-6 text-center text-xs text-[#98a2b3]">
                No accounts are waiting on a payment right now. Someone who selects your code will appear here until a payment is confirmed for you.
              </div>
            )}
          </SectionCard>

          <section className="order-5 min-w-0 rounded-2xl border border-[#e6e8ec] bg-white p-3 shadow-sm sm:p-4 lg:order-4 lg:p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 text-sm font-bold text-[#2f2b54]"><Clock3 size={15} className="text-[#6f4b9d]" /> Confirmed payment history</div>
                <p className="mt-1 text-[10px] leading-relaxed text-[#64748b]">Only subscription invoices confirmed as paid by Stripe appear here. Each successful renewal is listed separately.</p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {visibleAffiliatePaymentTotal > 0 && <span className="rounded-full bg-[#f4f1ff] px-2.5 py-1 text-[10px] font-bold text-[#5e51a8]">{visibleAffiliatePaymentTotal} confirmed payments</span>}
                {visibleAffiliatePaymentTotal > 6 && (
                  <button type="button" onClick={() => { setAffiliatePaymentsPage(1); setAffiliatePaymentsListOpen(true) }} className="inline-flex items-center gap-1 text-[10px] font-bold text-[#5e51a8] transition hover:text-[#bf2d99]">
                    View all payments <ArrowUpRight size={12} />
                  </button>
                )}
              </div>
            </div>

            {affiliatePaymentsError ? (
              <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">{affiliatePaymentsError}</div>
            ) : affiliatePaymentsLoading && affiliatePayments.length === 0 ? (
              <div className="mt-4 rounded-xl bg-[#f8f9fb] p-6 text-center text-xs text-[#64748b]">Loading payment history…</div>
            ) : visibleAffiliatePayments.length === 0 ? (
              <div className="mt-4 rounded-xl border border-dashed border-[#d9dce4] bg-[#fafbfc] p-6 text-center">
                <DollarSign size={18} className="mx-auto text-[#9a8bc7]" />
                <p className="mt-2 text-xs font-semibold text-[#475467]">No confirmed referral payments yet</p>
                <p className="mt-1 text-[10px] text-[#98a2b3]">Failed payments, unpaid invoices, and free trials do not appear in this history.</p>
              </div>
            ) : (
              <>
                <div className="mt-4 space-y-2 md:hidden">
                  {visibleAffiliatePayments.slice(0, 6).map((payment) => (
                    <article key={payment.id} className="rounded-xl border border-[#edf0f3] bg-[#fafbfc] p-3">
                      <div className="flex min-w-0 items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold text-[#2f2b54]">{payment.referredName}</div>
                          <div className="truncate text-[10px] text-[#98a2b3]">{payment.referredEmail}</div>
                        </div>
                        <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-1 text-[9px] font-bold text-emerald-700">Paid</span>
                      </div>
                      <div className="mt-2 grid grid-cols-2 gap-2 border-t border-[#edf0f3] pt-2">
                        <div className="min-w-0">
                          <div className="text-[9px] font-bold uppercase tracking-wide text-[#98a2b3]">Date</div>
                          <div className="truncate text-[10px] text-[#64748b]">{new Date(payment.paidAt).toLocaleDateString(undefined, { dateStyle: "medium" })}</div>
                        </div>
                        <div className="min-w-0 text-right">
                          <div className="text-[9px] font-bold uppercase tracking-wide text-[#98a2b3]">Paid / commission</div>
                          <div className="break-words text-[10px] font-semibold tabular-nums text-[#2f2b54]">{formatAffiliateCurrency(payment.amountPaidCents, payment.currency)} / {payment.commissionAmountCents == null ? "—" : formatAffiliateCurrency(payment.commissionAmountCents, payment.currency)}</div>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
                <div className="mt-4 hidden max-w-full overflow-x-auto md:block">
                  <table className="w-full min-w-[600px] border-collapse text-left">
                    <thead>
                      <tr className="border-b border-[#f0f2f6] text-[9px] font-bold uppercase tracking-wider text-[#98a2b3]">
                        <th className="px-2 py-2.5">Referred creator</th>
                        <th className="px-2 py-2.5">Payment date</th>
                        <th className="px-2 py-2.5">Invoice</th>
                        <th className="px-2 py-2.5 text-right">Paid</th>
                        <th className="px-2 py-2.5 text-right">Commission</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleAffiliatePayments.slice(0, 6).map((payment) => (
                        <tr key={payment.id} className="border-b border-[#f3f4f7] last:border-0">
                          <td className="px-2 py-3">
                            <div className="text-xs font-semibold text-[#2f2b54]">{payment.referredName}</div>
                            <div className="mt-0.5 text-[10px] text-[#98a2b3]">{payment.referredEmail}</div>
                          </td>
                          <td className="px-2 py-3 text-[11px] text-[#64748b]">{new Date(payment.paidAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</td>
                          <td className="px-2 py-3"><span className="rounded-full bg-emerald-50 px-2 py-1 text-[9px] font-bold text-emerald-700">Payment confirmed</span></td>
                          <td className="px-2 py-3 text-right text-xs font-semibold tabular-nums text-[#2f2b54]">{formatAffiliateCurrency(payment.amountPaidCents, payment.currency)}</td>
                          <td className="px-2 py-3 text-right text-[10px] font-semibold text-[#64748b]">{payment.commissionAmountCents == null ? "Rate not set" : formatAffiliateCurrency(payment.commissionAmountCents, payment.currency)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <SectionCard icon={<ArrowUpRight size={14} />} title="How it works" subtitle="A simple way to grow your creator community.">
              <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3">
                <AffiliateStep number="01" title="Share your link" description="Invite creators through your channels." />
                <AffiliateStep number="02" title="They join" description="Their sign-up is attributed to you." />
                <AffiliateStep number="03" title="Track earnings" description="See commissions and payout status here." />
              </div>
            </SectionCard>
            <SectionCard icon={<Wallet size={14} />} title="Payout details" subtitle={`Minimum withdrawal: ${formatAffiliateCurrency(affiliateMinimumPayoutCents, "usd")}.`}>
              {affiliateWithdrawalsLoading && !affiliateWithdrawals ? (
                <div className="flex min-h-[150px] items-center justify-center rounded-xl bg-[#fafbfc] text-xs text-[#98a2b3]">Loading payout details…</div>
              ) : affiliateWithdrawals?.locked ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4">
                  <div className="flex items-start gap-3">
                    <LockKeyhole size={17} className="mt-0.5 shrink-0 text-amber-700" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#2f2b54]">Withdrawals are locked</p>
                      <p className="mt-1 text-[10px] leading-relaxed text-[#64748b]">Withdrawals are currently locked. Your affiliate earnings will continue to accumulate. Please contact our team to activate withdrawals on your account.</p>
                      <a href={`mailto:${affiliateWithdrawals.supportEmail}`} className="mt-3 inline-flex h-8 items-center rounded-full bg-[#2f2b54] px-3 text-[10px] font-bold text-white">Contact Support</a>
                    </div>
                  </div>
                </div>
              ) : !affiliateWithdrawals?.configured ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-[10px] leading-relaxed text-[#64748b]">
                  <div className="flex items-center gap-2 font-bold text-[#2f2b54]"><AlertCircle size={14} /> Payout setup is not available yet</div>
                  <p className="mt-1">Your earnings remain in your balance. Please contact our team while payout setup is being configured.</p>
                  {payoutActionError && <p role="alert" className="mt-2 text-red-700">{payoutActionError}</p>}
                  <a href={`mailto:${affiliateWithdrawals?.supportEmail || "support@wecollably.com"}`} className="mt-3 inline-flex h-8 items-center rounded-full border border-amber-300 bg-white px-3 font-bold text-[#8a6116]">Contact Support</a>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#ece9f7] bg-gradient-to-r from-[#faf8ff] to-white p-3">
                    <div>
                      <div className="text-[9px] font-bold uppercase tracking-wider text-[#98a2b3]">Available balance</div>
                      <div className="mt-1 text-xl font-extrabold tabular-nums text-[#2f2b54]">{formatAffiliateCurrency(affiliateWithdrawals.availableCents, "usd")}</div>
                      <div className="mt-0.5 text-[9px] text-[#98a2b3]">{formatAffiliateCurrency(affiliateWithdrawals.reservedCents, "usd")} currently reserved</div>
                    </div>
                    <div className="flex flex-col items-stretch gap-2 sm:items-end">
                      {affiliateWithdrawals.onboarding.status === "complete" ? (
                        <button type="button" disabled={!!affiliateWithdrawals.requests.some(request => ["pending_approval", "approved_pending_payment", "processing"].includes(request.status)) || affiliateWithdrawals.availableCents < affiliateWithdrawals.settings.minimumWithdrawalCents} onClick={() => { setPayoutAmountInput((affiliateWithdrawals.availableCents / 100).toFixed(2)); setPayoutActionError(null); setPayoutRequestOpen(true) }} className="inline-flex h-9 items-center justify-center rounded-full bg-gradient-to-r from-[#2f2b54] to-[#6f4b9d] px-4 text-[10px] font-bold text-white shadow-sm disabled:cursor-not-allowed disabled:opacity-45">
                          {affiliateWithdrawals.requests.some(request => ["pending_approval", "approved_pending_payment", "processing"].includes(request.status)) ? "Request pending" : "Request Withdrawal"}
                        </button>
                      ) : (
                        <button type="button" onClick={() => { setPayoutSetupCountry(affiliateWithdrawals.onboarding.country || (/^[A-Za-z]{2}$/.test(user.country || "") ? user.country!.toUpperCase() : "US")); setPayoutSetupEntityType(affiliateWithdrawals.onboarding.entityType || "individual"); setPayoutActionError(null); setPayoutSetupOpen(true) }} className="inline-flex h-9 items-center justify-center rounded-full bg-gradient-to-r from-[#2f2b54] to-[#6f4b9d] px-4 text-[10px] font-bold text-white shadow-sm">
                          {affiliateWithdrawals.onboarding.status === "not_started" ? "Set Up Payouts" : "Continue Payout Setup"}
                        </button>
                      )}
                      <span className="text-[9px] text-[#98a2b3]">Secure bank details are collected by Stripe</span>
                    </div>
                  </div>
                  {affiliateWithdrawals.onboarding.status !== "complete" && <p className="text-[10px] leading-relaxed text-[#64748b]">Stripe will collect and store your payout details securely. WeCollably™ does not receive or store your bank account information.</p>}
                  {payoutActionError && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-[10px] text-red-700">{payoutActionError}</p>}
                  <div className="rounded-xl border border-[#edf0f3]">
                    <div className="border-b border-[#edf0f3] px-3 py-2 text-[9px] font-bold uppercase tracking-wider text-[#98a2b3]">Withdrawal history</div>
                    {affiliateWithdrawals.requests.length ? affiliateWithdrawals.requests.slice(0, 5).map(request => (
                      <div key={request.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-[#f3f4f7] px-3 py-2 last:border-0">
                        <div className="min-w-0"><div className="text-[10px] font-bold text-[#2f2b54]">{request.referenceCode} · {formatAffiliateCurrency(request.amountCents, request.currency)}</div><div className="mt-0.5 text-[9px] text-[#98a2b3]">Net {formatAffiliateCurrency(request.netCents, request.currency)} · {fmtDate(request.requestedAt)}</div>{request.failureReason && request.status === "processing" && <div className="mt-1 text-[9px] text-amber-700">Stripe payout needs review. Your balance remains reserved while the payout is unresolved.</div>}</div>
                        <span className="rounded-full bg-[#f4f1ff] px-2 py-1 text-[9px] font-bold text-[#6f4b9d]">{withdrawalStatusLabel(request.status)}</span>
                      </div>
                    )) : <p className="px-3 py-3 text-[10px] text-[#98a2b3]">No withdrawal requests yet.</p>}
                  </div>
                </div>
              )}
            </SectionCard>
          </div>

          {affiliateListOpen && (
            <ModalShell
              icon={<UsersRound size={17} className="text-[#6f4b9d]" />}
              title="All referrals"
              subtitle="Review every creator attributed to your affiliate link and filter by their current status."
              badges={<span className="rounded-full bg-[#f0eaff] px-2 py-1 text-[9px] font-bold text-[#6f4b9d]">{affiliateStatusCounts.All} total</span>}
              onClose={() => setAffiliateListOpen(false)}
            >
              <div className="flex min-h-0 flex-1 flex-col">
                <div className="flex flex-wrap gap-2 border-b border-[#e6e8ec] px-5 py-3">
                  {(["All", "Active", "Pending", "Cancelled"] as const).map((status) => (
                    <button
                      key={status}
                      type="button"
                      onClick={() => { setAffiliateStatusFilter(status); setAffiliateReferralPage(1) }}
                      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-[10px] font-bold transition ${affiliateStatusFilter === status ? "bg-gradient-to-r from-[#2f2b54] to-[#6f4b9d] text-white shadow-sm" : "border border-[#e6e8ec] bg-white text-[#64748b] hover:bg-[#f8f9fb]"}`}
                    >
                      {status}<span className={affiliateStatusFilter === status ? "text-white/70" : "text-[#98a2b3]"}>{affiliateStatusCounts[status]}</span>
                    </button>
                  ))}
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto px-5 py-2">
                  {affiliateReferralsLoading ? (
                    <div className="flex min-h-40 items-center justify-center text-xs text-[#98a2b3]">Loading referrals…</div>
                  ) : affiliateReferralsError && !showLocalAffiliatePreview ? (
                    <div className="m-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-5 text-center text-xs text-amber-800">{affiliateReferralsError}</div>
                  ) : filteredAffiliateReferrals.length > 0 ? (
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[560px] border-collapse text-left">
                        <thead className="sticky top-0 bg-white">
                          <tr className="border-b border-[#f0f2f6] text-[9px] font-bold uppercase tracking-wider text-[#98a2b3]">
                            <th className="px-2 py-3">Creator</th>
                            <th className="px-2 py-3">Joined</th>
                            <th className="px-2 py-3">Status</th>
                            <th className="px-2 py-3 text-right">Commission</th>
                          </tr>
                        </thead>
                        <tbody>{filteredAffiliateReferrals.map((referral) => <AffiliateReferralRow key={referral.id || referral.email} {...referral} />)}</tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="flex min-h-40 flex-col items-center justify-center text-center">
                      <UsersRound size={20} className="text-[#c5c9d2]" />
                      <p className="mt-2 text-xs font-semibold text-[#475467]">No {affiliateStatusFilter.toLowerCase()} referrals</p>
                    </div>
                  )}
                </div>
                {affiliateStatusCounts[affiliateStatusFilter] > 0 && (
                  <div className="flex shrink-0 items-center justify-between border-t border-[#e6e8ec] bg-white px-5 py-2.5 text-[10px] text-[#64748b]">
                    <span>Page {affiliateReferralPage} of {visibleAffiliateReferralTotalPages}</span>
                    <div className="flex items-center gap-2">
                      <button type="button" disabled={affiliateReferralPage <= 1 || affiliateReferralsLoading} onClick={() => setAffiliateReferralPage((current) => Math.max(1, current - 1))} className="rounded-lg border border-[#e6e8ec] px-2.5 py-1.5 font-semibold disabled:opacity-40">Previous</button>
                      <button type="button" disabled={affiliateReferralPage >= visibleAffiliateReferralTotalPages || affiliateReferralsLoading} onClick={() => setAffiliateReferralPage((current) => Math.min(visibleAffiliateReferralTotalPages, current + 1))} className="rounded-lg border border-[#e6e8ec] px-2.5 py-1.5 font-semibold disabled:opacity-40">Next</button>
                    </div>
                  </div>
                )}
                <div className="shrink-0 border-t border-[#e6e8ec] bg-[#fafbfc] px-5 py-3 text-[10px] text-[#98a2b3]">
                  {showLocalAffiliatePreview ? "Local development preview only. These sample referrals are not saved to the database." : "A referral stays Pending until a payment is confirmed for you. A paid referral remains Active for its 30-day cycle, even if they later change creator support."}
                </div>
              </div>
            </ModalShell>
          )}

          {affiliatePaymentsListOpen && (
            <ModalShell
              icon={<Clock3 size={17} className="text-[#6f4b9d]" />}
              title="All confirmed payments"
              subtitle="Every subscription invoice confirmed as paid by Stripe. Scroll through this page or use the controls to see older payments."
              badges={<span className="rounded-full bg-[#f0eaff] px-2 py-1 text-[9px] font-bold text-[#6f4b9d]">{visibleAffiliatePaymentTotal} total</span>}
              onClose={() => { setAffiliatePaymentsListOpen(false); setAffiliatePaymentsPage(1) }}
            >
              <div className="flex min-h-0 flex-1 flex-col">
                {affiliatePaymentsError ? (
                  <div className="m-5 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">{affiliatePaymentsError}</div>
                ) : affiliatePaymentsLoading && affiliatePayments.length === 0 ? (
                  <div className="flex min-h-40 flex-1 items-center justify-center text-xs text-[#64748b]">Loading payment history…</div>
                ) : visibleAffiliatePayments.length ? (
                  <>
                    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-2 sm:px-5">
                      <div className="divide-y divide-[#f0f2f6]">
                        {visibleAffiliatePayments.map((payment) => (
                          <article key={payment.id} className="flex min-w-0 flex-wrap items-center justify-between gap-3 py-3 first:pt-2 last:pb-2">
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-xs font-semibold text-[#2f2b54]">{payment.referredName}</div>
                              <div className="mt-0.5 truncate text-[10px] text-[#98a2b3]">{payment.referredEmail}</div>
                              <div className="mt-1 text-[10px] text-[#64748b]">{new Date(payment.paidAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })} · Payment confirmed</div>
                            </div>
                            <div className="shrink-0 text-right">
                              <div className="text-xs font-bold tabular-nums text-[#2f2b54]">{formatAffiliateCurrency(payment.amountPaidCents, payment.currency)}</div>
                              <div className="mt-0.5 text-[10px] text-[#64748b]">Commission {payment.commissionAmountCents == null ? "—" : formatAffiliateCurrency(payment.commissionAmountCents, payment.currency)}</div>
                            </div>
                          </article>
                        ))}
                      </div>
                    </div>
                    {visibleAffiliatePaymentsTotalPages > 1 && (
                      <div className="flex shrink-0 items-center justify-between border-t border-[#e6e8ec] bg-[#fafbfc] px-5 py-3">
                        <span className="text-[10px] text-[#98a2b3]">Page {affiliatePaymentsPage} of {visibleAffiliatePaymentsTotalPages}{affiliatePaymentsLoading ? " · Loading…" : ""}</span>
                        <div className="flex gap-2">
                          <button type="button" disabled={affiliatePaymentsPage <= 1 || affiliatePaymentsLoading} onClick={() => setAffiliatePaymentsPage(page => Math.max(1, page - 1))} className="h-8 rounded-full border border-[#e6e8ec] px-3 text-[10px] font-bold text-[#475569] disabled:opacity-40">Previous</button>
                          <button type="button" disabled={affiliatePaymentsPage >= visibleAffiliatePaymentsTotalPages || affiliatePaymentsLoading} onClick={() => setAffiliatePaymentsPage(page => Math.min(visibleAffiliatePaymentsTotalPages, page + 1))} className="h-8 rounded-full border border-[#e6e8ec] px-3 text-[10px] font-bold text-[#475569] disabled:opacity-40">Next</button>
                        </div>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="flex min-h-40 flex-1 flex-col items-center justify-center text-center">
                    <DollarSign size={20} className="text-[#c5c9d2]" />
                    <p className="mt-2 text-xs font-semibold text-[#475467]">No confirmed payments yet</p>
                  </div>
                )}
              </div>
            </ModalShell>
          )}

          {affiliateHelpOpen && (
            <ModalShell
              icon={<CircleHelp size={17} className="text-[#6f4b9d]" />}
              title="How affiliate tracking works"
              subtitle="Here is how a referral is attributed and when a payment appears in your history."
              onClose={() => setAffiliateHelpOpen(false)}
            >
              <div className="flex flex-col gap-3 p-5 text-xs leading-relaxed text-[#475569]">
                <div className="rounded-xl border border-[#e9e3ff] bg-[#f8f6ff] p-3">
                  <div className="font-bold text-[#2f2b54]">A link or supporter code sets the initial creator</div>
                  <p className="mt-1">The first valid affiliate link clicked in a browser is stored in a secure, 30-day cookie. Another link won’t replace it during that window. If you enter a supporter code yourself during sign-up, that code takes precedence over the link.</p>
                </div>
                <div className="rounded-xl border border-[#e6e8ec] bg-[#fafbfc] p-3">
                  <div className="font-bold text-[#2f2b54]">You can change who you support</div>
                  <p className="mt-1">If you sign up within 30 days, the referral is attached to your account and the cookie is cleared. After that, you can enter another creator’s code in Settings whenever you want. The selected creator applies to your next confirmed subscription payment.</p>
                </div>
                <div className="rounded-xl border border-[#e6e8ec] bg-[#fafbfc] p-3">
                  <div className="font-bold text-[#2f2b54]">Each payment keeps its own attribution</div>
                  <p className="mt-1">When Stripe confirms a subscription payment, that payment is permanently recorded for the creator selected at the payment time. Changing your code later only affects future payments; it never moves a confirmed payment to another creator. Failed invoices and free trials do not count, and each paid renewal is recorded separately.</p>
                </div>
                <div className="rounded-xl border border-[#fff0c2] bg-[#fffaf0] p-3">
                  <div className="font-bold text-[#7a5b13]">Your current commission rate is {commissionPercent}%</div>
                  <p className="mt-1 text-[#7a6840]">The default rate is 20% of each subscription payment confirmed by Stripe, for any plan. WeCollably™ may set a custom rate for a creator. The rate saved when a payment is recorded stays with that invoice; unpaid invoices and free trials do not generate commission.</p>
                  <p className="mt-1 text-[#7a6840]">Minimum payout: {formatAffiliateCurrency(affiliateMinimumPayoutCents, "usd")}. Cancelling a subscription stops future recurring commissions.</p>
                </div>
              </div>
            </ModalShell>
          )}
        </div>
      )}

      {/* ===== Settings sections ===== */}
      {tab === "settings" && (
        <div className="mt-4 flex flex-col gap-4">
          <AppExperienceSettings />
          <SectionCard
            icon={<CreditCard size={14} />}
            title="Billing & Payments"
            subtitle="Review your plan, billing period, and payment options."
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
            <div className="flex flex-col gap-4">
              {billing?.isGifted && (
                <div className="rounded-2xl border border-amber-200 bg-gradient-to-r from-amber-50 via-white to-pink-50 p-4 flex items-start gap-3">
                  <span className="w-9 h-9 shrink-0 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center">
                    <Gift size={17} />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#2f2b54]">Your plan was provided by Onca Lab</p>
                    <p className="mt-1 text-xs leading-relaxed text-[#64748b]">
                      This is a gifted {planLabel(billing.plan)} plan. It does not have a payment method or renew automatically.
                      {billing.grantExpiresAt ? ` Access is available through ${fmtDate(billing.grantExpiresAt)}.` : " No end date is set."}
                    </p>
                  </div>
                </div>
              )}

              {billingErr && (
                <div className="rounded-2xl border border-red-100 bg-red-50 p-4 text-sm text-red-700 flex items-center gap-2">
                  <AlertCircle size={16} /> {billingErr}
                </div>
              )}

              <div className={`grid grid-cols-1 ${billing?.isGifted ? "sm:grid-cols-2" : "sm:grid-cols-3"} gap-4`}>
                <BillingTile
                  label="Current plan"
                  value={billing?.plan ? <span>{planLabel(billing.plan)}</span> : "—"}
                  hint={billing?.isGifted
                    ? "Gifted by Onca Lab"
                    : billing?.status
                      ? `Status: ${billing.status}`
                      : billingLoading && !billing
                        ? "Loading…"
                        : billing
                          ? "No active billing status"
                          : billingErr
                            ? "Billing status unavailable"
                            : "Not loaded"}
                  accent={billing?.plan && billing.plan !== "free" ? "pro" : undefined}
                />
                {billing?.isGifted ? (
                  <BillingTile
                    label="Gift access through"
                    value={billing.grantExpiresAt ? fmtDate(billing.grantExpiresAt) : "No end date"}
                    hint="Provided by Onca Lab · no charge"
                    accent="warning"
                  />
                ) : (
                  <>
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
                  </>
                )}
              </div>

              {!billing?.isGifted && billing?.status === "past_due" && (
                <div className="rounded-2xl border border-red-100 bg-red-50 p-4 text-sm text-red-700 flex items-start gap-3">
                  <AlertCircle size={18} className="shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold">Payment failed</div>
                    <p className="mt-1 text-red-600">Please update your card in the Billing Portal to restore Pro access.</p>
                  </div>
                </div>
              )}

              <div className="border-t border-[#e6e8ec] pt-4">
                <h3 className="text-xs font-bold text-[#2f2b54]">Subscription options</h3>
                <p className="mt-1 text-[11px] text-[#64748b]">Manage your plan, payment method, or cancellation.</p>
                <div className="mt-3">
                  {billingLoading && !billing ? (
                    <p className="text-sm text-[#64748b]">Loading billing info…</p>
                  ) : billing ? (
                    billing.isGifted ? (
                      <div className="rounded-xl border border-amber-100 bg-amber-50/60 px-4 py-3 text-sm text-[#64748b]">
                        <p className="font-semibold text-[#2f2b54]">No billing actions are needed for this plan.</p>
                        <p className="mt-1 text-xs">There is no next charge, billing portal, or subscription to cancel.</p>
                      </div>
                    ) : (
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
                        {billing.plan !== "free" && (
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
                        {billing.plan !== "free" && !billing.cancelAtPeriodEnd && (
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
                    )
                  ) : (
                    <p className="text-sm text-[#64748b]">No billing info available.</p>
                  )}
                </div>
              </div>
            </div>
          </SectionCard>

          <SectionCard
            icon={<Sparkles size={14} />}
            title="Tutorials"
            subtitle="Replay the first-pitch guide or open a walkthrough whenever you need a refresher."
          >
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <div className="text-sm font-bold text-[#2f2b54]">First pitch</div>
                <p className="mt-1 max-w-2xl text-xs leading-relaxed text-[#64748b]">
                  Start from Home and follow the steps to choose a brand, create a pitch with AI, and send it.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void restartFirstPitchTutorial()}
                disabled={tutorialRestarting}
                className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] px-5 text-xs font-bold text-white shadow-sm transition hover:opacity-90 disabled:cursor-wait disabled:opacity-60"
              >
                <Play size={13} />
                {tutorialRestarting ? "Restarting…" : "Restart tutorial"}
              </button>
            </div>
            <div className="mt-5 border-t border-[#edf0f4] pt-4">
              <p className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#98a2b3]">More walkthroughs · start from here anytime</p>
              <div className="mt-3 grid gap-3 md:grid-cols-3">
                {REPLAY_TUTORIALS.map((tutorial) => (
                  <div key={tutorial.key} className="flex min-w-0 flex-col rounded-2xl border border-[#e9eaf0] bg-[#fbfbfd] p-3.5">
                    <div className="flex items-center gap-2 text-[#5e51a8]">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#f1edff]">{tutorial.icon}</span>
                      <h3 className="min-w-0 text-xs font-bold text-[#2f2b54]">{tutorial.title}</h3>
                    </div>
                    <p className="mt-2 flex-1 text-[11px] leading-relaxed text-[#64748b]">{tutorial.description}</p>
                    <button
                      type="button"
                      onClick={() => startReplayTutorial(tutorial.key, tutorial.path)}
                      className="mt-3 inline-flex h-9 items-center justify-center gap-1.5 self-start rounded-full border border-[#ded8f5] bg-white px-3.5 text-[11px] font-bold text-[#5e51a8] transition hover:border-[#c7bce9] hover:bg-[#f7f4ff]"
                    >
                      <Play size={12} /> Start tutorial
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </SectionCard>
        </div>
      )}

      {tab === "settings" && (
        <section className="mt-4 rounded-3xl border border-[#ece7f2] bg-white p-4 shadow-sm sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-extrabold text-[#302b4e]">Sign out</h2>
              <p className="mt-1 text-[10px] leading-5 text-[#9690a4]">End your WeCollably™ session on this browser.</p>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex h-10 items-center gap-2 rounded-full border border-[#e6e8ec] bg-white px-4 text-xs font-bold text-[#746d84] transition hover:border-red-200 hover:bg-red-50 hover:text-red-600"
            >
              <LogOut size={14} /> Sign out
            </button>
          </div>
        </section>
      )}

      {nameEditorOpen && (
        <ModalShell
          icon={<Pencil size={15} className="text-[#6f62a2]" />}
          title="Edit your name"
          subtitle="This name appears on your public creator profile."
          size="md"
          onClose={() => { if (!nameSaving) setNameEditorOpen(false) }}
          footer={<div className="flex justify-end gap-2"><button type="button" onClick={() => setNameEditorOpen(false)} disabled={nameSaving} className="h-10 rounded-full border border-[#e6e8ec] px-4 text-xs font-bold text-[#64748b]">Cancel</button><button type="submit" form="creator-name-editor" disabled={nameSaving} className="inline-flex h-10 items-center gap-2 rounded-full bg-gradient-to-r from-[#2f2b54] to-[#bf2d99] px-5 text-xs font-bold text-white disabled:opacity-50">{nameSaving ? <LoaderCircle size={13} className="animate-spin" /> : <Check size={13} />} Save name</button></div>}
        >
          <form id="creator-name-editor" onSubmit={(event) => void saveCreatorName(event)} className="grid gap-4 p-5 sm:grid-cols-2">
            <Field label="First name"><TextInput value={nameDraft.firstName} onChange={(firstName) => setNameDraft((current) => ({ ...current, firstName }))} placeholder="First name" /></Field>
            <Field label="Last name"><TextInput value={nameDraft.lastName} onChange={(lastName) => setNameDraft((current) => ({ ...current, lastName }))} placeholder="Last name" /></Field>
          </form>
        </ModalShell>
      )}

      {payoutSetupOpen && (
        <ModalShell
          icon={<Wallet size={17} className="text-[#6f4b9d]" />}
          title="Set up payouts with Stripe"
          subtitle="Stripe will securely collect and store your payout details. WeCollably™ never receives your bank account information."
          size="md"
          onClose={() => { if (!payoutSetupSaving) setPayoutSetupOpen(false) }}
        >
          <form onSubmit={startAffiliatePayoutSetup} className="space-y-4 overflow-y-auto p-5">
            <label className="block">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#64748b]">Country</span>
              <input value={payoutSetupCountry} onChange={event => setPayoutSetupCountry(event.target.value.toUpperCase().slice(0, 2))} required minLength={2} maxLength={2} pattern="[A-Za-z]{2}" placeholder="US" className="mt-1 h-10 w-full rounded-xl border border-[#e6e8ec] px-3 text-sm font-semibold uppercase text-[#2f2b54] outline-none focus:border-[#8175c6]" />
              <span className="mt-1 block text-[9px] text-[#98a2b3]">Enter your two-letter country code, such as US, CA or GB.</span>
            </label>
            <label className="block">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#64748b]">Account type</span>
              <select value={payoutSetupEntityType} onChange={event => setPayoutSetupEntityType(event.target.value as "individual" | "company")} className="mt-1 h-10 w-full rounded-xl border border-[#e6e8ec] bg-white px-3 text-sm text-[#2f2b54] outline-none focus:border-[#8175c6]">
                <option value="individual">Individual</option>
                <option value="company">Company</option>
              </select>
            </label>
            {payoutActionError && <p role="alert" className="rounded-xl border border-red-100 bg-red-50 px-3 py-2 text-[10px] text-red-700">{payoutActionError}</p>}
            <div className="flex justify-end gap-2 border-t border-[#edf0f3] pt-4">
              <button type="button" disabled={payoutSetupSaving} onClick={() => setPayoutSetupOpen(false)} className="h-9 rounded-full border border-[#e6e8ec] px-4 text-[10px] font-bold text-[#64748b] disabled:opacity-50">Cancel</button>
              <button type="submit" disabled={payoutSetupSaving} className="h-9 rounded-full bg-gradient-to-r from-[#2f2b54] to-[#6f4b9d] px-4 text-[10px] font-bold text-white disabled:opacity-50">{payoutSetupSaving ? "Opening Stripe…" : "Continue to Stripe"}</button>
            </div>
          </form>
        </ModalShell>
      )}

      {payoutRequestOpen && affiliateWithdrawals && (() => {
        const amountCents = Math.round(Number(payoutAmountInput) * 100) || 0
        const feeCents = Math.round((amountCents * affiliateWithdrawals.settings.affiliateFeeRateBps) / 10_000) + affiliateWithdrawals.settings.affiliateFeeFixedCents
        return (
          <ModalShell
            icon={<Wallet size={17} className="text-[#6f4b9d]" />}
            title="Request a withdrawal"
            subtitle="Your request will be reviewed by our team. No payment is sent until an administrator approves it and completes the payout."
            size="md"
            onClose={() => { if (!payoutRequestSaving) { setPayoutRequestOpen(false); setPayoutActionError(null) } }}
          >
            <form onSubmit={submitAffiliateWithdrawal} className="space-y-4 overflow-y-auto p-5">
              <label className="block">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#64748b]">Amount to withdraw</span>
                <div className="relative mt-1">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-bold text-[#98a2b3]">$</span>
                  <input type="number" inputMode="decimal" min={(affiliateWithdrawals.settings.minimumWithdrawalCents / 100).toFixed(2)} max={(affiliateWithdrawals.availableCents / 100).toFixed(2)} step="0.01" value={payoutAmountInput} onChange={event => setPayoutAmountInput(event.target.value)} required className="h-11 w-full rounded-xl border border-[#e6e8ec] pl-8 pr-3 text-lg font-bold tabular-nums text-[#2f2b54] outline-none focus:border-[#8175c6]" />
                </div>
                <span className="mt-1 block text-[9px] text-[#98a2b3]">Available: {formatAffiliateCurrency(affiliateWithdrawals.availableCents, "usd")} · minimum: {formatAffiliateCurrency(affiliateWithdrawals.settings.minimumWithdrawalCents, "usd")}</span>
              </label>
              <div className="rounded-xl border border-[#edf0f3] bg-[#fafbfc] p-3 text-[11px]">
                <div className="flex justify-between gap-3 py-1 text-[#64748b]"><span>Requested</span><strong className="text-[#2f2b54]">{formatAffiliateCurrency(amountCents, "usd")}</strong></div>
                <div className="flex justify-between gap-3 py-1 text-[#64748b]"><span>Withdrawal fee</span><strong className="text-[#2f2b54]">−{formatAffiliateCurrency(feeCents, "usd")}</strong></div>
                <div className="mt-1 flex justify-between gap-3 border-t border-[#e6e8ec] pt-2 font-bold text-[#2f2b54]"><span>Estimated payout</span><span>{formatAffiliateCurrency(Math.max(0, amountCents - feeCents), "usd")}</span></div>
                <p className="mt-2 text-[9px] leading-relaxed text-[#98a2b3]">Fee: {(affiliateWithdrawals.settings.affiliateFeeRateBps / 100).toFixed(2)}% + {formatAffiliateCurrency(affiliateWithdrawals.settings.affiliateFeeFixedCents, "usd")}. The fee is fixed when you submit the request.</p>
              </div>
              {payoutActionError && <p role="alert" className="rounded-xl border border-red-100 bg-red-50 px-3 py-2 text-[10px] text-red-700">{payoutActionError}</p>}
              <div className="flex justify-end gap-2 border-t border-[#edf0f3] pt-4">
                <button type="button" disabled={payoutRequestSaving} onClick={() => { setPayoutRequestOpen(false); setPayoutActionError(null) }} className="h-9 rounded-full border border-[#e6e8ec] px-4 text-[10px] font-bold text-[#64748b] disabled:opacity-50">Cancel</button>
                <button type="submit" disabled={payoutRequestSaving || amountCents < affiliateWithdrawals.settings.minimumWithdrawalCents || amountCents > affiliateWithdrawals.availableCents} className="h-9 rounded-full bg-gradient-to-r from-[#2f2b54] to-[#6f4b9d] px-4 text-[10px] font-bold text-white disabled:opacity-50">{payoutRequestSaving ? "Submitting…" : "Submit for approval"}</button>
              </div>
            </form>
          </ModalShell>
        )
      })()}

      <UpgradePlan
        open={showUpgrade}
        onClose={() => setShowUpgrade(false)}
        user={{
          plan: (user?.plan as any) || "free",
          monthEmailsSent: user?.monthEmailsSent,
          emailsPerMonthLimit: user?.emailsPerMonthLimit,
        }}
        reason="Upgrade to unlock more contacts, templates and features."
      />

      {bannerPickerOpen && (
        <ModalShell
          icon={<Palette size={16} className="text-[#6f62a2]" />}
          title="Choose your profile banner"
          subtitle="Choose a ready-made design. Paid plans unlock their own banners and all banners from lower tiers."
          size="md"
          className="max-h-[88dvh] sm:max-h-[88vh]"
          onClose={() => { if (!bannerSaving) setBannerPickerOpen(false) }}
        >
          <div className="grid min-h-0 flex-1 auto-rows-max gap-3 overflow-y-auto overscroll-contain p-4 sm:grid-cols-2 sm:gap-4 sm:p-5">
            {CREATOR_PROFILE_BANNERS.map((option) => {
              const locked = !hasCreatorProfileBannerAccess(option.id, user?.planFeatures)
              const selected = activeBannerTheme === option.id
              return (
                <button key={option.id} type="button" disabled={locked || bannerSaving} onClick={() => void selectProfileBanner(option.id)} className={`group flex min-w-0 flex-col overflow-hidden rounded-2xl border bg-white text-left transition ${selected ? "border-[#7665ae] ring-2 ring-[#7665ae]/15" : "border-[#e6e8ec] hover:border-[#cfc5e7] hover:shadow-md"} disabled:cursor-not-allowed disabled:opacity-65`}>
                  <div className={`relative h-20 shrink-0 ${option.gradient}`}>
                    <CreatorProfileBannerArtwork theme={option.id} />
                    <CreatorTierBannerEffects theme={option.id} />
                    {selected && <span className="absolute right-2 top-2 z-10 inline-flex h-6 w-6 items-center justify-center rounded-full bg-white text-emerald-600 shadow-sm"><Check size={14} /></span>}
                    {locked && <span className="absolute right-2 top-2 z-10 inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#211b35]/65 text-white"><LockKeyhole size={12} /></span>}
                  </div>
                  <span className="flex min-h-[112px] flex-1 flex-col p-4">
                    <span className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1.5">
                      <span className="min-w-0 break-words text-sm font-extrabold leading-5 text-[#2f2b54]">{option.name}</span>
                      {option.requiredPlan && <span className="shrink-0 rounded-full bg-amber-50 px-2 py-1 text-[8px] font-extrabold uppercase tracking-wide text-amber-700">{creatorProfileBannerPlanLabel(option.requiredPlan)} tier</span>}
                    </span>
                    <span className="mt-2 block whitespace-normal break-words text-xs leading-5 text-[#817a95]">{locked ? `Upgrade to ${creatorProfileBannerPlanLabel(option.requiredPlan!)} to unlock this banner.` : option.description}</span>
                  </span>
                </button>
              )
            })}
          </div>
          {bannerSaving && <div className="flex items-center justify-center gap-2 border-t border-[#edf0f3] px-4 py-3 text-[10px] font-semibold text-[#716a88]"><LoaderCircle size={13} className="animate-spin" />Saving banner…</div>}
        </ModalShell>
      )}

      {creatorPreviewOpen && <CreatorDirectoryPreviewDialog
        platformEmail={form.username ? `${form.username}@${MAIL_DOMAIN}` : ""}
        ownerPreview
        onClose={() => setCreatorPreviewOpen(false)}
      />}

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
  onClick, label = "Upgrade to Plus", size = "md",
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

function formatAffiliateCurrency(amountCents: number, currency: string): string {
  const normalizedCurrency = /^[a-z]{3}$/i.test(currency) ? currency.toUpperCase() : "USD"
  const fractionDigits = new Intl.NumberFormat(undefined, { style: "currency", currency: normalizedCurrency }).resolvedOptions().maximumFractionDigits ?? 2
  return new Intl.NumberFormat(undefined, { style: "currency", currency: normalizedCurrency }).format(amountCents / (10 ** fractionDigits))
}

function withdrawalStatusLabel(status: AffiliateWithdrawalEntry["status"]): string {
  const labels: Record<AffiliateWithdrawalEntry["status"], string> = {
    pending_approval: "Pending Approval",
    approved_pending_payment: "Approved · Awaiting Payment",
    processing: "Processing",
    paid: "Paid",
    rejected: "Rejected",
    failed: "Failed · Balance Released",
    canceled: "Canceled · Balance Released",
    returned: "Returned · Balance Restored",
  }
  return labels[status] || status
}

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
  index, addr, onChange, onRemove, onSetPrimary, onToggleVisibility, expanded, onToggleExpand, canRemove,
}: {
  index: number
  addr: {
    label: string; country: string; city: string; street: string; number: string;
    complement: string; neighborhood: string; state: string; zipCode: string; isPrimary: boolean; showOnProfile: boolean;
  }
  onChange: (field: keyof typeof addr, v: any) => void
  onRemove: () => void
  onSetPrimary: () => void
  onToggleVisibility: () => void
  expanded: boolean
  onToggleExpand: () => void
  canRemove: boolean
}) {
  return (
    <div className={`rounded-2xl border p-4 lg:p-5 transition ${
      addr.isPrimary ? "border-[#5e51a8]/40 bg-gradient-to-br from-[#f7f3ff] to-white" : "border-[#e6e8ec] bg-white"
    }`}>
      <div className="flex items-center justify-between gap-3">
        <button type="button" onClick={onToggleExpand} aria-expanded={expanded} className="flex min-w-0 flex-1 items-center gap-3 text-left">
          <span className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${addr.isPrimary ? "bg-[#5e51a8] text-white" : "bg-white text-[#6f6aa1]"}`}><ChevronDown size={15} className={`transition-transform ${expanded ? "rotate-180" : ""}`} /></span>
          <span className="min-w-0">
            <span className="flex flex-wrap items-center gap-2 text-xs font-bold text-[#2f2b54]">{addr.label || `Address ${index + 1}`}{addr.isPrimary && <span className="rounded-full bg-[#eee9fb] px-2 py-0.5 text-[8px] font-extrabold uppercase tracking-wide text-[#655393]">Primary</span>}</span>
            <span className="mt-0.5 block truncate text-[10px] text-[#77718f]">{[addr.city, addr.country].filter(Boolean).join(", ") || "Address details hidden"}</span>
          </span>
        </button>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={onToggleVisibility}
            aria-label={addr.showOnProfile ? "Hide address location on public profile" : "Show address location on public profile"}
            title={addr.showOnProfile ? "Hide city and country on public profile" : "Show city and country on public profile"}
            className={`inline-flex h-8 w-8 items-center justify-center rounded-full border transition ${addr.showOnProfile ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-[#e6e8ec] bg-white text-[#64748b] hover:bg-[#f8f9fb]"}`}
          >{addr.showOnProfile ? <Eye size={14} /> : <EyeOff size={14} />}</button>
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
      {expanded && <div className="mt-4 grid grid-cols-1 gap-4 border-t border-[#e6e8ec]/80 pt-4 sm:grid-cols-6">
        <div className="sm:col-span-3">
          <Field label={`Label · #${index + 1}`}>
            <TextInput value={addr.label} onChange={(v) => onChange("label", v)} placeholder="e.g. Brazil home, US forwarder" />
          </Field>
        </div>
        <div className="sm:col-span-3">
          <Field label="Country" icon={<MapPin size={12} />}>
            <TextInput value={addr.country} onChange={(v) => onChange("country", v)} placeholder="Brazil" />
          </Field>
        </div>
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
      </div>}
    </div>
  )
}

function SectionCard({
  icon, title, subtitle, children, disabled, actions, className = "", bodyClassName = "", paddingClassName = "p-5 lg:p-6",
}: {
  icon: React.ReactNode
  title: string
  subtitle?: string
  children: React.ReactNode
  disabled?: boolean
  actions?: React.ReactNode
  className?: string
  bodyClassName?: string
  paddingClassName?: string
}) {
  return (
    <section className={`rounded-2xl border border-[#e6e8ec] bg-white ${paddingClassName} ${disabled ? "opacity-60" : ""} ${className}`}>
      <header className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 mb-4">
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <div className="w-9 h-9 rounded-full bg-[#f0f2f6] text-[#6f6aa1] flex items-center justify-center shrink-0">
            {icon}
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-bold text-[#2f2b54]">{title}</h2>
            {subtitle && <p className="text-xs text-[#64748b] mt-0.5 leading-snug">{subtitle}</p>}
          </div>
        </div>
        {actions && <div className="shrink-0 self-stretch sm:self-start">{actions}</div>}
      </header>
      <div className={`${disabled ? "pointer-events-none" : ""} ${bodyClassName}`}>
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

function AffiliateMetric({
  icon, label, value, note, tone,
}: {
  icon: React.ReactNode
  label: string
  value: string
  note: string
  tone: "purple" | "amber" | "green" | "pink"
}) {
  const toneClasses = {
    purple: "bg-[#f0eaff] text-[#6f4b9d]",
    amber: "bg-[#fff5dc] text-[#c58919]",
    green: "bg-emerald-50 text-emerald-700",
    pink: "bg-[#fdf0f8] text-[#bf2d99]",
  }[tone]
  return (
    <div className="min-w-0 rounded-2xl border border-[#e6e8ec] bg-white p-3 shadow-sm sm:p-4 lg:p-5">
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 truncate text-[9px] font-bold uppercase tracking-wider text-[#98a2b3] sm:text-[10px]">{label}</span>
        <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${toneClasses}`}>{icon}</span>
      </div>
      <div className="mt-2 break-words text-lg font-bold tabular-nums text-[#2f2b54] sm:mt-3 sm:text-xl lg:text-2xl">{value}</div>
      <div className="mt-1 text-[9px] leading-snug text-[#98a2b3] sm:text-[10px]">{note}</div>
    </div>
  )
}

function AffiliateReferralRow({
  name, email, joined, status, amount, plan, monthlyPriceCents, monthlyCommissionCents, currency = "usd",
}: {
  id?: string
  name: string
  email: string
  joined: string
  status: AffiliateReferralStatus
  amount: string
  plan: string
  monthlyPriceCents: number
  monthlyCommissionCents?: number
  currency?: string
}) {
  const statusClasses = status === "Active"
    ? "bg-emerald-50 text-emerald-700"
    : status === "Pending"
      ? "bg-amber-50 text-amber-700"
      : "bg-[#f0f2f6] text-[#64748b]"
  return (
    <tr className="border-b border-[#f3f4f7] last:border-0">
      <td className="px-2 py-3">
        <div className="text-xs font-semibold text-[#2f2b54]">{name}</div>
        <div className="mt-0.5 text-[10px] text-[#98a2b3]">{email}</div>
        <div className="mt-0.5 text-[9px] font-medium text-[#8175a8]">{plan} · {monthlyPriceCents ? `last payment ${formatAffiliateCurrency(monthlyPriceCents, currency)}` : status === "Pending" ? "awaiting first payment" : "no paid invoice"}</div>
      </td>
      <td className="px-2 py-3 text-[11px] text-[#64748b]">{joined}</td>
      <td className="px-2 py-3">
        <span className={`inline-flex rounded-full px-2 py-1 text-[9px] font-bold ${statusClasses}`}>
          {status}
        </span>
      </td>
      <td className="px-2 py-3 text-right text-xs font-bold tabular-nums text-[#2f2b54]">{monthlyCommissionCents != null && monthlyCommissionCents > 0 ? `${formatAffiliateCurrency(monthlyCommissionCents, currency)} earned` : amount}</td>
    </tr>
  )
}

function AffiliateStep({ number, title, description }: { number: string; title: string; description: string }) {
  return (
    <div className="flex items-start gap-2.5 rounded-xl border border-[#f0f2f6] bg-[#fafbfc] p-3 lg:flex-col">
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#f0eaff] text-[9px] font-extrabold text-[#6f4b9d]">{number}</span>
      <div>
        <div className="text-[11px] font-bold text-[#2f2b54]">{title}</div>
        <p className="mt-0.5 text-[10px] leading-relaxed text-[#64748b]">{description}</p>
      </div>
    </div>
  )
}
