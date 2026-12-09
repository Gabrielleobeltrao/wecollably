import { useEffect, useMemo, useRef, useState, type FormEvent } from "react"
import { createPortal } from "react-dom"
import { useNavigate } from "react-router-dom"
import {
  ArrowLeft, ArrowUp, ArrowUpRight, Bot, Camera, Check, ChevronDown, Database, Eye, EyeOff, LoaderCircle, LockKeyhole,
  MessageCircle, MessageSquarePlus, MoreHorizontal, Pencil, Play, Search, Settings2,
  Sparkles, Trash2, X,
} from "lucide-react"
import {
  createCreatorManagerConversation, deleteCreatorManagerConversation,
  decideCreatorManagerAction,
  API_ORIGIN, deleteMyCreatorProfilePhoto, fetchCurrentUser, getCreatorManagerConversation, getCreatorManagerSettings,
  listCreatorManagerConversations, renameCreatorManagerConversation,
  saveProfile, sendCreatorManagerMessage, updateCreatorManagerSettings, uploadMyCreatorProfilePhoto,
  type AiTeamChatConversation, type AiTeamChatMessage, type AiTeamSettings,
} from "../lib/api"
import { aiAgentDisplayName, aiAgentFunction, aiAgentType } from "../lib/aiAgentDisplay"
import CreatorProfileBannerArtwork from "./CreatorProfileBannerArtwork"
import CreatorTierBannerEffects from "./CreatorTierBannerEffects"
import { normalizeCreatorProfilePhoto } from "../lib/creatorProfilePhoto"
import { CREATOR_PROFILE_BANNERS, type CreatorProfileBannerId } from "../lib/creatorProfileThemes"

type ChatMessage = AiTeamChatMessage
type ManagerBrandSearchResult = { id: string; name: string; description: string; tags: string[]; matchedTerms?: string[]; eligibleContactCount: number; replyRate: number | null }
type Conversation = AiTeamChatConversation & { messages: ChatMessage[] }
type ManagerToast = { id: string; conversationId: string; conversationTitle: string; count: number }
type ViewMode = "list" | "conversation"

const DEMO_LOADING_PREVIEW_ID = "local-demo-manager-loading-preview"
const DEMO_FEATURED_WORK_PREVIEW_ID = "local-demo-featured-work-picker-preview"
const DEMO_TEXT_CHOICE_PREVIEW_ID = "local-demo-manager-text-choice-preview"
const DEMO_AGENT_ACTIVITY = [
  { agentId: "general-manager", agentName: "General Manager", kind: "manager" },
  { agentId: "brand-intelligence-manager", agentName: "Brand Directory Workflow", kind: "workflow" },
  { agentId: "creator-writing-manager", agentName: "Creator Pitch Workflow", kind: "workflow" },
  { agentId: "pitch-writer", agentName: "Pitch Writer", kind: "specialist" },
] as const
const STARTER_PROMPTS = ["What is my current bio?", "Draft a new bio", "Search brands by category", "Index my inbox for search"]
const DEFAULT_SETTINGS: AiTeamSettings = {
  inboxReadEnabled: false,
  inboxEmbeddingEnabled: false,
  inboxAutoIndexEnabled: false,
  inboxAutoIndexIndexedCount: 0,
  inboxCategoryWriteEnabled: false,
  autoCategorizeEnabled: false,
  autoCategorizeIntervalHours: 24,
  inboxDigestEnabled: false,
  inboxDigestIntervalHours: 168,
  timezone: "UTC",
}

function creatorProfilePhotoSrc(value: unknown) {
  const path = String(value || "").trim()
  if (!path) return null
  if (/^(https?:|data:|blob:)/i.test(path)) return path
  return `${API_ORIGIN}${path.startsWith("/") ? path : `/${path}`}`
}

function hasManagerPlanAccess(user: any) {
  if (!["Creator", "Adm"].includes(String(user?.role || "")) || String(user?.plan || "").toLowerCase() !== "max") return false
  if (user?.planExpiresAt) {
    const expiresAt = new Date(user.planExpiresAt).getTime()
    if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) return false
  }
  if (user?.stripe?.cancelAtPeriodEnd === true) {
    const periodEnd = user?.stripe?.currentPeriodEnd ? new Date(user.stripe.currentPeriodEnd).getTime() : NaN
    if (!Number.isFinite(periodEnd) || periodEnd <= Date.now()) return false
  }
  return true
}

/** Creator-facing Manager. Conversations, messages, settings, and executions are stored by the backend. */
export default function CreatorManagerChat() {
  const navigate = useNavigate()
  const [mounted, setMounted] = useState(false)
  const [canOpenManager, setCanOpenManager] = useState(false)
  const [demoLoadingPreviewEnabled, setDemoLoadingPreviewEnabled] = useState(false)
  const [demoFeaturedWorkPreviewEnabled, setDemoFeaturedWorkPreviewEnabled] = useState(false)
  const [demoFeaturedWorkNotice, setDemoFeaturedWorkNotice] = useState("")
  const [demoTextChoicePreviewEnabled, setDemoTextChoicePreviewEnabled] = useState(false)
  const [profilePhotoExists, setProfilePhotoExists] = useState<boolean | null>(null)
  const [profilePhotoUrl, setProfilePhotoUrl] = useState<string | null>(null)
  const [profilePhotoBusy, setProfilePhotoBusy] = useState(false)
  const [profilePhotoNotice, setProfilePhotoNotice] = useState("")
  const [bannerBusyId, setBannerBusyId] = useState<string | null>(null)
  const [bannerNotice, setBannerNotice] = useState("")
  const [open, setOpen] = useState(false)
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [selectedId, setSelectedId] = useState("")
  const [mobileView, setMobileView] = useState<ViewMode>("list")
  const [search, setSearch] = useState("")
  const [draft, setDraft] = useState("")
  const [sending, setSending] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [managerLoadError, setManagerLoadError] = useState("")
  const [error, setError] = useState("")
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settings, setSettings] = useState<AiTeamSettings>(DEFAULT_SETTINGS)
  const [canUseAI, setCanUseAI] = useState(false)
  const [canAutoIndexInbox, setCanAutoIndexInbox] = useState(false)
  const [voyageConfigured, setVoyageConfigured] = useState(false)
  const [voyageVectorSearchConfigured, setVoyageVectorSearchConfigured] = useState(false)
  const [usernameActionBusy, setUsernameActionBusy] = useState(false)
  const [openActionsId, setOpenActionsId] = useState<string | null>(null)
  const [editingConversationId, setEditingConversationId] = useState<string | null>(null)
  const [editingTitle, setEditingTitle] = useState("")
  const [managerToast, setManagerToast] = useState<ManagerToast | null>(null)
  const seenMessageIds = useRef(new Set<string>())
  const panelRef = useRef<HTMLElement | null>(null)
  const currentView = useRef({ open, selectedId, mobileView })
  currentView.current = { open, selectedId, mobileView }

  useEffect(() => setMounted(true), [])

  useEffect(() => {
    let active = true
    setLoading(true)
    setManagerLoadError("")
    setCanOpenManager(false)
    setDemoLoadingPreviewEnabled(false)
    setDemoFeaturedWorkPreviewEnabled(false)
    setDemoTextChoicePreviewEnabled(false)
    setDemoFeaturedWorkNotice("")
    setOpen(false)
    setSettingsOpen(false)
    fetchCurrentUser({ globalLoading: false })
      .then(async (user) => {
        if (!active) return
        if (!hasManagerPlanAccess(user)) return
        setProfilePhotoExists(Boolean(user?.profilePhotoMime || user?.profilePhotoUrl))
        setProfilePhotoUrl(creatorProfilePhotoSrc(user?.profilePhotoUrl || (user?.profilePhotoMime ? "/user/me/profile-photo" : null)))
        const showDemoLoadingPreview = import.meta.env.DEV && String(user?.email || "").toLowerCase() === "demo@wecollably.com"
        // The conversational Manager is only available with an active Max plan.
        setCanOpenManager(true)
        try {
          const [conversationResult, settingResult] = await Promise.all([listCreatorManagerConversations(), getCreatorManagerSettings()])
          if (!active) return
          const next: Conversation[] = conversationResult.conversations.map((item) => ({ ...item, messages: [] }))
          if (showDemoLoadingPreview) {
            next.unshift(createDemoLoadingPreviewConversation())
            next.splice(1, 0, createDemoFeaturedWorkPreviewConversation())
            next.splice(2, 0, createDemoTextChoicePreviewConversation())
            setSelectedId(DEMO_FEATURED_WORK_PREVIEW_ID)
            setMobileView("conversation")
          }
          setDemoLoadingPreviewEnabled(showDemoLoadingPreview)
          setDemoFeaturedWorkPreviewEnabled(showDemoLoadingPreview)
          setDemoTextChoicePreviewEnabled(showDemoLoadingPreview)
          setConversations(next)
          setSettings(settingResult.settings)
          setCanUseAI(settingResult.canUseAI)
          setCanAutoIndexInbox(settingResult.canAutoIndexInbox)
          setVoyageConfigured(settingResult.voyageConfigured)
          setVoyageVectorSearchConfigured(settingResult.voyageVectorSearchConfigured)
        } catch (cause: any) {
          if (!active) return
          if (cause?.code === "ai_max_plan_required") {
            setCanOpenManager(false)
            return
          }
          setManagerLoadError(friendlyError(cause))
        }
      })
      .catch(() => {
        // Public routes and expired sessions should never show a broken chat button.
        if (active) setCanOpenManager(false)
      })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [loadAttempt])

  useEffect(() => {
    if (!canOpenManager) return
    const poll = window.setInterval(() => {
      void getCreatorManagerSettings().then((settingResult) => {
        setSettings(settingResult.settings)
        setCanUseAI(settingResult.canUseAI)
        setCanAutoIndexInbox(settingResult.canAutoIndexInbox)
        return listCreatorManagerConversations()
      }).then((result) => {
        if (!result) return
        const { conversations: latest } = result
        const current = currentView.current
        const mapped = latest.map((item) => {
          const previous = conversations.find((conversation) => conversation.id === item.id)
          return { ...item, messages: previous?.messages || [] }
        })
        if (demoLoadingPreviewEnabled) {
          const preview = conversations.find((item) => item.id === DEMO_LOADING_PREVIEW_ID) || createDemoLoadingPreviewConversation()
          mapped.unshift(preview)
        }
        if (demoFeaturedWorkPreviewEnabled) {
          const preview = conversations.find((item) => item.id === DEMO_FEATURED_WORK_PREVIEW_ID) || createDemoFeaturedWorkPreviewConversation()
          mapped.splice(demoLoadingPreviewEnabled ? 1 : 0, 0, preview)
        }
        if (demoTextChoicePreviewEnabled) {
          const preview = conversations.find((item) => item.id === DEMO_TEXT_CHOICE_PREVIEW_ID) || createDemoTextChoicePreviewConversation()
          mapped.splice((demoLoadingPreviewEnabled ? 1 : 0) + (demoFeaturedWorkPreviewEnabled ? 1 : 0), 0, preview)
        }
        for (const item of latest) {
          if (item.unreadCount > 0 && item.preview) {
            const previous = conversations.find((conversation) => conversation.id === item.id)
            const lastId = previous?.messages?.[previous.messages.length - 1]?.id
            if (previous && item.preview !== previous.preview && lastId && !seenMessageIds.current.has(lastId)) {
              const visible = current.open && current.selectedId === item.id && (window.matchMedia("(min-width: 768px)").matches || current.mobileView === "conversation")
              if (!visible) setManagerToast({ id: `${item.id}-${Date.now()}`, conversationId: item.id, conversationTitle: item.title, count: item.unreadCount })
            }
          }
        }
        setConversations(mapped)
      }).catch((cause: any) => {
        if (cause?.code !== "ai_max_plan_required" && cause?.code !== "unauthorized") return
        setCanOpenManager(false)
        setOpen(false)
        setSettingsOpen(false)
        setManagerToast(null)
        setConversations([])
        setSelectedId("")
        setSettings(DEFAULT_SETTINGS)
      })
    }, 30_000)
    return () => window.clearInterval(poll)
  }, [canOpenManager, conversations, demoFeaturedWorkPreviewEnabled, demoLoadingPreviewEnabled, demoTextChoicePreviewEnabled])

  useEffect(() => {
    if (!open) return
    const minimizeOnOutsidePointer = (event: PointerEvent) => {
      const target = event.target
      if (!(target instanceof Node) || panelRef.current?.contains(target)) return
      if (target instanceof Element && (target.closest(".manager-chat-toast-stack") || target.closest(".manager-chat-settings-modal"))) return
      setOpen(false)
      setSettingsOpen(false)
    }
    document.addEventListener("pointerdown", minimizeOnOutsidePointer)
    return () => document.removeEventListener("pointerdown", minimizeOnOutsidePointer)
  }, [open])

  useEffect(() => {
    if (!managerToast) return
    const id = managerToast.id
    const timer = window.setTimeout(() => setManagerToast((current) => current?.id === id ? null : current), 7_000)
    return () => window.clearTimeout(timer)
  }, [managerToast?.id])

  const selectedConversation = conversations.find((conversation) => conversation.id === selectedId) || null
  const totalUnread = conversations.reduce((total, item) => total + Math.max(0, item.unreadCount || 0), 0)
  const filteredConversations = useMemo(() => conversations.filter((conversation) => {
    const term = search.trim().toLowerCase()
    return !term || `${conversation.title} ${conversation.preview}`.toLowerCase().includes(term)
  }), [conversations, search])

  if (!mounted || loading || !canOpenManager) return null

  async function startNewConversation() {
    setError("")
    try {
      const { conversation } = await createCreatorManagerConversation()
      const fresh = { ...conversation, messages: conversation.messages || [] }
      setConversations((items) => [fresh, ...items])
      setSelectedId(fresh.id)
      setDraft("")
      setSearch("")
      setMobileView("conversation")
      setOpenActionsId(null)
      setEditingConversationId(null)
    } catch (cause: any) { setError(friendlyError(cause)) }
  }

  async function selectConversation(id: string) {
    setSelectedId(id)
    setDraft("")
    setProfilePhotoNotice("")
    setBannerNotice("")
    setOpenActionsId(null)
    setMobileView("conversation")
    setManagerToast((current) => current?.conversationId === id ? null : current)
    setDemoFeaturedWorkNotice("")
    if (id === DEMO_LOADING_PREVIEW_ID || id === DEMO_FEATURED_WORK_PREVIEW_ID || id === DEMO_TEXT_CHOICE_PREVIEW_ID) return
    try {
      const { conversation } = await getCreatorManagerConversation(id)
      setConversations((items) => items.map((item) => item.id === id ? { ...conversation, messages: conversation.messages || [] } : item))
    } catch (cause: any) { setError(friendlyError(cause)) }
  }

  function beginRename(conversation: Conversation) {
    setEditingConversationId(conversation.id)
    setEditingTitle(conversation.title)
    setOpenActionsId(null)
  }

  async function saveRename(event: FormEvent<HTMLFormElement>, conversationId: string) {
    event.preventDefault()
    const title = editingTitle.trim()
    if (!title) return
    if (conversationId === DEMO_LOADING_PREVIEW_ID || conversationId === DEMO_FEATURED_WORK_PREVIEW_ID || conversationId === DEMO_TEXT_CHOICE_PREVIEW_ID) {
      setConversations((items) => items.map((item) => item.id === conversationId ? { ...item, title } : item))
      setEditingConversationId(null)
      setEditingTitle("")
      return
    }
    try {
      const { conversation } = await renameCreatorManagerConversation(conversationId, title)
      setConversations((items) => items.map((item) => item.id === conversationId ? { ...item, title: conversation.title } : item))
      setEditingConversationId(null)
      setEditingTitle("")
    } catch (cause: any) { setError(friendlyError(cause)) }
  }

  async function deleteConversation(conversationId: string) {
    if (conversationId === DEMO_LOADING_PREVIEW_ID || conversationId === DEMO_FEATURED_WORK_PREVIEW_ID || conversationId === DEMO_TEXT_CHOICE_PREVIEW_ID) {
      setConversations((items) => items.filter((conversation) => conversation.id !== conversationId))
      if (conversationId === DEMO_LOADING_PREVIEW_ID) setDemoLoadingPreviewEnabled(false)
      if (conversationId === DEMO_FEATURED_WORK_PREVIEW_ID) setDemoFeaturedWorkPreviewEnabled(false)
      if (conversationId === DEMO_TEXT_CHOICE_PREVIEW_ID) setDemoTextChoicePreviewEnabled(false)
      if (selectedId === conversationId) {
        setSelectedId("")
        setMobileView("list")
      }
      setOpenActionsId(null)
      return
    }
    try {
      await deleteCreatorManagerConversation(conversationId)
      const remaining = conversations.filter((conversation) => conversation.id !== conversationId)
      setConversations(remaining)
      if (selectedId === conversationId) {
        setSelectedId("")
        setMobileView("list")
      }
      setManagerToast((current) => current?.conversationId === conversationId ? null : current)
      setOpenActionsId(null)
      if (editingConversationId === conversationId) setEditingConversationId(null)
    } catch (cause: any) { setError(friendlyError(cause)) }
  }

  async function submitManagerRequest(content: string, context?: { selectedBrandId?: string }) {
    if (!content || sending) return
    if (selectedConversation?.id === DEMO_TEXT_CHOICE_PREVIEW_ID) {
      const createdAt = new Date().toISOString()
      const userMessage: ChatMessage = { id: `local-${Date.now()}`, role: "user", content, executionId: null, createdAt }
      const assistantMessage: ChatMessage = {
        id: `local-${Date.now()}-response`, role: "assistant",
        content: `Prévia local: recebi “${content.slice(0, 180)}”. Na conversa real, o Manager compara sua resposta com a pergunta pendente e decide se ela esclarece a escolha ou inicia outro pedido. Este demo não alterou seu perfil.`,
        executionId: null, createdAt,
        execution: {
          id: `${DEMO_TEXT_CHOICE_PREVIEW_ID}-reply`, status: "succeeded", intent: "clarification_reply_preview",
          resultSummary: "Demonstrated that selected or typed replies are submitted as ordinary chat messages; no account action was executed.", model: null,
          inputTokens: 0, outputTokens: 0, creditsCharged: 0, estimatedCostUsd: 0, durationMs: 0,
          steps: [{ agentId: "general-manager", agentName: "General Manager", kind: "manager", status: "succeeded", promptSummary: "Interpret the reply with the previous clarification and decide whether it answers that question or starts a new request.", outputSummary: "Live behavior is routed through normal Manager planning and server validation; this local preview did not run an action.", durationMs: 0, inputTokens: 0, outputTokens: 0 }],
        },
      }
      setConversations((items) => items.map((conversation) => conversation.id !== DEMO_TEXT_CHOICE_PREVIEW_ID ? conversation : {
        ...conversation, preview: content, updatedAt: createdAt, messages: [...conversation.messages, userMessage, assistantMessage],
      }))
      setDraft("")
      return
    }
    setError("")
    setSending(true)
    let conversation = selectedConversation?.id === DEMO_LOADING_PREVIEW_ID || selectedConversation?.id === DEMO_FEATURED_WORK_PREVIEW_ID || selectedConversation?.id === DEMO_TEXT_CHOICE_PREVIEW_ID ? null : selectedConversation
    try {
      if (!conversation) {
        const result = await createCreatorManagerConversation()
        conversation = { ...result.conversation, messages: result.conversation.messages || [] }
        setConversations((items) => [conversation!, ...items])
        setSelectedId(conversation.id)
      }
      const userMessage: ChatMessage = { id: `local-${Date.now()}`, role: "user", content, executionId: null, createdAt: new Date().toISOString() }
      const conversationId = conversation.id
      const title = conversation.title === "New conversation" ? makeTitle(content) : conversation.title
      setConversations((items) => items.map((item) => item.id === conversationId
        ? { ...item, title, preview: content, updatedAt: new Date().toISOString(), messages: [...item.messages, userMessage] }
        : item))
      setDraft("")
      const requestId = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`
      const response = await sendCreatorManagerMessage(conversationId, content, requestId, context)
      const assistant = response.message as ChatMessage
      if (assistant.metadata?.kind === "profile_updated") {
        window.dispatchEvent(new Event("wecollably:creator-profile-updated"))
      }
      setConversations((items) => items.map((item) => item.id === conversationId
        ? { ...item, title, preview: assistant.content, updatedAt: new Date().toISOString(), messages: [...item.messages, assistant] }
        : item))
    } catch (cause: any) {
      setError(friendlyError(cause))
      if (conversation) {
        const failed: ChatMessage = { id: `error-${Date.now()}`, role: "assistant", content: friendlyError(cause), executionId: null, createdAt: new Date().toISOString() }
        setConversations((items) => items.map((item) => item.id === conversation!.id ? { ...item, messages: [...item.messages, failed] } : item))
      }
    } finally {
      setSending(false)
    }
  }

  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    await submitManagerRequest(draft.trim())
  }

  function draftPitchForBrand(brand: ManagerBrandSearchResult) {
    if (!brand?.id || sending) return
    void submitManagerRequest("Create an unsent personalized pitch draft for the selected brand.", { selectedBrandId: String(brand.id) })
  }

  function applyBioDraft(bio: string) {
    const value = String(bio || "").trim()
    if (!value || sending) return
    void submitManagerRequest(`Update my bio to exactly this text:\n\n${value}`)
  }

  function openSavedDraft(draftId: string) {
    setOpen(false)
    navigate(`/brands?draftId=${encodeURIComponent(draftId)}`)
  }

  function openInboxConversation(conversationId: string) {
    setOpen(false)
    navigate(`/inbox?conv=${encodeURIComponent(conversationId)}`)
  }

  function chooseFeaturedWorkAction(url: string, action: "remove" | "hide" | "show") {
    if (!url || sending) return
    if (selectedConversation?.id === DEMO_FEATURED_WORK_PREVIEW_ID) {
      const currentItems = selectedConversation.messages.find((message) => message.metadata?.kind === "featured_work_picker")?.metadata?.featuredWorkItems || []
      const selectedItem = currentItems.find((item) => item.url === url)
      if (!selectedItem) return
      const label = selectedItem.platform === "youtube" ? "YouTube" : selectedItem.platform === "instagram" ? "Instagram" : "TikTok"
      const nextItems = action === "remove"
        ? currentItems.filter((item) => item.url !== url)
        : currentItems.map((item) => item.url === url ? { ...item, visible: action === "show" } : item)
      setConversations((items) => items.map((conversation) => conversation.id !== DEMO_FEATURED_WORK_PREVIEW_ID ? conversation : {
        ...conversation,
        preview: `${action === "remove" ? "Removed" : action === "hide" ? "Hidden" : "Shown"} ${label} item ${selectedItem.itemNumber} · demo only`,
        updatedAt: new Date().toISOString(),
        messages: conversation.messages.map((message) => message.metadata?.kind !== "featured_work_picker" ? message : {
          ...message,
          metadata: { ...message.metadata, featuredWorkItems: nextItems },
        }),
      }))
      setDemoFeaturedWorkNotice(action === "remove"
        ? `${label} item ${selectedItem.itemNumber} removed from this demo preview. The original post and your profile are unchanged.`
        : `${label} item ${selectedItem.itemNumber} is now ${action === "hide" ? "hidden" : "visible"} in this demo preview. Your profile was not changed.`)
      return
    }
    const instruction = action === "remove"
      ? "Remova este link exato do meu Featured Work"
      : action === "hide"
        ? "Oculte este item específico do meu Featured Work"
        : "Mostre este item específico do meu Featured Work"
    void submitManagerRequest(`${instruction}: ${url}`)
  }

  function updateLocalPhotoCard(hasPhoto: boolean) {
    const conversationId = selectedConversation?.id
    if (!conversationId) return
    setConversations((items) => items.map((conversation) => conversation.id !== conversationId ? conversation : {
      ...conversation,
      messages: conversation.messages.map((message) => message.metadata?.kind !== "profile_photo_actions" ? message : {
        ...message,
        metadata: { ...message.metadata, hasPhoto },
      }),
    }))
  }

  function updateCachedProfilePhoto(photoUrl: string | null) {
    try {
      const stored = localStorage.getItem("user")
      if (!stored) return
      const user = JSON.parse(stored)
      localStorage.setItem("user", JSON.stringify({ ...user, profilePhotoUrl: photoUrl, profilePhotoMime: photoUrl ? "image/webp" : null }))
    } catch {}
  }

  async function uploadProfilePhoto(file?: File) {
    if (!file || profilePhotoBusy) return
    setProfilePhotoBusy(true)
    setProfilePhotoNotice("")
    setError("")
    try {
      const normalized = await normalizeCreatorProfilePhoto(file)
      const result = await uploadMyCreatorProfilePhoto(normalized)
      const nextUrl = creatorProfilePhotoSrc(result.photoUrl)
      if (!nextUrl) throw new Error("The upload finished without returning a profile photo URL.")
      setProfilePhotoExists(true)
      setProfilePhotoUrl(nextUrl)
      updateCachedProfilePhoto(result.photoUrl)
      updateLocalPhotoCard(true)
      setProfilePhotoNotice("Profile photo updated.")
      window.dispatchEvent(new Event("wecollably:creator-profile-updated"))
    } catch (cause: any) {
      setError(cause?.message || "Could not upload profile photo.")
    } finally {
      setProfilePhotoBusy(false)
    }
  }

  async function removeProfilePhoto() {
    if (profilePhotoBusy) return
    setProfilePhotoBusy(true)
    setProfilePhotoNotice("")
    setError("")
    try {
      await deleteMyCreatorProfilePhoto()
      setProfilePhotoExists(false)
      setProfilePhotoUrl(null)
      updateCachedProfilePhoto(null)
      updateLocalPhotoCard(false)
      setProfilePhotoNotice("Profile photo removed.")
      window.dispatchEvent(new Event("wecollably:creator-profile-updated"))
    } catch (cause: any) {
      setError(cause?.message || "Could not remove profile photo.")
    } finally {
      setProfilePhotoBusy(false)
    }
  }

  async function chooseProfileBanner(bannerId: string) {
    if (bannerBusyId) return
    setBannerBusyId(bannerId)
    setBannerNotice("")
    setError("")
    try {
      const updated = await saveProfile({ publicProfile: { bannerTheme: bannerId as CreatorProfileBannerId } })
      if (!updated) throw new Error("The banner could not be saved.")
      setConversations((items) => items.map((conversation) => conversation.id !== selectedConversation?.id ? conversation : {
        ...conversation,
        messages: conversation.messages.map((message) => message.metadata?.kind !== "profile_banner_picker" ? message : {
          ...message,
          metadata: { ...message.metadata, currentBanner: bannerId },
        }),
      }))
      setBannerNotice(`${CREATOR_PROFILE_BANNERS.find((banner) => banner.id === bannerId)?.name || bannerId} is now your profile banner.`)
      window.dispatchEvent(new Event("wecollably:creator-profile-updated"))
    } catch (cause: any) {
      setError(cause?.message || "Could not update your profile banner.")
    } finally {
      setBannerBusyId(null)
    }
  }

  async function decideUsernameChange(actionId: string, decision: "confirm" | "cancel") {
    if (!selectedConversation || usernameActionBusy) return
    setUsernameActionBusy(true)
    setError("")
    try {
      const result = await decideCreatorManagerAction(selectedConversation.id, actionId, decision)
      setConversations((items) => items.map((conversation) => conversation.id !== selectedConversation.id ? conversation : {
        ...conversation,
        messages: conversation.messages.map((message) => {
          const metadata = message.metadata
          const pending = metadata?.pendingAction
          if (!metadata || !pending || pending.actionId !== actionId) return message
          return {
            ...message,
            content: pending.type === "affiliate_support_change"
              ? result.status === "confirmed"
                ? `Creator Support is now assigned to ${result.ownerName || "the selected creator"} with code ${result.code || pending.requestedCode}. Previously confirmed affiliate payments remain unchanged.`
                : "Creator Support change cancelled. Your current support attribution is unchanged."
              : result.status === "confirmed"
                ? `Your WeCollably email username is now ${result.username}@${result.domain}. Your previous address remains reserved for your account. Your login and recovery email did not change.`
                : "Username change cancelled. Your current WeCollably email address is unchanged.",
            metadata: { ...metadata, pendingAction: { ...pending, status: result.status } },
          }
        }),
      }))
    } catch (cause: any) {
      setError(friendlyError(cause))
      try {
        const fresh = await getCreatorManagerConversation(selectedConversation.id)
        setConversations((items) => items.map((item) => item.id === selectedConversation.id
          ? { ...item, messages: fresh.conversation.messages || [] }
          : item))
      } catch {}
    } finally { setUsernameActionBusy(false) }
  }

  async function refreshSettings() {
    try {
      const result = await getCreatorManagerSettings()
      setSettings(result.settings)
      setCanUseAI(result.canUseAI)
      setCanAutoIndexInbox(result.canAutoIndexInbox)
      setVoyageConfigured(result.voyageConfigured)
      setVoyageVectorSearchConfigured(result.voyageVectorSearchConfigured)
    } catch (cause: any) { setError(friendlyError(cause)) }
  }

  function retryManagerLoad() {
    setManagerLoadError("")
    setLoadAttempt((attempt) => attempt + 1)
  }

  return createPortal(<div className="font-sans">
    {open ? <section ref={panelRef} aria-label="WeCollably Manager chat" className="manager-chat-panel">
      <header className="flex shrink-0 items-center gap-3 gradient-brand px-4 py-3 text-white sm:px-5">
        <span className="relative grid h-10 w-10 shrink-0 place-items-center rounded-2xl border border-white/20 bg-white/15"><Bot size={20} /><span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-white bg-[#81dfb2]" /></span>
        <div className="min-w-0 flex-1"><div className="flex items-center gap-2"><h2 className="text-sm font-extrabold">Manager</h2><span className="rounded-full border border-white/20 bg-white/10 px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-wide text-white/80">AI assistant</span></div><p className="mt-0.5 truncate text-[10px] text-white/75">Private conversations · routed through your enabled tools</p></div>
        <button type="button" onClick={() => { void refreshSettings(); setSettingsOpen(true) }} aria-label="Manager settings" title="Manager settings" className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-white/85 transition hover:bg-white/15 hover:text-white"><Settings2 size={16} /></button>
        <button type="button" onClick={() => setOpen(false)} aria-label="Minimize Manager chat" title="Minimize" className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-white/80 transition hover:bg-white/15 hover:text-white"><ChevronDown size={18} /></button>
        <button type="button" onClick={() => setOpen(false)} aria-label="Close Manager chat" title="Close" className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-white/70 transition hover:bg-white/15 hover:text-white"><X size={15} /></button>
      </header>

      {managerLoadError && <div role="alert" className="flex shrink-0 items-center justify-between gap-3 border-b border-rose-100 bg-rose-50 px-4 py-2.5 text-[9px] text-rose-700"><span className="min-w-0">{managerLoadError}</span><button type="button" onClick={retryManagerLoad} className="shrink-0 rounded-full bg-white px-2.5 py-1.5 font-bold text-rose-700 shadow-sm hover:bg-rose-100">Try again</button></div>}

      <div className="flex min-h-0 flex-1">
        <aside aria-label="Conversation history" className={`${mobileView === "list" ? "flex" : "hidden md:flex"} w-full shrink-0 flex-col border-r border-[#eeeaf4] bg-[#fbfafd] md:w-[260px]`}>
          <div className="flex items-center justify-between gap-2 px-3.5 pb-2 pt-4 sm:px-4"><div><h3 className="text-[11px] font-extrabold text-[#413a55]">Conversations</h3><p className="mt-0.5 text-[8px] text-[#9690a4]">Your private Manager history</p></div><span className="rounded-full bg-white px-2 py-1 text-[8px] font-bold text-[#8b8498]">{conversations.length}</span></div>
          <button type="button" onClick={() => void startNewConversation()} className="mx-3.5 mt-2 inline-flex h-9 items-center justify-center gap-2 rounded-xl bg-[#66558f] px-3 text-[9px] font-bold text-white shadow-sm transition hover:bg-[#58467f] sm:mx-4"><MessageSquarePlus size={13} /> New conversation</button>
          <label className="relative mx-3.5 mt-3 sm:mx-4"><Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#a39bae]" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search conversations" className="h-8 w-full rounded-lg border border-[#e9e5ef] bg-white pl-8 pr-2 text-[9px] text-[#514a66] outline-none placeholder:text-[#aaa4b3] focus:border-[#b7a8d1]" /></label>
          <nav className="mt-2 min-h-0 flex-1 space-y-1 overflow-y-auto px-2.5 pb-3 pt-1 sm:px-3">
            {filteredConversations.map((conversation) => editingConversationId === conversation.id ? <form key={conversation.id} onSubmit={(event) => void saveRename(event, conversation.id)} className="flex items-center gap-1 rounded-xl border border-[#dcd2e9] bg-white p-1.5">
              <input autoFocus aria-label="Conversation title" value={editingTitle} onChange={(event) => setEditingTitle(event.target.value)} onKeyDown={(event) => { if (event.key === "Escape") { setEditingConversationId(null); setEditingTitle("") } }} className="h-8 min-w-0 flex-1 rounded-lg bg-[#fbfafd] px-2 text-[9px] font-semibold text-[#514a66] outline-none" />
              <button type="submit" disabled={!editingTitle.trim()} aria-label="Save conversation title" title="Save" className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[#4b8b70] hover:bg-emerald-50 disabled:opacity-40"><Check size={13} /></button>
              <button type="button" onClick={() => { setEditingConversationId(null); setEditingTitle("") }} aria-label="Cancel rename" title="Cancel" className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[#89839a] hover:bg-[#f3f0f6]"><X size={13} /></button>
            </form> : <div key={conversation.id} className={`relative rounded-xl px-1.5 py-1.5 transition ${conversation.id === selectedId ? "bg-[#eee9f6]" : "hover:bg-white"}`}>
              {conversation.unreadCount > 0 && <span aria-label={`${conversation.unreadCount} unread messages`} className="pointer-events-none absolute -left-1 -top-0.5 z-10 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-gradient-to-r from-[#bf2d99] to-[#8b68aa] px-0.5 text-[7px] font-extrabold text-white shadow-md ring-2 ring-[#fbfafd]">{conversation.unreadCount > 9 ? "9+" : conversation.unreadCount}</span>}
              <div className="group flex min-w-0 items-center gap-1">
                <button type="button" onClick={() => void selectConversation(conversation.id)} aria-current={conversation.id === selectedId ? "true" : undefined} className="min-w-0 flex-1 rounded-lg py-1 pl-3 pr-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-[#b7a8d1]">
                  <span className="flex items-center gap-1.5"><span className="min-w-0 flex-1 truncate text-[9px] font-bold text-[#514a66]">{conversation.title}</span><span className="ml-auto shrink-0 text-[7px] text-[#a39bae]">{dateLabel(conversation.updatedAt)}</span></span>
                  <span className="mt-1 block truncate text-[8px] leading-4 text-[#89839a]">{conversation.preview || "Start a new conversation"}</span>
                </button>
                <button type="button" onClick={() => setOpenActionsId((current) => current === conversation.id ? null : conversation.id)} aria-label={`Actions for ${conversation.title}`} aria-expanded={openActionsId === conversation.id} title="Conversation options" className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-[#8c849a] transition hover:bg-white hover:text-[#514a66] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b7a8d1] md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100"><MoreHorizontal size={15} /></button>
              </div>
              {openActionsId === conversation.id && <div className="mt-1 flex justify-end gap-1 rounded-lg border-t border-[#f0edf4] pt-1">
                <button type="button" onClick={() => beginRename(conversation)} className="flex h-7 items-center gap-1.5 rounded-lg px-2 text-[8px] font-semibold text-[#514a66] hover:bg-white"><Pencil size={11} /> Rename</button>
                <button type="button" onClick={() => void deleteConversation(conversation.id)} className="flex h-7 items-center gap-1.5 rounded-lg px-2 text-[8px] font-semibold text-[#b4475d] hover:bg-rose-50"><Trash2 size={11} /> Delete</button>
              </div>}
            </div>)}
            {!filteredConversations.length && <p className="px-2.5 py-5 text-center text-[9px] text-[#9690a4]">{search ? "No conversations found." : "Your conversations will appear here."}</p>}
          </nav>
          <div className="border-t border-[#eeeaf4] px-3.5 py-2.5 text-[8px] leading-4 text-[#9a94a8] sm:px-4">The Manager only runs enabled WeCollably workflows.</div>
        </aside>

        <main className={`${mobileView === "conversation" ? "flex" : "hidden md:flex"} min-w-0 flex-1 flex-col bg-white`}>
          <div className="flex shrink-0 items-center gap-2.5 border-b border-[#eeeaf4] px-3.5 py-3 sm:px-4">
            <button type="button" onClick={() => setMobileView("list")} aria-label="Back to conversations" className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[#766f86] hover:bg-[#f5f2f8] md:hidden"><ArrowLeft size={16} /></button>
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-[#f0ebf8] text-[#66558f]"><Bot size={15} /></span>
            <div className="min-w-0 flex-1"><h3 className="truncate text-[10px] font-extrabold text-[#413a55]">{selectedConversation?.title || "New conversation"}</h3><p className="mt-0.5 text-[8px] text-[#9690a4]">Manager · inbox and category workflows</p></div>
            <button type="button" onClick={() => void startNewConversation()} aria-label="Start a new conversation" title="New conversation" className="hidden h-8 w-8 shrink-0 place-items-center rounded-full text-[#766f86] hover:bg-[#f5f2f8] sm:grid"><MessageSquarePlus size={14} /></button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto bg-[#fbfafd] px-3.5 py-4 sm:px-5">
            {!selectedConversation?.messages.length ? <div className="mx-auto flex min-h-full max-w-md flex-col items-center justify-center py-6 text-center">
              <span className="grid h-12 w-12 place-items-center rounded-2xl bg-[#f0ebf8] text-[#66558f]"><Sparkles size={21} /></span>
              <h4 className="mt-3 text-[13px] font-extrabold text-[#413a55]">What can I help with?</h4>
              <p className="mt-1.5 text-[9px] leading-4 text-[#89839a]">I can check your profile and plan, draft a bio for your review, search the brand directory using terms you choose, prepare an unsent pitch, and organize inbox categories when enabled. You approve profile changes and review every pitch before sending.</p>
              {!canUseAI && <p className="mt-3 rounded-xl bg-[#f5f1fa] px-3 py-2 text-[9px] font-semibold text-[#66558f]">The conversational Manager and its inbox workflows require an active Max plan. Plus AI buttons elsewhere in WeCollably remain available with Plus.</p>}
              <div className="mt-4 flex flex-wrap justify-center gap-1.5">{STARTER_PROMPTS.map((prompt) => <button key={prompt} type="button" onClick={() => setDraft(prompt)} className="rounded-full border border-[#e7e2ef] bg-white px-2.5 py-1.5 text-[8px] font-semibold text-[#716a83] transition hover:border-[#cfc2e0] hover:text-[#51417a]">{prompt}</button>)}</div>
            </div> : <>
              <div className="mb-4 text-center"><span className="rounded-full border border-[#ece8f2] bg-white px-2.5 py-1 text-[8px] font-semibold text-[#9891a5]">Private Manager conversation</span></div>
              {selectedConversation.messages.map((message, index) => <ChatMessage key={message.id} message={message} demoFeaturedWorkPreview={selectedConversation.id === DEMO_FEATURED_WORK_PREVIEW_ID} demoTextChoicePreview={selectedConversation.id === DEMO_TEXT_CHOICE_PREVIEW_ID} textChoicePending={selectedConversation.id === DEMO_TEXT_CHOICE_PREVIEW_ID || index === selectedConversation.messages.length - 1} demoNotice={selectedConversation.id === DEMO_FEATURED_WORK_PREVIEW_ID ? demoFeaturedWorkNotice : ""} profilePhotoHasPhoto={profilePhotoExists ?? (message.metadata?.kind === "profile_photo_actions" && message.metadata.hasPhoto === true)} profilePhotoUrl={profilePhotoUrl} profilePhotoBusy={profilePhotoBusy} profilePhotoNotice={profilePhotoNotice} onUploadProfilePhoto={uploadProfilePhoto} onRemoveProfilePhoto={removeProfilePhoto} bannerBusyId={bannerBusyId} bannerNotice={bannerNotice} onChooseProfileBanner={chooseProfileBanner} onDraftPitch={draftPitchForBrand} onApplyBioDraft={applyBioDraft} onOpenDraft={openSavedDraft} onOpenInboxConversation={openInboxConversation} onIndexNext={() => void submitManagerRequest("Index the next batch of recent inbox messages for search.")} onChooseFeaturedWorkAction={chooseFeaturedWorkAction} onChooseTextChoice={(option) => void submitManagerRequest(option.value)} onDecideUsername={decideUsernameChange} actionDisabled={sending || !canUseAI} usernameActionDisabled={sending || usernameActionBusy} />)}
              {demoLoadingPreviewEnabled && selectedConversation?.id === DEMO_LOADING_PREVIEW_ID && !sending
                ? <DemoAgentThinkingIndicator />
                : sending ? <TypingIndicator /> : null}
            </>}
          </div>

          {error && <div role="alert" className="mx-3 mb-1 flex items-center justify-between gap-3 rounded-xl border border-rose-100 bg-rose-50 px-3 py-2 text-[9px] text-rose-700"><span>{error}</span><button type="button" onClick={() => setError("")} aria-label="Dismiss error"><X size={12} /></button></div>}
          <footer className="shrink-0 border-t border-[#eeeaf4] bg-white p-3 sm:px-4">
            <form onSubmit={(event) => void sendMessage(event)} className="flex items-end gap-2 rounded-2xl border border-[#e8e3ef] bg-[#fcfbfd] px-3 py-2">
              <textarea aria-label="Message Manager" value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); event.currentTarget.form?.requestSubmit() } }} rows={1} maxLength={1200} placeholder="Ask Manager to help with your account…" className="max-h-24 min-h-8 min-w-0 flex-1 resize-y bg-transparent py-2 text-[10px] leading-4 text-[#514a66] outline-none placeholder:text-[#aaa4b3]" />
              <button type="submit" disabled={!draft.trim() || sending} aria-label="Send message" className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-gradient-to-r from-[#66558f] to-[#8b68aa] text-white shadow-sm transition hover:brightness-105 disabled:cursor-not-allowed disabled:from-[#d8d2e1] disabled:to-[#d8d2e1]">{sending ? <LoaderCircle size={14} className="animate-spin" /> : <ArrowUp size={15} />}</button>
            </form>
          <p className="mt-2 flex items-center justify-center gap-1 text-center text-[7px] font-medium text-[#aaa4b3]"><LockKeyhole size={9} /> Account-scoped tools · emails are only saved as drafts, never sent from chat</p>
          </footer>
        </main>
      </div>
    </section> : <button type="button" onClick={() => { setOpen(true); setMobileView(demoLoadingPreviewEnabled || demoFeaturedWorkPreviewEnabled ? "conversation" : "list") }} aria-label={`Open WeCollably conversations${totalUnread ? `, ${totalUnread} new messages` : ""}`} title="WeCollably conversations" className="fixed bottom-[82px] right-4 z-[400] grid h-14 w-14 place-items-center rounded-full gradient-brand text-white shadow-[0_10px_30px_rgba(58,42,94,0.30)] ring-2 ring-white transition hover:-translate-y-0.5 hover:shadow-[0_14px_36px_rgba(58,42,94,0.38)] sm:bottom-6 sm:right-6">
      <MessageCircle size={25} strokeWidth={2.1} />
      {totalUnread > 0 ? <span aria-label={`${totalUnread} new messages`} className="absolute -right-1 -top-1 grid h-6 min-w-6 place-items-center rounded-full border-2 border-white bg-[#bf2d99] px-1 text-[9px] font-extrabold leading-none text-white shadow-md">{totalUnread > 9 ? "9+" : totalUnread}</span> : <span className="absolute right-0.5 top-0.5 h-3 w-3 rounded-full border-2 border-white bg-[#81dfb2]" />}
    </button>}

    {settingsOpen && <ManagerSettingsDialog settings={settings} canUseAI={canUseAI} canAutoIndexInbox={canAutoIndexInbox} voyageConfigured={voyageConfigured} voyageVectorSearchConfigured={voyageVectorSearchConfigured} onClose={() => setSettingsOpen(false)} onSaved={(next, configured, vectorConfigured, canAutoIndex) => { setSettings(next); if (configured !== undefined) setVoyageConfigured(configured); if (vectorConfigured !== undefined) setVoyageVectorSearchConfigured(vectorConfigured); if (canAutoIndex !== undefined) setCanAutoIndexInbox(canAutoIndex) }} />}

    {managerToast && <div role="region" aria-label="New Manager message" className="manager-chat-toast-stack pointer-events-none">
      <article role="status" aria-live="polite" className="wecollably-in-app-toast pointer-events-auto overflow-hidden rounded-[20px] border border-white/70 bg-white/95 shadow-[0_18px_55px_rgba(37,31,66,0.20)] ring-1 ring-[#342c5c]/[0.06] backdrop-blur-xl">
        <div className="flex items-start gap-3 p-3.5"><div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[14px] gradient-brand text-white shadow-sm"><MessageCircle size={18} strokeWidth={2.2} /></div>
          <button type="button" onClick={() => { setOpen(true); void selectConversation(managerToast.conversationId); setManagerToast(null) }} className="min-w-0 flex-1 text-left"><span className="flex min-w-0 items-center gap-2"><span className="truncate text-[13px] font-bold text-[#2f2b54]">New Manager message</span><span className="shrink-0 text-[9px] font-medium uppercase tracking-[.08em] text-[#aaa5b8]">Now</span></span><span className="mt-1 block truncate text-[11px] leading-[1.45] text-[#6c687a]">{managerToast.conversationTitle}</span><span className="mt-2 inline-flex items-center gap-1 text-[10px] font-bold text-[#6554ad]">Open conversation <ArrowLeft size={12} className="rotate-180" /></span></button>
          <span aria-label={`${managerToast.count} new messages`} className="grid h-6 min-w-6 shrink-0 place-items-center rounded-full bg-[#bf2d99] px-1 text-[9px] font-extrabold text-white">{managerToast.count > 9 ? "9+" : managerToast.count}</span>
          <button type="button" onClick={() => setManagerToast(null)} aria-label="Dismiss Manager notification" className="-mr-1 -mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#918ba0] transition hover:bg-[#f3f1f7] hover:text-[#40395c]"><X size={14} /></button>
        </div><div className="wecollably-in-app-toast-progress h-[2px] origin-left bg-gradient-to-r from-[#f3bf3f] via-[#bf2d99] to-[#5e51a8]" style={{ animation: "wecollably-in-app-toast-progress 7s linear both" }} />
      </article>
    </div>}
  </div>, document.body)
}

function ManagerSettingsDialog({ settings: initial, canUseAI, canAutoIndexInbox, voyageConfigured, voyageVectorSearchConfigured, onClose, onSaved }: { settings: AiTeamSettings; canUseAI: boolean; canAutoIndexInbox: boolean; voyageConfigured: boolean; voyageVectorSearchConfigured: boolean; onClose: () => void; onSaved: (settings: AiTeamSettings, voyageConfigured?: boolean, vectorSearchConfigured?: boolean, canAutoIndex?: boolean) => void }) {
  const [draft, setDraft] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [saved, setSaved] = useState(false)

  async function save() {
    setBusy(true); setError(""); setSaved(false)
    try {
      const result = await updateCreatorManagerSettings(draft)
      onSaved(result.settings, result.voyageConfigured, result.voyageVectorSearchConfigured, result.canAutoIndexInbox)
      setDraft(result.settings)
      setSaved(true)
    } catch (cause: any) {
      setError(cause?.code === "ai_max_plan_required" ? "Manager and its inbox workflows require an active Max plan." : cause?.code === "automatic_inbox_workflows_creator_only" ? "Scheduled inbox workflows are available only for active Creator Max accounts." : cause?.message || "Could not save Manager settings.")
    } finally { setBusy(false) }
  }

  function toggle(key: keyof AiTeamSettings, value: boolean) {
    setDraft((current) => {
      const next = { ...current, [key]: value }
      if (key === "inboxReadEnabled" && !value) {
        next.inboxEmbeddingEnabled = false
        next.inboxAutoIndexEnabled = false
        next.inboxCategoryWriteEnabled = false
        next.autoCategorizeEnabled = false
        next.inboxDigestEnabled = false
      }
      if (key === "inboxAutoIndexEnabled" && value) {
        next.inboxReadEnabled = true
      }
      if (key === "inboxCategoryWriteEnabled" && !value) next.autoCategorizeEnabled = false
      return next
    })
    setSaved(false)
  }

  return <div className="manager-chat-settings-modal fixed inset-0 z-[1000] flex items-center justify-center bg-black/35 p-4" role="presentation" onPointerDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
    <section role="dialog" aria-modal="true" aria-labelledby="manager-settings-title" className="max-h-[min(760px,calc(100dvh-32px))] w-full max-w-[500px] overflow-y-auto rounded-[24px] border border-[#e8e3ef] bg-white p-5 shadow-[0_24px_80px_rgba(30,23,57,.28)] sm:p-6">
      <div className="flex items-start gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-[#f0ebf8] text-[#66558f]"><Settings2 size={18} /></span><div className="min-w-0 flex-1"><h2 id="manager-settings-title" className="text-base font-extrabold text-[#413a55]">Manager settings</h2><p className="mt-1 text-[10px] leading-4 text-[#89839a]">Choose what the Manager can access and which inbox workflows may run. Changes are account-specific.</p></div><button type="button" onClick={onClose} aria-label="Close Manager settings" className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[#89839a] hover:bg-[#f6f3f9]"><X size={16} /></button></div>

      <div className="mt-5 space-y-3">
        <SettingToggle title="Allow Manager to read my inbox" description={canAutoIndexInbox && draft.inboxAutoIndexEnabled ? "Max prepares all inbound messages, including marketing, for search automatically. The configured AI model processes excerpts of up to 650 characters; it saves short metadata, not raw email bodies. When semantic search is enabled, only derived metadata is sent to Voyage." : "When you request search, indexing, or organization, selected inbound message excerpts are processed by the configured AI service. Saved analysis contains short metadata, not the raw email body."} checked={draft.inboxReadEnabled} onChange={(value) => toggle("inboxReadEnabled", value)} />
        <SettingToggle title="Enable semantic inbox search" description="With your permission, WeCollably saves compact summaries and sends those derived summaries to Voyage AI to create private search embeddings. Raw email bodies are not sent to Voyage by this setting; Voyage usage may have separate provider charges." checked={draft.inboxEmbeddingEnabled} disabled={!draft.inboxReadEnabled} onChange={(value) => toggle("inboxEmbeddingEnabled", value)} />
        <SettingToggle title="Automatically index my inbox (Max)" description={canAutoIndexInbox ? `Max prepares old and new inbound messages for Manager search in background batches of eight. Provider usage is covered by the platform, not deducted from your monthly AI credits. You can pause this anytime. ${formatCompact(draft.inboxAutoIndexIndexedCount)} messages indexed so far.` : draft.inboxAutoIndexEnabled ? "Indexing is paused until this account has Max again. Turn it off to keep it paused if you upgrade later." : canUseAI ? "Automatic inbox indexing is available only for active Creator Max accounts. Admin and demo workspaces are excluded." : "Upgrade to Max to automatically prepare old and new inbound messages for Manager search."} checked={draft.inboxAutoIndexEnabled} disabled={!canAutoIndexInbox && !draft.inboxAutoIndexEnabled} onChange={(value) => toggle("inboxAutoIndexEnabled", value)} />
        <SettingToggle title="Create categories and organize inbox" description="Allow category creation and assignment to your conversations. Email sending, replies, archive, and deletion are never enabled by this permission." checked={draft.inboxCategoryWriteEnabled} disabled={!draft.inboxReadEnabled} onChange={(value) => toggle("inboxCategoryWriteEnabled", value)} />
        <p className="px-1 text-[8px] leading-4 text-[#9690a4]">Turning off semantic search removes saved embeddings but keeps metadata. Turning off inbox access removes both metadata and embeddings for this account.</p>
      </div>

      {!voyageConfigured ? <p className="mt-3 rounded-xl border border-[#eeeaf4] bg-[#faf9fc] px-3 py-2 text-[9px] leading-4 text-[#797289]">Voyage AI is not configured yet. This preference is saved, but embeddings will not be sent until the API key and Atlas Vector Search are configured.</p> : !voyageVectorSearchConfigured && <p className="mt-3 rounded-xl border border-[#eeeaf4] bg-[#faf9fc] px-3 py-2 text-[9px] leading-4 text-[#797289]">The Voyage key is present. Semantic indexing will start once the Atlas vector index is ready and `VOYAGE_VECTOR_SEARCH_ENABLED` is enabled.</p>}

      <div className="mt-5 rounded-2xl border border-[#ece7f2] bg-[#fcfbfe] p-3.5">
        <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h3 className="text-[11px] font-extrabold text-[#514a66]">Automations</h3><p className="mt-1 text-[9px] leading-4 text-[#89839a]">Scheduled inbox workflows run only for active Creator Max accounts. Admin and demo workspaces are never scanned automatically.</p></div><span className={`rounded-full px-2 py-1 text-[8px] font-bold ${canAutoIndexInbox ? "bg-emerald-50 text-emerald-700" : "bg-[#f2eef7] text-[#776f88]"}`}>{canAutoIndexInbox ? "Available with Creator Max" : canUseAI ? "Admin/demo excluded" : "Creator Max required"}</span></div>
        <div className="mt-3 space-y-2.5">
          <SettingToggle title="Auto-categorize new inbox messages" description="Checks for uncategorized inbound messages and applies labels. Requires both inbox permissions above and an active Creator Max plan." checked={draft.autoCategorizeEnabled} disabled={!canAutoIndexInbox || !draft.inboxReadEnabled || !draft.inboxCategoryWriteEnabled} onChange={(value) => toggle("autoCategorizeEnabled", value)} />
          <label className="flex items-center justify-between gap-3 rounded-xl border border-[#eeeaf4] bg-white px-3 py-2.5"><span><span className="block text-[9px] font-bold text-[#514a66]">Check interval</span><span className="mt-0.5 block text-[8px] text-[#9690a4]">Allowed range: 1 to 24 hours</span></span><select value={draft.autoCategorizeIntervalHours} onChange={(event) => setDraft((current) => ({ ...current, autoCategorizeIntervalHours: Number(event.target.value) as AiTeamSettings["autoCategorizeIntervalHours"] }))} disabled={!canAutoIndexInbox} className="h-8 rounded-lg border border-[#e9e5ef] bg-white px-2 text-[9px] font-semibold text-[#514a66] disabled:opacity-50"><option value={1}>Every hour</option><option value={6}>Every 6 hours</option><option value={12}>Every 12 hours</option><option value={24}>Daily</option></select></label>
          <SettingToggle title="Inbox digest" description="Add a private summary of new inbound messages to your Manager chat. Read-only; no email thread is changed." checked={draft.inboxDigestEnabled} disabled={!canAutoIndexInbox || !draft.inboxReadEnabled} onChange={(value) => toggle("inboxDigestEnabled", value)} />
          <label className="flex items-center justify-between gap-3 rounded-xl border border-[#eeeaf4] bg-white px-3 py-2.5"><span><span className="block text-[9px] font-bold text-[#514a66]">Digest schedule</span><span className="mt-0.5 block text-[8px] text-[#9690a4]">Choose daily or weekly delivery to this chat</span></span><select value={draft.inboxDigestIntervalHours} onChange={(event) => setDraft((current) => ({ ...current, inboxDigestIntervalHours: Number(event.target.value) as AiTeamSettings["inboxDigestIntervalHours"] }))} disabled={!canAutoIndexInbox} className="h-8 rounded-lg border border-[#e9e5ef] bg-white px-2 text-[9px] font-semibold text-[#514a66] disabled:opacity-50"><option value={24}>Daily</option><option value={168}>Weekly</option></select></label>
        </div>
        {!canAutoIndexInbox && <p className="mt-3 rounded-xl bg-[#f4f0f8] px-3 py-2 text-[9px] leading-4 text-[#746b85]">{canUseAI ? "This Admin/demo workspace can still use the Manager chat manually under its Max entitlement, but automatic inbox indexing, categorization, and digests are disabled." : "Scheduled inbox workflows are available only to active Creator Max accounts. The Manager chat requires an active Max plan; existing Plus AI buttons elsewhere are not affected."}</p>}
      </div>

      {error && <p role="alert" className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-[9px] text-rose-700">{error}</p>}
      {saved && <p role="status" className="mt-3 rounded-xl bg-emerald-50 px-3 py-2 text-[9px] font-semibold text-emerald-700">Manager permissions and automations saved.</p>}
      <div className="mt-5 flex items-center justify-end gap-2"><button type="button" onClick={onClose} className="h-9 rounded-full border border-[#e7e2ef] bg-white px-4 text-[10px] font-bold text-[#716a83] hover:bg-[#faf9fc]">Close</button><button type="button" disabled={busy} onClick={() => void save()} className="inline-flex h-9 items-center gap-1.5 rounded-full gradient-brand px-4 text-[10px] font-bold text-white disabled:opacity-60">{busy ? <LoaderCircle size={13} className="animate-spin" /> : <Check size={13} />} Save settings</button></div>
    </section>
  </div>
}

function SettingToggle({ title, description, checked, disabled = false, onChange }: { title: string; description: string; checked: boolean; disabled?: boolean; onChange: (value: boolean) => void }) {
  return <label className={`flex cursor-pointer items-start gap-3 rounded-xl border border-[#eeeaf4] bg-white px-3 py-2.5 ${disabled ? "cursor-not-allowed opacity-50" : ""}`}><input type="checkbox" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} className="mt-0.5 h-4 w-4 accent-[#66558f]" /><span className="min-w-0"><span className="block text-[9px] font-bold text-[#514a66]">{title}</span><span className="mt-1 block text-[8px] leading-4 text-[#89839a]">{description}</span></span></label>
}

function createDemoLoadingPreviewConversation(): Conversation {
  const createdAt = new Date().toISOString()
  const content = "Can you find brands that fit my creator profile?"
  return {
    id: DEMO_LOADING_PREVIEW_ID,
    title: "Loading animation preview",
    updatedAt: createdAt,
    preview: content,
    unreadCount: 0,
    messages: [{ id: `${DEMO_LOADING_PREVIEW_ID}-message`, role: "user", content, executionId: null, createdAt }],
  }
}

function createDemoFeaturedWorkPreviewConversation(): Conversation {
  const createdAt = new Date().toISOString()
  const requestId = `${DEMO_FEATURED_WORK_PREVIEW_ID}-request`
  const pickerId = `${DEMO_FEATURED_WORK_PREVIEW_ID}-picker`
  const items = [
    { url: "https://www.instagram.com/reel/demo-skincare-routine/", platform: "instagram" as const, videoId: "demo-ig-001", itemNumber: 1, visible: true, thumbnailUrl: "/landing/peace-out-skincare.webp" },
    { url: "https://www.tiktok.com/@demo.creator/video/demo-fashion-haul", platform: "tiktok" as const, videoId: "demo-tt-001", itemNumber: 2, visible: true, thumbnailUrl: "/1-photo.jpg" },
    { url: "https://www.youtube.com/watch?v=demo-beauty-review", platform: "youtube" as const, videoId: "demo-yt-001", itemNumber: 3, visible: true, thumbnailUrl: "/landing/mad-hippie.webp" },
    { url: "https://www.instagram.com/p/demo-makeup-look/", platform: "instagram" as const, videoId: "demo-ig-002", itemNumber: 4, visible: false, thumbnailUrl: "/landing/rare-beauty.webp" },
  ]
  return {
    id: DEMO_FEATURED_WORK_PREVIEW_ID,
    title: "Featured Work selection demo",
    updatedAt: createdAt,
    preview: "See how item selection and actions look in Manager",
    unreadCount: 0,
    messages: [
      { id: requestId, role: "user", content: "Quero ocultar um vídeo do meu Featured Work, mostrar um que escondi ou remover um link antigo.", executionId: null, createdAt },
      {
        id: pickerId,
        role: "assistant",
        content: "Encontrei estes itens no seu Featured Work. Escolha a ação e depois selecione o vídeo ou post exato:",
        executionId: null,
        createdAt,
        metadata: { kind: "featured_work_picker", action: "hide", title: "Qual item você quer ocultar?", hint: "Escolha uma publicação da sua conta. Você também pode me dizer qual plataforma prefere.", featuredWorkItems: items },
        execution: {
          id: `${DEMO_FEATURED_WORK_PREVIEW_ID}-execution`, status: "succeeded", intent: "account_set_featured_work_item_visibility",
          resultSummary: "Prepared a Featured Work selection card without changing the profile.", model: null,
          inputTokens: 0, outputTokens: 0, creditsCharged: 0, estimatedCostUsd: 0, durationMs: 0,
          steps: [
            { agentId: "general-manager", agentName: "General Manager", kind: "manager", status: "succeeded", promptSummary: "Interpret the request and route the Featured Work action.", outputSummary: "Routed a request with no exact post link to the creator's account tools so the user can choose an item.", durationMs: 0, inputTokens: 0, outputTokens: 0 },
            { agentId: "creator-account-service", agentName: "Creator Account Tools", kind: "tool", toolName: "read_creator_featured_work", status: "succeeded", promptSummary: "Load this account's saved Featured Work entries for explicit item selection.", outputSummary: "Loaded the saved entries for the selection card. No profile change was made.", durationMs: 0, inputTokens: 0, outputTokens: 0 },
          ],
        },
      },
    ],
  }
}

function createDemoTextChoicePreviewConversation(): Conversation {
  const createdAt = new Date().toISOString()
  const scenarios = [
    {
      request: "Demonstração 1 · Quero ocultar um post do meu Featured Work.",
      question: "Em qual plataforma devo procurar o post?",
      choices: [
        { label: "Instagram", value: "Instagram" },
        { label: "TikTok", value: "TikTok" },
        { label: "YouTube", value: "YouTube" },
        { label: "Todas as plataformas", value: "Todas as plataformas" },
      ],
    },
    {
      request: "Demonstração 2 · Quero organizar os posts do meu Featured Work.",
      question: "Qual tipo de publicação você quer revisar?",
      choices: [
        { label: "Reels de skincare e rotina de cuidados publicados nos últimos três meses", value: "Reels recentes de skincare", description: "Ocultar apenas esses posts do perfil público, mantendo visíveis os demais conteúdos de skincare e todo o restante do Featured Work." },
        { label: "Vídeos de moda, provador e combinações de looks publicados no TikTok", value: "Vídeos de moda e provador no TikTok", description: "Revisar esses conteúdos sem alterar os vídeos de outras categorias nem remover as publicações originais da rede social." },
        { label: "Reviews detalhados de produtos de beleza publicados no meu canal do YouTube", value: "Reviews de beleza do YouTube", description: "Localizar avaliações e demonstrações completas, mantendo os tutoriais e todos os outros vídeos visíveis no perfil." },
        { label: "Publicações relacionadas a uma mesma campanha, mesmo estando em redes diferentes", value: "Publicações da mesma campanha", description: "Reunir os posts relacionados à campanha, mesmo que estejam distribuídos entre Instagram, TikTok e YouTube." },
      ],
    },
    {
      request: "Demonstração 3 · Quero atualizar algumas informações das minhas redes sociais.",
      question: "Quais dados você quer revisar?",
      choices: [
        { label: "Arroba", value: "Arroba", description: "Nome de usuário da rede." },
        { label: "Seguidores", value: "Seguidores", description: "Quantidade atual de seguidores." },
        { label: "Views médias", value: "Views médias", description: "Média de visualizações por publicação." },
        { label: "Engajamento", value: "Engajamento", description: "Taxa de engajamento informada manualmente." },
        { label: "País principal", value: "País principal", description: "Principal país da audiência." },
        { label: "Faixa etária", value: "Faixa etária", description: "Idades predominantes da audiência." },
        { label: "Divisão de gênero", value: "Divisão de gênero", description: "Distribuição de gênero da audiência." },
        { label: "Bio da rede", value: "Bio da rede", description: "Texto atual da bio naquela plataforma." },
      ],
    },
    {
      request: "Demonstração 4 · Tem um post antigo que não quero mais destacar.",
      question: "O que você quer fazer com esse link?",
      choices: [
        { label: "Ocultar este item somente do perfil público", value: "Ocultar do perfil", description: "O link continua guardado no Featured Work para que você possa restaurá-lo depois sem precisar copiar o endereço novamente." },
        { label: "Remover o link do meu perfil WeCollab", value: "Remover do Featured Work", description: "O link sai do seu perfil, mas o conteúdo original continua publicado na rede social e não é apagado." },
      ],
    },
  ]
  const messages: ChatMessage[] = scenarios.flatMap((scenario, index) => {
    const number = index + 1
    const requestId = `${DEMO_TEXT_CHOICE_PREVIEW_ID}-request-${number}`
    const questionId = `${DEMO_TEXT_CHOICE_PREVIEW_ID}-question-${number}`
    const question: ChatMessage = {
      id: questionId, role: "assistant", content: scenario.question, executionId: null, createdAt,
      metadata: { kind: "text_choice", choices: scenario.choices },
    }
    if (index === 0) {
      question.execution = {
        id: `${DEMO_TEXT_CHOICE_PREVIEW_ID}-execution`, status: "succeeded", intent: "clarify_featured_work_platform",
        resultSummary: "Asked which platform to search before presenting account-owned Featured Work links.", model: null,
        inputTokens: 0, outputTokens: 0, creditsCharged: 0, estimatedCostUsd: 0, durationMs: 0,
        steps: [{ agentId: "general-manager", agentName: "General Manager", kind: "manager", status: "succeeded", promptSummary: "Resolve the ambiguity by asking which platform to inspect.", outputSummary: "Presented a text choice. The selected value is sent back as an ordinary message and re-evaluated before any action.", durationMs: 0, inputTokens: 0, outputTokens: 0 }],
      }
    }
    const userMessage: ChatMessage = { id: requestId, role: "user", content: scenario.request, executionId: null, createdAt }
    return [
      userMessage,
      question,
    ]
  })
  return {
    id: DEMO_TEXT_CHOICE_PREVIEW_ID,
    title: "Demonstração · listas de opções",
    updatedAt: createdAt,
    preview: "4 perguntas · opções curtas e longas",
    unreadCount: 0,
    messages,
  }
}

function ChatMessage({ message, onDraftPitch, onApplyBioDraft, onOpenDraft, onOpenInboxConversation, onIndexNext, onChooseFeaturedWorkAction, onChooseTextChoice, onDecideUsername, onUploadProfilePhoto, onRemoveProfilePhoto, onChooseProfileBanner, actionDisabled = false, usernameActionDisabled = false, demoFeaturedWorkPreview = false, demoTextChoicePreview = false, textChoicePending = false, demoNotice = "", profilePhotoHasPhoto = false, profilePhotoUrl, profilePhotoBusy = false, profilePhotoNotice = "", bannerBusyId = null, bannerNotice = "" }: { message: ChatMessage; onDraftPitch?: (brand: ManagerBrandSearchResult) => void; onApplyBioDraft?: (bio: string) => void; onOpenDraft?: (draftId: string) => void; onOpenInboxConversation?: (conversationId: string) => void; onIndexNext?: () => void; onChooseFeaturedWorkAction?: (url: string, action: "remove" | "hide" | "show") => void; onChooseTextChoice?: (option: { label: string; value: string }) => void; onDecideUsername?: (actionId: string, decision: "confirm" | "cancel") => void; onUploadProfilePhoto?: (file?: File) => void; onRemoveProfilePhoto?: () => void; onChooseProfileBanner?: (bannerId: string) => void; actionDisabled?: boolean; usernameActionDisabled?: boolean; demoFeaturedWorkPreview?: boolean; demoTextChoicePreview?: boolean; textChoicePending?: boolean; demoNotice?: string; profilePhotoHasPhoto?: boolean; profilePhotoUrl?: string | null; profilePhotoBusy?: boolean; profilePhotoNotice?: string; bannerBusyId?: string | null; bannerNotice?: string }) {
  if (message.role === "user") return <div className="mb-3 flex justify-end"><div className="max-w-[88%] rounded-2xl rounded-br-md bg-[#67558f] px-3 py-2.5 text-white shadow-sm"><p className="whitespace-pre-wrap text-[10px] leading-4">{message.content}</p></div></div>
  const brandResults = message.metadata?.kind === "brand_search_results" ? message.metadata.brands || [] : []
  const inboxMatches = message.metadata?.kind === "inbox_search" ? message.metadata.results || [] : []
  const inboxIndex = message.metadata?.kind === "inbox_indexed" ? message.metadata : null
  const pendingUsername = message.metadata?.kind === "pending_username_change" ? message.metadata.pendingAction : null
  const pendingSupportCode = message.metadata?.kind === "pending_affiliate_support_change" ? message.metadata.pendingAction : null
  const bioDraft = message.metadata?.kind === "profile_bio_draft" ? message.metadata.bio : null
  const featuredWorkPicker = message.metadata?.kind === "featured_work_picker" ? message.metadata : null
  const textChoice = message.metadata?.kind === "text_choice" ? message.metadata : null
  const profilePhotoActions = message.metadata?.kind === "profile_photo_actions" ? message.metadata : null
  const profileBannerPicker = message.metadata?.kind === "profile_banner_picker" ? message.metadata : null
  const execution = message.execution
  return <div className="mb-3 flex min-w-0 items-end gap-2"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-xl bg-[#f0ebf8] text-[#66558f]"><Bot size={14} /></span><div className="min-w-0 w-full flex-1 rounded-2xl rounded-bl-md border border-[#eeeaf4] bg-white p-3 shadow-[0_2px_8px_rgba(35,28,64,0.035)]">
    {demoFeaturedWorkPreview && <span className="mb-1.5 inline-flex rounded-full border border-[#e5ddf0] bg-[#f7f3fb] px-2 py-0.5 text-[7px] font-bold uppercase tracking-wide text-[#776398]">Visual demo · local only</span>}
    <p className="whitespace-pre-wrap text-[10px] leading-4 text-[#514a66]">{message.content}</p>
    {textChoice && <TextChoicePicker metadata={textChoice} disabled={demoTextChoicePreview ? !textChoicePending : actionDisabled || !textChoicePending} onChoose={onChooseTextChoice} />}
    {inboxIndex && <section className="mt-3 rounded-xl border border-[#e9e4f0] bg-[#fcfbfe] p-2.5"><div className="flex items-start gap-2"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-[#f0ebf8] text-[#66558f]"><Database size={13} /></span><div className="min-w-0 flex-1"><p className="text-[8px] font-extrabold text-[#514786]">Inbox search index</p><p className="mt-1 text-[8px] leading-4 text-[#77718f]">{inboxIndex.analyzedCount || 0} new message analyses · {inboxIndex.embeddedCount || 0} embeddings{inboxIndex.semanticReady ? " · semantic ready" : " · text search ready"}</p>{inboxIndex.moreAvailable && <button type="button" disabled={!onIndexNext || actionDisabled} onClick={onIndexNext} className="mt-2 h-7 rounded-full gradient-brand px-3 text-[8px] font-bold text-white disabled:opacity-50">Index next batch</button>}</div></div></section>}
    {inboxMatches.length > 0 && <div className="mt-3 space-y-2">{inboxMatches.map((result) => <button key={result.messageId} type="button" onClick={() => onOpenInboxConversation?.(result.conversationId)} className="block w-full rounded-xl border border-[#e9e4f0] bg-[#fcfbfe] p-2.5 text-left transition hover:border-[#cfc3e0] hover:bg-white"><span className="flex items-start justify-between gap-2"><span className="min-w-0 truncate text-[9px] font-extrabold text-[#413a55]">{result.subject}</span><span className="shrink-0 text-[7px] font-medium text-[#9690a4]">{dateLabel(result.receivedAt)}</span></span><span className="mt-1 block line-clamp-2 text-[8px] leading-4 text-[#77718f]">{result.summary}</span><span className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[7px] font-semibold text-[#827b92]"><span className="rounded-full bg-[#f0ebf8] px-1.5 py-0.5">{result.category || result.intent.replace(/_/g, " ")}</span>{result.urgency === "high" && <span className="rounded-full bg-amber-50 px-1.5 py-0.5 text-amber-800">High priority</span>}{result.relevance != null && <span>Relevance {result.relevance}</span>}</span></button>)}</div>}
    {featuredWorkPicker && <FeaturedWorkActionPicker metadata={featuredWorkPicker} disabled={demoFeaturedWorkPreview ? false : actionDisabled} demoInteractive={demoFeaturedWorkPreview} onChoose={onChooseFeaturedWorkAction} />}
    {demoFeaturedWorkPreview && demoNotice && <p role="status" className="mt-2 rounded-lg border border-emerald-100 bg-emerald-50 px-2.5 py-2 text-[8px] leading-4 text-emerald-800">{demoNotice}</p>}
    {profilePhotoActions && <ProfilePhotoActions hasPhoto={profilePhotoHasPhoto} photoUrl={profilePhotoUrl} busy={profilePhotoBusy} notice={profilePhotoNotice} onUpload={onUploadProfilePhoto} onRemove={onRemoveProfilePhoto} />}
    {profileBannerPicker && <ProfileBannerPicker metadata={profileBannerPicker} busyId={bannerBusyId} notice={bannerNotice} onChoose={onChooseProfileBanner} />}
    {pendingUsername && <section className="mt-3 rounded-xl border border-[#e6dcef] bg-[#faf8fd] p-2.5"><p className="text-[8px] font-extrabold text-[#514786]">Confirm WeCollably email change</p><p className="mt-1 text-[8px] leading-4 text-[#665f78]">{pendingUsername.currentUsername}@{pendingUsername.domain || "wecollably.com"} <ArrowUpRight size={9} className="inline" /> {pendingUsername.requestedUsername}@{pendingUsername.domain || "wecollably.com"}</p><p className="mt-1 text-[7px] leading-4 text-[#89839a]">Uses one of your two self-service changes. Your previous address remains reserved. Login and recovery email stay the same.</p>{pendingUsername.status === "pending" ? <div className="mt-2 flex gap-2"><button type="button" disabled={usernameActionDisabled} onClick={() => onDecideUsername?.(pendingUsername.actionId, "confirm")} className="h-7 rounded-full gradient-brand px-3 text-[8px] font-bold text-white disabled:opacity-50">Confirm change</button><button type="button" disabled={usernameActionDisabled} onClick={() => onDecideUsername?.(pendingUsername.actionId, "cancel")} className="h-7 rounded-full border border-[#e7e2ef] bg-white px-3 text-[8px] font-bold text-[#716a83] disabled:opacity-50">Cancel</button><span className="self-center text-[7px] text-[#a39bae]">Expires {dateLabel(pendingUsername.expiresAt)}</span></div> : <p className="mt-2 text-[8px] font-bold text-emerald-700">{pendingUsername.status === "confirmed" ? "Change confirmed" : pendingUsername.status === "cancelled" ? "Change cancelled" : pendingUsername.status === "conflict" ? "That username became unavailable" : "Confirmation expired"}</p>}</section>}
    {pendingSupportCode && <section className="mt-3 rounded-xl border border-[#e6dcef] bg-[#faf8fd] p-2.5"><p className="text-[8px] font-extrabold text-[#514786]">Confirm Creator Support change</p><p className="mt-1 text-[8px] leading-4 text-[#665f78]">{pendingSupportCode.requestedOwnerName || "Creator"} · code <strong>{pendingSupportCode.requestedCode}</strong></p><p className="mt-1 text-[7px] leading-4 text-[#89839a]">The new attribution applies to future qualifying payments. Existing confirmed payment records stay with their original creator.</p>{pendingSupportCode.status === "pending" ? <div className="mt-2 flex gap-2"><button type="button" disabled={usernameActionDisabled} onClick={() => onDecideUsername?.(pendingSupportCode.actionId, "confirm")} className="h-7 rounded-full gradient-brand px-3 text-[8px] font-bold text-white disabled:opacity-50">Confirm change</button><button type="button" disabled={usernameActionDisabled} onClick={() => onDecideUsername?.(pendingSupportCode.actionId, "cancel")} className="h-7 rounded-full border border-[#e7e2ef] bg-white px-3 text-[8px] font-bold text-[#716a83] disabled:opacity-50">Cancel</button><span className="self-center text-[7px] text-[#a39bae]">Expires {dateLabel(pendingSupportCode.expiresAt)}</span></div> : <p className="mt-2 text-[8px] font-bold text-emerald-700">{pendingSupportCode.status === "confirmed" ? "Support updated" : pendingSupportCode.status === "cancelled" ? "Change cancelled" : pendingSupportCode.status === "conflict" ? "That code is no longer available" : "Confirmation expired"}</p>}</section>}
    {brandResults.length > 0 && <div className="mt-3 space-y-2">{brandResults.map((brand) => <article key={brand.id} className="rounded-xl border border-[#e9e4f0] bg-[#fcfbfe] p-2.5"><div className="flex items-start gap-2"><div className="min-w-0 flex-1"><h4 className="text-[10px] font-extrabold text-[#413a55]">{brand.name}</h4>{brand.matchedTerms?.length ? <p className="mt-1 text-[8px] leading-4 text-[#77718f]">Matched search terms: {brand.matchedTerms.join(" · ")}{brand.tags.length ? ` · ${brand.tags.join(" · ")}` : ""}</p> : brand.tags.length ? <p className="mt-1 text-[8px] leading-4 text-[#77718f]">{brand.tags.join(" · ")}</p> : null}{brand.description && <p className="mt-1 line-clamp-2 text-[8px] leading-4 text-[#89839a]">{brand.description}</p>}<p className="mt-1.5 text-[7px] font-semibold text-[#9690a4]">{brand.eligibleContactCount} eligible contact{brand.eligibleContactCount === 1 ? "" : "s"}{brand.replyRate == null ? "" : ` · ${brand.replyRate}% reply rate`}</p></div></div><button type="button" disabled={actionDisabled} onClick={() => onDraftPitch?.(brand)} className="mt-2 inline-flex h-7 items-center gap-1 rounded-full gradient-brand px-2.5 text-[8px] font-bold text-white shadow-sm hover:brightness-105 disabled:opacity-50"><Sparkles size={10} /> Create pitch draft</button></article>)}</div>}
    {message.metadata?.kind === "email_draft_created" && message.metadata.draftId && <div className="mt-3 rounded-xl border border-emerald-100 bg-emerald-50/70 p-2.5"><p className="text-[9px] font-bold text-emerald-800">Draft saved · {message.metadata.brandName}</p>{message.metadata.subject && <p className="mt-1 truncate text-[8px] text-emerald-800/80">{message.metadata.subject}</p>}<button type="button" onClick={() => onOpenDraft?.(String(message.metadata?.draftId))} className="mt-2 inline-flex h-7 items-center gap-1 rounded-full bg-white px-2.5 text-[8px] font-bold text-[#5e51a8] shadow-sm hover:bg-[#faf8fd]">Review in Brands <ArrowUpRight size={10} /></button></div>}
    {message.metadata?.kind === "profile_updated" && <div className="mt-2 rounded-lg bg-emerald-50 px-2.5 py-2 text-[8px] font-semibold text-emerald-800">Updated: {(message.metadata.fields || []).join(", ")}</div>}
    {bioDraft && <section className="mt-3 rounded-xl border border-[#e5dcef] bg-[#faf8fd] p-2.5"><p className="text-[8px] font-extrabold text-[#514786]">Bio draft · review before applying</p><p className="mt-1.5 whitespace-pre-wrap text-[9px] leading-4 text-[#514a66]">{bioDraft}</p><button type="button" disabled={actionDisabled} onClick={() => onApplyBioDraft?.(bioDraft)} className="mt-2 inline-flex h-7 items-center gap-1 rounded-full gradient-brand px-3 text-[8px] font-bold text-white disabled:opacity-50"><Check size={10} /> Use this bio</button></section>}
    {execution?.steps?.length ? <ExecutionTeamTrace steps={execution.steps} /> : null}
  </div></div>
}

function TextChoicePicker({ metadata, disabled, onChoose }: { metadata: NonNullable<ChatMessage["metadata"]>; disabled: boolean; onChoose?: (option: { label: string; value: string }) => void }) {
  const choices = (metadata.choices || []).slice(0, 8)
  if (choices.length < 2) return null
  return <section className="mt-2 w-full divide-y divide-[#eeeaf4]">
      {choices.map((option, index) => <button key={`${option.value}-${index}`} type="button" disabled={disabled || !onChoose} onClick={() => onChoose?.(option)} className="group flex min-w-0 w-full items-start gap-2 rounded-lg px-2.5 py-2.5 text-left transition hover:bg-[#faf8fd] disabled:cursor-not-allowed disabled:opacity-50">
        <span className="mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full border border-[#d9d0e5] text-[#6b5a92] group-hover:border-[#9a87ba]"><span className="h-1.5 w-1.5 rounded-full bg-transparent group-hover:bg-[#9a87ba]" /></span>
        <span className="min-w-0 flex-1"><span className="block whitespace-normal break-words text-[10px] font-semibold leading-4 text-[#514a66]">{option.label}</span>{option.description && <span className="mt-0.5 block whitespace-normal break-words text-[10px] leading-4 text-[#77718f]">{option.description}</span>}</span>
      </button>)}
  </section>
}

function FeaturedWorkActionPicker({ metadata, disabled, demoInteractive = false, onChoose }: { metadata: NonNullable<ChatMessage["metadata"]>; disabled: boolean; demoInteractive?: boolean; onChoose?: (url: string, action: "remove" | "hide" | "show") => void }) {
  const action = metadata.action
  const items = metadata.featuredWorkItems || []
  const [chosenUrl, setChosenUrl] = useState("")
  const [demoAction, setDemoAction] = useState<"remove" | "hide" | "show">(action || "hide")
  useEffect(() => { if (!disabled) setChosenUrl("") }, [disabled])
  if (!items.length || !action) return null
  const activeAction = demoInteractive ? demoAction : action
  const actionLabel = activeAction === "remove" ? "Remover do perfil" : activeAction === "hide" ? "Ocultar do perfil" : "Mostrar no perfil"
  const platformName = (platform: string) => platform === "youtube" ? "YouTube" : platform === "instagram" ? "Instagram" : "TikTok"
  return <section className="mt-3 rounded-xl border border-[#e7e1f0] bg-[#fbf9fd] p-2.5">
    {(metadata.title || metadata.hint) && <div className="mb-2.5">{metadata.title && <p className="text-[8px] font-extrabold text-[#514786]">{metadata.title}</p>}{metadata.hint && <p className="mt-0.5 text-[7px] leading-4 text-[#89839a]">{metadata.hint}</p>}</div>}
    {demoInteractive && <div className="mb-2.5 grid grid-cols-3 gap-1 rounded-xl bg-[#f0ecf5] p-1" aria-label="Demo Featured Work action">
      {([
        { id: "show", label: "Mostrar", Icon: Eye },
        { id: "hide", label: "Ocultar", Icon: EyeOff },
        { id: "remove", label: "Remover", Icon: Trash2 },
      ] as const).map(({ id, label, Icon }) => <button key={id} type="button" aria-pressed={demoAction === id} onClick={() => { setDemoAction(id); setChosenUrl("") }} className={`inline-flex min-w-0 items-center justify-center gap-1 rounded-lg px-1.5 py-2 text-[8px] font-bold transition ${demoAction === id ? id === "remove" ? "bg-white text-rose-700 shadow-sm" : "bg-white text-[#5d4d86] shadow-sm" : "text-[#817890] hover:bg-white/70"}`}><Icon size={11} /><span className="truncate">{label}</span></button>)}
    </div>}
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      {items.map((item) => {
        const itemAction = activeAction
        const alreadyInState = itemAction === "hide" ? !item.visible : itemAction === "show" ? item.visible : false
        const selecting = chosenUrl === item.url
        const title = `${platformName(item.platform)} · ${item.platform === "youtube" ? "vídeo" : "post"} ${item.itemNumber}`
        const thumbnailContent = <>
          {item.thumbnailUrl ? <img src={item.thumbnailUrl} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-full w-full object-cover transition group-hover:scale-[1.02]" onError={(event) => { event.currentTarget.style.display = "none" }} /> : null}
          {!item.thumbnailUrl && <span className="absolute inset-0 flex items-center justify-center text-[11px] font-extrabold tracking-wide text-[#75679a]">{platformName(item.platform)}</span>}
          <span className="absolute left-1.5 top-1.5 rounded-full bg-white/90 px-2 py-1 text-[7px] font-bold text-[#625780] shadow-sm">{platformName(item.platform)}</span>
          <span className="absolute left-1/2 top-1/2 grid h-7 w-7 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-[#211b35]/55 text-white shadow-sm"><Play size={12} fill="currentColor" /></span>
          <span className="absolute bottom-1.5 right-1.5 rounded-full bg-white/90 px-2 py-1 text-[7px] font-bold text-[#625780] shadow-sm">{demoInteractive ? "Prévia" : "Abrir prévia ↗"}</span>
        </>
        return <article key={item.url} className="overflow-hidden rounded-xl border border-[#e9e4f0] bg-white">
          {demoInteractive
            ? <div role="img" aria-label={`${title} preview`} className="group relative block aspect-[16/7] overflow-hidden bg-gradient-to-br from-[#f3eff9] to-[#ece7f3]">{thumbnailContent}</div>
            : <a href={item.url} target="_blank" rel="noopener noreferrer" aria-label={`Abrir ${title} em nova aba`} className="group relative block aspect-[16/7] overflow-hidden bg-gradient-to-br from-[#f3eff9] to-[#ece7f3]">{thumbnailContent}</a>}
          <div className="p-2.5">
            <div className="flex items-center justify-between gap-2"><p className="truncate text-[8px] font-extrabold text-[#413a55]">{title}</p><span className={`shrink-0 rounded-full px-1.5 py-0.5 text-[7px] font-bold ${item.visible ? "bg-emerald-50 text-emerald-700" : "bg-[#f1edf5] text-[#817890]"}`}>{item.visible ? "Visível" : "Oculto"}</span></div>
            <p className="mt-1 truncate text-[7px] text-[#918a9e]">{item.url}</p>
            <button type="button" disabled={disabled || alreadyInState || selecting || !onChoose} onClick={() => { setChosenUrl(item.url); onChoose?.(item.url, itemAction); if (demoInteractive) window.setTimeout(() => setChosenUrl((current) => current === item.url ? "" : current), 900) }} className={`mt-2 inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg px-2 text-[8px] font-bold transition disabled:cursor-not-allowed disabled:opacity-50 ${itemAction === "remove" ? "border border-rose-100 bg-rose-50 text-rose-700 hover:bg-rose-100" : "bg-[#f0ebf8] text-[#5d4d86] hover:bg-[#e9e1f3]"}`}>
              {selecting ? <><LoaderCircle size={11} className="animate-spin" /> {demoInteractive ? "Atualizando…" : "Enviando…"}</> : alreadyInState ? (itemAction === "hide" ? "Já está oculto" : itemAction === "show" ? "Já está visível" : "Remover do perfil") : actionLabel}
            </button>
          </div>
        </article>
      })}
    </div>
  </section>
}

function agentNameForStep(agentName: string, agentId: string) {
  return aiAgentDisplayName(agentId, agentName || "WeCollably Agent")
}

function agentTypeForStep(kind: string) {
  if (kind === "tool") return "Tool"
  return aiAgentType(kind)
}

function agentRoleForStep(kind: string, agentId: string) {
  if (aiAgentFunction(agentId, "")) return aiAgentFunction(agentId)
  if (kind === "department_manager") return "domain coordinator"
  if (kind === "workflow") return "workflow"
  if (kind === "specialist") return "specialist"
  if (kind === "tool") return "server tool"
  return "team step"
}

function TypingIndicator() {
  return <div role="status" aria-live="polite" aria-label="Manager is thinking" className="mb-3 flex items-end gap-2 pl-9">
    <span className="flex items-center gap-1 rounded-2xl rounded-bl-md border border-[#eeeaf4] bg-white px-3 py-2.5 shadow-[0_2px_8px_rgba(35,28,64,0.035)]">
      <i className="manager-chat-typing-dot" />
      <i className="manager-chat-typing-dot" style={{ animationDelay: "160ms" }} />
      <i className="manager-chat-typing-dot" style={{ animationDelay: "320ms" }} />
    </span>
  </div>
}

function DemoAgentThinkingIndicator() {
  const [activeIndex, setActiveIndex] = useState(0)
  useEffect(() => {
    const timer = window.setInterval(() => setActiveIndex((index) => (index + 1) % DEMO_AGENT_ACTIVITY.length), 1600)
    return () => window.clearInterval(timer)
  }, [])
  const agent = DEMO_AGENT_ACTIVITY[activeIndex]

  return <div role="status" aria-live="polite" aria-label={`${agentNameForStep(agent.agentName, agent.agentId)} is working`} className="mb-3 flex pl-9">
    <span className="inline-flex max-w-full min-w-0 items-center gap-2.5 rounded-full border border-[#e8e1f0] bg-[#f5f1fa] px-3 py-2 shadow-[0_2px_8px_rgba(58,42,94,0.06)]">
      <span className="flex shrink-0 items-center gap-1" aria-hidden="true">
      <i className="manager-chat-typing-dot" />
      <i className="manager-chat-typing-dot" style={{ animationDelay: "160ms" }} />
      <i className="manager-chat-typing-dot" style={{ animationDelay: "320ms" }} />
      </span>
      <span key={agent.agentId} className="min-w-0 truncate text-[8px] text-[#968aa8]">
        <span className="font-bold text-[#66558f]">{agentNameForStep(agent.agentName, agent.agentId)}</span>
        <span> — {agentTypeForStep(agent.kind)} · {agentRoleForStep(agent.kind, agent.agentId)}</span>
      </span>
    </span>
  </div>
}

function ExecutionTeamTrace({ steps }: { steps: NonNullable<AiTeamChatMessage["execution"]>["steps"] }) {
  const participants = steps.filter((step) => step.kind !== "policy")
    .filter((step, index, visible) => index === 0 || step.agentId !== visible[index - 1].agentId)
  const lastParticipant = participants[participants.length - 1]
  if (!lastParticipant) return null

  return <details className="manager-team-trace mt-2 border-t border-[#f0edf4] pt-1.5">
    <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-md py-0.5 text-[8px] text-[#817494] transition hover:text-[#5f4b83]">
      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#8b68aa]" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate"><span className="font-semibold text-[#66558f]">{agentNameForStep(lastParticipant.agentName, lastParticipant.agentId)}</span><span className="text-[#a39bae]"> — {agentTypeForStep(lastParticipant.kind)} · {agentRoleForStep(lastParticipant.kind, lastParticipant.agentId)}</span></span>
      <ChevronDown size={11} className="shrink-0 text-[#968da4] transition-transform" />
    </summary>
    <div className="ml-0.5 mt-1 space-y-1 border-l border-[#e4dced] py-0.5 pl-2.5">
      {participants.map((step, index) => <p key={`${step.agentId}-${index}`} className="truncate text-[8px] leading-3.5">
        <span className="font-medium text-[#66558f]">{agentNameForStep(step.agentName, step.agentId)}</span><span className="text-[#a39bae]"> — {agentTypeForStep(step.kind)} · {agentRoleForStep(step.kind, step.agentId)}</span>
      </p>)}
    </div>
  </details>
}

function ProfilePhotoActions({ hasPhoto, photoUrl, busy, notice, onUpload, onRemove }: { hasPhoto: boolean; photoUrl?: string | null; busy: boolean; notice: string; onUpload?: (file?: File) => void; onRemove?: () => void }) {
  const inputRef = useRef<HTMLInputElement>(null)
  return <section className="mt-3 rounded-xl border border-[#e7e1f0] bg-[#fbf9fd] p-2.5">
    <div className="flex items-center gap-2.5">
      <span className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-xl border border-[#e8e3ef] bg-[#f0ebf8] text-[#66558f]">
        {hasPhoto && photoUrl ? <img src={photoUrl} alt="Current profile" className="h-full w-full object-cover" /> : <Camera size={17} />}
      </span>
      <div className="min-w-0 flex-1"><p className="text-[9px] font-extrabold text-[#514786]">Profile photo</p><p className="mt-0.5 text-[7px] leading-4 text-[#89839a]">Upload or remove the photo shown on your creator profile. Images go directly to your account, not to AI.</p></div>
    </div>
    <input ref={inputRef} type="file" accept="image/*,.heic,.heif" className="hidden" onChange={(event) => { onUpload?.(event.target.files?.[0]); event.currentTarget.value = "" }} />
    <div className="mt-2.5 flex flex-wrap gap-1.5">
      <button type="button" disabled={busy} onClick={() => inputRef.current?.click()} className="inline-flex h-8 items-center gap-1.5 rounded-lg gradient-brand px-3 text-[8px] font-bold text-white disabled:opacity-50">{busy ? <LoaderCircle size={11} className="animate-spin" /> : <Camera size={11} />} {busy ? "Updating…" : hasPhoto ? "Replace photo" : "Choose photo"}</button>
      {hasPhoto && <button type="button" disabled={busy} onClick={() => onRemove?.()} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-rose-100 bg-white px-3 text-[8px] font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-50"><Trash2 size={11} /> Remove photo</button>}
    </div>
    {notice && <p role="status" className="mt-2 rounded-lg border border-emerald-100 bg-emerald-50 px-2.5 py-2 text-[8px] leading-4 text-emerald-800">{notice}</p>}
    <p className="mt-2 text-[7px] leading-4 text-[#a099ab]">iPhone photos, including HEIC/HEIF, are optimized before upload.</p>
  </section>
}

function ProfileBannerPicker({ metadata, busyId, notice, onChoose }: { metadata: NonNullable<ChatMessage["metadata"]>; busyId: string | null; notice: string; onChoose?: (bannerId: string) => void }) {
  const options = metadata.bannerOptions || []
  if (!options.length) return null
  return <section className="mt-3 rounded-xl border border-[#e7e1f0] bg-[#fbf9fd] p-2.5">
    <div className="mb-2.5"><p className="text-[8px] font-extrabold text-[#514786]">Choose a profile banner</p><p className="mt-0.5 text-[7px] leading-4 text-[#89839a]">Preview the available designs here. Your plan controls which tier banners you can use.</p></div>
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      {options.map((option) => {
        const banner = CREATOR_PROFILE_BANNERS.find((candidate) => candidate.id === option.id)
        if (!banner) return null
        const current = metadata.currentBanner === option.id
        const busy = busyId === option.id
        return <button key={option.id} type="button" disabled={!option.available || current || Boolean(busyId)} aria-pressed={current} onClick={() => onChoose?.(option.id)} className={`min-w-0 overflow-hidden rounded-xl border bg-white text-left transition ${current ? "border-[#aa9bd0] ring-2 ring-[#ece6f5]" : option.available ? "border-[#e9e4f0] hover:border-[#cfc3e0]" : "border-[#eeeaf4] opacity-70"} disabled:cursor-not-allowed`}>
          <div className={`relative h-14 overflow-hidden ${banner.gradient}`}><CreatorProfileBannerArtwork theme={banner.id} /><CreatorTierBannerEffects theme={banner.id} /><span className="absolute left-1.5 top-1.5 rounded-full bg-white/90 px-1.5 py-0.5 text-[6px] font-bold text-[#625780]">{current ? "CURRENT" : option.available ? "PREVIEW" : `${String(option.requiredPlan || "").toUpperCase()} PLAN`}</span></div>
          <div className="p-2"><span className="flex items-center justify-between gap-2"><span className="truncate text-[8px] font-extrabold text-[#413a55]">{banner.name}</span>{busy ? <LoaderCircle size={11} className="shrink-0 animate-spin text-[#66558f]" /> : !option.available ? <LockKeyhole size={10} className="shrink-0 text-[#978da4]" /> : null}</span><span className="mt-1 block min-h-7 text-[7px] leading-3.5 text-[#89839a]">{banner.description}</span><span className={`mt-1.5 block text-[7px] font-bold ${current ? "text-[#66558f]" : option.available ? "text-[#8b68aa]" : "text-[#9690a4]"}`}>{current ? "Current banner" : option.available ? busy ? "Saving…" : "Use this banner" : `Requires ${option.requiredPlan}`}</span></div>
        </button>
      })}
    </div>
    {notice && <p role="status" className="mt-2 rounded-lg border border-emerald-100 bg-emerald-50 px-2.5 py-2 text-[8px] leading-4 text-emerald-800">{notice}</p>}
  </section>
}

function friendlyError(error: any) {
  const code = String(error?.code || error?.message || "")
  if (code === "unauthorized") return "Your session expired. Sign in again to use Manager."
  if (code === "manager_daily_run_limit_reached" || code === "manager_rate_limit_reached") return "You’ve reached the Manager request limit. Please wait a little and try again."
  if (code === "manager_conversation_limit_reached") return "You’ve reached the conversation limit. Delete an older Manager chat to continue."
  if (code === "ai_max_plan_required") return "The WeCollably Manager chat is available with an active Max plan."
  if (code === "ai_plan_required") return "The WeCollably Manager chat is available with an active Max plan."
  if (code === "username_taken") return "That WeCollably email username is no longer available. Your current address is unchanged."
  if (code === "platform_email_change_limit_reached") return "You’ve used both self-service WeCollably email changes. Contact support for help."
  if (code === "manager_action_expired") return "That confirmation expired. Ask Manager to check the username again."
  return error?.message || "The Manager request could not be completed."
}

function makeTitle(text: string) {
  const normalized = text.replace(/\s+/g, " ").trim()
  return normalized.length > 45 ? `${normalized.slice(0, 45).trimEnd()}…` : normalized
}

function formatCompact(value: number) {
  return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(value)
}

function dateLabel(value?: string) {
  if (!value) return ""
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return ""
  const diff = Date.now() - date.getTime()
  if (diff < 60_000) return "now"
  if (diff < 60 * 60_000) return `${Math.floor(diff / 60_000)}m`
  if (date.toDateString() === new Date().toDateString()) return new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" }).format(date)
  if (diff < 7 * 24 * 60 * 60_000) return `${Math.floor(diff / (24 * 60 * 60_000))}d`
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(date)
}
