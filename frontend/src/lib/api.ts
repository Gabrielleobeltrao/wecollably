// ===== Types base =====
export type User = { id: string; name: string; email: string }

/** Tier do plano — bate com PLAN_LIMITS do backend (backend/src/models/user.ts).
 *  Quando adicionar novo tier, atualizar dos dois lados E os feature gates
 *  centralizados em hasFollowups / hasCampaigns / hasMultiSend abaixo. */
export type PlanName = "free" | "pro" | "plus" | "max"

// ===== Feature gates (espelho do PLAN_FEATURES do backend) =====
const PLAN_FEATURES: Record<PlanName, { followups: boolean; openedNoReply: boolean; campaigns: boolean; multiSend: boolean; proContacts: boolean }> = {
  free: { followups: false, openedNoReply: false, campaigns: false, multiSend: true, proContacts: false },
  pro:  { followups: false, openedNoReply: false, campaigns: false, multiSend: true, proContacts: true  },
  plus: { followups: true,  openedNoReply: true,  campaigns: false, multiSend: true, proContacts: true  },
  max:  { followups: true,  openedNoReply: true,  campaigns: true,  multiSend: true, proContacts: true  },
}
export function hasFollowups(plan: string | null | undefined): boolean {
  return PLAN_FEATURES[(plan || "free") as PlanName]?.followups ?? false
}
export function hasOpenedNoReply(plan: string | null | undefined): boolean {
  return PLAN_FEATURES[(plan || "free") as PlanName]?.openedNoReply ?? false
}
export function hasCampaigns(plan: string | null | undefined): boolean {
  return PLAN_FEATURES[(plan || "free") as PlanName]?.campaigns ?? false
}
export function hasMultiSend(plan: string | null | undefined): boolean {
  return PLAN_FEATURES[(plan || "free") as PlanName]?.multiSend ?? false
}
export function hasProContacts(plan: string | null | undefined): boolean {
  return PLAN_FEATURES[(plan || "free") as PlanName]?.proContacts ?? false
}
/** Display name pra usar em UI (badges, billing, etc). */
export function planLabel(plan: string | null | undefined): string {
  switch (plan) {
    case "pro":  return "Pro"
    case "plus": return "Plus"
    case "max":  return "Max"
    case "free":
    default:     return "Free"
  }
}

const BASE_URL = import.meta.env.VITE_API_URL ?? "http://localhost:8181"
export const API_ORIGIN = BASE_URL.replace(/\/+$/, "")

let pendingGlobalRequests = 0
let forcedGlobalLoadingHolds = 0
const globalRequestListeners = new Set<(pending: number, forceShow: boolean) => void>()
let nextGlobalRequestId = 0
const pendingGlobalRequestRoutes = new Map<number, string>()

export function getPendingGlobalRequests() {
  return pendingGlobalRequests
}

export function isGlobalLoadingForced() {
  return forcedGlobalLoadingHolds > 0
}

/** Mantém o loader global ativo durante uma etapa assíncrona que não é um fetch. */
export function holdGlobalLoading(): () => void {
  forcedGlobalLoadingHolds += 1
  updatePendingGlobalRequests(1)
  let active = true
  return () => {
    if (!active) return
    active = false
    forcedGlobalLoadingHolds = Math.max(0, forcedGlobalLoadingHolds - 1)
    updatePendingGlobalRequests(-1)
  }
}

export function subscribeGlobalRequests(listener: (pending: number, forceShow: boolean) => void) {
  globalRequestListeners.add(listener)
  return () => { globalRequestListeners.delete(listener) }
}

/** Requests from a page the user has already left must not block the new page. */
export function releaseGlobalRequestsForOtherRoutes(currentPath: string) {
  let released = 0
  for (const [id, route] of pendingGlobalRequestRoutes) {
    if (route !== currentPath) {
      pendingGlobalRequestRoutes.delete(id)
      released += 1
    }
  }
  if (released) updatePendingGlobalRequests(-released)
}

function beginGlobalRequest(): () => void {
  const id = ++nextGlobalRequestId
  const route = typeof window === "undefined" ? "" : `${window.location.pathname}${window.location.search}${window.location.hash}`
  pendingGlobalRequestRoutes.set(id, route)
  updatePendingGlobalRequests(1)
  let active = true
  return () => {
    if (!active) return
    active = false
    if (pendingGlobalRequestRoutes.delete(id)) updatePendingGlobalRequests(-1)
  }
}

function updatePendingGlobalRequests(delta: number) {
  pendingGlobalRequests = Math.max(0, pendingGlobalRequests + delta)
  globalRequestListeners.forEach((listener) => {
    try { listener(pendingGlobalRequests, isGlobalLoadingForced()) }
    catch (error) { console.error("[globalLoading] listener failed", error) }
  })
}

/** Wrapper padrão de API; acompanha requests da rota atual e aborta chamadas travadas. */
export async function apiFetch(input: RequestInfo | URL, init: RequestInit & { globalLoading?: boolean; timeoutMs?: number } = {}) {
  const { globalLoading = true, timeoutMs = 30_000, ...requestInit } = init
  const finishGlobalRequest = globalLoading ? beginGlobalRequest() : () => {}
  const controller = new AbortController()
  const requestInput = typeof Request !== "undefined" && input instanceof Request ? input : null
  const callerSignal = requestInit.signal ?? requestInput?.signal
  let timedOut = false
  const abortFromCaller = () => controller.abort()
  if (callerSignal?.aborted) controller.abort()
  else callerSignal?.addEventListener("abort", abortFromCaller, { once: true })

  const method = String(requestInit.method || requestInput?.method || "GET").toUpperCase()
  const rawUrl = requestInput?.url || String(input)
  const requestPath = rawUrl.replace(/^https?:\/\/[^/]+/i, "").split("?")[0] || "/"
  const slowTimer = globalLoading ? setTimeout(() => {
    console.warn(`[apiFetch] ${method} ${requestPath} is still pending after 15 seconds`)
  }, 15_000) : null
  let timeoutTimer: ReturnType<typeof setTimeout> | null = null

  try {
    const request = fetch(input, { credentials: "include", ...requestInit, signal: controller.signal })
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) return await request

    // Race the abort against fetch too: the global loading counter and the
    // caller must settle even if a browser/network stack fails to honor abort.
    const timeout = new Promise<never>((_, reject) => {
      timeoutTimer = setTimeout(() => {
        timedOut = true
        controller.abort()
        reject(new Error("request_timeout"))
      }, timeoutMs)
    })
    return await Promise.race([request, timeout])
  } catch (error) {
    if (timedOut) {
      console.warn(`[apiFetch] ${method} ${requestPath} timed out after ${Math.ceil(timeoutMs / 1000)} seconds`)
      throw new Error(`Request timed out after ${Math.ceil(timeoutMs / 1000)} seconds. Please try again.`)
    }
    throw error
  } finally {
    if (slowTimer) clearTimeout(slowTimer)
    if (timeoutTimer) clearTimeout(timeoutTimer)
    callerSignal?.removeEventListener("abort", abortFromCaller)
    finishGlobalRequest()
  }
}

/** Converte caminhos relativos do back (ex: /uploads/...) para URL absoluta */
export function toPublicUrl(path?: string) {
  if (!path) return ""
  if (/^https?:\/\//i.test(path)) return path
  return `${API_ORIGIN}${path.startsWith("/") ? "" : "/"}${path}`
}

// =============== NEW: tipos opcionais p/ follow-up ===============
export type FollowupTemplate = { id?: string; body: string } // FU#1 = index 0, FU#2 = index 1, ...
export type FollowupSettings = {
  enabled: boolean
  delayDays: number
  maxCount: number
  monthlyLimit: number | null
}
/** Versão “completa” do usuário que o back já retorna via /user/me */
export type FullUser = User & {
  firstName?: string
  lastName?: string
  username?: string
  birthday?: string
  phone?: string
  country?: string
  city?: string
  role?: string
  plan?: PlanName
  templateLimit?: number

  totalEmailsSent?: number
  totalFollowupEmailsSent?: number
  monthEmailsSent?: number
  monthFollowupsSent?: number
  emailsPerMonthLimit?: number

  followupSettings?: Partial<FollowupSettings>
  followupTemplates?: FollowupTemplate[]

  // Onboarding tours — mapa por chave (home/brands/templates/inbox). Date ISO = feito.
  toursCompleted?: Partial<Record<TourKey, string>>
  firstPitchTutorial?: "pending" | "completed" | "skipped" | null
  // Email verification (vem do toJSON do BA/Mongoose)
  emailVerified?: boolean
}

export type TourKey = "home" | "brands" | "templates" | "inbox"

export async function markTourComplete(key: TourKey): Promise<void> {
  await apiFetch(`${BASE_URL}/user/tour-complete?key=${key}`, { method: "POST" })
}

export async function resetTour(key?: TourKey): Promise<void> {
  const qs = key ? `?key=${key}` : ""
  await apiFetch(`${BASE_URL}/user/tour-complete${qs}`, { method: "DELETE" })
}

export async function updateFirstPitchTutorial(status: "pending" | "completed" | "skipped"): Promise<void> {
  await apiFetch(`${BASE_URL}/user/first-pitch-tutorial`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status }),
  })
}

/** Auto-detect chama esse no Layout. Idempotente — se TZ já é a mesma,
 *  o backend não faz nada (no-op via $set). Falha silenciosa. */
export async function updateUserTimezone(timezone: string): Promise<void> {
  await apiFetch(`${BASE_URL}/user/timezone`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ timezone }),
  })
}

/** Pendente de exibir popup de welcome quando user sobe de tier. Backend seta
 *  isso em admin update + Stripe webhook. Front mostra popup → dismissa. */
export type PendingPlanWelcome = {
  fromPlan:    PlanName | null
  toPlan:      PlanName
  triggeredAt: string
  source:      "admin" | "stripe"
}

/** Fecha o popup de welcome — chamado uma vez quando o user clica "Got it". */
export async function dismissPlanWelcome(): Promise<void> {
  await apiFetch(`${BASE_URL}/user/plan-welcome/dismiss`, { method: "POST" })
}
// ================================================================

// =============== NEW: tipos de billing ===========================
export type BillingInfo = {
  plan: PlanName
  status?: string
  paidThrough?: string | null
  nextChargeAt?: string | null
  cancelAtPeriodEnd?: boolean
  subscriptionId?: string | null
  isGifted?: boolean
  grantExpiresAt?: string | null
}
// ================================================================

// ===== Auth =====
// signIn/signUp/signOut/requestPasswordReset/resetPassword agora vivem em
// `lib/authClient.ts` (better-auth client). Aqui mantemos só o fetch do
// /user/me que devolve o User completo (com plan, role, templates, etc.) —
// autenticado via cookie BA enviado automaticamente pelo apiFetch.
export type UsernameCheckResult = {
  available: boolean
  reason?: string
  username?: string
}
export async function checkUsernameAvailable(username: string, excludeUserId?: string): Promise<UsernameCheckResult> {
  const u = encodeURIComponent(username)
  const userId = excludeUserId ? `&userId=${encodeURIComponent(excludeUserId)}` : ""
  const res = await apiFetch(`${BASE_URL}/user/username-available?username=${u}${userId}`, { method: "GET" })
  if (!res.ok) return { available: false, reason: "request_failed" }
  return await res.json() as UsernameCheckResult
}

export async function fetchCurrentUser(options: { globalLoading?: boolean; timeoutMs?: number } = {}): Promise<any | null> {
  const res = await apiFetch(`${BASE_URL}/user/me`, { method: "GET", ...options })
  if (!res.ok) return null
  return await res.json().catch(() => null)
}

export type UserPushPreferences = {
  inbox: boolean
  usage: boolean
  billing: boolean
  affiliate: boolean
  productUpdates: boolean
}

export type InAppInboxNotification = {
  id: string
  title: string
  body: string
  url: string
  createdAt: string
}

export async function getInAppInboxNotifications(after: string): Promise<{ notifications: InAppInboxNotification[] }> {
  const params = new URLSearchParams({ after })
  const res = await apiFetch(`${BASE_URL}/inbox/notifications?${params.toString()}`, {
    globalLoading: false,
    cache: "no-store",
    timeoutMs: 12_000,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not check inbox notifications")
  return data as { notifications: InAppInboxNotification[] }
}

export async function getAdminInAppInboxNotifications(after: string): Promise<{ notifications: InAppInboxNotification[] }> {
  const params = new URLSearchParams({ after })
  const res = await apiFetch(`${BASE_URL}/admin/emails/inbox-notifications?${params.toString()}`, {
    globalLoading: false,
    cache: "no-store",
    timeoutMs: 12_000,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not check company inbox notifications")
  return data as { notifications: InAppInboxNotification[] }
}

export type UserPushSettings = {
  configured: boolean
  publicKey: string | null
  subscribed: boolean
  deviceCount: number
  affiliateAccessEnabled: boolean
  preferences: UserPushPreferences
}

export async function getUserPushSettings(): Promise<UserPushSettings> {
  const res = await apiFetch(`${BASE_URL}/user/push/settings`, { globalLoading: false, cache: "no-store" })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not load notification settings")
  return data as UserPushSettings
}

export async function updateUserPushPreferences(preferences: UserPushPreferences): Promise<UserPushPreferences> {
  const res = await apiFetch(`${BASE_URL}/user/push/preferences`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(preferences),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not update notification preferences")
  return data.preferences as UserPushPreferences
}

export async function recordPwaInstallation(payload: {
  installationId: string
  source: "appinstalled" | "standalone_launch"
  platform: "ios" | "android" | "desktop" | "other"
}): Promise<void> {
  const res = await apiFetch(`${BASE_URL}/user/pwa/installations`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    globalLoading: false,
  })
  if (!res.ok) throw new Error("Could not record app installation")
}

export type SystemPopupAction = "shown" | "cta_click" | "close" | "not_now"

export async function recordSystemPopupEvent(payload: {
  popupKey: string
  displayId: string
  action: SystemPopupAction
}): Promise<void> {
  const res = await apiFetch(`${BASE_URL}/user/notification-popups/events`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    globalLoading: false,
  })
  if (!res.ok) throw new Error("Could not record notification popup event")
}

export async function getUserNotificationPopupStatus(): Promise<Record<string, boolean>> {
  const res = await apiFetch(`${BASE_URL}/user/notification-popups/status`, { globalLoading: false, cache: "no-store" })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not load notification settings")
  return (data.popups || {}) as Record<string, boolean>
}

export async function saveUserPushSubscription(subscription: PushSubscriptionJSON): Promise<void> {
  const res = await apiFetch(`${BASE_URL}/user/push/subscriptions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(subscription),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not enable notifications")
}

export async function removeUserPushSubscription(endpoint: string): Promise<void> {
  const res = await apiFetch(`${BASE_URL}/user/push/subscriptions`, {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ endpoint }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not disable notifications")
}

export type AdminPushLog = {
  id: string
  title: string
  body: string
  url: string
  status: "sending" | "sent" | "partial" | "failed"
  subscriptions: number
  accepted: number
  failed: number
  sentAt: string | null
  createdAt: string
}

export type AdminNotificationWindow = "24h" | "7d" | "30d" | "all"

export type AdminNotificationAuditEvent = {
  id: string
  userId: string
  userName: string
  userEmail: string
  eventType: "push_delivery" | "pwa_install" | "push_enabled" | "push_disabled" | "push_preferences_changed" | "push_endpoint_expired" | "in_app_popup"
  actor: "user" | "admin" | "system"
  actorUserId: string
  source: string
  category: string
  title: string
  body: string
  url: string
  deliveryStatus: "sending" | "accepted" | "partial" | "failed" | ""
  targetedDevices: number
  acceptedDevices: number
  failedDevices: number
  sentAt: string | null
  receivedAt: string | null
  clickedAt: string | null
  platform: string
  popupKey: string
  popupAction: string
  details: any
  createdAt: string
}

export type AdminNotificationAuditMetrics = {
  events: number
  pushNotifications: number
  providerAccepted: number
  deviceReceipts: number
  clicks: number
  failedNotifications: number
  installs: number
  pushEnabled: number
  pushDisabled: number
  popupShown: number
  popupActions: number
}

export type AdminNotificationAuditResponse = {
  window?: AdminNotificationWindow
  type?: "all" | "push" | "account" | "popup"
  page: number
  limit: number
  total: number
  metrics: AdminNotificationAuditMetrics
  events: AdminNotificationAuditEvent[]
}

export async function getAdminNotificationAudit(options: {
  window?: AdminNotificationWindow
  type?: "all" | "push" | "account" | "popup"
  page?: number
  limit?: number
} = {}): Promise<AdminNotificationAuditResponse> {
  const query = new URLSearchParams()
  if (options.window) query.set("window", options.window)
  if (options.type) query.set("type", options.type)
  if (options.page) query.set("page", String(options.page))
  if (options.limit) query.set("limit", String(options.limit))
  const res = await apiFetch(`${BASE_URL}/admin/notifications/activity?${query}`)
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not load notification activity")
  return data as AdminNotificationAuditResponse
}

export async function getAdminUserNotificationHistory(userId: string, page = 1, limit = 20): Promise<AdminNotificationAuditResponse> {
  const query = new URLSearchParams({ page: String(page), limit: String(limit) })
  const res = await apiFetch(`${BASE_URL}/admin/users/${encodeURIComponent(userId)}/notification-history?${query}`, { globalLoading: false })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not load user notification history")
  return data as AdminNotificationAuditResponse
}

export type AdminPushOverview = {
  window?: AdminNotificationWindow
  configured: boolean
  activeSubscriptions: number
  installedUsers: number
  newlyInstalledUsers: number
  pushEnabledUsers: number
  registeredDevices: number
  metrics: {
    broadcasts: number
    accepted: number
    failed: number
  }
  recent: AdminPushLog[]
}

export type AdminScheduledPushAlert = {
  id: string
  title: string
  body: string
  scheduledAt: string
  timezone: string
  audience: AdminScheduledPushAudience
  estimatedAccounts: number
  estimatedDevices: number
  status: "scheduled" | "sending" | "sent" | "partial" | "failed" | "cancelled"
  sentAt: string | null
  subscriptions: number
  accepted: number
  failed: number
  error: string
  createdAt: string
}

export type AdminScheduledPushAudience = {
  plans: PlanName[]
  signupWindow: "all" | "7d" | "30d" | "90d"
  verifiedOnly: boolean
  emails: string[]
}

export type AdminScheduledPushAudiencePreview = { accounts: number; devices: number }

export async function listScheduledPushAlerts(): Promise<AdminScheduledPushAlert[]> {
  const res = await apiFetch(`${BASE_URL}/admin/notifications/scheduled`)
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not load scheduled app alerts")
  return (data.alerts || []) as AdminScheduledPushAlert[]
}

export async function previewScheduledPushAudience(audience: AdminScheduledPushAudience): Promise<AdminScheduledPushAudiencePreview> {
  const res = await apiFetch(`${BASE_URL}/admin/notifications/scheduled/preview`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ audience }),
    globalLoading: false,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not preview scheduled alert audience")
  return data as AdminScheduledPushAudiencePreview
}

export async function createScheduledPushAlert(payload: {
  title: string
  body: string
  scheduledAt: string
  timezone: string
  sendNow?: boolean
  audience: AdminScheduledPushAudience
}): Promise<AdminScheduledPushAlert> {
  const res = await apiFetch(`${BASE_URL}/admin/notifications/scheduled`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not schedule app alert")
  return data.alert as AdminScheduledPushAlert
}

export async function cancelScheduledPushAlert(id: string): Promise<void> {
  const res = await apiFetch(`${BASE_URL}/admin/notifications/scheduled/${encodeURIComponent(id)}/cancel`, { method: "POST" })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not cancel scheduled app alert")
}

export type AdminSystemPopup = {
  key: string
  name: string
  description: string
  enabled: boolean
  updatedAt: string | null
  metrics: {
    impressions: number
    uniqueViewers: number
    ctaClicks: number
    dismissals: number
    closed: number
    notNow: number
    lastShownAt: string | null
  }
}

export type AdminSystemPopupEvent = {
  id: string
  popupKey: string
  displayId: string
  action: SystemPopupAction
  userId: string
  userName: string
  userEmail: string
  createdAt: string
}

export type AdminSystemPushAlert = {
  key: string
  name: string
  description: string
  previewTitle: string
  previewBody: string
  enabled: boolean
  updatedAt: string | null
  metrics: {
    attempts: number
    uniqueUsers: number
    lastTriggeredAt: string | null
  }
}

export type AdminSystemPushAlertEvent = {
  id: string
  key: string
  name: string
  userId: string
  userName: string
  userEmail: string
  createdAt: string
}

export type AdminSystemPopupsOverview = {
  window?: AdminNotificationWindow
  popups: AdminSystemPopup[]
  pushAlerts: AdminSystemPushAlert[]
  recentPushAlerts: AdminSystemPushAlertEvent[]
  recent: AdminSystemPopupEvent[]
}

export async function getAdminSystemPopups(window?: AdminNotificationWindow): Promise<AdminSystemPopupsOverview> {
  const query = window ? `?window=${encodeURIComponent(window)}` : ""
  const res = await apiFetch(`${BASE_URL}/admin/notifications/popups${query}`)
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not load in-app notifications")
  return data as AdminSystemPopupsOverview
}

export async function setAdminSystemPopupEnabled(popupKey: string, enabled: boolean): Promise<void> {
  const res = await apiFetch(`${BASE_URL}/admin/notifications/popups/${encodeURIComponent(popupKey)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ enabled }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not update in-app notification")
}

export async function getAdminPushOverview(window?: AdminNotificationWindow): Promise<AdminPushOverview> {
  const query = window ? `?window=${encodeURIComponent(window)}` : ""
  const res = await apiFetch(`${BASE_URL}/admin/push${query}`)
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not load push notifications")
  return data as AdminPushOverview
}

export async function sendAdminPushNotification(payload: { title: string; body: string; url?: string }): Promise<{
  id: string; status: AdminPushLog["status"]; subscriptions: number; accepted: number; failed: number; expired: number
}> {
  const res = await apiFetch(`${BASE_URL}/admin/push/send`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not send push notification")
  return data
}

export async function saveProfile(form: any) {
  const res = await apiFetch(`${BASE_URL}/user/me`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(form),
  })

  if (res.status === 401) {
    localStorage.removeItem("user")
    throw new Error("Session expired. Please log in again.")
  }

  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to save profile")

  if (data.user) localStorage.setItem("user", JSON.stringify(data.user))
  return data.user
}

export type PublicCreatorProfile = {
  slug: string
  /** Returned only by the authenticated Business creator directory. */
  platformEmail?: string
  bannerTheme: "signature" | "sunset" | "ocean" | "blush" | "pro-ember" | "plus-prism" | "max-gold"
  name: string
  photoUrl: string | null
  bio: string
  niche: string
  contentStyle: string
  languages: string[]
  location: string
  birthday?: string
  published: boolean
  addresses: Array<{ city: string; country: string }>
  socialOrder?: Array<"instagram" | "tiktok" | "youtube">
  featuredWork?: Array<{
    url: string
    platform: "youtube" | "tiktok" | "instagram"
    videoId: string
    visible: boolean
    verified: boolean
  }>
  featuredWorkPlatformOrder?: Array<"youtube" | "tiktok" | "instagram">
  featuredWorkPlatformVisibility?: Record<"youtube" | "tiktok" | "instagram", boolean>
  socialAccounts: Partial<Record<"instagram" | "tiktok" | "youtube", {
    handle: string
    followers: number
    avgViews: number
    engagementRate: number
    verified: boolean
    platformVerified: boolean
    mediaCount: number
    avgLikes: number
    avgComments: number
    topCountry: string
    ageRange: string
    genderSplit: string
    accountType: string
    bio: string
  }>>
}

export async function getPublicCreatorProfile(slug: string): Promise<PublicCreatorProfile> {
  const res = await apiFetch(`${BASE_URL}/user/public-profile/${encodeURIComponent(slug)}`, {
    method: "GET",
    globalLoading: false,
    cache: "no-store",
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Creator profile not found")
  return data as PublicCreatorProfile
}

export type BusinessRole = "owner" | "admin" | "sender" | "viewer" | "custom"
export const BUSINESS_CATEGORIES = [
  "Beauty & Personal Care",
  "Fashion & Apparel",
  "Food & Beverage",
  "Health & Wellness",
  "Home & Lifestyle",
  "Travel & Hospitality",
  "Technology",
  "Entertainment",
  "Retail & E-commerce",
  "Other",
] as const
export type BusinessMailboxPermission = {
  mailboxId: string
  canReadInbox: boolean
  canManageInbox: boolean
  canSendEmail: boolean
}
export type BusinessAccessPermissions = {
  canReadInbox: boolean
  canManageInbox: boolean
  canSendEmail: boolean
  canSearchCreators: boolean
  canEditBusinessProfile: boolean
  canManageCreatorVisibility: boolean
  canManageTeam: boolean
  canManageRoles: boolean
  /** null grants access to all current and future addresses. */
  mailboxIds: string[] | null
  /** Explicit per-address access. Missing keeps compatibility with older team settings. */
  mailboxPermissions?: BusinessMailboxPermission[]
}
export type BusinessWorkspaceProfile = {
  id: string
  name: string
  slug: string
  description: string
  category: string
  categories: string[]
  tags: string[]
  website: string
  contactEmail: string
  contactEmailVisible: boolean
  city: string
  country: string
  bannerUrl: string
  logoUrl?: string
  contacts: Array<{ id: string; name: string; email: string; visible: boolean }>
  createdAt?: string
  updatedAt?: string
}
export type BusinessCustomRole = {
  id: string
  name: string
  description: string
  permissions: BusinessAccessPermissions
  createdAt?: string
  updatedAt?: string
}
export type BusinessWorkspaceOverview = {
  workspace: BusinessWorkspaceProfile
  membership: { userId: string; role: BusinessRole; customRoleId?: string | null; permissions: BusinessAccessPermissions; showEmailToCreators?: boolean; firstName?: string }
  team: Array<{ userId: string; role: BusinessRole; customRoleId?: string | null; customRoleName?: string; roleBasePermissions: BusinessAccessPermissions; permissionsCustomized: boolean; permissions: BusinessAccessPermissions; showEmailToCreators: boolean; status: string; accountStatus: "pending_setup" | "active"; name: string; email: string; platformEmail: string; joinedAt?: string }>
  invitations: Array<{ id: string; firstName: string; lastName: string; email: string; recoveryEmail: string; role: Exclude<BusinessRole, "owner">; customRoleId?: string | null; permissions: BusinessAccessPermissions; showEmailToCreators: boolean; expiresAt: string; createdAt: string }>
  roles: BusinessCustomRole[]
  mailboxes: Array<{ id: string; localPart: string; address: string; displayName: string; isPrimary: boolean; isActive: boolean; createdAt?: string }>
  platformEmail: string
  mailDomain: string
}
export type BusinessDashboardStats = {
  emailsReceived: number
  contacts: number
  inboundConversations: number
  repliedConversations: number
  responseRate: number | null
  scope: "all" | "assigned"
}
export type BusinessTeamActivityPeriod = "7d" | "30d" | "all"
export type BusinessTeamActivityStats = {
  period: BusinessTeamActivityPeriod
  emailsSent: number
  emailsReceived: number
  emailsExchanged: number
  scope: "all" | "assigned"
}
export type BusinessCreatorDirectoryResponse = {
  creators: PublicCreatorProfile[]
  niches: string[]
  page: number
  limit: number
  total: number
  pages: number
}
export type BusinessCreatorDirectoryMetric = "audience" | "mediaCount" | "avgViews" | "engagementRate" | "avgLikes" | "avgComments"
export type BusinessCreatorDirectoryFilters = {
  page?: number
  limit?: number
  q?: string
  niches?: string[]
  region?: string
  platform?: "all" | "instagram" | "tiktok" | "youtube"
  metric?: BusinessCreatorDirectoryMetric
  minMetric?: number
  maxMetric?: number
  /** Legacy audience bounds retained for older callers. */
  minFollowers?: number
  maxFollowers?: number
}
export type BusinessConversation = {
  id: string
  mailboxId: string
  contactEmail: string
  contactName: string
  subject: string
  lastMessageAt: string
  lastDirection: "inbound" | "outbound"
  lastPreview: string
  unreadCount: number
  status: "open" | "archived" | "trash"
  categoryId: string | null
  contactPhotoUrl: string | null
}
export type BusinessInboxCategory = { id: string; name: string; color: string; icon: "tag" | "calendar" | "gift" | "briefcase" | "users"; isSystem?: boolean }
export type BusinessMessage = {
  id: string
  direction: "inbound" | "outbound"
  fromAddress: string
  fromName: string
  toAddress: string
  subject: string
  html: string
  text: string
  status: string
  sentAt: string
  messageId: string | null
  attachments?: Array<{ filename: string; size: number; contentType: string; downloadIndex: number; downloadable: boolean }>
}

async function businessRequest<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await apiFetch(`${BASE_URL}${path}`, {
    method,
    globalLoading: false,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const error = new Error(data?.detail || data?.message || data?.error || "Could not complete the business workspace request")
    Object.assign(error, { code: data?.error || "business_request_failed", detail: data?.detail || "" })
    throw error
  }
  return data as T
}

export function getMyBusinessWorkspace(): Promise<BusinessWorkspaceOverview> {
  return businessRequest("/business/me")
}

export function getBusinessFirstAccessStatus(): Promise<{ required: boolean }> {
  return businessRequest("/business/first-access")
}

export function completeBusinessFirstAccess(newPassword: string): Promise<{ ok: true }> {
  return businessRequest("/business/first-access/complete", "POST", { newPassword })
}

export function getBusinessDashboardStats(): Promise<BusinessDashboardStats> {
  return businessRequest("/business/me/dashboard-stats")
}

export function getBusinessTeamActivityStats(period: BusinessTeamActivityPeriod): Promise<BusinessTeamActivityStats> {
  const query = new URLSearchParams({ period })
  return businessRequest(`/business/me/team-activity-stats?${query.toString()}`)
}

export function listBusinessCreators(params: BusinessCreatorDirectoryFilters = {}): Promise<BusinessCreatorDirectoryResponse> {
  const query = new URLSearchParams()
  if (params.page) query.set("page", String(params.page))
  if (params.limit) query.set("limit", String(params.limit))
  if (params.q?.trim()) query.set("q", params.q.trim())
  if (params.niches?.length) query.set("niches", params.niches.join(","))
  if (params.region?.trim()) query.set("region", params.region.trim())
  if (params.platform && params.platform !== "all") query.set("platform", params.platform)
  if (params.metric) query.set("metric", params.metric)
  if (params.minMetric !== undefined) query.set("minMetric", String(params.minMetric))
  if (params.maxMetric !== undefined) query.set("maxMetric", String(params.maxMetric))
  if (params.minFollowers !== undefined) query.set("minFollowers", String(params.minFollowers))
  if (params.maxFollowers !== undefined) query.set("maxFollowers", String(params.maxFollowers))
  const queryString = query.toString()
  const suffix = queryString ? `?${queryString}` : ""
  return businessRequest(`/business/me/creators${suffix}`)
}

export function createBusinessWorkspace(payload: { name: string; contactEmail: string }): Promise<BusinessWorkspaceOverview> {
  return businessRequest("/business/workspaces", "POST", payload)
}

export function updateBusinessWorkspace(payload: Partial<Omit<BusinessWorkspaceProfile, "id" | "slug" | "createdAt" | "updatedAt">>): Promise<BusinessWorkspaceOverview> {
  return businessRequest("/business/me", "PUT", payload)
}

export async function uploadBusinessWorkspaceLogo(file: File): Promise<{ logoUrl: string }> {
  const form = new FormData()
  form.append("image", file)
  const res = await apiFetch(`${BASE_URL}/business/me/logo`, { method: "POST", body: form, globalLoading: false })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not upload business logo")
  return data as { logoUrl: string }
}

export async function uploadBusinessWorkspaceBanner(file: File): Promise<{ bannerUrl: string }> {
  const form = new FormData()
  form.append("image", file)
  const res = await apiFetch(`${BASE_URL}/business/me/banner`, { method: "POST", body: form, globalLoading: false })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not upload business banner")
  return data as { bannerUrl: string }
}

export async function createBusinessMailbox(payload: { localPart: string; displayName?: string }) {
  return businessRequest<{ mailbox: BusinessWorkspaceOverview["mailboxes"][number] }>("/business/me/mailboxes", "POST", payload)
}

export function deleteBusinessMailbox(mailboxId: string): Promise<{ ok: true }> {
  return businessRequest(`/business/me/mailboxes/${encodeURIComponent(mailboxId)}`, "DELETE")
}

export function getBusinessTeamLoginOptions(payload: { firstName: string; lastName: string }): Promise<{ options: string[] }> {
  return businessRequest("/business/me/team/login-options", "POST", payload)
}

export function createBusinessTeamMember(payload: { firstName: string; lastName: string; loginEmail: string; recoveryEmail: string; role: Exclude<BusinessRole, "owner">; customRoleId?: string | null; permissions: BusinessAccessPermissions; roleBasePermissions?: BusinessAccessPermissions; showEmailToCreators: boolean }) {
  return businessRequest<{ member: { userId: string; name: string; platformEmail: string; recoveryEmail: string }; accessCodeSent: boolean }>("/business/me/team", "POST", payload)
}

export function resendBusinessTeamSetupEmail(userId: string) {
  return businessRequest<{ ok: true; accessCodeSent: boolean; recoveryEmail: string }>(`/business/me/team/${encodeURIComponent(userId)}/setup-email`, "POST", {})
}

export function getBusinessInvitation(token: string): Promise<{ invitation: { firstName: string; lastName: string; email: string; platformLogin: boolean; workspaceName: string; expiresAt: string } }> {
  return businessRequest(`/business/invitations/${encodeURIComponent(token)}`)
}

export function acceptBusinessInvitation(token: string): Promise<{ ok: true; workspaceName: string }> {
  return businessRequest(`/business/invitations/${encodeURIComponent(token)}/accept`, "POST", {})
}

export function revokeBusinessInvitation(invitationId: string): Promise<{ ok: true }> {
  return businessRequest(`/business/me/invitations/${encodeURIComponent(invitationId)}`, "DELETE")
}

export function updateBusinessMemberRole(userId: string, role: Exclude<BusinessRole, "owner">, customRoleId?: string | null, permissions?: BusinessAccessPermissions): Promise<{ ok: true; role: BusinessRole; customRoleId: string | null; permissions: BusinessAccessPermissions }> {
  return businessRequest(`/business/me/team/${encodeURIComponent(userId)}`, "PATCH", { role, customRoleId, ...(permissions ? { permissions } : {}) })
}

export function updateBusinessMemberPermissions(userId: string, role: Exclude<BusinessRole, "owner">, permissions: BusinessAccessPermissions, showEmailToCreators?: boolean, customRoleId?: string | null): Promise<{ ok: true; permissions: BusinessAccessPermissions }> {
  return businessRequest(`/business/me/team/${encodeURIComponent(userId)}/permissions`, "PATCH", { role, customRoleId, permissions, ...(showEmailToCreators === undefined ? {} : { showEmailToCreators }) })
}

export function createBusinessCustomRole(payload: { name: string; description: string; permissions: BusinessAccessPermissions }): Promise<{ role: BusinessCustomRole }> {
  return businessRequest("/business/me/roles", "POST", payload)
}

export function updateBusinessCustomRole(roleId: string, payload: { name: string; description: string; permissions: BusinessAccessPermissions }): Promise<{ role: BusinessCustomRole }> {
  return businessRequest(`/business/me/roles/${encodeURIComponent(roleId)}`, "PATCH", payload)
}

export function deleteBusinessCustomRole(roleId: string): Promise<{ ok: true }> {
  return businessRequest(`/business/me/roles/${encodeURIComponent(roleId)}`, "DELETE")
}

export function updateBusinessMemberCreatorVisibility(userId: string, visible: boolean): Promise<{ ok: true; visible: boolean }> {
  return businessRequest(`/business/me/team/${encodeURIComponent(userId)}/creator-visibility`, "PATCH", { visible })
}

export function removeBusinessMember(userId: string): Promise<{ ok: true }> {
  return businessRequest(`/business/me/team/${encodeURIComponent(userId)}`, "DELETE")
}

export async function listBusinessConversations(options: {
  mailboxId?: string
  folder?: "inbox" | "archive" | "trash" | "all"
  search?: string
  categoryId?: string
  direction?: "inbound" | "outbound"
  unreadOnly?: boolean
  sortBy?: "newest" | "oldest" | "unread"
  page?: number
  limit?: number
} = {}) {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(options)) {
    if (value !== undefined && value !== "") params.set(key, String(value))
  }
  return businessRequest<{ data: BusinessConversation[]; total: number; page: number; limit: number; pages: number; counts: { inbox: number; archive: number; trash: number; categories: Record<string, number> } }>(`/business/me/inbox/conversations?${params.toString()}`)
}

export function getBusinessInAppInboxNotifications(after: string) {
  const params = new URLSearchParams({ after })
  return businessRequest<{ notifications: InAppInboxNotification[] }>(`/business/me/inbox/notifications?${params.toString()}`)
}

export function listBusinessInboxCategories() {
  return businessRequest<{ categories: BusinessInboxCategory[] }>("/business/me/inbox/categories")
}

export function createBusinessInboxCategory(payload: { name: string; color: string; icon: BusinessInboxCategory["icon"] }) {
  return businessRequest<{ category: BusinessInboxCategory }>("/business/me/inbox/categories", "POST", payload)
}

export function updateBusinessInboxCategory(categoryId: string, payload: { name: string; color: string; icon: BusinessInboxCategory["icon"] }) {
  return businessRequest<{ category: BusinessInboxCategory }>(`/business/me/inbox/categories/${encodeURIComponent(categoryId)}`, "PATCH", payload)
}

export function deleteBusinessInboxCategory(categoryId: string) {
  return businessRequest<{ ok: true }>(`/business/me/inbox/categories/${encodeURIComponent(categoryId)}`, "DELETE")
}

export function bulkUpdateBusinessConversations(payload: { ids: string[]; action: "archive" | "trash" | "restore" | "category"; categoryId?: string | null }) {
  return businessRequest<{ ok: true; modifiedCount: number }>("/business/me/inbox/conversations/bulk", "POST", payload)
}

export function emptyBusinessInboxTrash() {
  return businessRequest<{ ok: true; deletedCount: number }>("/business/me/inbox/trash", "DELETE")
}

export function getBusinessConversation(conversationId: string) {
  return businessRequest<{ conversation: BusinessConversation; messages: BusinessMessage[] }>(`/business/me/inbox/conversations/${encodeURIComponent(conversationId)}`)
}

export function sendBusinessEmail(payload: {
  mailboxId: string
  to: string
  contactName?: string
  subject: string
  text: string
  html?: string
  idempotencyKey: string
}) {
  return businessRequest<{ ok: true; conversationId: string; message: BusinessMessage }>("/business/me/inbox/conversations", "POST", payload)
}

export function replyBusinessConversation(conversationId: string, payload: { text: string; idempotencyKey: string }) {
  return businessRequest<{ ok: true; conversationId: string; message: BusinessMessage }>(`/business/me/inbox/conversations/${encodeURIComponent(conversationId)}/reply`, "POST", payload)
}

export async function downloadBusinessMessageAttachment(messageId: string, index: number): Promise<{ blob: Blob; filename: string }> {
  const res = await apiFetch(`${BASE_URL}/business/me/inbox/messages/${encodeURIComponent(messageId)}/attachments/${index}`, { globalLoading: false })
  if (!res.ok) throw new Error("Failed to download attachment")
  const disposition = res.headers.get("content-disposition") || ""
  const encoded = disposition.match(/filename="?([^";]+)"?/i)?.[1] || "attachment"
  let filename = encoded
  try { filename = decodeURIComponent(encoded) } catch {}
  return { blob: await res.blob(), filename }
}

export function updateBusinessConversation(conversationId: string, patch: { status?: "open" | "archived" | "trash"; read?: boolean; categoryId?: string | null }) {
  return businessRequest<{ conversation: BusinessConversation }>(`/business/me/inbox/conversations/${encodeURIComponent(conversationId)}`, "PATCH", patch)
}

export async function getSocialConnectUrl(platform: SocialPlatform): Promise<string> {
  const res = await apiFetch(`${BASE_URL}/social/${platform}/connect-url`, {
    method: "GET",
    globalLoading: false,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || typeof data?.url !== "string") {
    throw new Error(data?.message || data?.error || `Could not connect ${platform}.`)
  }
  return data.url
}

export async function syncSocialAccount(platform: SocialPlatform): Promise<void> {
  const res = await apiFetch(`${BASE_URL}/social/${platform}/sync`, {
    method: "POST",
    globalLoading: false,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.message || data?.error || `Could not refresh ${platform} data.`)
}

export async function uploadMyCreatorProfilePhoto(file: File): Promise<{ ok: true; photoUrl: string }> {
  const body = new FormData()
  body.append("image", file)
  const res = await apiFetch(`${BASE_URL}/user/me/profile-photo`, {
    method: "PUT",
    body,
    globalLoading: false,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not upload profile photo")
  return data as { ok: true; photoUrl: string }
}

export async function deleteMyCreatorProfilePhoto(): Promise<void> {
  const res = await apiFetch(`${BASE_URL}/user/me/profile-photo`, {
    method: "DELETE",
    globalLoading: false,
  })
  if (!res.ok) {
    const data = await res.json().catch(() => ({}))
    throw new Error(data?.error || "Could not remove profile photo")
  }
}

// ===== Templates =====
export type TemplateType = "initial" | "followup" | "opened_noreply"

type TemplatePayload = {
  id?: string
  name: string
  title: string
  body: string
  type?: TemplateType
  attachments?: Array<{ filename: string; contentType?: string; content: string; size?: number }>
}

export async function saveTemplate(payload: TemplatePayload) {
  const res = await apiFetch(`${BASE_URL}/templates`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })

  const text = await res.text().catch(() => "")
  let data: any = {}
  try { data = text ? JSON.parse(text) : {} } catch {}

  if (!res.ok) {
    if (data?.error === "template_limit_reached") {
      throw new Error("You've reached your plan's template limit.")
    }
    throw new Error(data?.error || text || "Failed to save template")
  }

  localStorage.setItem("user", JSON.stringify(data.user))
  return data.user
}

export type AiGeneratedTemplate = {
  name: string
  subject: string
  body: string
  type: TemplateType
}

export type AiCreditsStatus = {
  limit:     number
  used:      number
  remaining: number
  monthKey:  string
  // Cost da última chamada (só presente na resposta do generate, não no user payload)
  cost?:     number
}

export type AiTone =
  | "friendly" | "professional" | "playful" | "formal"
  | "bold" | "casual" | "enthusiastic" | "storytelling"
export type AiLength = "tiny" | "short" | "medium" | "long"
export type AiGoal =
  | "free_product" | "paid_collab" | "intro_call" | "just_say_hi"
  | "event_invite" | "affiliate" | "ugc_pitch" | "reintroduction"
export type AiLanguage = "en" | "pt" | "es"
export type AiFormat   = "prose" | "bullets" | "mixed"
export type AiEmoji    = "none" | "light" | "heavy"

export type AiGenerateOptions = {
  tone?:     AiTone
  length?:   AiLength
  goal?:     AiGoal
  language?: AiLanguage
  format?:   AiFormat
  emoji?:    AiEmoji
  /** Quando vem do BrandPopup, o backend busca contexto web-cached da brand
   *  pra enriquecer o prompt (Responses API + web_search, TTL 60 dias). */
  brandId?:  string
}

export async function aiGenerateTemplate(
  prompt: string,
  type: TemplateType,
  opts: AiGenerateOptions = {},
): Promise<{ template: AiGeneratedTemplate; credits: AiCreditsStatus | null; user: any | null }> {
  const res = await apiFetch(`${BASE_URL}/templates/ai-generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt, type, ...opts }),
    globalLoading: false,
    timeoutMs: 180_000,
  })

  const text = await res.text().catch(() => "")
  let data: any = {}
  try { data = text ? JSON.parse(text) : {} } catch {}

  if (!res.ok) {
    const code = data?.error || "ai_generation_failed"
    const msg =
      code === "ai_credits_exhausted" ? (data?.message || "You've run out of AI credits this month.")
      : code === "rate_limited"     ? "Too many requests. Wait a moment and try again."
      : code === "prompt_too_short" ? "Tell me a bit more about what you want."
      : code === "prompt_too_long"  ? "Prompt is too long (max 800 chars)."
      : code === "ai_not_configured" ? "AI is not configured yet — contact support."
      : code === "ai_refused"       ? "AI declined this prompt — try rephrasing it."
      : code === "upstream_error" || code === "ai_invalid_response" ? "AI service is acting up. Try again."
      : "Failed to generate template."
    const err: any = new Error(msg); err.code = code
    if (data?.credits) err.credits = data.credits
    throw err
  }
  // Backend devolve user atualizado (com aiGeneratorDefaults + aiCredits) — refresca
  // localStorage antes de devolver, pra outros readers já pegarem o estado novo.
  if (data.user) localStorage.setItem("user", JSON.stringify(data.user))
  return {
    template: data.template as AiGeneratedTemplate,
    credits:  (data.credits as AiCreditsStatus) ?? null,
    user:     data.user ?? null,
  }
}

export async function deleteTemplate(id: string) {
  const res = await apiFetch(`${BASE_URL}/templates/${id}`, {
    method: "DELETE",
  })

  const text = await res.text().catch(() => "")
  let data: any = {}
  try { data = text ? JSON.parse(text) : {} } catch {}

  if (!res.ok) throw new Error(data?.error || text || "Failed to delete template")

  localStorage.setItem("user", JSON.stringify(data.user))
  return data.user
}

// ===== Campaigns =====
export type CampaignStatus = "draft" | "active" | "paused" | "completed" | "archived"

export type CampaignSchedule = {
  contactsPerWeek: number  // só envios INICIAIS — follow-ups NÃO contam aqui
  startDate: string
  sendDays: number[]       // 0=domingo, 6=sábado
  sendHourStart: number    // 0-23 — janela de envio diária (anti-spam)
  sendHourEnd:   number    // 1-24
  loopCooldownDays?: number // "Loop sequence if no reply" — gap até próximo ciclo (default 30, 7-365)
}

export type CampaignFollowupConfig = {
  enabled: boolean
  delayDays: number
  templateIds: string[]
  /**
   * Quantos follow-ups enviar. No modo template espelha templateIds.length;
   * no modo IA (sem templates) é a única fonte da quantidade.
   */
  steps?: number
}

// Follow-up CONDICIONAL pra contatos que ABRIRAM o email mas não responderam.
// Diferente do follow-up regular (time-based) — só dispara se houve open
// tracking detectando abertura sem reply subsequente.
export type CampaignOpenedNoreplyConfig = {
  enabled: boolean
  templateId: string  // single template — não tem sequência
  delayDays?: number  // gap entre open detectado e fire (default 2)
}

// Regra de "use template X em meses Y" — scheduler usa essa override em vez
// do initialTemplateId default quando hoje cai num dos meses listados.
export type CampaignTemplateRule = {
  months: number[]    // 1-12 (Jan..Dec); vazio = qualquer mês
  templateId: string
  label?: string
}

// Re-engagement = lista de regras automáticas. Cada step dispara um novo email
// (thread fresca, ângulo diferente) X dias após o ÚLTIMO contato anterior na
// campanha, pra brands que não responderam. Vazio = sem re-engagement.
export type CampaignReEngagementRule = {
  waitDays: number          // 7-365
  templateId: string
  label?: string
  onlyIfOpened?: boolean    // se true, só dispara pra brands que abriram algum email
}

export type CampaignQueueItem = {
  brandId: string
  emails?: string[]   // emails escolhidos pra essa brand (subset da emailList)
  pausedEmails?: string[]
  status: "pending" | "sent" | "replied" | "skipped" | "failed" | "completed"
  sentAt?: string | null
  conversationId?: string | null
  skipReason?: string | null
}

export type CampaignStats = {
  totalSent: number
  totalReplied: number
  totalOpened: number
  lastSentAt?: string | null
}

export type CampaignSummary = {
  _id: string
  name: string
  status: CampaignStatus
  brandIds: string[]
  schedule: CampaignSchedule
  stats: CampaignStats
  createdAt: string
  updatedAt: string
  launchedAt?: string | null
}

export type CampaignEventKind =
  | "created" | "launched" | "paused" | "resumed" | "completed"
  | "sent" | "reply" | "skipped" | "swapped"
  | "contact_paused" | "contact_resumed" | "contact_removed" | "contact_added"
  | "contacts_paused" | "contacts_resumed"

export type CampaignEvent = {
  kind: CampaignEventKind
  at: string  // ISO date
  text: string
  detail?: string | null
}

export type CampaignDetail = CampaignSummary & {
  campaignQuotaPct?: number
  initialTemplateId: string
  followup: CampaignFollowupConfig
  openedNoreply?: CampaignOpenedNoreplyConfig
  templateRules?: CampaignTemplateRule[]
  reEngagementRules?: CampaignReEngagementRule[]
  queue: CampaignQueueItem[]
  stops: { onReplyCount: number | null; onSentAll: boolean }
  pausedAt?: string | null
  completedAt?: string | null
  events?: CampaignEvent[]
  // Estado live por (brandId, email) — derivado das Conversations dessa
  // campanha no backend. UI usa pra marcar emails que já foram enviados /
  // responderam no bloco "Campaign brands".
  // - sentEmails: convs ativas no ciclo atual (não-respondidas, dentro do cooldown)
  // - repliedEmails: banidos enquanto cooldown anti-spam de 3 meses durar
  // - cycleByEmail: número de convs já existentes (= ciclos completados)
  sentEmails?:    Record<string, string[]>
  repliedEmails?: Record<string, string[]>
  cycleByEmail?:  Record<string, Record<string, number>>
  // Estado detalhado por brandId → email. Alimenta os cards expansíveis de
  // brand no dashboard (próximo follow-up, bloqueios, ciclo). Emails que nunca
  // receberam envio NÃO aparecem aqui — a UI trata ausência como "pending".
  contactState?:  Record<string, Record<string, ContactState>>
  // Nome do template inicial resolvido no backend (evita lookup no localStorage,
  // que fica stale e mostra "not found" com a campanha íntegra).
  initialTemplateName?: string | null
  aiGeneration?: CampaignAiConfig
  // Motivo da pausa vigente. null = pausa manual.
  pausedReason?: "ai_credits_exhausted" | null
  // Só vem preenchido quando aiGeneration.enabled — alimenta os avisos de
  // crédito no dashboard (sem crédito, a campanha PAUSA).
  aiCredits?: CampaignAiCredits | null
}

export type CampaignAiConfig = {
  enabled: boolean
  /** Briefing livre, igual ao campo de prompt do BrandPopup. */
  prompt: string
  // Personalização — mesmos controles do popup de contato. "" = Auto.
  tone?: AiTone | ""
  length?: AiLength | ""
  goal?: AiGoal | ""
  language?: AiLanguage | ""
  format?: AiFormat | ""
  emoji?: AiEmoji | ""
}

export type CampaignAiCredits = {
  limit: number
  used: number
  remaining: number
  monthKey: string
  /** ISO — quando os créditos renovam. */
  resetAt: string
  /** Quantos e-mails com IA os créditos restantes ainda cobrem (estimativa). */
  emailsLeft: number
  costPerEmail: number
}

export type ContactState = {
  state: "pending" | "sent" | "replied"
  paused?: boolean
  cycle: number
  conversationId: string | null
  lastMessageAt: string | null
  unreadCount: number
  repliedAt: string | null
  nextFollowupAt: string | null
  nextFollowupKind?: "followup" | "opened-no-reply"
  followupIndex: number
  followupMax: number
  onrSent?: boolean
  stopReason?: string | null
  // Janela em que nenhum envio novo sai pra esse contato.
  // "replied" = 3 meses pós-resposta · "cycle" = cooldown do loop
  blockedUntil: string | null
  blockReason: "replied" | "cycle" | null
}

export type CreateCampaignPayload = {
  name: string
  brandIds: string[]
  campaignQuotaPct?: number
  // Per-brand subset de emails escolhidos. Se omitido pra uma brand, backend
  // usa TODOS os emails dela como default.
  brandEmails?: Record<string, string[]>
  initialTemplateId: string
  followup?: CampaignFollowupConfig
  openedNoreply?: CampaignOpenedNoreplyConfig
  templateRules?: CampaignTemplateRule[]
  reEngagementRules?: CampaignReEngagementRule[]
  aiGeneration?: CampaignAiConfig
  schedule?: Partial<CampaignSchedule>
  stops?: { onReplyCount?: number | null; onSentAll?: boolean }
}

export async function createCampaign(payload: CreateCampaignPayload): Promise<CampaignDetail> {
  const res = await apiFetch(`${BASE_URL}/campaigns`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to create campaign")
  return data.campaign as CampaignDetail
}

export async function listCampaigns(): Promise<CampaignSummary[]> {
  const res = await apiFetch(`${BASE_URL}/campaigns`, { method: "GET" })
  if (!res.ok) throw new Error("Failed to list campaigns")
  const data = await res.json()
  return data.items as CampaignSummary[]
}

export async function getCampaignContactUsage(brandIds: string[], excludeCampaignId?: string) {
  const qs = new URLSearchParams({ brandIds: brandIds.join(",") })
  if (excludeCampaignId) qs.set("excludeCampaignId", excludeCampaignId)
  const res = await apiFetch(`${BASE_URL}/campaigns/contact-usage?${qs.toString()}`, { method: "GET" })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to load campaign contact usage")
  return data as { usage: Record<string, { contacts: number; campaigns: number }> }
}

export async function getCampaign(id: string): Promise<CampaignDetail> {
  const res = await apiFetch(`${BASE_URL}/campaigns/${id}`, { method: "GET" })
  if (!res.ok) throw new Error("Failed to load campaign")
  const data = await res.json()
  return data.campaign as CampaignDetail
}

export async function updateCampaign(id: string, payload: Partial<CreateCampaignPayload> & { name?: string }): Promise<CampaignDetail> {
  const res = await apiFetch(`${BASE_URL}/campaigns/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to update campaign")
  return data.campaign as CampaignDetail
}

export async function deleteCampaign(id: string): Promise<{ deleted?: boolean; archived?: boolean }> {
  const res = await apiFetch(`${BASE_URL}/campaigns/${id}`, { method: "DELETE" })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to delete campaign")
  return data
}

export async function launchCampaign(id: string): Promise<CampaignDetail> {
  const res = await apiFetch(`${BASE_URL}/campaigns/${id}/launch`, { method: "POST" })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to launch campaign")
  return data.campaign as CampaignDetail
}

export async function pauseCampaign(id: string): Promise<CampaignDetail> {
  const res = await apiFetch(`${BASE_URL}/campaigns/${id}/pause`, { method: "POST" })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to pause campaign")
  return data.campaign as CampaignDetail
}

export async function resumeCampaignAction(id: string): Promise<CampaignDetail> {
  const res = await apiFetch(`${BASE_URL}/campaigns/${id}/resume`, { method: "POST" })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to resume campaign")
  return data.campaign as CampaignDetail
}

export async function pauseCampaignContact(id: string, brandId: string, email: string) {
  const res = await apiFetch(`${BASE_URL}/campaigns/${id}/contacts/pause`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ brandId, email }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to pause campaign contacts")
  return data as { ok: true; paused: true; contacts: number }
}

export async function resumeCampaignContact(id: string, brandId: string, email: string) {
  const res = await apiFetch(`${BASE_URL}/campaigns/${id}/contacts/resume`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ brandId, email }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to resume campaign contacts")
  return data as { ok: true; paused: false; contacts: number }
}

export async function pauseAllCampaignContacts(id: string) {
  const res = await apiFetch(`${BASE_URL}/campaigns/${id}/contacts/pause-all`, { method: "POST" })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to pause all campaign contacts")
  return data as { ok: true; paused: true; contacts: number; changed: number }
}

export async function resumeAllCampaignContacts(id: string) {
  const res = await apiFetch(`${BASE_URL}/campaigns/${id}/contacts/resume-all`, { method: "POST" })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to resume all campaign contacts")
  return data as { ok: true; paused: false; contacts: number; changed: number }
}

// ===== Admin check =====
export type AdminOverview = {
  generatedAt: string
  appAdoption?: {
    accountsWithInstallSignal: number
    accountsWithPushSubscription: number
    registeredPushDevices: number
  }
  resend?: {
    status: "available" | "not_configured" | "unavailable"
    fetchedAt: string | null
    monthly: null | {
      used: number
      limit: number | null
      remaining: number | null
      sent: number
      received: number
      resetsAt: string | null
    }
  }
  activity: {
    onlineNow: number
    dau: number
    wau: number
    mau: number
    activeSessionsTotal: number
  }
  users: {
    total: number
    verified: number
    unverified: number
    newThisMonth: number
    newLastMonth: number
    byRole: Record<string, number>
    byPlan: Record<string, number>
    // Quebra dos pagos: byPlanPaid (Stripe real) vs byPlanGifted (grant do admin).
    // Soma === byPlan dos planos pagos. Existe pra dashboard distinguir
    // receita real de presente.
    byPlanPaid?:   { pro: number; plus: number; max: number }
    byPlanGifted?: { pro: number; plus: number; max: number }
    totalPaying?:  number
    totalGifted?:  number
    giftsExpiringSoon?: number  // grants expirando nos próximos 7d
  }
  brands: {
    total: number
    newThisMonth: number
    withProEmails: number
    totalEmailAddresses: number
    avgEmailsPerBrand: number
    uniqueTags: number
    topTags: Array<{ tag: string; count: number }>
  }
  conversations: {
    total: number
    newThisMonth: number
    byStatus: Record<string, number>
    replyRate: number
    withFollowups: number
  }
  messages: {
    totalOutbound: number
    totalInbound: number
    outboundThisMonth: number
    inboundThisMonth: number
    outboundLast24h?: number
    outboundLast7d?: number
    outboundLast30d?: number
    outboundAllTime?: number
    inboundLast24h?: number
    inboundLast7d?: number
    inboundLast30d?: number
    inboundAllTime?: number
    emailTrafficThisMonth?: { wecollab: number; resend: number }
    emailTrafficLast24h?: { wecollab: number; resend: number }
    emailTrafficLast7d?: { wecollab: number; resend: number }
    emailTrafficLast30d?: { wecollab: number; resend: number }
    emailTrafficAllTime?: { wecollab: number; resend: number }
    failedThisMonth: number
    // Email validity signals do webhook do Resend (lifetime)
    deliveredLifetime?: number
    bouncedLifetime?: number
    openedLifetime?: number
  }
  topBrands: Array<{ brandId: string; name: string; count: number; imageUrl: string | null }>
  topCreators: Array<{ userId: string; name: string; email: string; plan: string; sent: number }>
  recentUsers: Array<{ id: string; name: string; email: string; role: string; plan: string; createdAt: string }>
  recentBrands: Array<{ id: string; name: string; tags: string[]; imageUrl: string | null; createdAt: string }>
  trends: {
    signups:  Array<{ date: string; count: number }>
    outbound: Array<{ date: string; count: number }>
    inbound:  Array<{ date: string; count: number }>
  }
  ai: {
    lifetime: {
      calls: number
      promptTokens: number
      completionTokens: number
      totalTokens: number
      credits: number
      estCostUSD: number
    }
    thisMonth: { calls: number; totalTokens: number; credits: number }
    last24h:   { calls: number; promptTokens?: number; completionTokens?: number; totalTokens: number; credits: number; estCostUSD?: number }
    last7d?:   { calls: number; promptTokens: number; completionTokens: number; totalTokens: number; credits: number; estCostUSD: number }
    last30d?:  { calls: number; promptTokens: number; completionTokens: number; totalTokens: number; credits: number; estCostUSD: number }
    activeUsersInRange: number
    trend: Array<{ date: string; count: number; credits: number }>
    topConsumers: Array<{ userId: string; name: string; email: string; plan: string; calls: number; credits: number }>
  }
  // Access log — derivado de `sessions` do Better Auth (sem instrumentação extra).
  // Logout exato não existe; totalTimeMs é estimativa (sum updatedAt - createdAt).
  accessLog: {
    lifetime: { totalLogins: number; totalTimeMs: number; avgSessionMs: number }
    range:    { logins: number;     totalTimeMs: number; avgSessionMs: number }
    buckets:  { loginsToday: number; loginsLast7Days: number; loginsThisMonth: number }
    trend: Array<{ date: string; count: number }>
    topEngaged: Array<{
      userId: string
      name: string
      email: string
      plan: string
      totalTimeMs: number
      sessionCount: number
      lastLoginAt: string | null
    }>
    recentLogins: Array<{
      userId: string
      name: string
      email: string
      plan: string
      loginAt: string | null
      lastActivityAt: string | null
      active: boolean
    }>
  }
  revenue: {
    estimated: boolean
    source: "stripe" | "local"
    fetchedAt: string | null
    currency: string
    prices: { pro: number; plus: number; max: number }
    proPrice: number // legado — mantido pra back-compat
    mrr: number
    arr: number
    mrrByPlan: { pro: number; plus: number; max: number }
    activeSubscriptions: number
    activeByPlan: { pro: number; plus: number; max: number }
    trialing: number
    pastDue: number
    canceled: number
    byStatus: Record<string, number>
    byInterval: { month: number; year: number; week: number; day: number; other: number } | null
    newSubsInRange: number
    newSubsRevenue: number
    newProInRange: number // legado
    newProRevenue: number // legado
    endingSoon: number
    lifetimeCollectedByCurrency: Array<{ currency: string; amountCents: number; paidInvoices: number }> | null
    lifetimeCollectedFetchedAt: string | null
  }
  affiliateFinance: {
    commissionRateBps: number
    payoutTrackingConfigured: boolean
    withdrawals?: AdminAffiliateWithdrawalSummary | null
    byCurrency: Array<{
      currency: string
      referredRevenueCents: number
      earnedCommissionCents: number
      availableToWithdrawCents: number
      paidOutCents: number
      paidInvoiceCount: number
      creatorCount: number
    }>
  }
}

export type AdminAffiliateWithdrawalSummary = {
  enabled: boolean
  configured: boolean
  settings: AffiliateWithdrawalSettings
  pendingCount: number
  pendingAmountCents: number
  inFlightCount: number
  reservedCents: number
  completedCount: number
  completedWithdrawalsThisMonth: number
  paidOutGrossCents: number
  paidOutNetCents: number
  feesRecoveredCents: number
  feesRecoveredThisMonthCents: number
  monthlyActivePayoutAccounts: number
  estimatedMonthlyAccountCostCents: number
  estimatedPayoutFeesCents: number
  estimatedTotalStripeCostCents: number
  estimatedNetPlatformCostCents: number
  confirmedStripeFeesCents: number | null
  confirmedStripeFeeCount: number
  confirmedFeesSource: string
}

export type AffiliateWithdrawalSettings = {
  withdrawalsEnabled: boolean
  minimumWithdrawalCents: number
  affiliateFeeRateBps: number
  affiliateFeeFixedCents: number
  estimatedMonthlyActiveAccountCostCents: number
  estimatedPayoutFeeRateBps: number
  estimatedPayoutFeeFixedCents: number
}

export type AffiliateWithdrawalStatus = "pending_approval" | "approved_pending_payment" | "processing" | "paid" | "rejected" | "failed" | "canceled" | "returned"

export type AffiliateWithdrawalEntry = {
  id: string
  referenceCode: string
  amountCents: number
  feeCents: number
  netCents: number
  currency: string
  status: AffiliateWithdrawalStatus
  stripeFeeCents: number | null
  stripeFeeCurrency: string | null
  stripePayoutIntentId: string | null
  requestedAt: string
  approvedAt: string | null
  paidAt: string | null
  failureReason: string | null
  history?: Array<{ status: string; action: string; note: string | null; at: string }>
}

export async function fetchAdminOverview(opts?: { days?: number; from?: string; to?: string }): Promise<AdminOverview> {
  const params = new URLSearchParams()
  if (opts?.from && opts?.to) {
    params.set("from", opts.from)
    params.set("to", opts.to)
  } else if (opts?.days) {
    params.set("days", String(opts.days))
  }
  const qs = params.toString() ? `?${params.toString()}` : ""
  const res = await apiFetch(`${BASE_URL}/admin/overview${qs}`, { method: "GET" })
  if (!res.ok) throw new Error("Failed to load admin overview")
  return await res.json() as AdminOverview
}

// ===== Admin Users =====
export type AdminUserRow = {
  id: string
  email: string
  name: string
  firstName: string
  lastName: string
  username?: string             // local-part do email da plataforma (<username>@wecollably.com)
  platformEmail?: string        // endereço WeCollably completo para seleção no Email Center
  profilePhotoUrl?: string | null
  role: "Creator" | "Adm" | "Business"
  plan: PlanName
  planExpiresAt: string | null  // ISO — quando setado, plan expira nessa data
  planGrantedAt?: string | null // ISO — âncora do reset mensal (só users com grant)
  isGifted?: boolean             // true se o plano é grant do admin (não Stripe)
  emailVerified: boolean
  totalEmailsSent: number
  createdAt: string
}

export type AdminUsersResponse = {
  data: AdminUserRow[]
  page: number
  limit: number
  total: number
  totalPages: number
}

export async function listAdminUsers(params: {
  q?: string
  role?: "Creator" | "Adm" | "Business" | ""
  // "gifted" é filtro sintético — equivale a planGrantedAt!=null AND plan!=free.
  plan?: PlanName | "gifted" | ""
  page?: number
  limit?: number
  globalLoading?: boolean
} = {}): Promise<AdminUsersResponse> {
  const u = new URLSearchParams()
  if (params.q) u.set("q", params.q)
  if (params.role) u.set("role", params.role)
  if (params.plan) u.set("plan", params.plan)
  if (params.page) u.set("page", String(params.page))
  if (params.limit) u.set("limit", String(params.limit))
  const res = await apiFetch(`${BASE_URL}/admin/users?${u.toString()}`, { method: "GET", globalLoading: params.globalLoading ?? true })
  if (!res.ok) throw new Error("Failed to list users")
  return await res.json() as AdminUsersResponse
}

export type AdminTemplate = {
  id: string
  name: string
  title: string
  body: string
  type?: "initial" | "followup" | "opened_noreply"
  updatedAt?: string
  createdAt?: string
}
export type AdminFollowupTemplate = { id?: string; body: string }

export type AddressFields = {
  street?: string
  number?: string
  complement?: string
  neighborhood?: string
  state?: string
  zipCode?: string
}

export type AdminSocialAccount = {
  connected: boolean
  source: "manual" | "oauth" | null
  verified: boolean
  handle: string | null
  followers: number
  mediaCount: number
  engagementRate: number
  accountType: string | null
  platformVerified: boolean
  lastSyncedAt: string | null
  connectedAt: string | null
}

export type AdminAddressEntry = {
  // Todos os fields opcionais — editor admin cria entries vazias e admin
  // preenche conforme necessário. id só existe após persistir no backend.
  id?: string
  label?: string
  country?: string
  city?: string
  street?: string
  number?: string
  complement?: string
  neighborhood?: string
  state?: string
  zipCode?: string
  isPrimary?: boolean
}

export type AdminUserDetail = {
  user: AdminUserRow & {
    platformEmailAliases?: string[]
    platformEmailChangeCount?: number
    phone: string
    country: string
    city: string
    timezone: string
    address: AddressFields
    addresses: AdminAddressEntry[]
    birthday: string
    status: string
    totalFollowupEmailsSent: number
    emailUsage: { sent: number; monthKey: string | null }
    emailQuota: { limit: number; used: number; remaining: number; periodKey: string; resetAt: string }
    followupSettings: { enabled?: boolean; delayDays?: number; maxCount?: number; monthlyLimit?: number | null }
    followupTemplates: AdminFollowupTemplate[]
    templates: AdminTemplate[]
    aiCredits?: { limit: number; used: number; remaining: number; monthKey: string; resetAt: string }
    stripe?: {
      status: string | null
      currentPeriodStart: string | null
      currentPeriodEnd: string | null
      cancelAtPeriodEnd: boolean
      firstActiveAt: string | null
    }
    updatedAt: string
  }
  affiliate: {
    enabled: boolean
    commissionRateBps: number
    payouts: null | {
      enabled: boolean
      accountId: string | null
      country: string | null
      entityType: "individual" | "company" | null
      onboardingStatus: "not_started" | "pending" | "restricted" | "complete"
      updatedAt: string | null
      availableCents: number
      reservedCents: number
      paidOutCents: number
      paidCount: number
      history: AffiliateWithdrawalEntry[]
    }
    referralCode: string | null
    referralLink: string | null
    supportCodes: Array<{ id: string; code: string; label: string; active: boolean; createdAt: string }>
    pendingVisits: number
    totalReferrals: number
    activeReferrals: number
    cancelledReferrals: number
    confirmedPayments: number
    pendingCommissionPayments: number
    paymentVolumeByCurrency: Array<{ currency: string; amountCents: number }>
    commissionByCurrency: Array<{ currency: string; amountCents: number }>
    referredBy: null | {
      userId: string
      name: string
      email: string
      referralCode: string | null
      codeUsed: string
      status: "active" | "cancelled"
      source: "link" | "code" | "admin"
      claimedAt: string | null
      cancelledAt: string | null
      history: AffiliateReferralHistory[]
    }
    referrals: Array<{
      id: string
      userId: string
      name: string
      email: string
      referralCode: string | null
      codeUsed: string
      status: "active" | "cancelled"
      source: "link" | "code" | "admin"
      claimedAt: string | null
      cancelledAt: string | null
      history: AffiliateReferralHistory[]
    }>
  }
  stats: { conversations: number; outbound: number; inbound: number; templates: number }
  // Email validity stats — agregado dos Messages outbound do user.
  emailStats?: {
    outbound: number
    delivered: number
    bounced: number
    opened: number
    replied: number
  }
  // Todas as campanhas do user — admin escolhe via select no popup.
  campaigns?: Array<{
    id: string
    name: string
    status: "draft" | "active" | "paused" | "completed" | "archived"
    brandIds: string[]
    queueSize: number
    stats: { totalSent: number; totalReplied: number; totalOpened: number; lastSentAt: string | null }
    schedule: {
      sendDays: number[]
      sendHourStart: number
      sendHourEnd: number
      contactsPerWeek: number
      loopCooldownDays: number
    } | null
    followup: { enabled: boolean; delayDays: number; steps: number } | null
    openedNoreply: { enabled: boolean; delayDays: number } | null
    templateRulesCount: number
    createdAt: string
    launchedAt: string | null
    pausedAt: string | null
    completedAt: string | null
    events: Array<{
      kind: "created" | "launched" | "paused" | "resumed" | "completed" | "sent" | "reply" | "skipped" | "swapped" | "contact_paused" | "contact_resumed" | "contact_removed" | "contact_added" | "contacts_paused" | "contacts_resumed"
      text: string
      detail: string | null
      at: string
    }>
    recentEmails: Array<{
      id: string
      subject: string
      direction: "outbound" | "inbound"
      status: string | null
      toAddress: string
      fromAddress: string
      isFollowup: boolean
      opened: boolean
      createdAt: string
      brandId: string | null
      brandEmail: string | null
    }>
  }>
  // Access log — derivado das sessions do Better Auth (sem instrumentação extra).
  // logout exato não é registrado pelo BA; totalTimeMs é estimativa.
  accessLog?: {
    totalSessions: number
    activeSessions: number
    firstLoginAt: string | null
    lastLoginAt: string | null
    lastActivityAt: string | null
    totalTimeMs: number
    recent: Array<{
      loginAt: string | null
      lastActivityAt: string | null
      expiresAt: string | null
      active: boolean
      durationMs: number
    }>
  }
  // Counts de profile features (multi-address + socials connected/manual)
  profileCounts?: {
    addresses: number
    socials: {
      instagram: "none" | "manual" | "oauth"
      tiktok:    "none" | "manual" | "oauth"
      youtube:   "none" | "manual" | "oauth"
    }
  }
  // Social accounts (slim) — campos visíveis no admin
  socialAccounts?: {
    instagram: AdminSocialAccount | null
    tiktok:    AdminSocialAccount | null
    youtube:   AdminSocialAccount | null
  }
  appExperience?: {
    installSignals: number
    latestInstallSignalAt: string | null
    installations: Array<{
      platform: "ios" | "android" | "desktop" | "other"
      source: "appinstalled" | "standalone_launch"
      firstInstalledAt: string
      lastSeenAt: string
    }>
    activePushDevices: number
    pushPreferences: UserPushPreferences
    pushDevices: Array<{ platform: string; userAgent: string; createdAt: string; lastUsedAt: string | null }>
  }
  recentMessages: Array<{
    id: string
    subject: string
    to: string
    brandName: string
    status: string
    createdAt: string
  }>
  recentConversations: Array<{
    id: string
    brandId: string
    brandName: string
    subject: string
    status: string
    unreadCount: number
    lastMessageAt: string
    campaign: { id: string; name: string } | null
  }>
}

export type AffiliateReferralHistory = {
  action: "linked" | "code_assigned" | "admin_assigned" | "reassigned" | "restored" | "cancelled"
  fromReferrerUserId: string | null
  fromReferralCode: string | null
  toReferrerUserId: string | null
  toReferralCode: string | null
  performedByUserId: string
  at: string
}

export async function getAdminUser(id: string): Promise<AdminUserDetail> {
  const res = await apiFetch(`${BASE_URL}/admin/users/${id}`, { method: "GET" })
  if (!res.ok) throw new Error("Failed to load user")
  return await res.json() as AdminUserDetail
}

export type AdminUserActivityWindow = "7d" | "30d" | "60d" | "90d" | "all"
export type AdminUserActivity = {
  window: AdminUserActivityWindow
  conversations: number
  outbound: number
  replies: number
  followups: number
  inbound: number
  /** Internal platform inbox messages; these are included in sent/received, but excluded from creator email quota. */
  wecollab: number
}

export async function getAdminUserActivity(id: string, window: AdminUserActivityWindow): Promise<AdminUserActivity> {
  const query = new URLSearchParams({ window })
  const res = await apiFetch(`${BASE_URL}/admin/users/${encodeURIComponent(id)}/activity?${query}`, { method: "GET", globalLoading: false })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to load user activity")
  return data as AdminUserActivity
}

export async function adminUpdateUserPushPreferences(userId: string, preferences: UserPushPreferences): Promise<UserPushPreferences> {
  const res = await apiFetch(`${BASE_URL}/admin/users/${encodeURIComponent(userId)}/notification-preferences`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(preferences),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not update notification preferences")
  return data.preferences as UserPushPreferences
}

export async function adminUpdateAffiliateReferral(
  referredUserId: string,
  body: { action: "assign"; referrerUserId: string } | { action: "cancel" },
): Promise<{ ok: true; changed: boolean }> {
  const res = await apiFetch(`${BASE_URL}/admin/affiliate/referrals/${encodeURIComponent(referredUserId)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to update affiliate referral")
  return data as { ok: true; changed: boolean }
}

export async function adminUpdateAffiliateAccess(userId: string, enabled: boolean): Promise<void> {
  const res = await apiFetch(`${BASE_URL}/admin/users/${encodeURIComponent(userId)}/affiliate`, {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to update affiliate access")
}

export async function adminUpdateAffiliateCommissionRate(userId: string, commissionRateBps: number): Promise<void> {
  const res = await apiFetch(`${BASE_URL}/admin/users/${encodeURIComponent(userId)}/affiliate/commission-rate`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ commissionRateBps }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to update creator commission rate")
}

export async function adminSetAffiliateWithdrawalAccess(userId: string, enabled: boolean): Promise<void> {
  const res = await apiFetch(`${BASE_URL}/admin/users/${encodeURIComponent(userId)}/affiliate/withdrawals`, {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not update affiliate withdrawal access")
}

export async function updateAffiliateWithdrawalSettings(settings: Partial<AffiliateWithdrawalSettings>): Promise<AffiliateWithdrawalSettings> {
  const res = await apiFetch(`${BASE_URL}/admin/affiliate/withdrawals/settings`, {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(settings),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not update payout settings")
  return data.settings as AffiliateWithdrawalSettings
}

export type AdminAffiliateWithdrawal = AffiliateWithdrawalEntry & {
  userId: string
  userName: string
  userEmail: string
  userEnabled: boolean
  payoutAccountId: string
  notificationStatus: "pending" | "sent" | "failed"
  notificationError: string | null
}

export async function getAdminAffiliateWithdrawals(status = "all", page = 1, limit = 25): Promise<{
  data: AdminAffiliateWithdrawal[]
  settings: AffiliateWithdrawalSettings
  configured: boolean
  page: number
  limit: number
  total: number
  totalPages: number
}> {
  const query = new URLSearchParams({ status, page: String(page), limit: String(limit) })
  const res = await apiFetch(`${BASE_URL}/admin/affiliate/withdrawals?${query}`, { method: "GET", globalLoading: false })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not load withdrawal requests")
  return data
}

export async function adminDecideAffiliateWithdrawal(id: string, action: "approve" | "reject", note?: string): Promise<{ request: AffiliateWithdrawalEntry; stripeDashboardNote?: string; message?: string }> {
  const res = await apiFetch(`${BASE_URL}/admin/affiliate/withdrawals/${encodeURIComponent(id)}`, {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, note }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not update withdrawal request")
  return data
}

export async function adminRetryAffiliateWithdrawalNotification(id: string): Promise<void> {
  const res = await apiFetch(`${BASE_URL}/admin/affiliate/withdrawals/${encodeURIComponent(id)}/retry-notification`, { method: "POST" })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not resend withdrawal notification")
}

export async function adminCreateAffiliateSupportCode(userId: string, body: { code?: string; label?: string } = {}) {
  const res = await apiFetch(`${BASE_URL}/admin/users/${encodeURIComponent(userId)}/affiliate/codes`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to create supporter code")
  return data as { code: { id: string; code: string; label: string; active: boolean; createdAt: string } }
}

export async function adminUpdateAffiliateSupportCode(userId: string, codeId: string, body: { active?: boolean; label?: string }) {
  const res = await apiFetch(`${BASE_URL}/admin/users/${encodeURIComponent(userId)}/affiliate/codes/${encodeURIComponent(codeId)}`, {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to update supporter code")
  return data as { code: { id: string; code: string; label: string; active: boolean; createdAt: string } }
}

export type AdminConversationView = {
  conversation: ConversationDetail & { brandEmail: string | null }
  owner: { id: string; email: string; name: string } | null
  messages: ThreadMessage[]
}

export async function getAdminConversation(id: string): Promise<AdminConversationView> {
  const res = await apiFetch(`${BASE_URL}/admin/conversations/${id}`, { method: "GET" })
  if (!res.ok) throw new Error("Failed to load conversation")
  return await res.json() as AdminConversationView
}

// ===== Admin Emails =====
export type AdminEmailRow = {
  id: string
  direction: "outbound" | "inbound"
  status: string
  provider: string | null
  subject: string
  fromName: string
  fromAddress: string
  toAddress: string
  createdAt: string
  firstOpenAt: string | null
  openCount: number
  error: string | null
  isFollowup: boolean
  followupIndex: number | null
  conversationId: string
  user:  { id: string; email: string; name: string } | null
  brand: { id: string; name: string; imageUrl: string | null } | null
  campaign: { id: string; name: string } | null
}

export type AdminEmailsResponse = {
  data: AdminEmailRow[]
  page: number
  limit: number
  total: number
  totalPages: number
}

export type AdminEmailDetail = AdminEmailRow & {
  providerMsgId: string | null
  providerEvents: Array<{ type: string; at: string }>
  html: string
  text: string
  messageId: string | null
  inReplyTo: string | null
  references: string | null
  openEvents: Array<{ at: string; ip: string; ua: string }>
}

export async function listAdminEmails(params: {
  q?: string
  direction?: "outbound" | "inbound" | ""
  status?: string
  userId?: string
  brandId?: string
  from?: string
  to?: string
  page?: number
  limit?: number
} = {}): Promise<AdminEmailsResponse> {
  const u = new URLSearchParams()
  if (params.q)         u.set("q", params.q)
  if (params.direction) u.set("direction", params.direction)
  if (params.status)    u.set("status", params.status)
  if (params.userId)    u.set("userId", params.userId)
  if (params.brandId)   u.set("brandId", params.brandId)
  if (params.from)      u.set("from", params.from)
  if (params.to)        u.set("to", params.to)
  if (params.page)      u.set("page", String(params.page))
  if (params.limit)     u.set("limit", String(params.limit))
  const res = await apiFetch(`${BASE_URL}/admin/emails?${u.toString()}`, { method: "GET" })
  if (!res.ok) throw new Error("Failed to list emails")
  return await res.json() as AdminEmailsResponse
}

// ===== Admin: AI usage logs =====
export type AdminAiUsageLogRow = {
  id: string
  createdAt: string
  feature: "template_generate" | string
  provider: string
  model: string
  user: { id: string; email: string; name: string; plan: PlanName }
  inputPreview: string
  outputPreview: string
  tokens: { prompt: number; completion: number; total: number }
  credits: { cost: number; balanceAfter: number }
}

export type AdminAiUsageLogsResponse = {
  items: AdminAiUsageLogRow[]
  total: number
  page: number
  limit: number
  pages: number
}

export type AdminAiUsageLogDetail = {
  log: AdminAiUsageLogRow & {
    input: {
      prompt: string
      type: string | null
      tone: string | null
      length: string | null
      goal: string | null
      language: string | null
      format: string | null
      emoji: string | null
    }
    output: { name: string; subject: string; body: string }
    // Snapshot completo da chamada (admin debug). Pode vir null em logs antigos.
    raw: {
      request: {
        model: string
        temperature: number
        messages: Array<{ role: "system" | "user"; content: string }>
      }
      responseContent: string
    } | null
  }
}

export async function listAdminAiLogs(params: {
  search?: string
  userId?: string
  feature?: string
  /** "brand" = só template_generate com brandId; "generic" = sem brandId; "" = todos */
  scope?:   "brand" | "generic" | ""
  from?: string
  to?: string
  page?: number
  limit?: number
} = {}): Promise<AdminAiUsageLogsResponse> {
  const u = new URLSearchParams()
  if (params.search)  u.set("search", params.search)
  if (params.userId)  u.set("userId", params.userId)
  if (params.feature) u.set("feature", params.feature)
  if (params.scope)   u.set("scope", params.scope)
  if (params.from)    u.set("from", params.from)
  if (params.to)      u.set("to", params.to)
  if (params.page)    u.set("page", String(params.page))
  if (params.limit)   u.set("limit", String(params.limit))
  const res = await apiFetch(`${BASE_URL}/admin/ai-logs?${u.toString()}`, { method: "GET" })
  if (!res.ok) throw new Error("Failed to list AI logs")
  return await res.json() as AdminAiUsageLogsResponse
}

export async function getAdminAiLog(id: string): Promise<AdminAiUsageLogDetail> {
  const res = await apiFetch(`${BASE_URL}/admin/ai-logs/${id}`, { method: "GET" })
  if (!res.ok) throw new Error("Failed to load AI log")
  return await res.json() as AdminAiUsageLogDetail
}

// ===== Admin: get a campaign's queue + config for schedule simulation =====
export type AdminCampaignSchedule = {
  id: string
  userId: string
  name: string
  status: string
  createdAt: string
  launchedAt: string | null
  accountMonthlyEmailLimit: number
  campaignQuotaPct: number
  initialTemplateId: string
  schedule: {
    sendDays: number[]
    sendHourStart: number
    sendHourEnd: number
    contactsPerWeek: number
    loopCooldownDays: number
    startDate: string | null
  } | null
  followup: { enabled: boolean; delayDays: number; steps: number; templateIds: string[] } | null
  openedNoreply: { enabled: boolean; delayDays: number; templateId: string } | null
  queue: Array<{
    brandId: string
    brandName: string
    emails: string[]
    /** Status por email (replied / sent / pending / bounced). Vazio = pending. */
    emailStatus: Record<string, string>
  }>
}
export async function getAdminCampaignSchedule(id: string): Promise<{ campaign: AdminCampaignSchedule }> {
  const res = await apiFetch(`${BASE_URL}/admin/campaigns/${id}`, { method: "GET" })
  if (!res.ok) throw new Error("Failed to load campaign")
  return await res.json() as { campaign: AdminCampaignSchedule }
}

export type AdminCampaignSettingsPatch = {
  name?: string
  campaignQuotaPct?: number  // 0.1..1
  initialTemplateId?: string
  schedule?: Partial<{
    sendDays: number[]
    sendHourStart: number
    sendHourEnd: number
    contactsPerWeek: number
    loopCooldownDays: number
    startDate: string  // YYYY-MM-DD
  }>
  followup?: Partial<{ enabled: boolean; delayDays: number; templateIds: string[] }>
  openedNoreply?: Partial<{ enabled: boolean; delayDays: number; templateId: string }>
  queue?: Array<{ brandId: string; emails: string[] }>
}
export async function adminUpdateCampaign(id: string, body: AdminCampaignSettingsPatch): Promise<{ campaign: { id: string; status: string } }> {
  const res = await apiFetch(`${BASE_URL}/admin/campaigns/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to update campaign")
  return data as { campaign: { id: string; status: string } }
}

export type AdminCampaignActionKind = "start" | "pause" | "resume" | "complete" | "archive"
export async function adminCampaignAction(id: string, action: AdminCampaignActionKind): Promise<{ campaign: { id: string; status: string } }> {
  const res = await apiFetch(`${BASE_URL}/admin/campaigns/${id}/action`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const err: any = new Error(data?.error || "Action failed")
    err.code = data?.error
    throw err
  }
  return data as { campaign: { id: string; status: string } }
}

// Reabilita um email marcado como bounced — admin clica "Mark as active" na
// row vermelha do email list e o endpoint zera bouncedAt + bounceReason.
export async function adminClearBrandEmailBounce(brandId: string, email: string): Promise<{ ok: true; modified: number }> {
  const res = await apiFetch(`${BASE_URL}/admin/brands/${brandId}/emails/unbounce`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to clear bounce")
  return data as { ok: true; modified: number }
}

export async function getAdminEmail(id: string): Promise<AdminEmailDetail> {
  const res = await apiFetch(`${BASE_URL}/admin/emails/${id}`, { method: "GET" })
  if (!res.ok) throw new Error("Failed to load email")
  return await res.json() as AdminEmailDetail
}

export async function updateAdminUser(
  id: string,
  body: Partial<{
    firstName: string
    lastName: string
    username: string
    role: "Creator" | "Adm"
    plan: PlanName
    planExpiresAt: string | null  // ISO ou null pra remover expiração
    emailVerified: boolean
    phone: string
    country: string
    city: string
    address: Partial<AddressFields>
    addresses: Array<Partial<AdminAddressEntry>>
    followupSettings: { enabled?: boolean; delayDays?: number; maxCount?: number; monthlyLimit?: number | null }
    templates: AdminTemplate[]
    followupTemplates: AdminFollowupTemplate[]
    socialAccounts: Partial<Record<"instagram" | "tiktok" | "youtube", {
      handle?: string | null
      followers?: number
      mediaCount?: number
      engagementRate?: number
    }>>
  }>,
): Promise<{ ok: true; user: any }> {
  const res = await apiFetch(`${BASE_URL}/admin/users/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to update user")
  return data
}

export async function isAdmin(): Promise<boolean> {
  // Pós-migração better-auth: lê o role direto do /user/me (cookie-authed).
  // Antes batia em /auth/adm/brands que foi removido com o auth.controller legacy.
  const me = await fetchCurrentUser()
  return me?.role === "Adm"
}

// ===== Brands API =====
export type BrandEmail = {
  email: string
  firstname?: string
  pro?: boolean
  // Bounce tracking (populated pelo webhook de delivery events do Resend).
  // Bounced emails ficam só pra Admin (listBrands com includeBounced=true);
  // regular UI esconde via serializeBrand.
  bouncedAt?: string | null
  bounceCount?: number
  bounceReason?: string | null
  // Setado pelo webhook quando recebemos email.delivered. UI mostra como
  // "Verified · Last delivered [date]" — aparece pra TODOS (admin + creator).
  lastDeliveredAt?: string | null
}

export type BrandAiContext = {
  // O texto do contexto vive em `Brand.description` agora — aqui só metadado.
  fetchedAt?: string | null
  source?: "openai_web_search" | "manual" | null
}

export type Brand = {
  _id: string
  name: string
  nameLower?: string
  description: string
  tags: string[]
  emailList: BrandEmail[] | string[]
  imageUrl?: string
  /** Business cover image; `imageUrl` remains the business logo/avatar. */
  bannerUrl?: string
  isWeCollabBusinessBrand?: boolean
  createdAt?: string
  updatedAt?: string
  // Stats pré-computadas pra ranking + badges no card/popup.
  // score derivado de conv*0.5 + reply*2 + open*0.3.
  stats?: {
    conversationCount: number
    replyCount: number
    openCount: number
    score: number
    updatedAt?: string
  }
  // Web context cacheado (visível só no admin).
  aiContext?: BrandAiContext
}

export type ListBrandsParams = {
  q?: string
  tags?: string[]
  email?: string
  page?: number
  limit?: number
  sortBy?: "popular" | "replyRate" | "contacts" | "newest" | "name"
  tagsMode?: "any" | "all"
  // Admin-only: inclui emails com bouncedAt no payload pra UI poder mostrar
  // ícone de "email inválido" em vez de filtrar (comportamento normal).
  includeBounced?: boolean
  /** Evita bloquear a navegação quando a listagem é um dado secundário da página. */
  globalLoading?: boolean
}

export type ListBrandsResponse = {
  data: Brand[]
  page: number
  limit: number
  total: number
  totalPages: number
  // Score threshold pro badge "Popular" (top 10% dinâmico).
  // Brand com stats.score >= esse valor ganha o badge.
  popularThreshold?: number
}

export type AdminBrandEmailActivitySummary = {
  sentCount: number
  replyCount: number
}

export type AdminBrandEmailActivityEvent = {
  id: string
  conversationId: string
  direction: "outbound" | "inbound"
  fromAddress: string
  fromName: string
  toAddress: string
  subject: string
  status: string
  isFollowup: boolean
  createdAt: string
  creatorName: string
  creatorEmail: string
}

export type AdminBrandEmailActivityResponse = {
  brandId: string
  sentCount: number
  replyCount: number
  total: number
  page: number
  limit: number
  totalPages: number
  data: AdminBrandEmailActivityEvent[]
}

function qs(params: Record<string, any>) {
  const u = new URLSearchParams()
  Object.entries(params).forEach(([key, value]) => {
    if (value == null || value === "") return
    if (Array.isArray(value)) {
      if (key === "tags") u.set("tags", value.join(","))
      else value.forEach((item) => u.append(key, String(item)))
    } else {
      u.set(key, String(value))
    }
  })
  return u.toString()
}

// GET /brands/tags — distinct tags com count, ordenado por contagem desc
export type BrandTagCount = { id: string; amount: number }
export async function listBrandTags(opts?: { q?: string; top?: number }): Promise<BrandTagCount[]> {
  const u = new URLSearchParams()
  if (opts?.q)   u.set("q", opts.q)
  if (opts?.top) u.set("top", String(opts.top))
  const res = await apiFetch(`${BASE_URL}/brands/tags?${u.toString()}`, { method: "GET" })
  if (!res.ok) throw new Error("Failed to load tags")
  const data = await res.json().catch(() => ({}))
  return Array.isArray(data?.data) ? (data.data as BrandTagCount[]) : []
}

// GET /brands
export async function listBrands(params: ListBrandsParams = {}): Promise<ListBrandsResponse> {
  const query = qs({
    q: params.q?.trim(),
    tags: params.tags ?? [],
    email: params.email,
    page: params.page ?? 1,
    limit: params.limit,
    sortBy: params.sortBy,
    tagsMode: params.tagsMode,
    includeBounced: params.includeBounced ? "true" : undefined,
  })

  const res = await apiFetch(`${BASE_URL}/brands?${query}`, { globalLoading: params.globalLoading ?? true })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to list brands")
  return data as ListBrandsResponse
}

/** Admin-only all-time send/reply totals for the visible brand list. */
export async function getAdminBrandEmailActivitySummaries(ids: string[]): Promise<Record<string, AdminBrandEmailActivitySummary>> {
  if (!ids.length) return {}
  const query = new URLSearchParams({ ids: ids.join(",") })
  const res = await apiFetch(`${BASE_URL}/admin/brands/email-activity-summary?${query}`, { method: "GET", globalLoading: false })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to load brand email activity")
  return (data?.data || {}) as Record<string, AdminBrandEmailActivitySummary>
}

/** Admin-only paginated email activity log for one brand. */
export async function getAdminBrandEmailActivity(
  id: string,
  params: { page?: number; limit?: number } = {},
): Promise<AdminBrandEmailActivityResponse> {
  const query = new URLSearchParams({
    page: String(params.page ?? 1),
    limit: String(params.limit ?? 10),
  })
  const res = await apiFetch(`${BASE_URL}/admin/brands/${encodeURIComponent(id)}/email-activity?${query}`, { method: "GET", globalLoading: false })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to load brand email activity")
  return data as AdminBrandEmailActivityResponse
}

// GET /brands/:id
export async function getBrand(id: string, options: { globalLoading?: boolean } = {}): Promise<Brand> {
  const res = await apiFetch(`${BASE_URL}/brands/${id}`, { globalLoading: options.globalLoading ?? true })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to get brand")
  return data as Brand
}

// POST /brands (Admin)
export async function createBrand(payload: {
  name: string
  description: string
  tags: [string, string]
  emailList?: BrandEmail[]
}): Promise<Brand> {
  const res = await apiFetch(`${BASE_URL}/brands`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ...payload,
      emailList: (payload.emailList ?? []).map(e => ({
        email: e.email.trim(),
        firstname: e.firstname?.trim() || undefined,
        pro: !!e.pro,
      })),
    }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to create brand")
  return data as Brand
}

// PUT /brands/:id (Admin)
export async function updateBrand(
  id: string,
  payload: Partial<{ name: string; description: string; tags: [string, string]; emailList: BrandEmail[] }>
): Promise<Brand> {
  const res = await apiFetch(`${BASE_URL}/brands/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(
      payload.emailList
        ? {
            ...payload,
            emailList: payload.emailList.map(e => ({
              email: e.email.trim(),
              firstname: e.firstname?.trim() || undefined,
              pro: !!e.pro,
            })),
          }
        : payload
    ),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to update brand")
  return data as Brand
}

// DELETE /brands/:id (Admin)
export async function deleteBrand(id: string): Promise<{ ok: true }> {
  const res = await apiFetch(`${BASE_URL}/brands/${id}`, {
    method: "DELETE",
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to delete brand")
  return data as { ok: true }
}

// POST /brands/:id (Admin)
export async function uploadBrandImage(id: string, file: File): Promise<Brand> {
  const form = new FormData()
  form.append("image", file)

  const res = await apiFetch(`${BASE_URL}/brands/${id}/image`, {
    method: "POST",
    // NÃO põe Content-Type manualmente aqui, deixa o browser setar boundary do multipart
    body: form,
  })

  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to upload image")
  return data as Brand
}

/** Admin-only: força refresh do contexto AI (web search). Sobrescreve `description`. */
export async function refreshBrandAiContext(id: string): Promise<{ description: string; aiContext: BrandAiContext | null }> {
  const res = await apiFetch(`${BASE_URL}/brands/${id}/ai-context/refresh`, {
    method: "POST",
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const err: any = new Error(data?.message || data?.error || "Failed to refresh AI context")
    err.code = data?.error
    err.description = data?.description ?? null
    err.aiContext   = data?.aiContext   ?? null
    throw err
  }
  return {
    description: String(data?.description ?? ""),
    aiContext:   (data?.aiContext as BrandAiContext) ?? null,
  }
}

/** Admin-only: preview pra brand AINDA não salva. Retorna o summary sem persistir. */
export async function previewBrandAiContext(args: { name: string; tags?: string[] }): Promise<string> {
  const res = await apiFetch(`${BASE_URL}/brands/preview-ai-context`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(args),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const err: any = new Error(data?.message || data?.error || "Failed to fetch AI context")
    err.code = data?.error
    throw err
  }
  return String(data?.summary ?? "")
}

// ===== Users =====
export type UserRow = { id: string; name: string; email?: string }

export type UsersPage = {
  items: UserRow[]
  page: number
  pages: number
  total: number
  limit: number
  hasPrev: boolean
  hasNext: boolean
}

export async function listUsers(
  params: { page?: number; limit?: number; q?: string } = {}
): Promise<UsersPage> {
  const qsp = new URLSearchParams({
    page: String(params.page ?? 1),
    limit: String(params.limit ?? 20),
  })
  const q = params.q?.trim()
  if (q) qsp.set("q", q)

  const res = await apiFetch(`${BASE_URL}/user/users-list?${qsp.toString()}`, {
    method: "GET",
    headers: { "Content-Type": "application/json" },
  })

  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to load users")
  return data as UsersPage
}

// ===== Gmail search =====
// export type GmailSenderSubject = { id: string; subject: string; date: string } // ISO
// export type GmailSearchItem = {
//   contactEmail: string
//   displayName?: string
//   subjects: { id: string; subject: string; date: string }[]
//   latestDate?: string
//   totalFromCount: number
//   sourceLabels?: string[]
// }

// export type GmailSearchResponse = {
//   items: GmailSearchItem[]
//   page: number
//   limit: number
//   hasNext: boolean
//   totalUniqueSenders: number
//   scanned: { messages: number; pages: number }
// }

// // Agora aceita vários filtros combinados
// export async function searchEmailsApi(params?: {
//   userId?: string
//   months?: number
//   page?: number
//   limit?: number
//   per?: number

//   queryText?: string         // texto livre estilo Gmail
//   dateFrom?: string          // "2025-01-01"
//   dateTo?: string            // "2025-01-31"
//   labels?: string[]          // ["INBOX","SENT"] etc.
// }): Promise<GmailSearchResponse> {
//   const token = localStorage.getItem("accessToken")
//   if (!token) throw new Error("Not authenticated")

//   const qsp = new URLSearchParams()

//   if (params?.userId)   qsp.set("userId", params.userId)
//   if (params?.months)   qsp.set("months", String(params.months))
//   if (params?.page)     qsp.set("page",   String(params.page))
//   if (params?.limit)    qsp.set("limit",  String(params.limit))
//   if (params?.per)      qsp.set("per",    String(params.per))

//   if (params?.queryText && params.queryText.trim()) {
//     qsp.set("query", params.queryText.trim())
//   }
//   if (params?.dateFrom) qsp.set("dateFrom", params.dateFrom)
//   if (params?.dateTo)   qsp.set("dateTo",   params.dateTo)

//   if (params?.labels && params.labels.length > 0) {
//     params.labels.forEach(l => {
//       qsp.append("labels", l)
//     })
//   }

//   const res = await apiFetch(`${BASE_URL}/gmail/search?${qsp.toString()}`, {
//     method: "GET",
//     headers: {
//       "Content-Type": "application/json",
//       Authorization: `Bearer ${token}`,
//     },
//   })

//   const data = await res.json().catch(() => ({}))
//   if (!res.ok) throw new Error(data?.error || "Failed to search emails")
//   return data as GmailSearchResponse
// }

// ===== Email =====
export type FollowupConfig = {
  enabled: boolean
  delayDays: number
  templateIds: string[]  // ordem importa: [0] = FU#1, [1] = FU#2, ...
  messages?: Array<{ mode: "manual" | "template"; templateId?: string; body?: string }>
}

export type OutreachOpenedNoreplyConfig = {
  enabled: boolean
  delayDays: number
  mode: "manual" | "template"
  templateId?: string
  body?: string
}

export type SendBrandEmailsPayload = {
  brandId: string
  emails: string[]
  template: {
    title: string
    body: string
  }
  followup?: FollowupConfig
  openedNoreply?: OutreachOpenedNoreplyConfig
}

export type TemplateAttachment = { filename: string; contentType?: string; content: string; size?: number }
export type EmailDraft = {
  id: string
  kind?: "custom" | "brand"
  brandId?: string
  brandName?: string
  recipients: string[]
  recipientText: string
  subject: string
  html: string
  attachments: TemplateAttachment[]
  updatedAt: string
}

export async function listEmailDrafts() {
  const res = await apiFetch(`${BASE_URL}/outreach/drafts`, { headers: authHeaders() })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to load drafts")
  return data as { drafts: EmailDraft[] }
}

export async function saveEmailDraft(payload: Omit<EmailDraft, "id" | "updatedAt"> & { id?: string }) {
  const res = await apiFetch(`${BASE_URL}/outreach/drafts`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: JSON.stringify(payload),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to save draft")
  return data as { draft: EmailDraft }
}

export async function deleteEmailDraft(id: string) {
  const res = await apiFetch(`${BASE_URL}/outreach/drafts/${id}`, {
    method: "DELETE",
    headers: authHeaders(),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to delete draft")
  return data as { ok: true }
}

/**
 * Compose manual no Inbox — envia pra um ou mais destinatários arbitrários,
 * sem brand catálogo, sem cooldown, sem follow-ups. Cada destinatário conta
 * na quota mensal e cria uma conversation própria.
 * Resposta: { ok, sent, failed[], conversationIds[], user? }.
 */
export async function sendCustomEmail(payload: {
  toEmails: string[]
  subject: string
  html: string
  text?: string
  attachments?: TemplateAttachment[]
}): Promise<{
  ok: true
  sent: number
  failed: Array<{ email: string; error: string }>
  conversationIds: string[]
  user?: FullUser
}> {
  const res = await apiFetch(`${BASE_URL}/outreach/send-custom`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const code = data?.error || "send_failed"
    throw new Error(code)
  }
  return data
}

export async function sendBrandEmails(payload: SendBrandEmailsPayload & { attachments?: TemplateAttachment[] }) {
  const token = localStorage.getItem("accessToken")

  // Caminho novo (Resend-based). Mapeia o shape antigo (template.title/body) pro novo
  // (subject/html) sem mudar a API que o BrandPopup consome.
  const res = await apiFetch(`${BASE_URL}/outreach/send-batch`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({
      brandId:     payload.brandId,
      brandEmails: payload.emails,
      subject:     payload.template.title,
      html:        payload.template.body,
      ...(payload.attachments && payload.attachments.length > 0 ? { attachments: payload.attachments } : {}),
      ...(payload.followup ? { followup: payload.followup } : {}),
      ...(payload.openedNoreply ? { openedNoreply: payload.openedNoreply } : {}),
    }),
  })

  if (!res.ok) {
    const text = await res.text().catch(() => "")
    throw new Error(text || `Send failed (${res.status})`)
  }

  const result = await res.json() as {
    ok: boolean
    sent: number
    failed: { email: string; error: string; nextAllowedAt?: string; remainingMs?: number; cooldownHours?: number }[]
    conversationIds?: string[]
    user?: any
  }

  if (result?.user) {
    localStorage.setItem("user", JSON.stringify(result.user))
  } else if (result?.ok && result.sent > 0 && token) {
    try {
      const r2 = await apiFetch(`${BASE_URL}/user/me`, {
        method: "GET",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      })
      if (r2.ok) {
        const d2 = await r2.json().catch(() => ({}))
        if (d2?.user) localStorage.setItem("user", JSON.stringify(d2.user))
      }
    } catch {}
  }

  return result
}

// ===== Manual-send cooldown (anti-spam) =====
export type ManualCooldownStatus = {
  email: string
  allowed: boolean
  lastSentAt: string | null
  lastReplyAt: string | null
  nextAllowedAt: string | null
  remainingMs: number
  cooldownHours: number
}

export async function fetchManualCooldown(emails: string[]): Promise<ManualCooldownStatus[]> {
  const clean = [...new Set(emails.map(e => String(e || "").trim().toLowerCase()).filter(Boolean))]
  if (clean.length === 0) return []
  const qs = new URLSearchParams({ emails: clean.join(",") }).toString()
  const res = await apiFetch(`${BASE_URL}/outreach/cooldown?${qs}`, { method: "GET", globalLoading: false })
  if (!res.ok) throw new Error("Failed to fetch cooldown")
  const data = await res.json().catch(() => ({ data: [] }))
  return Array.isArray(data?.data) ? data.data : []
}

// ===== Billing (Stripe) =====

export async function getAffiliateLink(): Promise<{ link: string }> {
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), 15_000)
  try {
    const res = await apiFetch(`${API_ORIGIN}/affiliate/link`, { method: "GET", signal: controller.signal })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data?.error || "Failed to load affiliate link")
    return data as { link: string }
  } catch (error: any) {
    if (controller.signal.aborted) throw new Error("Loading the affiliate link timed out. Please retry.")
    throw error
  } finally {
    window.clearTimeout(timeout)
  }
}

export type AffiliateCodesResponse = {
  enabled: boolean
  codes: Array<{ code: string; label: string; createdAt: string }>
}

export async function getAffiliateCodes(): Promise<AffiliateCodesResponse> {
  const res = await apiFetch(`${API_ORIGIN}/affiliate/codes`, { method: "GET", globalLoading: false })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to load supporter codes")
  return data as AffiliateCodesResponse
}

export type AffiliateTierStats = {
  activePaidAffiliates: number
  paidAffiliateCount: number
  expiringInSevenDays: number
  cycleDays: number
  pendingCodeSupporterCount: number
  pendingCodeSupporters: Array<{
    id: string
    name: string
    email: string
    code: string
    attributedAt: string
  }>
}

export async function getAffiliateTierStats(): Promise<AffiliateTierStats> {
  const res = await apiFetch(`${API_ORIGIN}/affiliate/tiers`, { method: "GET", globalLoading: false })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to load affiliate milestones")
  return data as AffiliateTierStats
}

export type AffiliateReferralRecord = {
  id: string
  name: string
  email: string
  joinedAt: string | null
  status: "Active" | "Pending" | "Cancelled"
  plan: string
  source: "link" | "code" | "admin"
  lastPaymentAt: string | null
  lastPaymentCents: number
  lastCommissionCents: number
  currency: string
  paymentCount: number
  totalCommissionCents: number
}

export type AffiliateReferralActivity = {
  id: string
  referredUserId: string
  name: string
  email: string
  action: "joined" | "payment_confirmed" | "cancelled" | "support_changed" | "returned" | "code_updated"
  title: string
  at: string
  code?: string | null
  amountPaidCents?: number
  commissionAmountCents?: number
  currency?: string
}

export type AffiliateReferralsResponse = {
  referrals: AffiliateReferralRecord[]
  activity: AffiliateReferralActivity[]
  counts: { All: number; Active: number; Pending: number; Cancelled: number }
  page: number
  limit: number
  total: number
  totalPages: number
}

export async function getAffiliateReferrals(
  page = 1,
  limit = 10,
  status: "All" | "Active" | "Pending" | "Cancelled" = "All",
): Promise<AffiliateReferralsResponse> {
  const qs = new URLSearchParams({ page: String(page), limit: String(limit), status })
  const res = await apiFetch(`${API_ORIGIN}/affiliate/referrals?${qs.toString()}`, { method: "GET", globalLoading: false })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to load affiliate referrals")
  return data as AffiliateReferralsResponse
}

export type AffiliateSupportState = {
  canChange: boolean
  pendingSince: string | null
  lastPaymentAt: string | null
  current: null | { referrerUserId: string; name: string; code: string; source: "link" | "code" | "admin"; status: "active" | "cancelled" }
}

export async function getAffiliateSupport(): Promise<AffiliateSupportState> {
  const res = await apiFetch(`${API_ORIGIN}/affiliate/support`, { method: "GET", globalLoading: false })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to load supporter settings")
  return data as AffiliateSupportState
}

export async function applyAffiliateSupportCode(code: string): Promise<{ ok: true; changed: boolean }> {
  const res = await apiFetch(`${API_ORIGIN}/affiliate/support`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }), globalLoading: false,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    if (res.status === 404) throw new Error("That supporter code was not found or is no longer active.")
    if (data?.error === "self_referral_not_allowed") throw new Error("You can’t support yourself with a code registered to your account.")
    throw new Error(data?.error || "Could not apply supporter code")
  }
  return data as { ok: true; changed: boolean }
}

export async function trackAffiliateSupportCodeBeforeSignup(code: string): Promise<void> {
  const res = await apiFetch(`${API_ORIGIN}/affiliate/track-code`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }), globalLoading: false,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    if (res.status === 404) throw new Error("That supporter code was not found or is no longer active.")
    throw new Error(data?.error || "Could not apply supporter code")
  }
}

export type AffiliatePaymentEntry = {
  id: string
  referredUserId: string
  referredName: string
  referredEmail: string
  stripeInvoiceId: string
  referralCode?: string | null
  amountPaidCents: number
  currency: string
  paidAt: string
  billingReason: string | null
  commissionRateBps: number | null
  commissionAmountCents: number | null
}

export type AffiliatePaymentsResponse = {
  data: AffiliatePaymentEntry[]
  commissionRateBps: number
  minimumPayoutCents: number
  commissionTotalsByCurrency: Array<{ currency: string; amountCents: number }>
  page: number
  limit: number
  total: number
  totalPages: number
}

export async function getAffiliatePayments(page = 1, limit = 10): Promise<AffiliatePaymentsResponse> {
  const qs = new URLSearchParams({ page: String(page), limit: String(limit) })
  const res = await apiFetch(`${API_ORIGIN}/affiliate/payments?${qs.toString()}`, { method: "GET", globalLoading: false })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to load payment history")
  return data as AffiliatePaymentsResponse
}

export type MyAffiliateWithdrawals = {
  enabled: boolean
  globalEnabled: boolean
  userEnabled: boolean
  locked: boolean
  supportEmail: string
  settings: AffiliateWithdrawalSettings
  provider: "stripe_global_payouts"
  configured: boolean
  onboarding: {
    status: "not_started" | "pending" | "restricted" | "complete"
    country: string | null
    entityType: "individual" | "company" | null
    configuredAt: string | null
  }
  earnedCents: number
  reservedCents: number
  paidOutCents: number
  availableCents: number
  paidCount: number
  requests: AffiliateWithdrawalEntry[]
}

export async function getMyAffiliateWithdrawals(): Promise<MyAffiliateWithdrawals> {
  const res = await apiFetch(`${API_ORIGIN}/affiliate/withdrawals`, { method: "GET", globalLoading: false })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not load payout information")
  return data as MyAffiliateWithdrawals
}

export async function createAffiliatePayoutOnboardingLink(country: string, entityType: "individual" | "company"): Promise<{ url: string }> {
  const res = await apiFetch(`${API_ORIGIN}/affiliate/withdrawals/onboarding`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ country, entityType }), globalLoading: false,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not open secure Stripe payout setup")
  return data
}

export async function requestAffiliateWithdrawal(amountCents: number, idempotencyKey: string): Promise<{ request: AffiliateWithdrawalEntry; notificationSent?: boolean }> {
  const res = await apiFetch(`${API_ORIGIN}/affiliate/withdrawals/request`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
    body: JSON.stringify({ amountCents }),
    globalLoading: false,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not submit withdrawal request")
  return data
}

export async function trackAffiliateClick(code: string, refreshExisting = false): Promise<void> {
  const res = await apiFetch(`${API_ORIGIN}/affiliate/track`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code, ...(refreshExisting ? { refreshExisting: true } : {}) }),
    globalLoading: false,
  })
  if (!res.ok) throw new Error("Failed to register affiliate visit")
}

/** Inicia checkout do Stripe pra qualquer tier pago. Redireciona pra Stripe. */
export async function createCheckoutSession(plan: "pro" | "plus" | "max") {
  const token = localStorage.getItem("accessToken") || undefined
  const res = await apiFetch(`${BASE_URL}/billing/checkout`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ plan }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || !data?.url) {
    throw new Error(data?.error || "Failed to create checkout session")
  }
  sessionStorage.setItem("awaitStripeReturn", "1")
  window.location.href = data.url
}

/** @deprecated — usar createCheckoutSession("plus"). Mantido pra compat. */
export async function createProCheckoutSession() {
  return createCheckoutSession("plus")
}

// Abrir portal do cliente (gerenciar cartão/cancelar/reativar)
export async function openBillingPortal() {
  const token = localStorage.getItem("accessToken") || undefined

  const res = await apiFetch(`${BASE_URL}/billing/portal`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({}),
  })

  const data = await res.json().catch(() => ({}))
  if (!res.ok || !data?.url) {
    throw new Error(data?.error || "Failed to create portal session")
  }

  window.location.href = data.url
}

// Obter informações de billing (plano, status, pago até, próxima cobrança)
export async function getBillingInfo(): Promise<BillingInfo> {
  const token = localStorage.getItem("accessToken") || undefined

  const res = await apiFetch(`${BASE_URL}/billing/me`, {
    method: "GET",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  })

  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new Error(data?.error || "Failed to fetch billing info")
  }
  return data as BillingInfo
}

// (Opcional) Cancelar assinatura ao final do período
export async function cancelAtPeriodEnd() {
  const token = localStorage.getItem("accessToken") || undefined

  const res = await apiFetch(`${BASE_URL}/billing/cancel-at-period-end`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({}),
  })

  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new Error(data?.error || "Failed to cancel at period end")
  }
  return data // { ok: true }
}

// ===== Support: brand suggestion =====
export async function sendBrandSuggestion(payload: {
  brandName: string
  website?: string
  contactEmail?: string
  notes?: string
}) {
  const token = localStorage.getItem("accessToken") || ""
  const res = await apiFetch(`${API_ORIGIN}/support/brand-suggestion`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(payload),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to send suggestion")
  return data as { ok: true }
}

// ===================================================
// Inbox (Conversation/Message)
// ===================================================
export type ConversationListItem = {
  id: string
  brandId: string | null
  brandName: string
  brandImageUrl: string | null
  brandEmail: string | null
  subject: string
  status: "open" | "replied" | "archived" | "closed"
  unreadCount: number
  lastMessageAt: string
  lastDirection: "outbound" | "inbound" | null
  lastPreview: string
  followupIndex: number
  followupMax: number
  nextFollowupAt: string | null
  deletedAt: string | null
  // Último outbound aberto dentro da conversa (pixel transparente no email)
  lastOutboundOpenedAt: string | null
  lastOutboundOpenCount: number
  // True se alguma message da thread tem anexo (metadata-only)
  hasAttachments: boolean
  categoryId: string | null
}

export type InboxCategory = { id: string; name: string; color: string; icon: "tag" | "calendar" | "gift" | "briefcase" }

export type ConversationDetail = {
  id: string
  brandId: string | null
  categoryId: string | null
  brandName: string
  brandImageUrl: string | null
  brandTags: string[]
  brandEmail: string | null
  subject: string
  status: "open" | "replied" | "archived" | "closed"
  unreadCount: number
  lastMessageAt: string
  followupIndex: number
  followupMax: number
  followupDelayDays: number | null
  nextFollowupAt: string | null
  stopReason: string | null
}

export type ThreadMessage = {
  id: string
  direction: "outbound" | "inbound"
  fromName: string
  fromAddress: string | null // null pra inbound (marca real protegida)
  subject: string
  html: string
  text: string
  status: string
  createdAt: string
  isFollowup: boolean
  followupIndex: number | null
  firstOpenAt: string | null
  openCount: number
  error: string | null
  attachments: Array<{ idx: number; filename: string; size: number; contentType: string; downloadable: boolean }>
}

function authHeaders(): Record<string, string> {
  const token = localStorage.getItem("accessToken") || ""
  return token ? { Authorization: `Bearer ${token}` } : {}
}

export async function listConversations(opts?: {
  status?: string
  trash?: boolean
  limit?: number
  page?: number
  before?: string
  beforeId?: string
  includeTotalUnread?: boolean
  dateFrom?: string
  dateTo?: string
  sender?: string
  unreadOnly?: boolean
  attachmentsOnly?: boolean
  followupOnly?: boolean
  coldOnly?: boolean
  categoryId?: string
  globalLoading?: boolean
}) {
  const qs = new URLSearchParams()
  if (opts?.status) qs.set("status", opts.status)
  if (opts?.trash)  qs.set("trash", "true")
  if (opts?.dateFrom) qs.set("dateFrom", opts.dateFrom)
  if (opts?.dateTo) qs.set("dateTo", opts.dateTo)
  if (opts?.sender) qs.set("sender", opts.sender)
  if (opts?.unreadOnly) qs.set("unreadOnly", "true")
  if (opts?.attachmentsOnly) qs.set("attachmentsOnly", "true")
  if (opts?.followupOnly) qs.set("followupOnly", "true")
  if (opts?.coldOnly) qs.set("coldOnly", "true")
  if (opts?.categoryId) qs.set("categoryId", opts.categoryId)
  if (opts?.limit)  qs.set("limit", String(opts.limit))
  if (opts?.page) qs.set("page", String(opts.page))
  if (opts?.before) qs.set("before", opts.before)
  if (opts?.beforeId) qs.set("beforeId", opts.beforeId)
  if (opts?.includeTotalUnread === false) qs.set("includeTotalUnread", "false")
  const res = await apiFetch(`${API_ORIGIN}/inbox/conversations?${qs.toString()}`, {
    headers: { ...authHeaders() },
    globalLoading: opts?.globalLoading ?? true,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to load conversations")
  return data as {
    items: ConversationListItem[]
    total: number
    hasMore: boolean
    nextCursor: { before: string; beforeId: string } | null
    totalUnread: number
  }
}

export type InboxSummary = {
  total: number
  received: number
  sent: number
  followups: number
  campaign: number
  unread: number
  thisWeek: number
}

export async function getInboxSummary(scope: "active" | "archived" | "trash", refresh = false) {
  const qs = new URLSearchParams({ scope })
  if (refresh) qs.set("refresh", "true")
  const res = await apiFetch(`${API_ORIGIN}/inbox/summary?${qs.toString()}`, {
    headers: { ...authHeaders() },
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to load inbox summary")
  return data as { summary: InboxSummary | null; computedAt: string | null; stale: boolean }
}

export async function trashConversation(id: string) {
  const res = await apiFetch(`${API_ORIGIN}/inbox/conversations/${id}/trash`, {
    method: "POST", headers: { ...authHeaders() },
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to move to trash")
  return data as { ok: true }
}
export async function restoreConversation(id: string) {
  const res = await apiFetch(`${API_ORIGIN}/inbox/conversations/${id}/restore`, {
    method: "POST", headers: { ...authHeaders() },
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to restore")
  return data as { ok: true }
}
export async function deleteConversationForever(id: string) {
  const res = await apiFetch(`${API_ORIGIN}/inbox/conversations/${id}`, {
    method: "DELETE", headers: { ...authHeaders() },
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to delete")
  return data as { ok: true }
}

/** URL absoluta pra download de anexo. Inclui o accessToken como query param
 *  porque <a download> não envia headers — backend tem que aceitar token via query
 *  ou cookie. Simplificação: deixa o usuário clicar no link autenticado via cookie
 *  da sessão (mesma origem) ou via a função fetchAttachmentBlob abaixo. */
export function attachmentDownloadUrl(messageId: string, idx: number): string {
  return `${API_ORIGIN}/inbox/messages/${messageId}/attachments/${idx}/download`
}

/** Baixa o anexo via fetch (com Authorization header) e dispara save-as no browser.
 *  Usar isso em vez de <a href> simples pra preservar JWT auth. */
export async function downloadAttachment(messageId: string, idx: number, filename: string) {
  const res = await apiFetch(attachmentDownloadUrl(messageId, idx))
  if (!res.ok) throw new Error("Failed to download attachment")
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export async function getConversation(id: string) {
  const res = await apiFetch(`${API_ORIGIN}/inbox/conversations/${id}`, {
    headers: { ...authHeaders() },
    globalLoading: false,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to load conversation")
  return data as { conversation: ConversationDetail; messages: ThreadMessage[] }
}

export async function markConversationRead(id: string) {
  const res = await apiFetch(`${API_ORIGIN}/inbox/conversations/${id}/read`, {
    method: "POST",
    headers: { ...authHeaders() },
    globalLoading: false,
  })
  if (!res.ok) throw new Error("Failed to mark read")
  return true
}

export async function archiveConversation(id: string, archived: boolean) {
  const res = await apiFetch(`${API_ORIGIN}/inbox/conversations/${id}/archive`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: JSON.stringify({ archived }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to archive")
  return data as { ok: true; status: string }
}

export async function listInboxCategories(options: { globalLoading?: boolean } = {}) {
  const res = await apiFetch(`${API_ORIGIN}/inbox/categories`, { headers: { ...authHeaders() }, globalLoading: options.globalLoading ?? true })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to load categories")
  return data as { categories: InboxCategory[] }
}

export async function createInboxCategory(name: string, color: string, icon: InboxCategory["icon"] = "tag") {
  const res = await apiFetch(`${API_ORIGIN}/inbox/categories`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: JSON.stringify({ name, color, icon }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to create category")
  return data as { category: InboxCategory }
}

export async function updateInboxCategory(id: string, name: string, color: string, icon: InboxCategory["icon"]) {
  const res = await apiFetch(`${API_ORIGIN}/inbox/categories/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: JSON.stringify({ name, color, icon }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to update category")
  return data as { category: InboxCategory }
}

export async function deleteInboxCategory(id: string) {
  const res = await apiFetch(`${API_ORIGIN}/inbox/categories/${id}`, {
    method: "DELETE",
    headers: { ...authHeaders() },
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to delete category")
  return data as { ok: true }
}

export async function setConversationCategory(id: string, categoryId: string | null) {
  const res = await apiFetch(`${API_ORIGIN}/inbox/conversations/${id}/category`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: JSON.stringify({ categoryId }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to update category")
  return data as { ok: true; categoryId: string | null }
}

export async function bulkConversations(ids: string[], action: "archive" | "trash" | "category", categoryId?: string | null) {
  const res = await apiFetch(`${API_ORIGIN}/inbox/conversations/bulk`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: JSON.stringify({ ids, action, ...(action === "category" ? { categoryId } : {}) }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to update conversations")
  return data as { ok: true; modifiedCount: number }
}

export async function pauseFollowup(id: string) {
  const res = await apiFetch(`${API_ORIGIN}/inbox/conversations/${id}/followup-pause`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders() },
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to pause follow-ups")
  return data as { ok: true }
}

export async function pauseAllFollowups() {
  const res = await apiFetch(`${API_ORIGIN}/inbox/followup-pause-all`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders() },
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to pause all follow-ups")
  return data as { ok: true; paused: number }
}

export async function resumeFollowup(id: string) {
  const res = await apiFetch(`${API_ORIGIN}/inbox/conversations/${id}/followup-resume`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders() },
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to resume follow-ups")
  return data as { ok: true; nextFollowupAt: string }
}

export type ReplyAttachment = { filename: string; content: string; contentType?: string }

export async function replyToConversation(id: string, payload: {
  html: string
  text?: string
  subject?: string
  attachments?: ReplyAttachment[]
}) {
  const res = await apiFetch(`${API_ORIGIN}/inbox/conversations/${id}/reply`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: JSON.stringify(payload),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to send reply")
  return data as { ok: true; messageId: string }
}

export async function forwardConversationMessage(id: string, payload: { messageId: string; to: string; note?: string }) {
  const res = await apiFetch(`${API_ORIGIN}/inbox/conversations/${id}/forward`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: JSON.stringify(payload),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to forward email")
  return data as { ok: true; conversationId: string; messageId: string }
}

// ===== Social accounts =====
export type SocialPlatform = "instagram" | "tiktok" | "youtube"

export type SocialAccount = {
  connected: boolean
  source: "manual" | "oauth" | null
  verified: boolean
  handle: string | null
  followers: number
  mediaCount?: number
  likesCount?: number
  viewsCount?: number
  accountType?: string | null
  lastSyncedAt?: string | null
  connectedAt?: string | null
  // Performance & audience (brands care)
  avgViews?: number
  engagementRate?: number
  likeRatio?: number
  platformVerified?: boolean
  topCountry?: string | null
  ageRange?: string | null
  genderSplit?: string | null
  // Perfil
  bio?: string | null
  country?: string | null
  topics?: string[]
  channelCreatedAt?: string | null
  lastUploadAt?: string | null
  // Vídeos
  avgLikes?: number
  avgComments?: number
  // YouTube Analytics deep
  watchTimeMinutes?: number
  avgViewDurationSeconds?: number
  subsGained30d?: number
}

export type CreatorProfile = {
  niche?: string
  contentStyle?: string
  bio?: string
  languages?: string[]
}

// URL pra iniciar OAuth (redireciona pro provider). Usado como href num <a>.
export function socialConnectUrl(platform: SocialPlatform): string {
  return `${BASE_URL}/social/${platform}/connect`
}

export async function disconnectSocial(platform: SocialPlatform) {
  const res = await apiFetch(`${BASE_URL}/social/${platform}/disconnect`, { method: "POST" })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to disconnect")
  return data
}

export async function syncSocial(platform: SocialPlatform) {
  const res = await apiFetch(`${BASE_URL}/social/${platform}/sync`, { method: "POST" })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to sync")
  return data as { ok: true; followers: number }
}

// =============================================================
// ADMIN — Email marketing (broadcasts + triggers)
// =============================================================
export type MarketingRecipientFilter = {
  plans?: PlanName[]
  verifiedOnly?: boolean
  minDaysSinceSignup?: number | null
  maxDaysSinceSignup?: number | null
  signupAfter?: string | null
  signupBefore?: string | null
  /** Email addresses are matched against existing user accounts only. */
  emails?: string[]
}

export type MarketingStats = {
  recipients?: number
  sent?: number
  failed?: number
  skippedOptOut?: number
  opened?: number
  bounced?: number
  unsubscribed?: number
  clicked?: number
}

export type MarketingCampaignDispatchResult = {
  sent: number
  failed: number
  skippedOptOut: number
  skippedAlreadySent: number
  skippedNotYet?: number
  errors?: string[]
}

export type CreateMarketingCampaignResult = {
  campaign: MarketingCampaign
  dispatch?: MarketingCampaignDispatchResult
  dispatching?: boolean
  dispatchError?: string
}

export type MarketingDeliveryMode = "absolute" | "user_local"

export type MarketingCampaign = {
  id: string
  name: string
  subject: string
  html: string
  senderAddress: string
  filter: MarketingRecipientFilter
  status: "draft" | "scheduled" | "sending" | "sent" | "canceled"
  deliveryMode: MarketingDeliveryMode
  scheduledAt: string | null              // absolute mode
  scheduledLocalDate: string | null       // user_local mode (YYYY-MM-DD)
  scheduledLocalHour: number | null       // user_local mode (0..23)
  sentAt: string | null
  stats: MarketingStats
  createdAt: string
  updatedAt: string
}

export type EmailTriggerCondition = {
  type:
    | "signup_no_send"
    | "signup_no_verify"
    | "verify_no_send"
    | "signup_no_template"
    | "quota_near_limit"
    | "first_reply_received"
    | "system_email_verify"
    | "system_password_reset"
  daysAfter: number
  requireNoSend?: boolean
  quotaPercent?: number | null
}

export type EmailTrigger = {
  id: string
  name: string
  subject: string
  html: string
  senderAddress: string
  condition: EmailTriggerCondition
  filter: MarketingRecipientFilter
  isActive: boolean
  // System triggers (verify email, password reset) — managed pelo boot,
  // admin pode editar subject/html mas não condição nem delete.
  isSystem?: boolean
  // Hora 0..23 em que o trigger pode disparar (timezone do scheduler).
  // null = qualquer hora (scheduler tenta a cada 15min).
  sendAtHour: number | null
  // Como interpretar sendAtHour:
  //   "scheduler" (default) — hora no SCHEDULER_TZ do servidor
  //   "user_local"          — hora no TZ de cada user individualmente
  sendAtMode: "scheduler" | "user_local"
  stats: {
    totalSent?: number
    totalOpened?: number
    totalClicked?: number
    totalBounced?: number
    totalUnsub?: number
    lastRunAt?: string | null
  }
  createdAt: string
  updatedAt: string
}

export async function listMarketingCampaigns(): Promise<MarketingCampaign[]> {
  const res = await apiFetch(`${BASE_URL}/admin/marketing/campaigns`)
  if (!res.ok) throw new Error("Failed to list campaigns")
  const d = await res.json()
  return d.data || []
}

export type AdminEmailMailbox = {
  id: string
  localPart: string
  address: string
  displayName: string
  isActive: boolean
  protected: boolean
  inboxEnabled: boolean
  createdAt?: string
  updatedAt?: string
}

export type AdminEmailMessage = {
  id: string
  threadId: string | null
  contactEmail: string
  threadMessageCount: number
  direction: "inbound" | "outbound"
  fromAddress: string
  fromName: string
  toAddress: string
  subject: string
  html: string
  text: string
  date: string
  status: string
  source: string
  error?: string | null
  trackingEnabled: boolean
  firstOpenAt: string | null
  firstClickAt: string | null
  clickCount: number
  clicks: Array<{ at: string; url: string }>
  attachments?: Array<{ filename: string; size: number; contentType: string; downloadable: boolean; downloadIndex: number }>
}

export type AdminEmailMessageFilters = {
  search?: string
  engagement?: "opened" | "clicked" | "not-opened" | "not-clicked" | ""
  dateFrom?: string
  dateTo?: string
  sort?: "newest" | "oldest"
}

export async function listAdminEmailMailboxes(): Promise<{ domain: string; mailboxes: AdminEmailMailbox[] }> {
  const res = await apiFetch(`${BASE_URL}/admin/marketing/mailboxes`)
  const d = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(d?.error || "Failed to load email addresses")
  return { domain: d.domain, mailboxes: d.data || [] }
}

export async function createAdminEmailMailbox(payload: { localPart: string; displayName?: string }): Promise<AdminEmailMailbox> {
  const res = await apiFetch(`${BASE_URL}/admin/marketing/mailboxes`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
  })
  const d = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(d?.error || "Failed to create address")
  return d.data
}

export async function archiveAdminEmailMailbox(id: string): Promise<void> {
  const res = await apiFetch(`${BASE_URL}/admin/marketing/mailboxes/${encodeURIComponent(id)}`, { method: "DELETE" })
  const d = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(d?.error || "Failed to archive address")
}

export async function restoreAdminEmailMailbox(id: string): Promise<void> {
  const res = await apiFetch(`${BASE_URL}/admin/marketing/mailboxes/${encodeURIComponent(id)}/restore`, { method: "POST" })
  const d = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(d?.error || "Failed to restore address")
}

export async function deleteAdminEmailMailbox(id: string): Promise<void> {
  const res = await apiFetch(`${BASE_URL}/admin/marketing/mailboxes/${encodeURIComponent(id)}/permanent`, { method: "DELETE" })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to delete address")
}

export async function listAdminEmailMessages(localPart: string, folder: "inbox" | "sent" | "all", skip = 0, limit = 30, filters: AdminEmailMessageFilters = {}): Promise<{ data: AdminEmailMessage[]; total: number }> {
  const query = new URLSearchParams({ folder, skip: String(skip), limit: String(limit) })
  if (filters.search?.trim()) query.set("search", filters.search.trim())
  if (filters.engagement) query.set("engagement", filters.engagement)
  if (filters.dateFrom) query.set("dateFrom", filters.dateFrom)
  if (filters.dateTo) query.set("dateTo", filters.dateTo)
  if (filters.sort) query.set("sort", filters.sort)
  const res = await apiFetch(`${BASE_URL}/admin/marketing/mailboxes/${encodeURIComponent(localPart)}/messages?${query}`)
  const d = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(d?.error || "Failed to load messages")
  return { data: d.data || [], total: Number(d.total || 0) }
}

export async function getAdminEmailThread(localPart: string, threadId: string, contactEmail: string): Promise<{ data: AdminEmailMessage[]; total: number }> {
  const query = new URLSearchParams({ contactEmail })
  const res = await apiFetch(`${BASE_URL}/admin/marketing/mailboxes/${encodeURIComponent(localPart)}/messages/threads/${encodeURIComponent(threadId)}?${query}`)
  const d = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(d?.error || "Failed to load email conversation")
  return { data: d.data || [], total: Number(d.total || 0) }
}

export async function sendAdminEmailMessage(localPart: string, payload: { to: string; subject: string; html?: string; text?: string; replyToId?: string; attachments?: Array<{ filename: string; content: string; contentType: string }> }): Promise<AdminEmailMessage> {
  const res = await apiFetch(`${BASE_URL}/admin/marketing/mailboxes/${encodeURIComponent(localPart)}/messages`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
  })
  const d = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(d?.message || d?.error || "Failed to send email")
  return d.data
}

export async function downloadAdminEmailAttachment(messageId: string, index: number): Promise<{ blob: Blob; filename: string }> {
  const res = await apiFetch(`${BASE_URL}/admin/marketing/mailboxes/messages/${encodeURIComponent(messageId)}/attachments/${index}`)
  if (!res.ok) throw new Error("Failed to download attachment")
  const disposition = res.headers.get("content-disposition") || ""
  const encoded = disposition.match(/filename="?([^";]+)"?/i)?.[1] || "attachment"
  let filename = encoded
  try { filename = decodeURIComponent(encoded) } catch {}
  return { blob: await res.blob(), filename }
}

export async function createMarketingCampaign(payload: {
  name: string; subject: string; html: string
  senderAddress?: string
  filter?: MarketingRecipientFilter
  deliveryMode?: MarketingDeliveryMode
  scheduledAt?: string | null
  scheduledLocalDate?: string | null
  scheduledLocalHour?: number | null
  sendNow?: boolean
}): Promise<CreateMarketingCampaignResult> {
  const res = await apiFetch(`${BASE_URL}/admin/marketing/campaigns`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    globalLoading: !payload.sendNow,
    timeoutMs: payload.sendNow && (payload.filter?.emails?.length || 0) > 0 ? 180_000 : 30_000,
  })
  const d = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(d?.error || "Failed to create campaign")
  return {
    campaign: d.data,
    dispatch: d.dispatch,
    dispatching: !!d.dispatching,
    dispatchError: d.dispatchError,
  }
}

export async function updateMarketingCampaign(id: string, patch: Partial<{
  name: string; subject: string; html: string
  senderAddress: string
  filter: MarketingRecipientFilter
  deliveryMode: MarketingDeliveryMode
  scheduledAt: string | null
  scheduledLocalDate: string | null
  scheduledLocalHour: number | null
}>): Promise<MarketingCampaign> {
  const res = await apiFetch(`${BASE_URL}/admin/marketing/campaigns/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  })
  const d = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(d?.error || "Failed to update")
  return d.data
}

export async function sendMarketingCampaign(id: string): Promise<{ dispatching: boolean; dispatch?: MarketingCampaignDispatchResult }> {
  // The modal/page already locks its send action and shows progress. A batch
  // dispatch can take much longer than a normal page load, so keep it local.
  const res = await apiFetch(`${BASE_URL}/admin/marketing/campaigns/${id}/send`, { method: "POST", globalLoading: false, timeoutMs: 180_000 })
  if (!res.ok) {
    const d = await res.json().catch(() => ({}))
    throw new Error(d?.error || "Failed to send")
  }
  const d = await res.json().catch(() => ({}))
  return { dispatching: !!d.dispatching, dispatch: d.dispatch }
}

export async function deleteMarketingCampaign(id: string): Promise<void> {
  const res = await apiFetch(`${BASE_URL}/admin/marketing/campaigns/${id}`, { method: "DELETE" })
  if (!res.ok) {
    const d = await res.json().catch(() => ({}))
    throw new Error(d?.error || "Failed to delete")
  }
}

export async function cancelMarketingCampaign(id: string): Promise<MarketingCampaign> {
  const res = await apiFetch(`${BASE_URL}/admin/marketing/campaigns/${id}/cancel`, { method: "POST" })
  const d = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(d?.error || "Failed to cancel")
  return d.data
}

export async function restoreMarketingCampaign(id: string): Promise<MarketingCampaign> {
  const res = await apiFetch(`${BASE_URL}/admin/marketing/campaigns/${id}/restore`, { method: "POST" })
  const d = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(d?.error || "Failed to restore")
  return d.data
}

export async function previewMarketingRecipients(filter: MarketingRecipientFilter): Promise<{
  total: number
  optOut: number
  effective: number
  sample: Array<{ email: string; name: string; plan: PlanName | string; createdAt: string | null }>
}> {
  const res = await apiFetch(`${BASE_URL}/admin/marketing/campaigns/preview`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ filter }),
  })
  const d = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(d?.error || "Failed to preview")
  return d.data
}

export async function listEmailTriggers(): Promise<EmailTrigger[]> {
  const res = await apiFetch(`${BASE_URL}/admin/marketing/triggers`)
  if (!res.ok) throw new Error("Failed to list triggers")
  const d = await res.json()
  return d.data || []
}

export async function createEmailTrigger(payload: {
  name: string; subject: string; html: string
  senderAddress?: string
  condition: EmailTriggerCondition
  filter?: MarketingRecipientFilter
  isActive?: boolean
  sendAtHour?: number | null
  sendAtMode?: "scheduler" | "user_local"
}): Promise<EmailTrigger> {
  const res = await apiFetch(`${BASE_URL}/admin/marketing/triggers`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
  const d = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(d?.error || "Failed to create trigger")
  return d.data
}

export async function updateEmailTrigger(id: string, patch: Partial<{
  name: string; subject: string; html: string
  senderAddress: string
  condition: EmailTriggerCondition
  filter: MarketingRecipientFilter
  isActive: boolean
  sendAtHour: number | null
  sendAtMode: "scheduler" | "user_local"
}>): Promise<EmailTrigger> {
  const res = await apiFetch(`${BASE_URL}/admin/marketing/triggers/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  })
  const d = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(d?.error || "Failed to update")
  return d.data
}

export async function deleteEmailTrigger(id: string): Promise<void> {
  const res = await apiFetch(`${BASE_URL}/admin/marketing/triggers/${id}`, { method: "DELETE" })
  if (!res.ok) {
    const d = await res.json().catch(() => ({}))
    throw new Error(d?.error || "Failed to delete")
  }
}

export async function runEmailTrigger(id: string): Promise<{ sent: number; failed: number; skipped: number }> {
  const res = await apiFetch(`${BASE_URL}/admin/marketing/triggers/${id}/run`, { method: "POST" })
  const d = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(d?.error || "Failed to run")
  return d
}

// ===== Reusable templates =====
export type MarketingTemplate = {
  id: string
  name: string
  subject: string
  html: string
  createdAt: string
  updatedAt: string
}

export async function listMarketingTemplates(): Promise<MarketingTemplate[]> {
  const res = await apiFetch(`${BASE_URL}/admin/marketing/templates`)
  if (!res.ok) throw new Error("Failed to list templates")
  const d = await res.json()
  return d.data || []
}

export async function createMarketingTemplate(payload: { name: string; subject: string; html: string }): Promise<MarketingTemplate> {
  const res = await apiFetch(`${BASE_URL}/admin/marketing/templates`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
  const d = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(d?.error || "Failed to create template")
  return d.data
}

export async function updateMarketingTemplate(id: string, patch: Partial<{ name: string; subject: string; html: string }>): Promise<MarketingTemplate> {
  const res = await apiFetch(`${BASE_URL}/admin/marketing/templates/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  })
  const d = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(d?.error || "Failed to update")
  return d.data
}

export async function deleteMarketingTemplate(id: string): Promise<void> {
  const res = await apiFetch(`${BASE_URL}/admin/marketing/templates/${id}`, { method: "DELETE" })
  if (!res.ok) {
    const d = await res.json().catch(() => ({}))
    throw new Error(d?.error || "Failed to delete")
  }
}

/** Gera draft via OpenAI — NÃO persiste. UI mostra resultado pra admin
 *  revisar/editar antes de salvar. */
export async function aiGenerateMarketingTemplate(payload: {
  prompt: string
  tone?: "friendly" | "professional" | "playful" | "warm" | "urgent" | "casual"
  length?: "tiny" | "short" | "medium" | "long"
  language?: "en" | "pt" | "es"
}): Promise<{ name: string; subject: string; html: string }> {
  const res = await apiFetch(`${BASE_URL}/admin/marketing/templates/ai-generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    globalLoading: false,
    timeoutMs: 180_000,
  })
  const d = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(d?.error || "AI generation failed")
  return d.data
}

// ===== Campaign / trigger detail (with individual sends + clicks + live stats) =====
export type MarketingClickEvent = {
  at: string
  url: string
  ip: string | null
  ua: string | null
}

export type MarketingSendRow = {
  id: string
  email: string
  userId: string | null
  userName: string | null
  userPlan: PlanName | null
  userTimezone: string | null
  userEmailVerified: boolean | null
  sentAt: string
  firstOpenAt: string | null
  firstClickAt: string | null
  clickCount: number
  clicks: MarketingClickEvent[]
  bouncedAt: string | null
  unsubscribedAt: string | null
  providerMsgId: string | null
  error: string | null
}

// Detail endpoints agora só retornam metadata + stats. Sends ficam num
// endpoint separado paginado (listCampaignSends / listTriggerSends).
export type MarketingCampaignDetail = MarketingCampaign
export type EmailTriggerDetail = EmailTrigger

export async function getMarketingCampaign(id: string): Promise<MarketingCampaignDetail> {
  const res = await apiFetch(`${BASE_URL}/admin/marketing/campaigns/${id}`)
  if (!res.ok) throw new Error("Failed to load campaign")
  const d = await res.json()
  return d.data
}

export async function getEmailTrigger(id: string): Promise<EmailTriggerDetail> {
  const res = await apiFetch(`${BASE_URL}/admin/marketing/triggers/${id}`)
  if (!res.ok) throw new Error("Failed to load trigger")
  const d = await res.json()
  return d.data
}

// ===== Sends paginados por campanha/trigger (usados no SendsList do popup) =====
export type MarketingDetailSendsFilter = {
  limit?: number
  skip?: number
  status?: "opened" | "clicked" | "bounced" | "unsub" | "error"
}
export type MarketingDetailSendsResponse = {
  data: MarketingSendRow[]
  total?: number
  hasMore: boolean
}
export async function listCampaignSends(id: string, opts: MarketingDetailSendsFilter = {}): Promise<MarketingDetailSendsResponse> {
  const qs = new URLSearchParams()
  if (opts.limit  != null) qs.set("limit",  String(opts.limit))
  if (opts.skip   != null) qs.set("skip",   String(opts.skip))
  if (opts.status)         qs.set("status", opts.status)
  const res = await apiFetch(`${BASE_URL}/admin/marketing/campaigns/${id}/sends?${qs}`)
  if (!res.ok) throw new Error("Failed to load campaign sends")
  return res.json()
}
export async function listTriggerSends(id: string, opts: MarketingDetailSendsFilter = {}): Promise<MarketingDetailSendsResponse> {
  const qs = new URLSearchParams()
  if (opts.limit  != null) qs.set("limit",  String(opts.limit))
  if (opts.skip   != null) qs.set("skip",   String(opts.skip))
  if (opts.status)         qs.set("status", opts.status)
  const res = await apiFetch(`${BASE_URL}/admin/marketing/triggers/${id}/sends?${qs}`)
  if (!res.ok) throw new Error("Failed to load trigger sends")
  return res.json()
}

// ===== Marketing sends log (aggregate across campaigns + triggers) =====
export type MarketingSendLogRow = {
  id: string
  email: string
  userId: string | null
  userName: string | null
  userPlan: PlanName | null
  source: { type: "campaign" | "trigger"; id: string; name: string } | null
  sentAt: string
  firstOpenAt: string | null
  firstClickAt: string | null
  clickCount: number
  bouncedAt: string | null
  unsubscribedAt: string | null
  error: string | null
}

export type MarketingSendsLogResponse = {
  data: MarketingSendLogRow[]
  total?: number
  hasMore: boolean
}

export type MarketingSendsLogFilter = {
  limit?: number
  skip?: number
  status?: "opened" | "clicked" | "bounced" | "unsub" | "error"
  source?: "campaign" | "trigger"
}

// ===== Marketing stats (dashboard charts) =====
export type MarketingStatsRange = { since: string; until: string; days: number }
export type MarketingStatsTotals = {
  sent: number; opened: number; clicked: number; bounced: number; unsub: number
  openRate: number; clickRate: number
}
export type MarketingStatsTimeseries = Array<{
  date: string; sent: number; opened: number; clicked: number; bounced: number
}>
export type MarketingStatsBySource = {
  campaign: { sent: number; opened: number; clicked: number }
  trigger:  { sent: number; opened: number; clicked: number }
}
export type MarketingStatsByHour = Array<{ hour: number; sent: number; opened: number }>
export type MarketingStatsByPlan = Array<{ plan: string; sent: number; opened: number; clicked: number }>
export type MarketingStatsTopUrls = Array<{ url: string; clicks: number }>

export type MarketingStatsResponse = {
  range: MarketingStatsRange
  totals: MarketingStatsTotals
  timeseries: MarketingStatsTimeseries
  bySource: MarketingStatsBySource
  byHour: MarketingStatsByHour
  byPlan: MarketingStatsByPlan
  topUrls: MarketingStatsTopUrls
}

export async function getMarketingStats(opts: {
  days?: number
  /** ISO date string (e.g. "2026-01-01"). Tem prioridade sobre `days`. */
  since?: string
  /** ISO date string. Default backend = now. */
  until?: string
  source?: "campaign" | "trigger" | "all"
} = {}): Promise<MarketingStatsResponse> {
  const qs = new URLSearchParams()
  if (opts.since)          qs.set("since",  opts.since)
  if (opts.until)          qs.set("until",  opts.until)
  if (opts.days   != null) qs.set("days",   String(opts.days))
  if (opts.source)         qs.set("source", opts.source)
  const res = await apiFetch(`${BASE_URL}/admin/marketing/stats?${qs}`)
  if (!res.ok) throw new Error("Failed to load stats")
  const d = await res.json()
  return d.data
}

export async function listMarketingSendsLog(opts: MarketingSendsLogFilter = {}): Promise<MarketingSendsLogResponse> {
  const qs = new URLSearchParams()
  if (opts.limit  != null) qs.set("limit",  String(opts.limit))
  if (opts.skip   != null) qs.set("skip",   String(opts.skip))
  if (opts.status)         qs.set("status", opts.status)
  if (opts.source)         qs.set("source", opts.source)
  const res = await apiFetch(`${BASE_URL}/admin/marketing/sends?${qs}`)
  if (!res.ok) throw new Error("Failed to load sends log")
  return res.json()
}
