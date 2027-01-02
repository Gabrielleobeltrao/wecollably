// ===== Types base =====
export type User = { id: string; name: string; email: string }

export type CreatorPlannerType = "task" | "collaboration" | "pr" | "content" | "payment" | "event"
export type CreatorPlannerItem = { _id: string; userId?: string; createdAt?: string; updatedAt?: string; type: CreatorPlannerType; title: string; notes?: string; status: string; dueDate?: string | null; startAt?: string | null; endAt?: string | null; timezone?: string; eventKind?:"personal"|"professional"|""; brandId?: string | null; brandName?: string; conversationId?: string | null; collaborationId?: string | null; checklist?: Array<{id:string;title:string;dueDate?:string|null;completed:boolean}>; priority?:"low"|"normal"|"high"|null; modality?:string; amountMinor?:number|null; currency?:string; product?:string; trackingNumber?:string; trackingUrl?:string; platform?:string; format?:string; publishedUrl?:string; publishedAt?:string|null; receivedAt?:string|null; paidAt?:string|null }
export type CreatorPlannerInput = Omit<Partial<CreatorPlannerItem>, "_id" | "userId" | "createdAt" | "updatedAt" | "amountMinor"> & { amount?: number | string | null }
export type CreatorPlannerSummary = { dueSoon:number; activeCollaborations:number; awaitingPr:number; pendingPayments:Record<string,number> }
async function plannerRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await apiFetch(`${API_ORIGIN}/creator/planner${path}`, { ...init, globalLoading: false, headers: { "Content-Type": "application/json", ...(init.headers || {}) } })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(payload.message || payload.error || "Planner request failed")
  return payload as T
}
export async function listCreatorPlannerItems(): Promise<{items:CreatorPlannerItem[];total:number}> {
  const pageSize=100
  const first=await plannerRequest<{items:CreatorPlannerItem[];total:number}>(`/items?page=1&limit=${pageSize}`)
  const items=[...first.items]
  for(let page=2;items.length<first.total;page++){
    const next=await plannerRequest<{items:CreatorPlannerItem[];total:number}>(`/items?page=${page}&limit=${pageSize}`)
    if(!next.items.length)break
    items.push(...next.items)
  }
  return {items,total:first.total}
}
export const getCreatorPlannerSummary = () => plannerRequest<CreatorPlannerSummary>("/summary")
const PLANNER_EDITABLE_FIELDS = ["type","title","notes","status","dueDate","startAt","endAt","timezone","eventKind","brandId","brandName","conversationId","collaborationId","checklist","priority","modality","currency","product","trackingNumber","trackingUrl","platform","format","publishedUrl","publishedAt","receivedAt","paidAt","amountMinor"] as const
function plannerPayload(input: CreatorPlannerInput): Record<string, unknown> {
  const payload:Record<string,unknown>={}
  const source=input as Record<string,unknown>
  for(const key of PLANNER_EDITABLE_FIELDS) if(Object.prototype.hasOwnProperty.call(source,key) && source[key]!==undefined) payload[key]=source[key]
  if(Object.prototype.hasOwnProperty.call(input,"amount")) {
    const amount=Number(input.amount)
    payload.amountMinor=Number.isFinite(amount)?Math.round(amount*100):null
  }
  return payload
}
export const createCreatorPlannerItem = (item: CreatorPlannerInput) => plannerRequest<{item:CreatorPlannerItem}>("/items", { method:"POST", body:JSON.stringify(plannerPayload(item)) })
export const updateCreatorPlannerItem = (id:string, patch:CreatorPlannerInput) => plannerRequest<{item:CreatorPlannerItem}>(`/items/${id}`, { method:"PATCH", body:JSON.stringify(plannerPayload(patch)) })
export const deleteCreatorPlannerItem = (id:string) => plannerRequest<{ok:boolean}>(`/items/${id}`, { method:"DELETE" })

/** Tier do plano — bate com PLAN_LIMITS do backend (backend/src/models/user.ts).
 *  Quando adicionar um tier, atualize também o catálogo autoritativo do backend. */
export type PlanName = "free" | "pro" | "plus" | "max"

/** Feature grants serialized from the canonical backend plan catalog. */
export type PlanFeatures = {
  brandDiscovery: boolean
  standardContacts: boolean
  proContacts: boolean
  manualEmailSending: boolean
  multiSend: boolean
  inbox: boolean
  richEmailEditor: boolean
  internalInboxNoCreatorCredits: boolean
  aiWriting: boolean
  followups: boolean
  openedNoReply: boolean
  appNotifications: boolean
  tierProfileBanner: boolean
  creatorPlanner: boolean
  profileBannerThemes?: string[]
}

export type PublicPlanDefinition = {
  name: string
  positioning: string
  tagline: string
  monthlyPriceUsd: number
  limits: { templates: number; emailsPerMonth: number; aiCredits: number | null }
  features: Omit<PlanFeatures, "profileBannerThemes">
  profileBannerThemes: string[]
}

export type PublicPlanCatalog = {
  plans: Record<PlanName, PublicPlanDefinition>
  directoryContacts: { standard: number; premium: number; total: number }
  maxFollowupStepsPerContact: number
}

export function hasFollowups(features: PlanFeatures | null | undefined): boolean {
  return features?.followups === true
}
export function hasOpenedNoReply(features: PlanFeatures | null | undefined): boolean {
  return features?.openedNoReply === true
}
export function hasMultiSend(features: PlanFeatures | null | undefined): boolean {
  return features?.multiSend === true
}
export function hasProContacts(features: PlanFeatures | null | undefined): boolean {
  return features?.proContacts === true
}
export function hasAiWriting(features: PlanFeatures | null | undefined): boolean {
  return features?.aiWriting === true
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

let publicPlanCatalogCache: { value: PublicPlanCatalog; expiresAt: number } | null = null
let publicPlanCatalogRequest: Promise<PublicPlanCatalog> | null = null

/** Fetches the backend-owned prices, quotas, feature grants and live directory counts. */
export async function getPublicPlanCatalog(options: { refresh?: boolean } = {}): Promise<PublicPlanCatalog> {
  if (!options.refresh && publicPlanCatalogCache && publicPlanCatalogCache.expiresAt > Date.now()) {
    return publicPlanCatalogCache.value
  }
  if (!options.refresh && publicPlanCatalogRequest) return publicPlanCatalogRequest

  const request = fetch(`${API_ORIGIN}/user/plans`, {
    method: "GET",
    credentials: "include",
    headers: { Accept: "application/json" },
  }).then(async (response) => {
    const data = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(data?.error || "plan_catalog_unavailable")
    const catalog = data as PublicPlanCatalog
    publicPlanCatalogCache = { value: catalog, expiresAt: Date.now() + 5 * 60_000 }
    return catalog
  }).finally(() => {
    if (publicPlanCatalogRequest === request) publicPlanCatalogRequest = null
  })

  publicPlanCatalogRequest = request
  return request
}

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
  talentRoles?: Array<"manager" | "creator">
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
  emailQuotaUnlimited?: boolean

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

export type PendingEmailAddonNotice = {
  emailsAdded: number
  triggeredAt: string
  source?: "admin_gift" | "stripe_purchase" | null
}

export type EmailAddonPack = {
  key: "20" | "50" | "100" | "200"
  emails: number
  label: string
  savingsPercent: number | null
  available: boolean
  price: null | { amount: number; currency: string }
}

export async function dismissEmailAddonNotice(): Promise<void> {
  await apiFetch(`${BASE_URL}/user/email-addon-notice/dismiss`, { method: "POST" })
}

export async function getEmailAddonOptions(): Promise<EmailAddonPack[]> {
  const res = await apiFetch(`${BASE_URL}/billing/email-addons`, { method: "GET", globalLoading: false })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not load email add-ons")
  return Array.isArray(data?.packs) ? data.packs as EmailAddonPack[] : []
}

export async function createEmailAddonCheckout(packKey: EmailAddonPack["key"]): Promise<void> {
  const res = await apiFetch(`${BASE_URL}/billing/email-addons/checkout`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ packKey }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || !data?.url) throw new Error(data?.error || "Could not start checkout")
  window.location.href = data.url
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
  // `/user/me` is account-specific (including role). Never reuse a cached
  // response after switching between Creator, Business, and Admin accounts.
  const res = await apiFetch(`${BASE_URL}/user/me`, { method: "GET", cache: "no-store", ...options })
  if (!res.ok) return null
  return await res.json().catch(() => null)
}

export type UserPushPreferences = {
  inbox: boolean
  collabs: boolean
  usage: boolean
  billing: boolean
  affiliate: boolean
  productUpdates: boolean
  talentOfferCreated: boolean
  talentOfferManagerDecision: boolean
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
  talentUser?: boolean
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

export type AdminNotificationWindow = "24h" | "today" | "7d" | "30d" | "all"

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
  accountTypes: Array<"talent_user" | "talent_manager">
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

export async function sendAdminPushNotification(payload: { title: string; body: string; url?: string; audience: AdminScheduledPushAudience }): Promise<{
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
  isTalent?: boolean
  /** Returned only by the authenticated Business creator directory. */
  platformEmail?: string
  bannerTheme: "signature" | "sunset" | "ocean" | "blush" | "talent" | "talent-aurora" | "pro-ember" | "plus-prism" | "max-gold"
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
    caption?: string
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

export async function getMyCreatorProfilePreview(): Promise<PublicCreatorProfile> {
  const res = await apiFetch(`${BASE_URL}/user/me/creator-preview`, {
    method: "GET",
    globalLoading: false,
    cache: "no-store",
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not load your creator profile preview")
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
  canViewCampaigns: boolean
  canCreateCampaigns: boolean
  canManageCampaignApplications: boolean
  /** @deprecated Legacy aggregate retained for older Business API responses. */
  canManageCampaigns: boolean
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
  directoryVisible: boolean
  contactEmail: string
  contactEmailVisible: boolean
  city: string
  country: string
  bannerUrl: string
  profileBannerUrl: string
  cardBannerUrl: string
  logoUrl?: string
  contacts: Array<{ id: string; name: string; email: string; visible: boolean }>
  createdAt?: string
  updatedAt?: string
  creationSource?: "manual" | "hunter"
  hunterDomain?: string | null
  hunterLastSearchedAt?: string | null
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
  sharedMailboxEmail?: string
  membership: { userId: string; role: BusinessRole; customRoleId?: string | null; customRoleName?: string | null; ownMailboxId?: string | null; permissions: BusinessAccessPermissions; showEmailToCreators?: boolean; firstName?: string }
  team: Array<{ userId: string; role: BusinessRole; customRoleId?: string | null; customRoleName?: string; roleBasePermissions: BusinessAccessPermissions; permissionsCustomized: boolean; permissions: BusinessAccessPermissions; showEmailToCreators: boolean; status: string; accountStatus: "pending_setup" | "active"; name: string; email: string; platformEmail: string; joinedAt?: string }>
  teamPagination: { page: number; pageSize: number; total: number; totalPages: number }
  invitations: Array<{ id: string; firstName: string; lastName: string; email: string; recoveryEmail: string; role: Exclude<BusinessRole, "owner">; customRoleId?: string | null; permissions: BusinessAccessPermissions; showEmailToCreators: boolean; expiresAt: string; createdAt: string }>
  roles: BusinessCustomRole[]
  mailboxes: Array<{ id: string; localPart: string; address: string; displayName: string; mailboxType?: "workspace" | "member" | "custom"; isPrimary: boolean; isActive: boolean; isVisible: boolean; createdAt?: string }>
  platformEmail: string
  mailDomain: string
}
export type BusinessTeamMember = BusinessWorkspaceOverview["team"][number]
export type BusinessTeamMembersPage = {
  members: BusinessTeamMember[]
  page: number
  pageSize: number
  total: number
  totalPages: number
}
export type BusinessTeamContact = { userId: string; name: string; platformEmail: string; showEmailToCreators: boolean }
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
export type BusinessCreatorSpotlightResponse = {
  profile: PublicCreatorProfile | null
  tier?: "free" | "pro" | "plus" | "max" | "talent"
  isTalent?: boolean
  date: string
  reason: string
  featuredFor?: string[]
}
export type BusinessCreatorDirectoryMetric = "audience" | "mediaCount" | "avgViews" | "engagementRate" | "avgLikes" | "avgComments"
export type BusinessCreatorDirectoryFilters = {
  page?: number
  limit?: number
  q?: string
  accountType?: "all" | "talent" | "creator"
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
  campaignApplicationIds?: string[]
  campaignApplications?: Array<{ id: string; campaignId: string; campaignTitle: string; status: "pending" | "accepted" | "declined" | "withdrawn"; creatorName: string; notificationDeliveryId?: string | null }>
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
  internalDeliveryId?: string | null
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

export type EmailFormField = { id: string; label: string; type: "text" | "email" | "number" | "textarea" | "select" | "checkbox"; required: boolean; options: string[] }
export type EmailForm = { id: string; name: string; description: string; fields: EmailFormField[]; isActive: boolean; isDeleted?: boolean; metrics: { sent: number; viewed: number; visits: number; submitted: number }; createdAt?: string; updatedAt?: string }
export type EmailFormResponseRow = { id: string; applicationId?: string; source: "email" | "campaign"; formId: string; formName: string; fields: EmailFormField[]; recipientEmail: string; recipientName: string; creatorUsername: string; subject: string; conversationId: string | null; deliveryStatus: "pending" | "sent" | "failed" | "campaign"; submittedAt: string | null; firstViewedAt: string | null; viewCount: number; createdAt: string; expiresAt: string | null; answers: Record<string, string | boolean> | null; campaignId: string | null; campaignTitle: string; applicationStatus: "pending" | "accepted" | "declined" | "withdrawn" | "" }

async function emailFormsRequest<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await apiFetch(`${BASE_URL}${path}`, { method, globalLoading: false, headers: body === undefined ? undefined : { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.detail || data?.error || "Email form request failed")
  return data as T
}

export function listAdminEmailForms(includeDeleted = false) { return emailFormsRequest<{ forms: EmailForm[] }>(`/admin/email-forms${includeDeleted ? "?includeDeleted=true" : ""}`) }
export function saveAdminEmailForm(payload: { name: string; description: string; fields: EmailFormField[] }, id?: string) { return emailFormsRequest<{ form: EmailForm }>(id ? `/admin/email-forms/${id}` : "/admin/email-forms", id ? "PATCH" : "POST", payload) }
export function createAdminEmailFormLink(formId: string, payload: { recipientEmail: string; recipientName?: string; subject?: string }) { return emailFormsRequest<{ url: string; responseId: string; expiresAt: string }>(`/admin/email-forms/${formId}/links`, "POST", payload) }
export function listAdminEmailFormResponses(options: { formId?: string; status?: string; search?: string; page?: number; limit?: number; dateFrom?: string; dateTo?: string } = {}) { const qs = new URLSearchParams(Object.entries(options).filter(([, value]) => !!value) as [string, string][]); return emailFormsRequest<{ responses: EmailFormResponseRow[]; total: number; page: number; limit: number; stats: { sent: number; viewed: number; visits: number; submitted: number }; campaignStats: { total: number; pending: number; accepted: number; declined: number; withdrawn: number } }>(`/admin/email-form-responses?${qs}`) }
export function deleteAdminEmailForm(id: string) { return emailFormsRequest<{ ok: true }>(`/admin/email-forms/${id}`, "DELETE") }
export function listBusinessEmailForms(includeDeleted = false) { return businessRequest<{ forms: EmailForm[] }>(`/business/me/email-forms${includeDeleted ? "?includeDeleted=true" : ""}`) }
export function saveBusinessEmailForm(payload: { name: string; description: string; fields: EmailFormField[] }, id?: string) { return businessRequest<{ form: EmailForm }>(id ? `/business/me/email-forms/${id}` : "/business/me/email-forms", id ? "PATCH" : "POST", payload) }
export function listBusinessEmailFormResponses(options: { formId?: string; source?: "all" | "email" | "campaign"; status?: string; search?: string; page?: number; limit?: number; dateFrom?: string; dateTo?: string } = {}) { const qs = new URLSearchParams(Object.entries(options).filter(([, value]) => !!value) as [string, string][]); return businessRequest<{ responses: EmailFormResponseRow[]; total: number; page: number; limit: number; stats: { sent: number; viewed: number; visits: number; submitted: number }; campaignStats: { total: number; pending: number; accepted: number; declined: number; withdrawn: number } }>(`/business/me/email-form-responses?${qs}`) }
export function deleteBusinessEmailForm(id: string) { return businessRequest<{ ok: true }>(`/business/me/email-forms/${id}`, "DELETE") }
export function createBusinessEmailFormLink(formId: string, payload: { recipientEmail: string; recipientName?: string; subject?: string; conversationId?: string }) { return businessRequest<{ url: string; responseId: string; expiresAt: string }>(`/business/me/email-forms/${formId}/links`, "POST", payload) }
export function getPublicEmailForm(token: string) { return emailFormsRequest<{ form: Pick<EmailForm, "name" | "description" | "fields">; recipientName: string; expiresAt: string }>(`/public/email-forms/${encodeURIComponent(token)}`) }
export function recordPublicEmailFormView(token: string) { return emailFormsRequest<{ ok: true }>(`/public/email-forms/${encodeURIComponent(token)}/view`, "POST", {}) }
export function submitPublicEmailForm(token: string, answers: Record<string, string | boolean>) { return emailFormsRequest<{ ok: true; submittedAt: string }>(`/public/email-forms/${encodeURIComponent(token)}/submit`, "POST", { answers }) }

export type CampaignDeliverable = "video" | "stories" | "reels" | "post" | "in_person" | "event" | "other"
export type CampaignCompensation = { type: "paid" | "gift" | "unpaid"; minUsd: number | null; maxUsd: number | null; details: string }
export type BusinessCampaign = {
  id: string
  brandId: string
  title: string
  description: string
  compensation: CampaignCompensation
  deliverables: CampaignDeliverable[]
  deliverableNotes: string
  applicationForm: null | { id: string; name: string; description: string; fields: EmailFormField[] }
  creatorSlots: number | null
  acceptedCount: number
  remainingSlots: number | null
  applicationDeadline: string | null
  status: "draft" | "open" | "closed" | "archived"
  applicationCount: number
  pendingApplicationCount: number
  /** Unique creators who opened the brand's campaign tab. */
  viewCount: number
  createdAt: string
  updatedAt: string
}
export type BusinessCampaignApplication = {
  id: string
  campaignId: string
  status: "pending" | "accepted" | "declined" | "withdrawn"
  message: string
  proposedRateUsd: number | null
  createdAt: string
  decidedAt: string | null
  decisionNote: string
  formName: string
  fieldsSnapshot: EmailFormField[]
  answers: Record<string, string | boolean> | null
  businessContactConversationId: string | null
  businessContactMailboxId: string | null
  conversationUnreadCount: number
  applicationConversationId: string | null
  applicationMailboxId: string | null
  creator: { id: string; name: string; username: string; profileSlug: string | null; profilePhotoUrl: string | null }
}
export type BusinessCampaignPayload = {
  title: string
  description: string
  compensation: CampaignCompensation
  deliverables: CampaignDeliverable[]
  deliverableNotes: string
  creatorSlots: number | null
  applicationDeadline: string | null
  applicationFormId: string | null
  status: BusinessCampaign["status"]
}
export type CreatorBrandCampaign = BusinessCampaign & {
  brandName: string
  myApplication: null | {
    id: string
    status: "pending" | "accepted" | "declined" | "withdrawn"
    message: string
    proposedRateUsd: number | null
    answers?: Record<string, string | boolean> | null
    createdAt: string
  }
}
export type CreatorBrandCampaignsResponse = { canApply: boolean; campaigns: CreatorBrandCampaign[] }

export function listBusinessCampaigns(status: "all" | BusinessCampaign["status"] = "all") {
  return businessRequest<{ campaigns: BusinessCampaign[] }>(`/business/me/campaigns?status=${encodeURIComponent(status)}`)
}
export function createBusinessCampaign(payload: BusinessCampaignPayload) {
  return businessRequest<{ campaign: BusinessCampaign }>("/business/me/campaigns", "POST", payload)
}
export function getBusinessCampaign(campaignId: string) {
  return businessRequest<{ campaign: BusinessCampaign; applications: BusinessCampaignApplication[] }>(`/business/me/campaigns/${encodeURIComponent(campaignId)}`)
}
export function updateBusinessCampaign(campaignId: string, payload: BusinessCampaignPayload) {
  return businessRequest<{ campaign: BusinessCampaign }>(`/business/me/campaigns/${encodeURIComponent(campaignId)}`, "PATCH", payload)
}
export function updateBusinessCampaignStatus(campaignId: string, status: BusinessCampaign["status"]) {
  return businessRequest<{ campaign: BusinessCampaign }>(`/business/me/campaigns/${encodeURIComponent(campaignId)}/status`, "PATCH", { status })
}
export function decideBusinessCampaignApplication(applicationId: string, status: "accepted" | "declined", decisionNote = "") {
  return businessRequest<{ ok: true; status: "accepted" | "declined"; notificationSent: boolean }>(`/business/me/campaign-applications/${encodeURIComponent(applicationId)}`, "PATCH", { status, decisionNote })
}
export function listCreatorBrandCampaigns(brandId: string) {
  return apiFetch(`${BASE_URL}/brands/${encodeURIComponent(brandId)}/campaigns`, { globalLoading: false })
    .then(async (res) => {
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error || "Could not load this brand’s campaigns")
      return data as CreatorBrandCampaignsResponse
    })
}
export function applyToBrandCampaign(brandId: string, campaignId: string, payload: { message?: string; proposedRateUsd?: number | null; answers?: Record<string, string | boolean> }) {
  return apiFetch(`${BASE_URL}/brands/${encodeURIComponent(brandId)}/campaigns/${encodeURIComponent(campaignId)}/apply`, {
    method: "POST", globalLoading: false,
    headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
  }).then(async (res) => {
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data?.error || "Could not apply to this campaign")
    return data as { ok: true; application: NonNullable<CreatorBrandCampaign["myApplication"]> }
  })
}
export function withdrawCreatorCampaignApplication(applicationId: string) {
  return apiFetch(`${BASE_URL}/brands/campaign-applications/${encodeURIComponent(applicationId)}`, { method: "DELETE", globalLoading: false })
    .then(async (res) => {
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error || "Could not withdraw this application")
      return data as { ok: true; status: "withdrawn" }
    })
}

export function getMyBusinessWorkspace(): Promise<BusinessWorkspaceOverview> {
  return businessRequest("/business/me")
}

export function getBusinessTeamMembers(params: { page?: number; pageSize?: number; search?: string; role?: string }): Promise<BusinessTeamMembersPage> {
  const query = new URLSearchParams()
  if (params.page) query.set("page", String(params.page))
  if (params.pageSize) query.set("pageSize", String(params.pageSize))
  if (params.search) query.set("search", params.search)
  if (params.role && params.role !== "all") query.set("role", params.role)
  return businessRequest(`/business/me/team?${query.toString()}`)
}

export function getBusinessTeamContacts(): Promise<{ contacts: BusinessTeamContact[] }> {
  return businessRequest("/business/me/team-contacts")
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
  if (params.accountType && params.accountType !== "all") query.set("accountType", params.accountType)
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

export function getBusinessCreatorSpotlight(): Promise<BusinessCreatorSpotlightResponse> {
  return businessRequest("/business/me/creator-spotlight")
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

export async function uploadBusinessWorkspaceBanner(file: File): Promise<{ bannerUrl: string; profileBannerUrl: string }> {
  const form = new FormData()
  form.append("image", file)
  const res = await apiFetch(`${BASE_URL}/business/me/banner`, { method: "POST", body: form, globalLoading: false })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not upload business banner")
  return data as { bannerUrl: string; profileBannerUrl: string }
}

export async function uploadBusinessWorkspaceCardBanner(file: File): Promise<{ cardBannerUrl: string }> {
  const form = new FormData()
  form.append("image", file)
  const res = await apiFetch(`${BASE_URL}/business/me/card-banner`, { method: "POST", body: form, globalLoading: false })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not upload card banner")
  return data as { cardBannerUrl: string }
}

export async function createBusinessMailbox(payload: { localPart: string; displayName?: string }) {
  return businessRequest<{ mailbox: BusinessWorkspaceOverview["mailboxes"][number] }>("/business/me/mailboxes", "POST", payload)
}

export function deleteBusinessMailbox(mailboxId: string): Promise<{ ok: true }> {
  return businessRequest(`/business/me/mailboxes/${encodeURIComponent(mailboxId)}`, "DELETE")
}

export function updateBusinessMailboxVisibility(mailboxId: string, isVisible: boolean) {
  return businessRequest<{ mailbox: BusinessWorkspaceOverview["mailboxes"][number] }>(`/business/me/mailboxes/${encodeURIComponent(mailboxId)}/visibility`, "PATCH", { isVisible })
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

export function getBusinessInboxUnreadSummary() {
  return businessRequest<{ unreadByMailbox: Record<string, number>; totalUnread: number }>("/business/me/inbox/unread-summary")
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
  campaignApplicationId?: string
  formId?: string
}) {
  return businessRequest<{ ok: true; conversationId: string; message: BusinessMessage }>("/business/me/inbox/conversations", "POST", payload)
}

export function replyBusinessConversation(conversationId: string, payload: { text: string; idempotencyKey: string; formId?: string }) {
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
export type TemplateType = "initial" | "followup" | "opened_noreply" | "signature"

type TemplatePayload = {
  id?: string
  name: string
  title: string
  body: string
  type?: TemplateType
  signatureKey?: string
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
    if (data?.error === "signature_feature_plan_required") {
      throw new Error("Email signatures are available on Pro and above.")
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
  reserved?: number
  remaining: number
  suspended?: boolean
  monthKey:  string
  resetAt: string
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
      code === "ai_credits_exhausted" ? (data?.message || "You've run out of AI credits for this billing cycle.")
      : code === "ai_plan_required" ? "AI writing is available on Plus and Max plans."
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

// ===== Creator Manager / AI Team =====
export type AiTeamSettings = {
  automationsEnabled: boolean
  collabsPresenceEnabled: boolean
  hubVisualAgentId: string
  inboxReadEnabled: boolean
  inboxEmbeddingEnabled: boolean
  inboxAutoIndexEnabled: boolean
  inboxAutoIndexIndexedCount: number
  maxInboxDataEligibleSince?: string | null
  inboxCategoryWriteEnabled: boolean
  inboxReplyEnabled: boolean
  inboxComposeEnabled: boolean
  inboxArchiveEnabled: boolean
  inboxTrashEnabled: boolean
  inboxPermanentDeleteEnabled: boolean
  autoCategorizeEnabled: boolean
  autoCategorizeCreateCategoriesEnabled: boolean
  inboxReplyWorkflowEnabled: boolean
  inboxReplyResponseMode: "summarize" | "prepare_draft"
  autoReplyPublicSocialEnabled: boolean
  brandOpportunityWorkflowEnabled: boolean
  brandOpportunityResponseMode: "summarize" | "prepare_options"
  brandOpportunityChatMode: "per_brand" | "single_chat"
  brandOpportunityGuidance: string
  outreachFollowupWorkflowEnabled: boolean
  outOfOfficeFollowupSchedulingEnabled: boolean
  brandDiscoveryEnabled: boolean
  brandDiscoveryCategories: string[]
  brandDiscoveryUseProfile: boolean
  brandDiscoveryExcludeContacted: boolean
  brandDiscoveryMaxResults: 3 | 5 | 10
  brandDiscoveryIntervalHours: 168 | 336 | 720
  brandDiscoveryNextRunAt: string | null
  brandOutreachMode: "manual" | "approval" | "send_on_request" | "custom"
  brandSearchEnabled: boolean
  brandPitchDraftEnabled: boolean
  brandFollowupDraftEnabled: boolean
  brandOpenedNoReplyDraftEnabled: boolean
  brandChatSendEnabled: boolean
  timezone: string
}

export type AiTeamAssignment = {
  id: string
  userId: string
  automationId: string
  collabId: string
  collabIdentity?: {
    name: string
    role: "LEAD" | "MANAGER" | "SPECIALIST" | "WORKFLOW"
    specialty: string
    avatar: { initials: string; palette: string }
  } | null
  collabIdentities?: Array<{
    agentId: string
    identity: AiTeamCollabIdentity
  }>
  workflowIdentity?: AiTeamCollabIdentity | null
  assignmentKey: string
  title: string
  trigger: "schedule" | "event"
  status: "active" | "paused"
  approvalMode: "automatic" | "review"
  timezone: string
  intervalHours: number | null
  nextRunAt: string | null
  lastRunAt: string | null
  lastExecutionId: string | null
  updatedAt: string | null
}

export type AiTeamAssignmentRun = {
  id: string
  status: "running" | "succeeded" | "partial" | "failed" | "blocked" | "skipped"
  trigger: "chat" | "schedule" | "event"
  startedAt: string | null
  completedAt: string | null
  durationMs: number
  inputTokens: number
  outputTokens: number
  estimatedCostUsd: number | null
  resultSummary: string
  errorCode: string | null
}

export type AiTeamChatMessage = {
  id: string
  role: "user" | "assistant"
  content: string
  executionId: string | null
  metadata?: {
    kind: "selector_response" | "brand_search_results" | "brand_send_clarification" | "brand_send_contact_picker" | "brand_email_sent" | "brand_email_batch_sent" | "inbox_search" | "inbox_indexed" | "inbox_action" | "inbox_thread_preview" | "inbox_conversation_picker" | "inbox_category_picker" | "inbox_category_created" | "inbox_reply_clarification" | "inbox_compose_clarification" | "inbox_reply_review" | "email_draft_created" | "account_profile_answer" | "account_plan_answer" | "profile_updated" | "profile_bio_draft" | "pending_username_change" | "pending_affiliate_support_change" | "affiliate_account_answer" | "featured_work_picker" | "text_choice" | "profile_photo_actions" | "profile_banner_picker" | "creator_templates" | "creator_template_quota" | "creator_template_detail" | "creator_template_change" | "workflow_settings_change" | "hub_workflow_handoff" | "hub_handoff_intro" | "hub_handoff_request" | "platform_knowledge" | "collab_scope_guidance"
    brands?: Array<{ id: string; name: string; description: string; tags: string[]; matchedTerms?: string[]; eligibleContactCount: number; replyRate: number | null; estimatedHumanReplyRate?: number | null; relevanceScore?: number; platformSignals?: string[]; platformEvidenceConfidence?: "high" | "medium" | "limited" }>
    availableBrandIds?: string[]
    draftId?: string
    drafts?: Array<{ draftId: string; brandId: string; brandName: string; subject: string; body: string; contentLanguage?: string }>
    brandId?: string
    brandName?: string
    subject?: string
    fields?: string[]
    bio?: string
    action?: "remove" | "hide" | "show"
    title?: string
    hint?: string
    choices?: Array<{ label: string; value: string; description?: string }>
    brandGroups?: Array<{ brandId: string; brandName: string; choices: Array<{ label: string; value: string; description?: string }> }>
    preparedMessages?: Array<{ brandName: string; subject: string; bodyPreview: string }>
    automaticBrands?: string[]
    unavailableBrandNames?: string[]
    brandCount?: number
    sentBrands?: Array<{ brandName: string; sentCount: number; skippedCount: number; failedCount: number; conversationIds: string[] }>
    pendingActionId?: string
    contactCount?: number
    multipleRecipients?: boolean
    totalEligibleContactCount?: number
    allContactsSelected?: boolean
    sentCount?: number
    skippedCount?: number
    failedCount?: number
    language?: "pt" | "en"
    internal?: boolean
    sourceMessageId?: string
    conversationId?: string
    state?: "needs_review" | "auto_replied"
    summary?: string
    featuredWorkItems?: Array<{ url: string; platform: "youtube" | "tiktok" | "instagram"; videoId: string; itemNumber: number; visible: boolean; thumbnailUrl: string | null }>
    platformFilter?: "youtube" | "tiktok" | "instagram" | null
    hasPhoto?: boolean
    currentBanner?: string
    bannerOptions?: Array<{ id: "signature" | "sunset" | "ocean" | "blush" | "talent" | "talent-aurora" | "pro-ember" | "plus-prism" | "max-gold"; available: boolean; requiredPlan?: string | null }>
    quota?: { used: number; limit: number; remaining: number }
    templateGroup?: "all" | "signature"
    signatureCount?: number
    followupsAvailable?: boolean
    openedNoReplyAvailable?: boolean
    platformKnowledgeSources?: Array<{ id: string; title: string; kind: "tutorial" | "playbook"; topic: string; summary: string; steps: Array<{ title: string; body: string; icon: string; path: string }>; version: number; updatedAt: string | Date | null }>
    targetType?: "collab" | "manager" | "guide"
    targetCollabId?: string
    targetPath?: string
    targetLabel?: string
    handoff?: { id: string; collabId: string; title: string; conversationTitle: string; reason: string }
    pendingAction?: { actionId: string; type?: "username_change" | "affiliate_support_change" | "template_change" | "inbox_action" | "workflow_settings"; operation?: "create" | "update" | "delete" | "reply" | "compose" | "archive" | "unarchive" | "trash" | "restore" | "delete_permanently" | "categorize"; status: "pending" | "processing" | "confirmed" | "cancelled" | "expired" | "conflict" | "failed"; automationId?: string; workflowName?: string; workflowStatus?: "active" | "paused" | "unchanged"; settings?: Record<string, unknown>; permissionChanges?: string[]; permissionLabels?: Record<string, string>; currentUsername?: string; requestedUsername?: string; currentCode?: string | null; requestedCode?: string; requestedOwnerName?: string; domain?: string; changesRemaining?: number; expiresAt: string; template?: { id: string; name: string; title: string; type: "initial" | "followup" | "opened_noreply" | "signature"; signatureKey?: string; typeLabel: string; body?: string; bodyPreview: string; attachments: Array<{ filename: string; contentType: string; size: number }>; updatedAt: string | null } }
    template?: { id: string; name: string; title: string; type: "initial" | "followup" | "opened_noreply" | "signature"; signatureKey?: string; typeLabel: string; body?: string; bodyPreview: string; attachments: Array<{ filename: string; contentType: string; size: number }>; updatedAt: string | null }
    templates?: Array<{ id: string; name: string; title: string; type: "initial" | "followup" | "opened_noreply" | "signature"; signatureKey?: string; typeLabel: string; body?: string; bodyPreview: string; attachments: Array<{ filename: string; contentType: string; size: number }>; updatedAt: string | null }>
    operation?: "list" | "quota" | "read" | "create" | "update" | "delete" | "search" | "filter" | "reply" | "compose" | "archive" | "unarchive" | "trash" | "restore" | "delete_permanently" | "categorize" | "create_category"
    semantic?: boolean
    analyzedCount?: number
    embeddedCount?: number
    moreAvailable?: boolean
    semanticReady?: boolean
    results?: Array<{ conversationId: string; messageId: string; subject: string; summary: string; intent: string; category: string; urgency: string; receivedAt: string; relevance: number | null; status?: string; unreadCount?: number; hasAttachments?: boolean }>
    inboxOperation?: "search" | "filter" | "read" | "reply" | "compose" | "archive" | "unarchive" | "trash" | "restore" | "delete_permanently" | "categorize" | "create_category"
    selectionOperation?: "read" | "reply" | "archive" | "unarchive" | "trash" | "categorize"
    requestPrompt?: string
    autoSend?: boolean
    capabilities?: { read?: boolean; reply?: boolean; compose?: boolean; categorize?: boolean; archive?: boolean; trash?: boolean; permanentlyDelete?: boolean }
    categories?: Array<{ id: string; name: string; color: string; icon: string }>
    canSend?: boolean
    inboxDraft?: { conversationId: string | null; recipients: string[]; subject: string; html?: string; text?: string; categoryName?: string }
    messages?: Array<{ direction: "inbound" | "outbound"; body: string; createdAt: string; attachmentCount: number }>
  } | null
  execution?: Pick<AiTeamExecution, "id" | "status" | "intent" | "routedAction" | "routeConfidence" | "recoveryAttempts" | "failureStage" | "userOutcome" | "resultSummary" | "model" | "inputTokens" | "outputTokens" | "creditsCharged" | "estimatedCostUsd" | "durationMs" | "steps"> | null
  model?: string | null
  inputTokens?: number
  outputTokens?: number
  creditsCharged?: number
  estimatedCostUsd?: number | null
  createdAt: string
}

export type AiTeamChatConversation = {
  id: string
  title: string
  collabId?: string | null
  origin?: { workflowId: string; sourceType: "inbox_email" | "brand_opportunity" | "campaign" | "manager_handoff"; sourceId: string } | null
  collabIdentity?: AiTeamCollabIdentity | null
  collaboratorIdentities?: Array<{ agentId: string; identity: AiTeamCollabIdentity }>
  updatedAt: string
  preview: string
  unreadCount: number
  messages?: AiTeamChatMessage[]
}

export type AiTeamCollabIdentity = {
  name: string
  title?: string
  role: "LEAD" | "MANAGER" | "SPECIALIST" | "WORKFLOW"
  specialty: string
  avatar: { initials: string; palette: "violet" | "teal" | "rose" | "amber" }
}

export type AiTeamCreatorSpecialist = {
  id: string
  kind: "specialist"
  title: string
  description: string
  identity: AiTeamCollabIdentity
}

export type AiTeamCreatorManager = {
  id: string
  kind: "manager"
  title: string
  description: string
  identity: AiTeamCollabIdentity
  collaborators: Array<{ agentId: string; identity: AiTeamCollabIdentity }>
}

export type AiTeamExecution = {
  id: string
  userId: string
  userName: string
  userEmail: string
  plan: string
  conversationId: string | null
  workflowTaskId?: string | null
  traceId?: string | null
  runtimeId?: string | null
  runtimeCommitSha?: string | null
  architectureVersion?: string | null
  workflowStatus?: string | null
  automationId: string | null
  assignmentId: string | null
  trigger: "chat" | "schedule" | "event"
  status: "running" | "succeeded" | "partial" | "failed" | "blocked" | "skipped"
  intent: string
  routedAction?: string | null
  routeConfidence?: "low" | "medium" | "high" | null
  recoveryAttempts?: number
  failureStage?: string | null
  userOutcome?: "helpful" | "needs_improvement" | null
  requestSummary: string
  resultSummary: string
  errorCode: string | null
  model: string | null
  inputTokens: number
  outputTokens: number
  totalTokens: number
  creditsCharged: number
  estimatedCostUsd: number | null
  durationMs: number
  modelCallCount?: number
  modelCallSummaries?: Array<{ stage: string; model: string; reasoningEffort: string | null; status: string }>
  cachedInputTokens?: number
  cacheWriteTokens?: number
  cacheTelemetryCalls?: number
  cacheTelemetryComplete?: boolean
  modelCalls?: Array<{
    callIndex: number; stage: string; model: string; requestedModel?: string; reasoningEffort?: string | null
    inputTokens: number; outputTokens: number; cachedInputTokens?: number; cacheWriteTokens?: number
    estimatedCostUsd?: number | null; durationMs: number; status: string; providerRequestId?: string | null
    errorCode?: string | null; providerError?: Record<string, unknown> | null
  }>
  contextMetrics?: Record<string, unknown> | null
  capabilityEvents?: Array<Record<string, unknown>>
  toolDiscoveryEvents?: Array<Record<string, unknown>>
  traceEvents?: Array<{
    sequence: number; traceId: string; executionId: string | null; conversationId: string | null; taskId: string | null
    at: string; component: string; stage: string; status: string; durationMs: number | null; callId: string | null
    callIndex: number | null; capability: string | null; handler: string | null; workflowId: string | null
    disposition: string | null; model: string | null; requestedModel: string | null; reasoningEffort: string | null
    inputTokens: number; outputTokens: number; cachedInputTokens: number; cacheWriteTokens: number
    estimatedCostUsd: number | null; providerRequestId: string | null; contextMetrics: Record<string, unknown> | null
    argumentSummary: Record<string, unknown> | null; evidenceToolNames: string[]
    error: Record<string, any> | null; runtimeId: string; commitSha: string; architectureVersion: string
  }>
  failureDetails?: Record<string, any> | null
  steps: Array<{
    agentId: string
    agentName: string
    collabIdentity?: AiTeamCollabIdentity | null
    kind: "manager" | "department_manager" | "specialist" | "workflow" | "tool" | "policy"
    status: "succeeded" | "failed" | "blocked" | "skipped"
    model?: string | null
    toolName?: string | null
    promptSummary: string
    outputSummary: string
    durationMs: number
    inputTokens: number
    outputTokens: number
    creditsCharged?: number
    estimatedCostUsd?: number | null
  }>
  createdAt: string
  completedAt: string | null
}

export type AiTeamAgentConfig = {
  id: string
  name: string
  initials: string
  collabIdentity: AiTeamCollabIdentity
  kind: "General Manager" | "Department Manager" | "Specialist" | "Workflow Service"
  title: string
  department: string
  model: string
  reasoningEffort?: "none" | "low" | "medium" | "high" | "xhigh" | "max"
  version: string
  status: "Active" | "Idle" | "Degraded" | "Planned"
  availability: "Active" | "Planned"
  summary: string
  tags: string[]
  responsibilities: string[]
  promptVersion: string
  promptSummary: string
  tools: Array<{ name: string; purpose: string; access: "Read" | "Write" | "Internal" }>
  permissions: string[]
  dependencies: string[]
  inputContract: {
    summary: string
    fields: Array<{
      name: string
      requirement: "required" | "optional" | "conditional"
      condition?: string
      type: string
      format: string
      source: string
      stage: "coordinator" | "runtime" | "model"
      description: string
    }>
    outputFormat: string
  } | null
  metrics: { calls: number; failures: number; inputTokens: number; outputTokens: number; tokens: number; averageDurationMs: number; estimatedCostUsd: number | null }
}

export type AiTeamDepartmentConfig = { id: string; name: string; summary: string; managerId: string | null; agentIds: string[]; availability: "Active" | "Planned" }
export type AiTeamToolConfig = { name: string; purpose: string; access: "Read" | "Write" | "Internal"; agentIds: string[]; tags: string[]; availability: "Active" | "Planned"; executionCount: number; recentExecutionAt: string | null }
export type AiTeamAutomationConfig = { id: string; name: string; trigger: string; description: string; sequence: string[]; requiredSettings: string[]; upstreamAgents?: string[]; upstreamWorkflows?: string[]; downstreamWorkflows?: string[]; queueCounts?: Record<string, number> | null; tags: string[]; availability: "Active" | "Planned"; adminOnly?: boolean; executionCount: number; recentExecutionAt: string | null; recentExecutionStatus?: AiTeamExecution["status"] | null; recentExecutionErrorCode?: string | null; succeededCount?: number; partialCount?: number; failedCount?: number }
export type AiTeamAdminCatalog = {
  generatedAt: string
  organization: { generalManagerId: string; managerHandoffAgentIds: string[]; departments: AiTeamDepartmentConfig[] }
  agents: AiTeamAgentConfig[]
  tools: AiTeamToolConfig[]
  automations: AiTeamAutomationConfig[]
  totalConfiguredExecutions: number
  lastExecutionAt: string | null
}

export type AiKnowledgeStep = { title: string; body: string; icon: string; path: string }
export type AiKnowledgeContent = {
  title: string
  kind: "tutorial" | "playbook"
  topic: string
  audience: "creator" | "business" | "both"
  language: "pt" | "en" | "both"
  tags: string[]
  summary: string
  body: string
  steps: AiKnowledgeStep[]
}
export type AiKnowledgeDocument = {
  id: string
  slug: string
  draft: AiKnowledgeContent
  published: AiKnowledgeContent | null
  status: "draft" | "published" | "draft_update" | "archived"
  publishedVersion: number
  publishedAt: string | null
  updatedAt: string
  createdAt: string
  createdByUserId: string
  updatedByUserId: string
  publishedByUserId: string | null
  embedded: boolean
}
export type AiPlatformGuardrail = { id: string; title: string; detail: string; enforcement: string; source: string }
export type AiKnowledgeLibrary = { documents: AiKnowledgeDocument[]; guardrails: AiPlatformGuardrail[]; semanticConfigured: boolean }

export type AiTeamUsage = {
  days: number
  window?: AdminNotificationWindow | null
  summary: { calls: number; succeeded: number; partial: number; failed: number; blocked: number; running: number; skipped: number; awaitingInput: number; awaitingConfirmation: number; modelCalls: number; inputTokens: number; outputTokens: number; cachedInputTokens: number; cacheWriteTokens: number; cacheTelemetryCalls: number; totalTokens: number; credits: number; estimatedCostUsd: number | null; averageDurationMs: number }
  byAgent: Array<{ _id: string; label: string; calls: number; inputTokens: number; outputTokens: number; creditsCharged: number; failures: number; averageDurationMs: number; estimatedCostUsd: number | null }>
  byModel: Array<{ _id: string | null; reasoningEffort?: string | null; calls: number; inputTokens: number; outputTokens: number; cachedInputTokens?: number; cacheWriteTokens?: number; credits: number; estimatedCostUsd: number | null }>
  byCapability?: Array<{ name: string; calls: number; failed: number; blocked: number; estimatedCostUsd: number | null }>
  byErrorCode?: Array<{ code: string; calls: number; latestAt: string | null }>
  byWorkflow: Array<{ category: string; trigger: string; intent: string; automationId: string | null; calls: number; inputTokens: number; outputTokens: number; estimatedCostUsd: number | null }>
  routingOutcomes?: Array<{ action: string; status: string; failureStage: string | null; confidence: string | null; calls: number; recoveryAttempts: number; helpfulFeedback: number; needsImprovementFeedback: number; averageDurationMs: number; totalTokens: number; estimatedCostUsd: number | null }>
  daily: Array<{ _id: string; calls: number; tokens: number; credits: number }>
  byUser: Array<{ userId: string; name: string; email: string; plan: string; calls: number; inputTokens: number; outputTokens: number; totalTokens: number; credits: number; failed: number; estimatedCostUsd: number | null }>
  providerUsage?: {
    calls: number
    estimatedCostUsd: number | null
    byProvider: Array<{ provider: string; operation: string; model: string; unit: string; calls: number; quantity: number; estimatedCostUsd: number | null; unpricedCalls: number }>
    byUser: Array<{ userId: string; name: string; email: string; plan: string; provider: string; calls: number; voyageTokens: number; audioMinutes: number; estimatedCostUsd: number | null }>
  }
  creditAccounting?: { tariffVersion: string; userAttributed: Array<{ category: string; provider: string | null; model: string | null; agentId: string | null; tariffVersion: string; status: string; events: number; costUsd: number; inputTokens: number; cachedInputTokens: number; outputTokens: number }> }
}
export type AdminAiTeamPlatformControl = { managerChatEnabled: boolean; automationsEnabled: boolean; updatedAt: string | null }
export type AdminBrandIntelligenceRow = {
  id: string; name: string; tags: string[]; relevanceScore: number; responseRate: number | null; humanResponseRate: number | null
  outreachCount: number; replyCount: number; estimatedHumanReplyCount: number; estimatedAutomatedReplyCount: number; humanReplyMomentum: number
  campaignApplicationCount: number; decidedApplicationCount: number; acceptedApplicationCount: number
  campaignCloseRate: number | null; openPaidCampaignCount: number; openGiftCampaignCount: number
  classifiedOpportunityCount: number; paidOfferSignalCount: number; prOfferSignalCount: number
  addressRequestSignalCount: number; paidActivityEstimate: "high" | "moderate" | "emerging" | "no_signal"; prActivityEstimate: "high" | "moderate" | "emerging" | "no_signal"
  lastOpportunityAt: string | null; evidenceConfidence: "high" | "medium" | "limited"
}
export type AdminBrandIntelligence = { total: number; items: AdminBrandIntelligenceRow[]; computedAt: string; scoreVersion: string }

async function aiTeamRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await apiFetch(`${BASE_URL}/ai-team/${path.replace(/^\//, "")}`, {
    ...init,
    globalLoading: false,
    timeoutMs: init.method === "POST" ? 90_000 : 30_000,
  })
  const text = await response.text().catch(() => "")
  let data: any = {}
  try { data = text ? JSON.parse(text) : {} } catch {}
  if (!response.ok) {
    const error: any = new Error(data?.error || "ai_team_request_failed")
    error.code = data?.error || "ai_team_request_failed"
    error.status = response.status
    error.details = data?.details || data?.credits || null
    throw error
  }
  return data as T
}

export type RuntimeIdentity = { status: string; runtimeId: string; instanceId: string | null; commitSha: string; architectureVersion: string }
export async function getRuntimeIdentity(): Promise<RuntimeIdentity> {
  const response = await apiFetch(`${BASE_URL}/health/runtime`, { globalLoading: false, timeoutMs: 5_000 })
  if (!response.ok) throw new Error("runtime_identity_unavailable")
  return response.json() as Promise<RuntimeIdentity>
}

export function getCreatorManagerSettings() {
  return aiTeamRequest<{ settings: AiTeamSettings; assignments: AiTeamAssignment[]; plan: string; canUseAI: boolean; canAutoIndexInbox: boolean; inboxAutoIndexPaused: boolean; voyageConfigured: boolean; voyageVectorSearchConfigured: boolean; voyageVectorSearchReason?: string; credits: AiCreditsStatus; modelsByAgent: Partial<Record<"general-manager" | "pitch-writer" | "follow-up-writer" | "inbox-classifier" | "brand-enrichment-specialist", { model: string; reasoningEffort: string }>>; categoriesLimit: number }>("manager/settings")
}

export function updateCreatorManagerSettings(patch: Partial<AiTeamSettings>) {
  return aiTeamRequest<{ ok: boolean; settings: AiTeamSettings; assignments: AiTeamAssignment[]; canAutoIndexInbox: boolean; inboxAutoIndexPaused: boolean; voyageConfigured: boolean; voyageVectorSearchConfigured: boolean; voyageVectorSearchReason?: string; credits: AiCreditsStatus }>("manager/settings", {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch),
  })
}

export function getCreatorManagerPresencePreference() {
  return aiTeamRequest<{ collabsPresenceEnabled: boolean }>("manager/presence-preference")
}

export function updateCreatorManagerPresencePreference(collabsPresenceEnabled: boolean) {
  return aiTeamRequest<{ collabsPresenceEnabled: boolean }>("manager/presence-preference", {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ collabsPresenceEnabled }),
  })
}

export function listCreatorManagerAssignments() {
  return aiTeamRequest<{
    assignments: AiTeamAssignment[]
    platformEnabled: boolean
    unreadReviewAlerts: { conversationId: string | null; count: number }
  }>("manager/assignments")
}

export function listCreatorManagerCollabs() {
  return aiTeamRequest<{ manager: AiTeamCollabIdentity | null; managers: AiTeamCreatorManager[]; specialists: AiTeamCreatorSpecialist[] }>("manager/collabs")
}

export function updateCreatorManagerAssignment(id: string, patch: { status: "active" | "paused"; intervalHours?: number }) {
  return aiTeamRequest<{ assignment: AiTeamAssignment; assignments: AiTeamAssignment[] }>(`manager/assignments/${encodeURIComponent(id)}`, {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch),
  })
}

export function listCreatorManagerAssignmentRuns(id: string, limit = 8) {
  const query = new URLSearchParams({ limit: String(limit) })
  return aiTeamRequest<{ runs: AiTeamAssignmentRun[] }>(`manager/assignments/${encodeURIComponent(id)}/runs?${query.toString()}`)
}

export function listCreatorManagerConversations() {
  return aiTeamRequest<{ conversations: AiTeamChatConversation[] }>("manager/conversations")
}

export function createCreatorManagerConversation(collabId?: string | null) {
  return aiTeamRequest<{ conversation: AiTeamChatConversation }>("manager/conversations", {
    method: "POST",
    ...(collabId ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ collabId }) } : {}),
  })
}

export function getCreatorManagerConversation(id: string) {
  return aiTeamRequest<{ conversation: AiTeamChatConversation }>(`manager/conversations/${encodeURIComponent(id)}`)
}

export function renameCreatorManagerConversation(id: string, title: string) {
  return aiTeamRequest<{ conversation: AiTeamChatConversation }>(`manager/conversations/${encodeURIComponent(id)}`, {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title }),
  })
}

export function deleteCreatorManagerConversation(id: string) {
  return aiTeamRequest<{ ok: boolean }>(`manager/conversations/${encodeURIComponent(id)}`, { method: "DELETE" })
}

export function sendCreatorManagerMessage(id: string, content: string, requestId: string, context?: { selectedBrandId?: string; selectedBrandIds?: string[]; selectedTemplateId?: string; selectedBrandContactEmails?: string[]; selectedBrandBatchRecipients?: Array<{ brandId: string; emails: string[] }>; selectedInboxConversationId?: string; selectedInboxOperation?: string; selectedInboxRequestPrompt?: string; selectedInboxCategoryName?: string; selectorResponseSourceMessageId?: string; selectorResponseLabel?: string }) {
  return aiTeamRequest<{ conversationId: string; message: AiTeamChatMessage; execution: AiTeamExecution; credits: AiCreditsStatus | null; errorCode: string | null }>(`manager/conversations/${encodeURIComponent(id)}/messages`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content, requestId, context }),
  })
}

export function submitCreatorManagerExecutionFeedback(executionId: string, outcome: "helpful" | "needs_improvement") {
  return aiTeamRequest<{ executionId: string; outcome: "helpful" | "needs_improvement"; updatedAt: string }>(`manager/executions/${encodeURIComponent(executionId)}/feedback`, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ outcome }),
  })
}

export function transcribeCreatorManagerAudio(audio: Blob, durationMs: number) {
  const body = new FormData()
  const mime = audio.type.toLowerCase().split(";")[0]
  const extension = mime.includes("webm") ? "webm" : mime.includes("ogg") ? "ogg" : mime.includes("wav") ? "wav" : "mp4"
  body.append("audio", audio, `manager-voice.${extension}`)
  body.append("durationMs", String(Math.max(0, Math.round(durationMs))))
  return aiTeamRequest<{ text: string; languages: string[]; durationMs: number }>("manager/transcribe", {
    method: "POST", body,
  })
}

export function decideCreatorManagerAction(conversationId: string, actionId: string, decision: "confirm" | "cancel", payload?: { subject?: string; html?: string; text?: string; recipientEmails?: string[]; attachments?: ReplyAttachment[] }) {
  return aiTeamRequest<{ ok: boolean; status: "confirmed" | "cancelled" | "failed" | "expired"; username?: string; domain?: string; code?: string; ownerName?: string; automationId?: string; assignment?: any; operation?: "create" | "update" | "delete" | "reply" | "compose" | "archive" | "unarchive" | "trash" | "restore" | "delete_permanently" | "categorize"; name?: string; templateType?: "initial" | "followup" | "opened_noreply" | "signature"; signatureKey?: string; message?: string; sent?: number; failedCount?: number; conversationIds?: string[] }>(`manager/conversations/${encodeURIComponent(conversationId)}/actions/${encodeURIComponent(actionId)}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ decision, payload }),
  })
}

export function getAdminAiTeamCatalog() {
  return aiTeamRequest<AiTeamAdminCatalog>("admin/catalog")
}

export function getAdminAiTeamBrandIntelligence(params: { limit?: number; offset?: number; q?: string } = {}) {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) if (value !== undefined && value !== "") query.set(key, String(value))
  return aiTeamRequest<AdminBrandIntelligence>(`admin/brand-intelligence${query.size ? `?${query}` : ""}`)
}

export function getAdminAiKnowledge() {
  return aiTeamRequest<AiKnowledgeLibrary>("admin/knowledge")
}

export function createAdminAiKnowledge(draft: AiKnowledgeContent) {
  return aiTeamRequest<{ document: AiKnowledgeDocument }>("admin/knowledge", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(draft),
  })
}

export function updateAdminAiKnowledge(id: string, draft: AiKnowledgeContent) {
  return aiTeamRequest<{ document: AiKnowledgeDocument }>(`admin/knowledge/${encodeURIComponent(id)}`, {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(draft),
  })
}

export function publishAdminAiKnowledge(id: string) {
  return aiTeamRequest<{ document: AiKnowledgeDocument; embedded: boolean }>(`admin/knowledge/${encodeURIComponent(id)}/publish`, { method: "POST" })
}

export function unpublishAdminAiKnowledge(id: string) {
  return aiTeamRequest<{ document: AiKnowledgeDocument }>(`admin/knowledge/${encodeURIComponent(id)}/unpublish`, { method: "POST" })
}

export function deleteAdminAiKnowledge(id: string) {
  return aiTeamRequest<{ ok: boolean }>(`admin/knowledge/${encodeURIComponent(id)}`, { method: "DELETE" })
}

export function listAdminAiTeamExecutions(params: Record<string, string | number | undefined> = {}) {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) if (value !== undefined && value !== "") query.set(key, String(value))
  return aiTeamRequest<{ data: AiTeamExecution[]; page: number; limit: number; total: number; pages: number }>(`admin/executions${query.size ? `?${query}` : ""}`)
}

export function getAdminAiTeamExecution(id: string) {
  return aiTeamRequest<{ execution: AiTeamExecution }>(`admin/executions/${encodeURIComponent(id)}`)
}

export function getAdminAiTeamUsage(period: number | AdminNotificationWindow = 30) {
  const query = typeof period === "number" ? `days=${period}` : `window=${encodeURIComponent(period)}`
  return aiTeamRequest<AiTeamUsage>(`admin/usage?${query}`)
}

export function getAdminAiTeamPlatformControl() {
  return aiTeamRequest<AdminAiTeamPlatformControl>("admin/platform-control")
}

export function updateAdminAiTeamPlatformControl(patch: Partial<Pick<AdminAiTeamPlatformControl, "managerChatEnabled" | "automationsEnabled">>) {
  return aiTeamRequest<{ ok: true } & AdminAiTeamPlatformControl>("admin/platform-control", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  })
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
    /** Legacy count of brands with at least one PRO contact. */
    withProEmails: number
    /** Total email-list entries whose contact is marked pro:true. */
    proEmailAddresses: number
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
    outboundToday?: number
    outboundLast7d?: number
    outboundLast30d?: number
    outboundAllTime?: number
    inboundLast24h?: number
    inboundToday?: number
    inboundLast7d?: number
    inboundLast30d?: number
    inboundAllTime?: number
    emailTrafficThisMonth?: { wecollab: number; resend: number }
    emailTrafficLast24h?: { wecollab: number; resend: number }
    emailTrafficToday?: { wecollab: number; resend: number }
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

export type AdminEmailAddonOverview = {
  currency: string
  packs: Array<{ key: string; label: string; emails: number; priceCents: number; purchases: number; emailsGranted: number; revenueCents: number }>
  purchases: number
  emailsGranted: number
  revenueCents: number
  generatedAt: string
}

export async function getAdminEmailAddonOverview(opts: { window?: "24h" | "today" | "7d" | "30d" | "90d" | "all" | "custom"; from?: string; to?: string } = {}): Promise<AdminEmailAddonOverview> {
  const query = new URLSearchParams(Object.entries(opts).filter(([, value]) => !!value) as [string, string][])
  const response = await apiFetch(`${BASE_URL}/admin/email-addons/overview?${query}`, { method: "GET", globalLoading: false, cache: "no-store" })
  if (!response.ok) throw new Error("Failed to load ADD1 sales")
  return await response.json() as AdminEmailAddonOverview
}

export async function fetchAdminOverview(opts?: { days?: number; from?: string; to?: string; window?: "24h" | "today" | "7d" | "30d" | "90d" | "all" }): Promise<AdminOverview> {
  const params = new URLSearchParams()
  if (opts?.window) {
    params.set("window", opts.window)
  } else if (opts?.from && opts?.to) {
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
  role: "Creator" | "Adm" | "Influencer" | "Business"
  accountTypes?: string[]
  plan: PlanName | "talent"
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

export type AdminTopCreatorsResponse = {
  data: Array<{ userId: string; name: string; email: string; plan: string; sent: number }>
  page: number
  limit: number
  total: number
  totalPages: number
}

export type AdminTalentAccount = {
  id: string
  name: string
  email: string
  username: string
  profilePhotoUrl?: string | null
  role?: "Creator" | "Adm" | "Influencer"
  talentManagerStatus?: "active" | "paused" | null
  talentRelationship?: { status: "active" | "paused"; managerUserId: string } | null
}
export type AdminTalentCreatorRow = {
  relationshipId: string
  status: "active" | "paused"
  linkedAt: string
  creator: AdminTalentAccount
  activity: { sent: number; received: number; conversations: number; unreadConversations: number; latestActivityAt: string | null }
}
export type AdminTalentManagerRow = {
  id: string
  status: "active" | "paused"
  enabledAt: string
  updatedAt: string
  manager: AdminTalentAccount
  metrics: { linkedCreators: number; activeCreators: number; sent: number; received: number; conversations: number; unreadConversations: number; latestActivityAt: string | null }
  creators: AdminTalentCreatorRow[]
}
export type AdminTalentOverview = {
  ok: true
  periodDays: number
  totals: { managers: number; activeManagers: number; linkedCreators: number; activeCreators: number; sent: number; received: number; unreadConversations: number }
  managers: AdminTalentManagerRow[]
  events: Array<{ id: string; action: string; label: string; note: string; createdAt: string; actor: AdminTalentAccount; manager: AdminTalentAccount; creator: AdminTalentAccount | null }>
}

export type AdminTalentFinancialSummary = {
  ok: true
  managers: number
  activeManagers: number
  talentUsers: number
  emailActivity: { sentAllTime: number; sentLast30Days: number; repliesAllTime: number; repliesLast30Days: number }
  campaigns: { pending: number; approved: number; declined: number; expired: number; cancelled: number; total: number }
  prs: { pending: number; approved: number; declined: number; expired: number; cancelled: number; total: number; awaitingShipment: number; shipped: number }
  finance: {
    approvedOffers: number
    pendingOfferGross: Record<string, number>
    creatorPending: Record<string, number>
    creatorReceived: Record<string, number>
    feePending: Record<string, number>
    feeReceived: Record<string, number>
  }
  platformFees: { window: "24h" | "today" | "7d" | "30d" | "90d" | "all" | "custom"; received: Record<string, number>; pending: Record<string, number> }
  feeReceivedYearToDate: Record<string, number>
}

export type TalentWorkspaceActivity = { sent: number; received: number; sentByManager: number; activeConversations: number; unreadConversations: number; lastActivityAt: string | null }
export type TalentBrandContact = { brandId: string; brandName: string; firstContactAt: string; latestContactAt: string; brandImageUrl?: string | null }
export type TalentCreatorBrandContactEvent = { id: string; conversationId: string; type: "contact" | "conversation" | "followup"; maskedAddress: string; contactedAt: string; status: string }
export type TalentCreatorBrandActivity = { brandId: string; brandName: string; brandImageUrl: string | null; recipientCount: number; contactCount: number; receivedCount: number; conversationCount: number; followupCount: number; firstContactAt: string | null; latestContactAt: string | null; latestContactMaskedAddress: string | null; contactDates: string[]; receivedDates: string[]; conversationDates: string[]; followupDates: string[] }
export type TalentCreatorBrandContactLog = { brandId: string; brandName: string; events: TalentCreatorBrandContactEvent[] }
export type TalentBrandHistorySummary = { brandId: string; brandName: string; latestContactAt: string; latestCreatorId: string; latestCreatorName: string; contactCount: number }
export type TalentBrandHistoryContact = { id: string; conversationId: string; creatorId: string; creatorName: string; recipient: string; subject: string; contactedAt: string; status: string; brandId?: string; brandName?: string }
export type TalentBrandContactHistoryPage = { contacts: TalentBrandHistoryContact[]; page: number; limit: number; total: number; totalPages: number }
export type TalentOffer = {
  id: string; creatorId: string; managerId: string; kind: "paid" | "pr"; brandId: string | null; brandName: string; brandImageUrl?: string | null;
  title: string; briefing: string; deliverables: string; grossAmount: number | null; currency: string;
  managerCommissionPercent: number; managerCommissionAmount: number | null; creatorNetAmount: number | null;
  payoutStatus: "unpaid" | "paid" | "not_applicable"; paidAt: string | null; paidByManagerUserId?: string | null;
  status: "pending" | "approved" | "declined" | "cancelled" | "expired"; creatorDecisionAt: string | null; creatorDecisionNote: string; decisionByManagerUserId?: string | null; managerDecisionSeenAt?: string | null; managerNeedsReview?: boolean; responseDueAt: string | null;
  expectedDeliveryAt: string | null; deliveryDateStatus: "provided" | "not_provided" | "not_applicable";
  shippingCarrier: string; trackingNumber: string; trackingUrl: string; shippedAt: string | null;
  deliveryNotes: string; managerUpdateAt: string | null; createdAt: string; updatedAt: string;
}
export type TalentOfferCreate = {
  kind: "paid" | "pr"; brandId?: string | null; brandName: string; title: string; briefing: string; deliverables?: string;
  grossAmount?: number | null; currency?: string; expectedDeliveryAt?: string | null; responseDueAt: string;
  shippingCarrier?: string; trackingNumber?: string; trackingUrl?: string; shippedAt?: string | null; deliveryNotes?: string;
}
export type TalentEmailTemplateType = "initial" | "followup" | "opened_noreply" | "signature"
export type TalentEmailTemplateAttachment = { filename: string; contentType?: string; content: string; size?: number }
export type TalentEmailTemplate = { id: string; name: string; type: TalentEmailTemplateType; signatureKey?: string; creatorIds: string[]; defaultCreatorIds?: string[]; availableToAll: boolean; subject: string; body: string; attachments: TalentEmailTemplateAttachment[]; createdAt: string; updatedAt: string }
export type TalentEmailTemplateVariable = { key: string; label: string; group: string; description: string; sensitive?: boolean }
export type TalentBrandOutreachCooldown = { creatorId: string; email: string; allowed: boolean; lastSentAt: string | null; nextAllowedAt: string | null; remainingMs: number; cooldownHours: number }
export type TalentWorkspaceAccount = Pick<AdminTalentAccount, "id" | "name" | "username" | "profilePhotoUrl">
export type TalentWorkspaceOverview = {
  ok: true
  platformRole: "Creator" | "Adm" | "Influencer"
  creatorWorkspace: true
  talentRoles: Array<"manager" | "creator">
  manager: null | { status: "active" | "paused"; creators: Array<{ relationshipId: string; linkedAt: string; creator: TalentWorkspaceAccount; activity: TalentWorkspaceActivity }> }
  creatorViews: Array<{ status: "active" | "paused"; linkedAt: string; managerStatus: "active" | "paused"; manager: TalentWorkspaceAccount | null }>
  ownActivity: TalentWorkspaceActivity
  brandContacts: TalentBrandContact[]
  pendingOffersCount: number
  managerOfferNotificationsCount: number
}
export type TalentEmailConversationRow = {
  id: string
  recipient: string
  subject: string
  status: string
  unreadCount: number
  lastMessageAt: string
  createdAt: string
  lastDirection?: "inbound" | "outbound" | null
  hasAttachments?: boolean
  lastOutboundOpenedAt?: string | null
  lastOutboundOpenSignalAt?: string | null
  lastOutboundOpenClassification?: "open_signal" | "suspected_automated" | "unverified" | "none"
  lastOutboundOpenCount?: number
  latest: null | { direction: "inbound" | "outbound"; text: string; createdAt: string; status: string }
}
export type TalentManagerInboxRow = TalentEmailConversationRow & {
  creatorId: string
  creator: TalentWorkspaceAccount | null
  category: null | { id: string; name: string; color: string; icon: string }
}
export type TalentManagerInboxResponse = {
  ok: true
  conversations: TalentManagerInboxRow[]
  page: number
  limit: number
  total: number
  totalPages: number
  unreadThreads: number
  unreadThreadsByCreator: Record<string, number>
  creators: TalentWorkspaceAccount[]
  categories: Array<{ id: string; creatorId?: string | null; creatorName?: string | null; name: string; color: string; icon: string }>
}
export type TalentPeerChatMessage = { id: string; role: "user" | "assistant"; content: string; createdAt: string; senderName: string }
export type TalentPeerChatConversation = { id: string; title: string; updatedAt: string; partner: TalentWorkspaceAccount; unreadCount: number; messages: TalentPeerChatMessage[] }
export type TalentPeerChatListItem = { id: string; relationshipId: string; creatorId: string; partner: TalentWorkspaceAccount; unreadCount: number; lastMessageAt: string; preview: string }

export async function getMyTalentWorkspace(): Promise<TalentWorkspaceOverview> {
  const res = await apiFetch(`${BASE_URL}/talent/me`, { method: "GET", cache: "no-store" })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not load Talent workspace")
  return data as TalentWorkspaceOverview
}

export type TalentManagerOverviewMetrics = {
  ok: true
  period: "lifetime" | "month" | "week"
  sent: number
  openConversations: number
  unreadConversations: number
  offersWaiting: number
  offersAccepted: number
  finance: {
    creatorPending: Record<string, number>
    creatorReceived: Record<string, number>
    feePending: Record<string, number>
    feeReceived: Record<string, number>
  }
}

export async function getTalentManagerOverviewMetrics(period: "lifetime" | "month" | "week"): Promise<TalentManagerOverviewMetrics> {
  const res = await apiFetch(`${BASE_URL}/talent/manager/overview?period=${encodeURIComponent(period)}`, { method: "GET", globalLoading: false, cache: "no-store" })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not load Manager Overview")
  return data as TalentManagerOverviewMetrics
}

export async function listMyTalentBrandActivity(): Promise<TalentCreatorBrandActivity[]> {
  const res = await apiFetch(`${BASE_URL}/talent/my/brand-activity`, { method: "GET", cache: "no-store" })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not load brand activity")
  return Array.isArray(data?.brands) ? data.brands as TalentCreatorBrandActivity[] : []
}

export async function getMyTalentBrandContactLog(brandId: string): Promise<TalentCreatorBrandContactLog> {
  const res = await apiFetch(`${BASE_URL}/talent/my/brand-activity/${encodeURIComponent(brandId)}`, { method: "GET", cache: "no-store" })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not load brand contact log")
  return data as TalentCreatorBrandContactLog
}

export async function listTalentEmailTemplates(): Promise<TalentEmailTemplate[]> {
  const res = await apiFetch(`${BASE_URL}/talent/templates`, { method: "GET", globalLoading: false, cache: "no-store" })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not load email templates")
  return Array.isArray(data.templates) ? data.templates as TalentEmailTemplate[] : []
}

export async function listTalentEmailTemplateVariables(): Promise<TalentEmailTemplateVariable[]> {
  const res = await apiFetch(`${BASE_URL}/talent/template-variables`, { method: "GET", globalLoading: false, cache: "no-store" })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not load template variables")
  return Array.isArray(data.variables) ? data.variables as TalentEmailTemplateVariable[] : []
}

export async function getTalentBrandOutreachCooldown(creatorIds: string[], emails: string[]): Promise<TalentBrandOutreachCooldown[]> {
  const query = new URLSearchParams({ creatorIds: creatorIds.join(","), emails: emails.join(",") })
  const res = await apiFetch(`${BASE_URL}/talent/brand-outreach/cooldown?${query}`, { method: "GET", globalLoading: false, cache: "no-store" })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not check Talent outreach cooldown")
  return Array.isArray(data.cooldowns) ? data.cooldowns as TalentBrandOutreachCooldown[] : []
}

export async function saveTalentEmailTemplate(input: { id?: string; name: string; type?: TalentEmailTemplateType; creatorIds?: string[]; availableToAll?: boolean; subject: string; body: string; attachments?: TalentEmailTemplateAttachment[] }): Promise<TalentEmailTemplate> {
  const res = await apiFetch(`${BASE_URL}/talent/templates`, { method: "POST", headers: { "Content-Type": "application/json", ...authHeaders() }, body: JSON.stringify(input), globalLoading: false })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not save email template")
  return data.template as TalentEmailTemplate
}

export async function setTalentEmailTemplateDefault(templateId: string, creatorId: string): Promise<TalentEmailTemplate> {
  const res = await apiFetch(`${BASE_URL}/talent/templates/${encodeURIComponent(templateId)}/default`, { method: "PATCH", headers: { "Content-Type": "application/json", ...authHeaders() }, body: JSON.stringify({ creatorId }), globalLoading: false })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not set the creator’s default template")
  return data.template as TalentEmailTemplate
}

export async function deleteTalentEmailTemplate(id: string): Promise<void> {
  const res = await apiFetch(`${BASE_URL}/talent/templates/${encodeURIComponent(id)}`, { method: "DELETE", headers: authHeaders(), globalLoading: false })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not delete email template")
}

export async function listTalentOffers(creatorId?: string, view: "manager" | "creator" = "creator"): Promise<TalentOffer[]> {
  const params = new URLSearchParams({ view })
  if (creatorId) params.set("creatorId", creatorId)
  const res = await apiFetch(`${BASE_URL}/talent/offers?${params}`, { method: "GET", globalLoading: false, cache: "no-store" })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not load Talent offers")
  return Array.isArray(data.offers) ? data.offers as TalentOffer[] : []
}

export async function listTalentBrandContactHistory(q = ""): Promise<TalentBrandHistorySummary[]> {
  const query = new URLSearchParams()
  if (q.trim()) query.set("q", q.trim())
  const suffix = query.toString()
  const res = await apiFetch(`${BASE_URL}/talent/brand-contact-history${suffix ? `?${suffix}` : ""}`, { method: "GET", globalLoading: false, cache: "no-store" })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not load brand contact history")
  return Array.isArray(data.brands) ? data.brands as TalentBrandHistorySummary[] : []
}

export async function getTalentBrandContactHistory(brandId: string, page = 1, limit = 50, filters: { creatorId?: string; email?: string } = {}): Promise<{ brandId: string; brandName: string; contacts: TalentBrandHistoryContact[]; page: number; limit: number; total: number; totalPages: number }> {
  const query = new URLSearchParams({ page: String(page), limit: String(limit) })
  if (filters.creatorId) query.set("creatorId", filters.creatorId)
  if (filters.email) query.set("email", filters.email)
  const res = await apiFetch(`${BASE_URL}/talent/brand-contact-history/${encodeURIComponent(brandId)}?${query}`, { method: "GET", globalLoading: false, cache: "no-store" })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not load brand contact history")
  return data as { brandId: string; brandName: string; contacts: TalentBrandHistoryContact[]; page: number; limit: number; total: number; totalPages: number }
}

export async function listTalentBrandContactHistoryContacts(filters: { creatorId?: string; brandId?: string; q?: string; page?: number; limit?: number } = {}): Promise<TalentBrandContactHistoryPage> {
  const query = new URLSearchParams({ page: String(filters.page || 1), limit: String(filters.limit || 50) })
  if (filters.creatorId) query.set("creatorId", filters.creatorId)
  if (filters.brandId) query.set("brandId", filters.brandId)
  if (filters.q?.trim()) query.set("q", filters.q.trim())
  const res = await apiFetch(`${BASE_URL}/talent/brand-contact-history/contacts?${query}`, { method: "GET", globalLoading: false, cache: "no-store" })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not load Talent contact history")
  return data as TalentBrandContactHistoryPage
}

export async function createTalentOffer(creatorId: string, offer: TalentOfferCreate): Promise<TalentOffer> {
  const res = await apiFetch(`${BASE_URL}/talent/creators/${encodeURIComponent(creatorId)}/offers`, { method: "POST", headers: { "Content-Type": "application/json", ...authHeaders() }, body: JSON.stringify(offer), globalLoading: false })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not create Talent offer")
  return data.offer as TalentOffer
}

export async function decideTalentOffer(offerId: string, decision: "approved" | "declined" | "cancelled", note = ""): Promise<TalentOffer> {
  const res = await apiFetch(`${BASE_URL}/talent/offers/${encodeURIComponent(offerId)}/decision`, { method: "POST", headers: { "Content-Type": "application/json", ...authHeaders() }, body: JSON.stringify({ decision, note }), globalLoading: false })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not update Talent offer")
  return data.offer as TalentOffer
}

export async function markTalentOfferDecisionSeen(offerId: string): Promise<TalentOffer> {
  const res = await apiFetch(`${BASE_URL}/talent/offers/${encodeURIComponent(offerId)}/decision-seen`, { method: "POST", headers: authHeaders(), globalLoading: false })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not update Talent offer notification")
  return data.offer as TalentOffer
}

export async function markTalentOfferPaid(offerId: string): Promise<TalentOffer> {
  const res = await apiFetch(`${BASE_URL}/talent/offers/${encodeURIComponent(offerId)}/mark-paid`, { method: "POST", headers: authHeaders(), globalLoading: false })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not mark Talent offer as paid")
  return data.offer as TalentOffer
}

export async function updateTalentOfferDetails(offerId: string, update: Partial<Pick<TalentOfferCreate, "title" | "briefing" | "deliverables" | "grossAmount" | "currency" | "expectedDeliveryAt" | "shippingCarrier" | "trackingNumber" | "trackingUrl" | "shippedAt" | "deliveryNotes">> & { creatorId?: string; kind?: "paid" | "pr"; brandId?: string | null; brandName?: string; responseDueAt?: string }): Promise<TalentOffer> {
  const res = await apiFetch(`${BASE_URL}/talent/offers/${encodeURIComponent(offerId)}`, { method: "PATCH", headers: { "Content-Type": "application/json", ...authHeaders() }, body: JSON.stringify(update), globalLoading: false })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not update Talent offer details")
  return data.offer as TalentOffer
}

export type TalentManagedCreatorProfileUpdate = Record<string, unknown>
export type TalentManagedCreatorProfileData = { profile: PublicCreatorProfile; account: any }

export async function getTalentManagedCreatorProfile(creatorId: string): Promise<TalentManagedCreatorProfileData> {
  const res = await apiFetch(`${BASE_URL}/talent/creators/${encodeURIComponent(creatorId)}/profile`, { method: "GET", globalLoading: false, cache: "no-store" })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not load creator profile")
  return { profile: data.profile as PublicCreatorProfile, account: data.account }
}

export async function updateTalentManagedCreatorProfile(creatorId: string, update: TalentManagedCreatorProfileUpdate): Promise<TalentManagedCreatorProfileData> {
  const res = await apiFetch(`${BASE_URL}/talent/creators/${encodeURIComponent(creatorId)}/profile`, {
    method: "PATCH", headers: { "Content-Type": "application/json", ...authHeaders() }, body: JSON.stringify(update), globalLoading: false,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not update creator profile")
  return { profile: data.profile as PublicCreatorProfile, account: data.account }
}

export async function uploadTalentManagedCreatorProfilePhoto(creatorId: string, file: File): Promise<TalentManagedCreatorProfileData> {
  const form = new FormData()
  form.append("image", file)
  const res = await apiFetch(`${BASE_URL}/talent/creators/${encodeURIComponent(creatorId)}/profile-photo`, { method: "PUT", body: form, globalLoading: false })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not upload creator profile photo")
  return { profile: data.profile as PublicCreatorProfile, account: data.account }
}

export async function deleteTalentManagedCreatorProfilePhoto(creatorId: string): Promise<TalentManagedCreatorProfileData> {
  const res = await apiFetch(`${BASE_URL}/talent/creators/${encodeURIComponent(creatorId)}/profile-photo`, { method: "DELETE", globalLoading: false })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not delete creator profile photo")
  return { profile: data.profile as PublicCreatorProfile, account: data.account }
}

export async function getTalentPeerChat(creatorId?: string): Promise<TalentPeerChatConversation> {
  const query = creatorId ? `?creatorId=${encodeURIComponent(creatorId)}` : ""
  const res = await apiFetch(`${BASE_URL}/talent/peer-chat${query}`, { method: "GET", globalLoading: false, cache: "no-store" })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not load Talent chat")
  return data.conversation as TalentPeerChatConversation
}

export async function listTalentPeerChats(): Promise<TalentPeerChatListItem[]> {
  const res = await apiFetch(`${BASE_URL}/talent/peer-chats`, { method: "GET", globalLoading: false, cache: "no-store" })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not load Talent conversations")
  return Array.isArray(data.conversations) ? data.conversations as TalentPeerChatListItem[] : []
}

export async function sendTalentPeerChatMessage(conversationId: string, content: string): Promise<TalentPeerChatConversation> {
  const res = await apiFetch(`${BASE_URL}/talent/peer-chat/${encodeURIComponent(conversationId)}/messages`, {
    method: "POST", headers: { "Content-Type": "application/json", ...authHeaders() }, body: JSON.stringify({ content }), globalLoading: false,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not send Talent message")
  return data.conversation as TalentPeerChatConversation
}

export async function sendTalentCreatorEmail(creatorId: string, payload: { toEmails: string[]; subject: string; html: string; text?: string }) {
  const res = await apiFetch(`${BASE_URL}/talent/creators/${encodeURIComponent(creatorId)}/email`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: JSON.stringify(payload),
    globalLoading: false,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not send email for this creator")
  return data as { ok: true; sent: number; billableSent: number; failed: Array<{ email: string; error: string }>; conversationIds: string[]; sentAsCreator: true; sentByTalentManager: true }
}

export async function sendTalentCreatorBrandOutreach(creatorId: string, payload: { brandId: string; brandEmails: string[]; subject: string; html: string; text?: string; attachments?: TalentEmailTemplateAttachment[]; followup?: FollowupConfig; openedNoreply?: OutreachOpenedNoreplyConfig }) {
  const res = await apiFetch(`${BASE_URL}/talent/creators/${encodeURIComponent(creatorId)}/brand-outreach`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: JSON.stringify(payload),
    globalLoading: false,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not send brand outreach for this creator")
  return data as { ok: true; sent: number; billableSent: number; failed: Array<{ email: string; error: string; nextAllowedAt?: string; cooldownHours?: number }>; conversationIds: string[]; sentAsCreator: true; sentByTalentManager: true }
}

export async function getTalentManagerInbox(params: { creatorId?: string; q?: string; unread?: boolean; status?: string; direction?: "inbound" | "outbound"; categoryId?: string; page?: number; limit?: number } = {}): Promise<TalentManagerInboxResponse> {
  const query = new URLSearchParams()
  if (params.creatorId) query.set("creatorId", params.creatorId)
  if (params.q?.trim()) query.set("q", params.q.trim())
  if (params.unread) query.set("unread", "true")
  if (params.status) query.set("status", params.status)
  if (params.direction) query.set("direction", params.direction)
  if (params.categoryId) query.set("categoryId", params.categoryId)
  query.set("page", String(params.page || 1))
  query.set("limit", String(params.limit || 50))
  const res = await apiFetch(`${BASE_URL}/talent/inbox?${query}`, { method: "GET", globalLoading: false, cache: "no-store" })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not load Talent inbox")
  return data as TalentManagerInboxResponse
}

export async function createTalentInboxCategory(payload: { creatorId: string; name: string; color?: string; icon?: string }) {
  const res = await apiFetch(`${BASE_URL}/talent/inbox/categories`, { method: "POST", headers: { "Content-Type": "application/json", ...authHeaders() }, body: JSON.stringify(payload), globalLoading: false })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not create category")
  return data as { ok: true; category: { id: string; creatorId: string; creatorName?: string | null; name: string; color: string; icon: string } }
}

export async function updateTalentInboxCategory(categoryId: string, payload: { name: string; color: string; icon: string }) {
  const res = await apiFetch(`${BASE_URL}/talent/inbox/categories/${encodeURIComponent(categoryId)}`, { method: "PATCH", headers: { "Content-Type": "application/json", ...authHeaders() }, body: JSON.stringify(payload), globalLoading: false })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not update category")
  return data as { ok: true; category: { id: string; creatorId?: string | null; creatorName?: string | null; name: string; color: string; icon: string } }
}

export async function deleteTalentInboxCategory(categoryId: string) {
  const res = await apiFetch(`${BASE_URL}/talent/inbox/categories/${encodeURIComponent(categoryId)}`, { method: "DELETE", headers: authHeaders(), globalLoading: false })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not delete category")
  return data as { ok: true }
}

export async function setTalentInboxCategory(conversationId: string, categoryId: string | null) {
  const res = await apiFetch(`${BASE_URL}/talent/inbox/conversations/${encodeURIComponent(conversationId)}/category`, { method: "PUT", headers: { "Content-Type": "application/json", ...authHeaders() }, body: JSON.stringify({ categoryId }), globalLoading: false })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not update category")
  return data as { ok: true; categoryId: string | null }
}

export async function listTalentCreatorConversations(creatorId: string): Promise<TalentEmailConversationRow[]> {
  const res = await apiFetch(`${BASE_URL}/talent/creators/${encodeURIComponent(creatorId)}/conversations`, { method: "GET", globalLoading: false, cache: "no-store" })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not load Talent email threads")
  return Array.isArray(data?.conversations) ? data.conversations as TalentEmailConversationRow[] : []
}

export async function getTalentCreatorConversation(creatorId: string, conversationId: string) {
  const res = await apiFetch(`${BASE_URL}/talent/creators/${encodeURIComponent(creatorId)}/conversations/${encodeURIComponent(conversationId)}`, { method: "GET", globalLoading: false, cache: "no-store" })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not load Talent email thread")
  return data as { ok: true; conversation: { id: string; recipient: string; subject: string; status: string; messages: Array<{ id: string; direction: "inbound" | "outbound"; fromName: string; fromAddress: string | null; subject: string; html: string; text: string; status: string; sentByManager: boolean; sentByPreviousManager?: boolean; sentAt: string | null; createdAt: string; isFollowup: boolean; followupIndex: number | null; firstOpenAt: string | null; firstActionableOpenAt: string | null; openCount: number; openSignalClassification: "open_signal" | "suspected_automated" | "unverified" | "none"; error: string | null; attachments: Array<{ idx: number; filename: string; size: number; contentType: string; downloadable: boolean }> }> } }
}

export async function downloadTalentCreatorAttachment(creatorId: string, messageId: string, index: number): Promise<Blob> {
  const res = await apiFetch(`${BASE_URL}/talent/creators/${encodeURIComponent(creatorId)}/conversations/messages/${encodeURIComponent(messageId)}/attachments/${index}`, { method: "GET", globalLoading: false, cache: "no-store" })
  if (!res.ok) {
    const data = await res.json().catch(() => ({}))
    throw new Error(data?.error || "Failed to download attachment")
  }
  return res.blob()
}

export async function replyToTalentCreatorConversation(creatorId: string, conversationId: string, payload: { html: string; text: string; subject?: string; attachments?: Array<{ filename: string; content: string; contentType?: string }> }) {
  const res = await apiFetch(`${BASE_URL}/talent/creators/${encodeURIComponent(creatorId)}/conversations/${encodeURIComponent(conversationId)}/reply`, {
    method: "POST", headers: { "Content-Type": "application/json", ...authHeaders() }, body: JSON.stringify(payload), globalLoading: false,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not send Talent email reply")
  return data as { ok: true; messageId: string }
}

export async function getAdminTalentOverview(days: number | "24h" | "today" = 30): Promise<AdminTalentOverview> {
  const query = typeof days === "number" ? `days=${encodeURIComponent(String(days))}` : `window=${encodeURIComponent(days)}`
  const res = await apiFetch(`${BASE_URL}/admin/talents?${query}`, { method: "GET", globalLoading: false })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not load WeCollably Talents")
  return data as AdminTalentOverview
}

export type AdminBusinessWorkspaceRow = {
  _id: string; name: string; slug: string; status: "active" | "suspended"; ownerUserId: string; logoUrl?: string
  owner: { name?: string; email?: string } | null
  stats: { members: number; mailboxes: number; activeMailboxes: number; campaigns: number; openCampaigns: number; openConversations: number; unread: number }
}
export type AdminBusinessWorkspaceDetail = {
  workspace: any; owner: any; members: any[]; roles: BusinessCustomRole[]; mailboxes: any[]; campaigns: any[]; applicationForms: any[]; stats: { memberCount: number; mailboxCount: number; sent: number; received: number; openConversations: number; unread: number; campaigns: number; applications: number }; audit: any[]
}
async function adminBusinessRequest<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await apiFetch(`${BASE_URL}${path}`, { method, headers: body === undefined ? undefined : { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body), globalLoading: false, cache: "no-store" })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Business admin request failed")
  return data as T
}
export function listAdminBusinessWorkspaces(params: { search?: string; status?: string; page?: number; limit?: number } = {}) {
  const query = new URLSearchParams()
  Object.entries(params).forEach(([key, value]) => { if (value !== undefined && value !== "") query.set(key, String(value)) })
  return adminBusinessRequest<{ workspaces: AdminBusinessWorkspaceRow[]; total: number; page: number; limit: number }>(`/admin/businesses?${query}`)
}
export function getAdminBusinessWorkspace(workspaceId: string) { return adminBusinessRequest<AdminBusinessWorkspaceDetail>(`/admin/businesses/${encodeURIComponent(workspaceId)}`) }
export function createAdminBusinessEmailForm(workspaceId: string, payload: { name: string; description: string; fields: EmailFormField[] }) { return adminBusinessRequest<{ form: EmailForm }>(`/admin/businesses/${encodeURIComponent(workspaceId)}/forms`, "POST", payload) }
export function updateAdminBusinessEmailForm(workspaceId: string, formId: string, payload: { name?: string; description?: string; fields?: EmailFormField[]; isActive?: boolean }) { return adminBusinessRequest<{ form: EmailForm }>(`/admin/businesses/${encodeURIComponent(workspaceId)}/forms/${encodeURIComponent(formId)}`, "PATCH", payload) }
export function listAdminBusinessMailboxConversations(workspaceId: string, mailboxId: string) { return adminBusinessRequest<{ mailbox: any; conversations: any[] }>(`/admin/businesses/${encodeURIComponent(workspaceId)}/mailboxes/${encodeURIComponent(mailboxId)}/conversations`) }
export function getAdminBusinessConversation(workspaceId: string, mailboxId: string, conversationId: string) { return adminBusinessRequest<{ conversation: any; messages: any[] }>(`/admin/businesses/${encodeURIComponent(workspaceId)}/mailboxes/${encodeURIComponent(mailboxId)}/conversations/${encodeURIComponent(conversationId)}`) }
export function updateAdminBusinessWorkspace(workspaceId: string, body: Record<string, unknown>) { return adminBusinessRequest<{ workspace: any }>(`/admin/businesses/${encodeURIComponent(workspaceId)}`, "PATCH", body) }
export function createAdminBusinessMember(workspaceId: string, body: { email: string; role: "admin" | "sender" | "viewer" | "custom"; customRoleId?: string }) { return adminBusinessRequest<{ member: any }>(`/admin/businesses/${encodeURIComponent(workspaceId)}/members`, "POST", body) }
export function createAdminBusinessCustomRole(workspaceId: string, body: { name: string; description: string; permissions: Partial<BusinessAccessPermissions> }) { return adminBusinessRequest<{ role: BusinessCustomRole }>(`/admin/businesses/${encodeURIComponent(workspaceId)}/roles`, "POST", body) }
export function updateAdminBusinessCustomRole(workspaceId: string, roleId: string, body: { name?: string; description?: string; permissions?: Partial<BusinessAccessPermissions> }) { return adminBusinessRequest<{ role: BusinessCustomRole }>(`/admin/businesses/${encodeURIComponent(workspaceId)}/roles/${encodeURIComponent(roleId)}`, "PATCH", body) }
export function deleteAdminBusinessCustomRole(workspaceId: string, roleId: string) { return adminBusinessRequest<{ ok: true }>(`/admin/businesses/${encodeURIComponent(workspaceId)}/roles/${encodeURIComponent(roleId)}`, "DELETE") }
export function transferAdminBusinessOwnership(workspaceId: string, body: { membershipId: string; formerOwnerAccess: "admin" | "sender" | "viewer" | "suspended" | "removed" }) { return adminBusinessRequest(`/admin/businesses/${encodeURIComponent(workspaceId)}/owner`, "PATCH", body) }
export function updateAdminBusinessMembership(workspaceId: string, membershipId: string, body: { role?: string; customRoleId?: string; status?: string; permissions?: BusinessAccessPermissions }) { return adminBusinessRequest(`/admin/businesses/${encodeURIComponent(workspaceId)}/members/${encodeURIComponent(membershipId)}`, "PATCH", body) }
export function updateAdminBusinessMailbox(workspaceId: string, mailboxId: string, body: { isActive?: boolean; isVisible?: boolean; displayName?: string }) { return adminBusinessRequest(`/admin/businesses/${encodeURIComponent(workspaceId)}/mailboxes/${encodeURIComponent(mailboxId)}`, "PATCH", body) }
export function updateAdminBusinessCampaign(workspaceId: string, campaignId: string, body: Record<string, unknown>) { return adminBusinessRequest(`/admin/businesses/${encodeURIComponent(workspaceId)}/campaigns/${encodeURIComponent(campaignId)}`, "PATCH", body) }
export function createAdminBusinessCampaign(workspaceId: string, body: Record<string, unknown>) { return adminBusinessRequest(`/admin/businesses/${encodeURIComponent(workspaceId)}/campaigns`, "POST", body) }
export function decideAdminBusinessApplication(workspaceId: string, applicationId: string, body: { status: string; note?: string }) { return adminBusinessRequest(`/admin/businesses/${encodeURIComponent(workspaceId)}/applications/${encodeURIComponent(applicationId)}`, "PATCH", body) }

export async function getAdminTalentFinancialSummary(opts: { window?: "24h" | "today" | "7d" | "30d" | "90d" | "all"; from?: string; to?: string } = {}): Promise<AdminTalentFinancialSummary> {
  const query = new URLSearchParams()
  if (opts.from && opts.to) {
    query.set("from", opts.from)
    query.set("to", opts.to)
  } else {
    query.set("window", opts.window || "all")
  }
  const res = await apiFetch(`${BASE_URL}/admin/talents/financial-summary?${query.toString()}`, { method: "GET", globalLoading: false, cache: "no-store" })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not load Talent financial summary")
  return data as AdminTalentFinancialSummary
}

export async function searchAdminTalentCreators(q: string, purpose: "manager" | "creator" = "creator"): Promise<AdminTalentAccount[]> {
  const query = new URLSearchParams({ q, purpose })
  const res = await apiFetch(`${BASE_URL}/admin/talents/creators?${query}`, { method: "GET", globalLoading: false })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not search creators")
  return Array.isArray(data?.creators) ? data.creators as AdminTalentAccount[] : []
}

export async function enableAdminTalentManager(managerUserId: string) {
  const res = await apiFetch(`${BASE_URL}/admin/talents/managers`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ managerUserId }), globalLoading: false })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not enable Talent Manager")
  return data
}

export async function updateAdminTalentManager(managerUserId: string, status: "active" | "paused") {
  const res = await apiFetch(`${BASE_URL}/admin/talents/managers/${encodeURIComponent(managerUserId)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }), globalLoading: false })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not update Talent Manager")
  return data
}

export async function linkAdminTalentCreator(managerUserId: string, creatorUserId: string) {
  const res = await apiFetch(`${BASE_URL}/admin/talents/managers/${encodeURIComponent(managerUserId)}/creators`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ creatorUserId }), globalLoading: false })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not link creator")
  return data
}

export async function updateAdminTalentRelationship(relationshipId: string, status: "active" | "paused" | "ended") {
  const res = await apiFetch(`${BASE_URL}/admin/talents/relationships/${encodeURIComponent(relationshipId)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }), globalLoading: false })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not update creator relationship")
  return data
}

export async function listAdminTopCreators(params: { page?: number; limit?: number } = {}): Promise<AdminTopCreatorsResponse> {
  const query = new URLSearchParams({ page: String(params.page || 1), limit: String(params.limit || 25) })
  const res = await apiFetch(`${BASE_URL}/admin/overview/top-creators?${query}`, { method: "GET", globalLoading: false })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to load top creators")
  return data as AdminTopCreatorsResponse
}

export async function listAdminUsers(params: {
  q?: string
  role?: "Creator" | "Adm" | ""
  accountType?: "" | "creator" | "talentUser" | "talentManager"
  // "gifted" é filtro sintético — equivale a planGrantedAt!=null AND plan!=free.
  plan?: PlanName | "gifted" | "talent" | ""
  page?: number
  limit?: number
  globalLoading?: boolean
} = {}): Promise<AdminUsersResponse> {
  const u = new URLSearchParams()
  if (params.q) u.set("q", params.q)
  if (params.role) u.set("role", params.role)
  if (params.accountType) u.set("accountType", params.accountType)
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
  type?: "initial" | "followup" | "opened_noreply" | "signature"
  signatureKey?: string
  attachments?: Array<{ filename: string; contentType?: string; content?: string; size?: number }>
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
  talentContext?: {
    asTalentUser: null | {
      status: string
      manager: { id: string; name: string; email: string; status: string; linkedAt: string | null }
      emails: { sentByManager: number; received: number; conversations: number }
      offerCounts: Record<string, number>
      offers: AdminTalentOffer[]
      templates: Array<{ id: string; name: string; type: string; subject: string; body: string; attachments: Array<{ filename: string; contentType: string }>; updatedAt: string | null }>
    }
    asTalentManager: null | {
      status: string
      creators: Array<{ id: string; name: string; email: string; status: string; linkedAt: string | null }>
      creatorActivity: Array<{ creatorId: string; emailsSent: number; templates: number; offers: number }>
      emails: { sentByManager: number; received: number; conversations: number }
      recentSent: Array<{ id: string; conversationId: string; creatorId: string; creatorName: string; direction: string; from: string; recipient: string; subject: string; brandName: string; status: string; sentAt: string | null }>
      inboxItems: Array<{ id: string; conversationId: string; creatorId: string; creatorName: string; direction: string; from: string; recipient: string; subject: string; brandName: string; status: string; sentAt: string | null }>
      offerCounts: Record<string, number>
      offers: AdminTalentOffer[]
      templates: Array<{ id: string; name: string; type: string; subject: string; body: string; availableToAll: boolean; creatorIds: string[]; attachments: Array<{ filename: string; contentType: string }>; updatedAt: string | null }>
    }
  }
  user: AdminUserRow & {
    managerChatEnabledByAdmin: boolean
    aiStudioAccess?: { usePlanDefaults: boolean; collabIds: string[]; pitchWriterPilot: boolean }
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
    emailQuota: { limit: number; used: number; usedIncludingAddons: number; addonUsedThisPeriod: number; remaining: number; periodKey: string; resetAt: string }
    emailQuotaAddons: {
      remaining: number
      granted: number
      recentGrants: Array<{
        id: string
        emailsGranted: number
        emailsRemaining: number
        source: "admin_gift" | "stripe_purchase"
        packKey: string
        note: string
        createdAt: string
      }>
    }
    followupSettings: { enabled?: boolean; delayDays?: number; maxCount?: number; monthlyLimit?: number | null }
    followupTemplates: AdminFollowupTemplate[]
    templates: AdminTemplate[]
    aiCredits?: { limit: number; used: number; reserved?: number; remaining: number; suspended?: boolean; monthKey: string; resetAt: string }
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
  // Access log derived from Better Auth sessions; exact logout times are not recorded.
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
  profileCounts?: {
    addresses: number
    socials: {
      instagram: "none" | "manual" | "oauth"
      tiktok: "none" | "manual" | "oauth"
      youtube: "none" | "manual" | "oauth"
    }
  }
  socialAccounts?: {
    instagram: AdminSocialAccount | null
    tiktok: AdminSocialAccount | null
    youtube: AdminSocialAccount | null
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
  }>
}

export type AdminTalentOffer = {
  id: string; creatorId: string; managerId: string; kind: "paid" | "pr"; brandId: string | null; brandName: string; brandImageUrl: string | null
  title: string; briefing: string; deliverables: string; grossAmount: number | null; currency: string; managerCommissionPercent: number
  managerCommissionAmount: number | null; creatorNetAmount: number | null; payoutStatus: "unpaid" | "paid" | "not_applicable"; paidAt: string | null
  status: "pending" | "approved" | "declined" | "cancelled" | "expired"; creatorDecisionAt: string | null; creatorDecisionNote: string
  responseDueAt: string | null; expectedDeliveryAt: string | null; deliveryDateStatus: string; shippingCarrier: string; trackingNumber: string
  trackingUrl: string; shippedAt: string | null; deliveryNotes: string; createdAt: string | null; updatedAt: string | null
  events: Array<{ id: string; action: string; actorType: string; actorName: string; at: string; note: string; changes: string[] }>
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

export async function updateAdminUserAiStudioAccess(userId: string, input: { usePlanDefaults: boolean; collabIds: string[]; pitchWriterPilot: boolean }) {
  const res = await apiFetch(`${BASE_URL}/admin/users/${encodeURIComponent(userId)}/ai-studio-access`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input), globalLoading: false })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not update AI Studio access")
  return data.user
}

export type LearningPolicy = { agentId: string; enabled: boolean; creatorWeight: number; professionalWeight: number; adminWeight: number; maxExamples: number; maxContextTokens: number; minEvidence: number; minDistinctEvaluators: number; policyVersion: number; policyHistory?: any[] }
export type LearningFeedbackRow = { id: string; creatorId: string; creator: string; evaluatorId: string; evaluator: string; agentId: string; outcome: string; kind: string; weight: number; evaluatorRole: string; pitchHash: string | null; policyVersion: number; active: boolean; reviewNote: string; niche: string; language: string; model: string; createdAt: string }
export type LearningExampleRow = { id: string; agentId: string; kind: string; content: string; niche: string; objective: string; language: string; explanation: string; status: string; version: number; sourceFeedbackId: string | null; anonymized: boolean; updatedAt: string }
export type CreatorLearningConsent = { version: string; canAccessDraft: boolean; pilotParticipation: boolean; personalization: { authorized: boolean; version: string | null; grantedAt: string | null; revokedAt: string | null }; sharedLearning: { authorized: boolean; version: string | null; grantedAt: string | null; revokedAt: string | null } }
async function creatorLearningConsentRequest(init?: RequestInit) { const response = await apiFetch(`${BASE_URL}/ai-team/learning/consent`, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers || {}) }, globalLoading: false }); const data = await response.json().catch(() => ({})); if (!response.ok) throw new Error(data?.error || "Learning consent request failed"); return data }
export const getCreatorLearningConsent = () => creatorLearningConsentRequest() as Promise<CreatorLearningConsent>
export const updateCreatorLearningConsent = (input: { personalizationAuthorized?: boolean; sharedLearningAuthorized?: boolean }) => creatorLearningConsentRequest({ method: "PUT", body: JSON.stringify(input) }) as Promise<CreatorLearningConsent>
async function learningAdminRequest(path: string, init?: RequestInit) { const response = await apiFetch(`${BASE_URL}/ai-team/admin/learning${path}`, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers || {}) }, globalLoading: false }); const data = await response.json().catch(() => ({})); if (!response.ok) throw new Error(data?.error || "Learning Center request failed"); return data }
export const getLearningOverview = (agentId?: string) => learningAdminRequest(`/overview${agentId ? `?agentId=${encodeURIComponent(agentId)}` : ""}`)
export const getLearningAgents = () => learningAdminRequest("/agents")
export const getLearningPolicy = (agentId: string) => learningAdminRequest(`/${encodeURIComponent(agentId)}/policy`)
export const updateLearningPolicy = (agentId: string, input: Record<string, unknown>) => learningAdminRequest(`/${encodeURIComponent(agentId)}/policy`, { method: "PATCH", body: JSON.stringify(input) })
export const getLearningFeedback = (query = "") => learningAdminRequest(`/feedback${query ? `?${query}` : ""}`)
export const getLearningFeedbackDetail = (id: string) => learningAdminRequest(`/feedback/${encodeURIComponent(id)}`)
export const reviewLearningFeedback = (id: string, reviewNote: string) => learningAdminRequest(`/feedback/${encodeURIComponent(id)}/review`, { method: "PATCH", body: JSON.stringify({ reviewNote }) })
export const getLearningExamples = (query = "") => learningAdminRequest(`/examples${query ? `?${query}` : ""}`)
export const createLearningExample = (input: Record<string, unknown>) => learningAdminRequest("/examples", { method: "POST", body: JSON.stringify(input) })
export const updateLearningExample = (id: string, input: Record<string, unknown>) => learningAdminRequest(`/examples/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(input) })
export const getLearningCreators = (search = "", agentId = "pitch-writer") => learningAdminRequest(`/creators?agentId=${encodeURIComponent(agentId)}${search ? `&search=${encodeURIComponent(search)}` : ""}`)

export type AdminAiCreditResponse = {
  credits: AiCreditsStatus
  policy: Record<string, unknown> | null
  events: Array<Record<string, any>>
  byCategory: Array<{ _id: { category: string; provider: string | null; model: string | null; agentId: string | null }; costMicroUsd: number; events: number }>
}

export async function getAdminUserAiCredits(userId: string): Promise<AdminAiCreditResponse> {
  const res = await apiFetch(`${BASE_URL}/admin/users/${encodeURIComponent(userId)}/ai-credits`, { method: "GET", globalLoading: false })
  if (!res.ok) throw new Error("Could not load AI usage")
  return await res.json() as AdminAiCreditResponse
}

export async function updateAdminUserAiCredits(userId: string, input: { action: string; reason: string; amount?: number; monthlyLimit?: number; expiresAt?: string }): Promise<AdminAiCreditResponse> {
  const res = await apiFetch(`${BASE_URL}/admin/users/${encodeURIComponent(userId)}/ai-credits`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input), globalLoading: false })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not update AI credits")
  return data as AdminAiCreditResponse
}

export async function updateAdminTalentOffer(offerId: string, body: Partial<Pick<AdminTalentOffer, "kind" | "brandName" | "title" | "briefing" | "deliverables" | "grossAmount" | "currency" | "status" | "payoutStatus" | "responseDueAt" | "expectedDeliveryAt" | "shippingCarrier" | "trackingNumber" | "trackingUrl" | "shippedAt" | "deliveryNotes" | "creatorDecisionNote">>): Promise<void> {
  const res = await apiFetch(`${BASE_URL}/admin/talent/offers/${encodeURIComponent(offerId)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
  if (!res.ok) { const data = await res.json().catch(() => ({})); throw new Error(data?.error || "Could not update Talent offer") }
}

export type AdminCreatorMemoryContext = {
  platform: { account: Record<string, any>; creatorProfile: Record<string, any>; socialAccounts: Record<string, any>; addressCount: number; profileVisibility: Record<string, any> }
  memory: Array<{ id: string; key: string; category: string; value: string; status: "active" | "forgotten"; confidence: number; sourceConversationId: string | null; sourceMessageId: string | null; lastMentionedAt: string; forgottenAt: string | null; revisions: Array<{ value: string; changedAt: string }>; createdAt: string; updatedAt: string }>
  memoryEvents: Array<{ id: string; action: string; key: string; status: "succeeded" | "failed" | "skipped"; detail: string; conversationId: string | null; createdAt: string }>
  conversations: Array<{ id: string; title: string; collabId: string | null; origin: any; hubTaskMemory: null | { status: "active" | "awaiting_user" | "ready" | "completed"; domain: string; objective: string; decisions: Array<{ key: string; value: string }>; openQuestions: Array<{ key: string; question: string }>; nextStep: string; updatedAt: string }; createdAt: string; updatedAt: string; messages: Array<{ id: string; role: "user" | "assistant"; content: string; createdAt: string; executionId: string | null; model: string | null; creditsCharged: number }> }>
  executions: Array<{ id: string; conversationId: string | null; automationId: string | null; trigger: string; status: string; intent: string; errorCode: string | null; requestSummary: string; resultSummary: string; model: string | null; creditsCharged: number; estimatedCostUsd: number | null; createdAt: string; completedAt: string | null }>
}

export async function getAdminUserAiContext(id: string): Promise<AdminCreatorMemoryContext> {
  const res = await apiFetch(`${BASE_URL}/admin/users/${encodeURIComponent(id)}/ai-context`, { method: "GET", globalLoading: false })
  if (!res.ok) throw new Error("Failed to load user AI context")
  return await res.json() as AdminCreatorMemoryContext
}

export async function updateAdminCreatorMemory(userId: string, memoryId: string, body: { action: "forget" | "restore" | "update" | "disable" | "enable"; value?: string }) {
  const res = await apiFetch(`${BASE_URL}/admin/users/${encodeURIComponent(userId)}/ai-memory/${encodeURIComponent(memoryId)}`, {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  })
  if (!res.ok) throw new Error("Failed to update creator memory")
}

export async function grantAdminEmailAddon(userId: string, packKey: EmailAddonPack["key"], note = "") {
  const res = await apiFetch(`${BASE_URL}/admin/users/${encodeURIComponent(userId)}/email-addons/grant`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ packKey, note }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Could not grant email add-on")
  return data as { ok: true; summary: AdminUserDetail["user"]["emailQuotaAddons"] }
}

export type AdminUserActivityWindow = "24h" | "today" | "7d" | "30d" | "60d" | "90d" | "all"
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

export async function getAdminUserActivity(id: string, window: AdminUserActivityWindow, workspace: "creator" | "talent" = "creator"): Promise<AdminUserActivity> {
  const query = new URLSearchParams({ window, workspace })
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
  firstActionableOpenAt: string | null
  openSignalClassification: "open_signal" | "suspected_automated" | "unverified" | "none"
  openCount: number
  error: string | null
  isFollowup: boolean
  followupIndex: number | null
  conversationId: string
  workspace?: "creator" | "talent"
  sentByTalentManager?: { id: string; name: string; email: string } | null
  user:  { id: string; email: string; name: string } | null
  brand: { id: string; name: string; imageUrl: string | null } | null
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
  openEvents: Array<{
    at: string
    ip: string
    ua: string
    classification?: "open_signal" | "suspected_automated"
    reason?: string
    reasons?: string[]
    secondsAfterSend?: number | null
    proxyHint?: boolean
  }>
}

export async function listAdminEmails(params: {
  q?: string
  direction?: "outbound" | "inbound" | ""
  status?: string
  userId?: string
  workspace?: "creator" | "talent" | ""
  talentManagerId?: string
  brandId?: string
  from?: string
  to?: string
  window?: "24h" | "today"
  page?: number
  limit?: number
} = {}): Promise<AdminEmailsResponse> {
  const u = new URLSearchParams()
  if (params.q)         u.set("q", params.q)
  if (params.direction) u.set("direction", params.direction)
  if (params.status)    u.set("status", params.status)
  if (params.userId)    u.set("userId", params.userId)
  if (params.workspace) u.set("workspace", params.workspace)
  if (params.talentManagerId) u.set("talentManagerId", params.talentManagerId)
  if (params.brandId)   u.set("brandId", params.brandId)
  if (params.from)      u.set("from", params.from)
  if (params.to)        u.set("to", params.to)
  if (params.window)    u.set("window", params.window)
  if (params.page)      u.set("page", String(params.page))
  if (params.limit)     u.set("limit", String(params.limit))
  const res = await apiFetch(`${BASE_URL}/admin/emails?${u.toString()}`, { method: "GET" })
  if (!res.ok) throw new Error("Failed to list emails")
  return await res.json() as AdminEmailsResponse
}

// Re-enable a brand address after an admin confirms the bounce was resolved.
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
    planExpiresAt: string | null
    emailVerified: boolean
    managerChatEnabledByAdmin: boolean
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
  if (!res.ok) {
    const error = new Error(data?.error || "Failed to update user") as Error & { referenceId?: string }
    if (typeof data?.referenceId === "string") error.referenceId = data.referenceId
    throw error
  }
  return data
}

export async function isAdmin(): Promise<boolean> {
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
  source?: "manual" | "hunter"
  hunterFetchedAt?: string | null
  hunterExpiresAt?: string | null
  hunterPosition?: string
  hunterDepartment?: string
  hunterVerificationStatus?: string
  hunterConfidence?: number | null
}

export type AdminHunterCompany = { name: string; domain: string; description?: string; industry?: string; country?: string; website?: string; linkedin?: string }
export type AdminHunterContact = { email: string; firstname?: string; position?: string; department?: string; verificationStatus?: string; confidence?: number | null }
export type AdminHunterStatus = { configured: boolean; month: string; discoverSearches: number; emailCreditsUsed: number; requests: number; pendingCount: number; dueCount: number; provider?: { planName?: string | null; resetDate?: string | null; requests?: { credits?: { used?: number; remaining?: number; available?: number }; searches?: { used?: number; remaining?: number; available?: number }; verifications?: { used?: number; remaining?: number; available?: number } } | null } | null; providerError?: string | null }
export type AdminHunterReview = { _id: string; brandId?: string | null; brandName: string; domain: string; email: string; firstname?: string; position?: string; department?: string; verificationStatus?: string; confidence?: number; fetchedAt: string; expiresAt: string; state?: "pending" | "rejected" }
export type AdminHunterAuditAction = "discover" | "domain_search" | "domain_refresh" | "contact_approved" | "contact_rejected" | "brand_created"
export type AdminHunterAuditTrigger = "manual" | "automatic" | "system"
export type AdminHunterAuditWindow = "lifetime" | "24h" | "7d" | "30d" | "90d"
export type AdminHunterAuditSummary = { newContacts: number; updatedContacts: number; removedContacts: number; successCount: number; lossCount: number; failureCount: number; creditsUsed: number }
export type AdminHunterAuditEvent = { _id: string; action: AdminHunterAuditAction; trigger?: AdminHunterAuditTrigger; outcome?: "success" | "partial" | "failed"; query?: string; domain?: string; brandId?: string | null; brandName?: string; resultCount?: number; newContacts?: number; updatedContacts?: number; removedContacts?: number; successCount?: number; lossCount?: number; failureCount?: number; creditsUsed?: number; creditUnit?: string; cached?: boolean; details?: Array<Record<string, unknown>>; actorUserId?: string; createdAt: string }

async function adminHunterRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await apiFetch(`${BASE_URL}/brands/admin/hunter${path}`, { ...init, globalLoading: false, headers: { "Content-Type": "application/json", ...(init.headers || {}) } })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Hunter request failed")
  return data as T
}
export const getAdminHunterStatus = () => adminHunterRequest<AdminHunterStatus>("/status")
export const getAdminHunterDomainCache = (domain: string) => adminHunterRequest<{ cached: boolean; fetchedAt: string | null; expiresAt: string | null; contacts: number }>(`/cache?domain=${encodeURIComponent(domain)}`)
export const getAdminHunterLogs = (options: { page?: number; limit?: number; action?: "all" | AdminHunterAuditAction; trigger?: "all" | AdminHunterAuditTrigger; window?: AdminHunterAuditWindow } = {}) => {
  const params = new URLSearchParams()
  if (options.page) params.set("page", String(options.page))
  if (options.limit) params.set("limit", String(options.limit))
  if (options.action && options.action !== "all") params.set("action", options.action)
  if (options.trigger && options.trigger !== "all") params.set("trigger", options.trigger)
  if (options.window) params.set("window", options.window)
  return adminHunterRequest<{ page: number; limit: number; total: number; events: AdminHunterAuditEvent[]; summary: AdminHunterAuditSummary }>(`/logs${params.size ? `?${params.toString()}` : ""}`)
}
export const discoverAdminHunterBrands = (query: string) => adminHunterRequest<{ data: AdminHunterCompany[] }>("/discover", { method: "POST", body: JSON.stringify({ query }) })
export type AdminHunterCatalogCategory = { id: string; label: string }
export type AdminHunterCatalogCompany = AdminHunterCompany & { category?: string; categoryLabel?: string }
export const getAdminHunterCatalog = (category = "all") => adminHunterRequest<{ categories: AdminHunterCatalogCategory[]; data: AdminHunterCatalogCompany[]; updatedAt: string | null; available: boolean; refreshing: boolean; failedCategories: Array<{ category: string; error: string }> }>(`/catalog?category=${encodeURIComponent(category)}`)
export const searchAdminHunterDomain = (payload: { domain: string; brandName: string; brandId?: string; confirmCredits: true }) => adminHunterRequest<{ brandId?: string | null; brandName: string; contacts: AdminHunterContact[]; totalFound: number; excludedExisting: number; pendingCreated: number; creditsUsed: number; creditUnit: string | null; cached: boolean; expiresAt: string; approvalRequired: boolean }>("/search", { method: "POST", body: JSON.stringify(payload) })
export const listAdminHunterReviews = (brandId?: string, state: "pending" | "rejected" | "all" = "pending") => {
  const params = new URLSearchParams()
  if (brandId) params.set("brandId", brandId)
  if (state !== "pending") params.set("state", state)
  return adminHunterRequest<{ data: AdminHunterReview[] }>(`/reviews${params.size ? `?${params.toString()}` : ""}`)
}
export const decideAdminHunterReview = (id: string, action: "approve" | "reject" | "restore") => adminHunterRequest<{ ok: true; state: string }>(`/reviews/${encodeURIComponent(id)}`, { method: "POST", body: JSON.stringify({ action }) })

export type BrandAiContext = {
  summary?: string
  /** Ephemeral suggestions returned by the admin AI fetch; never stored in aiContext. */
  suggestedTags?: string[]
  fetchedAt?: string | null
  source?: "openai_web_search" | "manual" | null
  descriptionNeedsReview?: boolean
  descriptionHiddenFromCreators?: boolean
  model?: string | null
  researchVersion?: string | null
  recencyWindowMonths?: number
  recentItems?: Array<{ title: string; summary: string; eventDate: string; sourceUrl: string; sourceTitle: string }>
  sources?: Array<{ title: string; url: string }>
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
  /** Wide Business profile cover; falls back to bannerUrl for older brands. */
  profileBannerUrl?: string
  isWeCollabBusinessBrand?: boolean
  /** Effective visibility in the Creator brand directory. */
  visibleToCreators?: boolean
  /** Number of currently open Business campaigns linked to this brand. */
  openCampaignCount?: number
  createdAt?: string
  updatedAt?: string
  creationSource?: "manual" | "hunter"
  hunterDomain?: string | null
  hunterLastSearchedAt?: string | null
  /** Admin-only domain-level Hunter refresh failure (no expired addresses retained). */
  hunterRefreshError?: string | null
  hunterRefreshFailedAt?: string | null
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
  /** Admin-only visibility filter; selecting it uses the protected admin listing. */
  adminVisibility?: "all" | "visible" | "hidden"
  /** Admin-only: filter brands by the verification/approval state of any contact. */
  emailStatus?: "all" | "hunter_pending" | "hunter_approved" | "verified" | "bounced" | "unverified" | "hunter_error"
  /** Creator directory filter for brands with open campaigns. */
  openCampaignsOnly?: boolean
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
    visibility: params.adminVisibility,
    emailStatus: params.emailStatus,
    openCampaignsOnly: params.openCampaignsOnly ? "true" : undefined,
  })

  const path = params.adminVisibility ? "/brands/admin" : "/brands"
  const res = await apiFetch(`${BASE_URL}${path}?${query}`, { globalLoading: params.globalLoading ?? true })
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

export async function getAdminBrand(id: string, options: { globalLoading?: boolean } = {}): Promise<Brand> {
  const res = await apiFetch(`${BASE_URL}/brands/admin/${encodeURIComponent(id)}`, { globalLoading: options.globalLoading ?? false })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || "Failed to get admin brand")
  return data as Brand
}

// POST /brands (Admin)
export async function createBrand(payload: {
  name: string
  description: string
  tags: string[]
  emailList?: BrandEmail[]
  hunterDomain?: string
  descriptionGeneratedByAi?: boolean
  visibleToCreators?: boolean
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
        source: e.source,
        hunterFetchedAt: e.hunterFetchedAt,
        hunterExpiresAt: e.hunterExpiresAt,
        hunterPosition: e.hunterPosition,
        hunterDepartment: e.hunterDepartment,
        hunterVerificationStatus: e.hunterVerificationStatus,
        hunterConfidence: e.hunterConfidence,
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
  payload: Partial<{ name: string; description: string; tags: string[]; emailList: BrandEmail[]; descriptionReviewed: boolean; visibleToCreators: boolean }>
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
              source: e.source,
              hunterFetchedAt: e.hunterFetchedAt,
              hunterExpiresAt: e.hunterExpiresAt,
              hunterPosition: e.hunterPosition,
              hunterDepartment: e.hunterDepartment,
              hunterVerificationStatus: e.hunterVerificationStatus,
              hunterConfidence: e.hunterConfidence,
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

/** Admin-only: loads sourced research and its review status without vector data. */
export async function getBrandAiResearch(id: string): Promise<BrandAiContext | null> {
  const res = await apiFetch(`${BASE_URL}/brands/${id}/ai-context`)
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.message || data?.error || "Failed to load brand research")
  return (data?.aiContext as BrandAiContext) ?? null
}

/** Admin-only: refreshes sourced brand research without replacing the curated description. */
export async function refreshBrandAiContext(id: string): Promise<{ description: string; aiContext: BrandAiContext | null; suggestedTags: string[] }> {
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
    suggestedTags: Array.isArray(data?.suggestedTags) ? data.suggestedTags.map(String) : [],
  }
}

/** Admin-only: preview for a brand that has not been saved yet. */
export async function previewBrandAiContext(args: { name: string; tags?: string[] }): Promise<BrandAiContext> {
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
  return {
    summary: String(data?.summary ?? ""),
    suggestedTags: Array.isArray(data?.suggestedTags) ? data.suggestedTags.map(String) : [],
    recentItems: Array.isArray(data?.recentItems) ? data.recentItems : [],
    sources: Array.isArray(data?.sources) ? data.sources : [],
    model: data?.model ? String(data.model) : null,
    fetchedAt: data?.fetchedAt ? String(data.fetchedAt) : null,
    source: "openai_web_search",
    recencyWindowMonths: Number(data?.recencyWindowMonths) || 6,
  }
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
  messages?: Array<{ mode: "manual" | "template"; templateId?: string; body?: string; attachments?: TalentEmailTemplateAttachment[] }>
}

export type OutreachOpenedNoreplyConfig = {
  enabled: boolean
  delayDays: number
  mode: "manual" | "template"
  templateId?: string
  body?: string
  attachments?: TalentEmailTemplateAttachment[]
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
  // Email pixel signals; these do not confirm that a person read the message.
  lastOutboundOpenedAt: string | null
  lastOutboundOpenSignalAt: string | null
  lastOutboundOpenClassification: "open_signal" | "suspected_automated" | "unverified" | "none"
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
  firstActionableOpenAt: string | null
  openCount: number
  openSignalClassification: "open_signal" | "suspected_automated" | "unverified" | "none"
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
  search?: string
  direction?: "inbound" | "outbound"
  excludeArchived?: boolean
  sortBy?: "newest" | "oldest" | "unread" | "most_replies"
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
  if (opts?.search) qs.set("search", opts.search)
  if (opts?.direction) qs.set("direction", opts.direction)
  if (opts?.excludeArchived) qs.set("excludeArchived", "true")
  if (opts?.sortBy) qs.set("sortBy", opts.sortBy)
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
  unread: number
  thisWeek: number
}

export async function getInboxSummary(scope: "active" | "archived" | "trash", refresh = false, options: { globalLoading?: boolean } = {}) {
  const qs = new URLSearchParams({ scope })
  if (refresh) qs.set("refresh", "true")
  const res = await apiFetch(`${API_ORIGIN}/inbox/summary?${qs.toString()}`, {
    headers: { ...authHeaders() },
    globalLoading: options.globalLoading ?? true,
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
  accountTypes?: Array<"talent_user" | "talent_manager">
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
  accountEmailRecipients?: number
  wecollabInboxRecipients?: number
  sent?: number
  resendSent?: number
  internalSent?: number
  wecollabInboxSent?: number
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
  includeWeCollabInbox: boolean
  excludedUserIds: string[]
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
  unreadCount?: number
  createdAt?: string
  updatedAt?: string
}

export type AdminEmailMessage = {
  id: string
  threadId: string | null
  contactEmail: string
  threadMessageCount: number
  unreadCount?: number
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
  unreadOnly?: boolean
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
  if (filters.unreadOnly) query.set("unreadOnly", "true")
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

export async function sendAdminEmailMessage(localPart: string, payload: { to: string; subject: string; html?: string; text?: string; replyToId?: string; formId?: string; attachments?: Array<{ filename: string; content: string; contentType: string }> }): Promise<AdminEmailMessage> {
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
  includeWeCollabInbox?: boolean
  excludedUserIds?: string[]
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
  includeWeCollabInbox: boolean
  excludedUserIds: string[]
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

export type MarketingPreviewRecipient = {
  userId: string
  email: string
  platformEmail: string | null
  name: string
  plan: PlanName | string
  createdAt: string | null
  optedOut: boolean
  excluded: boolean
}

export async function previewMarketingRecipients(filter: MarketingRecipientFilter, options: {
  includeWeCollabInbox?: boolean
  excludedUserIds?: string[]
  page?: number
  search?: string
} = {}): Promise<{
  total: number
  optOut: number
  excluded: number
  effective: number
  accountEmailRecipients: number
  wecollabInboxRecipients: number
  deliveryTotal: number
  page: number
  pageSize: number
  listedTotal: number
  totalPages: number
  recipients: MarketingPreviewRecipient[]
}> {
  const res = await apiFetch(`${BASE_URL}/admin/marketing/campaigns/preview`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ filter, ...options }),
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
  recipientType: "account_email" | "wecollab_inbox"
  deliveryMethod: "resend" | "internal"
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
  recipientType: "account_email" | "wecollab_inbox"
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
  sent: number; resendSent: number; internalSent: number; opened: number; clicked: number; bounced: number; unsub: number
  openRate: number; clickRate: number
}
export type MarketingStatsTimeseries = Array<{
  date: string; sent: number; resendSent: number; internalSent: number; opened: number; clicked: number; bounced: number
}>
export type MarketingStatsBySource = {
  campaign: { sent: number; resendSent: number; internalSent: number; opened: number; clicked: number }
  trigger:  { sent: number; resendSent: number; internalSent: number; opened: number; clicked: number }
}
export type MarketingStatsByHour = Array<{ hour: number; sent: number; resendSent: number; internalSent: number; opened: number }>
export type MarketingStatsByPlan = Array<{ plan: string; sent: number; resendSent: number; internalSent: number; opened: number; clicked: number }>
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
  window?: "24h" | "today"
  /** ISO date string (e.g. "2026-01-01"). Tem prioridade sobre `days`. */
  since?: string
  /** ISO date string. Default backend = now. */
  until?: string
  source?: "campaign" | "trigger" | "all"
} = {}): Promise<MarketingStatsResponse> {
  const qs = new URLSearchParams()
  if (opts.window)         qs.set("window", opts.window)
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
