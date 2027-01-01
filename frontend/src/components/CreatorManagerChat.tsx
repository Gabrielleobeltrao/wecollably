import { Component, useEffect, useLayoutEffect, useMemo, useRef, useState, type ErrorInfo, type FormEvent, type ReactNode, type UIEvent } from "react"
import { createPortal } from "react-dom"
import { useLocation, useNavigate } from "react-router-dom"
import {
  ArrowLeft, ArrowUp, ArrowUpRight, BookOpen, Bot, Building2, Camera, Check, ChevronDown, CircleHelp, Copy, Database, Eye, EyeOff, FileText, House, Inbox, LoaderCircle, LockKeyhole,
  Maximize2, MessageCircle, MessageSquarePlus, Mic, Monitor, MoreHorizontal, Pencil, Play, Search, Settings2, Smartphone, Square,
  Mail, Megaphone, Paperclip, Send, Sparkles, ThumbsDown, ThumbsUp, Trash2, Upload, UserRound, X,
} from "lucide-react"
import {
  createCreatorManagerConversation, deleteCreatorManagerConversation,
  decideCreatorManagerAction,
  API_ORIGIN, deleteMyCreatorProfilePhoto, fetchCurrentUser, getBrand, getCreatorManagerConversation, getCreatorManagerSettings,
  listCreatorManagerConversations, listEmailDrafts, renameCreatorManagerConversation,
  saveProfile, sendCreatorManagerMessage, submitCreatorManagerExecutionFeedback, transcribeCreatorManagerAudio, updateCreatorManagerSettings, uploadMyCreatorProfilePhoto,
  getCreatorLearningConsent, updateCreatorLearningConsent,
  type AiTeamChatConversation, type AiTeamChatMessage, type AiTeamCollabIdentity, type AiTeamSettings, type Brand as ApiBrand, type EmailDraft, type ReplyAttachment,
  type CreatorLearningConsent,
} from "../lib/api"
import { aiAgentAvatar, aiAgentDisplayName, aiAgentFunction, aiAgentType, AI_AGENT_DISPLAY_IDENTITIES, aiCollabRoleLabel } from "../lib/aiAgentDisplay"
import CollabMascot from "./CollabMascot"
import MarkdownMessageContent from "./MarkdownMessageContent"
import BrandPopup from "./BrandPopup"
import CreatorProfileBannerArtwork from "./CreatorProfileBannerArtwork"
import CreatorTierBannerEffects from "./CreatorTierBannerEffects"
import { normalizeCreatorProfilePhoto } from "../lib/creatorProfilePhoto"
import { CREATOR_PROFILE_BANNERS, type CreatorProfileBannerId } from "../lib/creatorProfileThemes"
import SimpleEmailEditor from "./SimpleEmailEditor"

type ChatMessage = AiTeamChatMessage
type ManagerBrandSearchResult = { id: string; name: string; description: string; tags: string[]; matchedTerms?: string[]; eligibleContactCount: number; replyRate: number | null; estimatedHumanReplyRate?: number | null; relevanceScore?: number; platformSignals?: string[]; platformEvidenceConfidence?: "high" | "medium" | "limited" }
type ManagerBrandComposer = { brand: ApiBrand; draft: EmailDraft | null }
type Conversation = AiTeamChatConversation & { messages: ChatMessage[] }
type ManagerToast = { id: string; conversationId: string; conversationTitle: string; count: number }
type ViewMode = "list" | "conversation"

/** Keep a broken outreach composer from taking down the whole Manager screen. */
class BrandComposerErrorBoundary extends Component<{ onClose: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Brand composer failed to render", error, info.componentStack)
  }

  render() {
    if (!this.state.failed) return this.props.children
    return <div role="alertdialog" aria-modal="true" aria-labelledby="brand-composer-error-title" className="fixed inset-0 z-[10000] grid place-items-center bg-black/50 p-4">
      <div className="w-full max-w-md rounded-2xl border border-[#e8e2ef] bg-white p-5 shadow-2xl">
        <h2 id="brand-composer-error-title" className="text-base font-bold text-[#39334d]">This email draft could not be opened</h2>
        <p className="mt-2 text-sm leading-5 text-[#716a83]">Your Manager conversation is still here. Close this message and try the draft again, or open it from Email drafts.</p>
        <button type="button" onClick={this.props.onClose} className="mt-4 rounded-full bg-[#5e51a8] px-4 py-2 text-sm font-bold text-white">Back to conversation</button>
      </div>
    </div>
  }
}

function managerConversationIdentity(conversation: AiTeamChatConversation | null | undefined, hubVisualAgentId = "general-manager") {
  if (!conversation) return null
  if (!conversation.collabId) {
    const name = aiAgentDisplayName(hubVisualAgentId)
    return {
      name,
      label: `${name} - General Manager`,
      avatar: aiAgentAvatar(hubVisualAgentId),
      mascotKey: hubVisualAgentId,
      subtitle: `${name === "Hub" ? "Hub" : `${name} · Hub`} · your all-purpose AI partner`,
    }
  }
  if (conversation.collabIdentity) {
    const identity = {
      ...conversation.collabIdentity,
      name: aiAgentDisplayName((conversation.collabId || "").replace(/^specialist:/, ""), conversation.collabIdentity.name),
    }
    const collaborators = conversation.collaboratorIdentities?.map(({ agentId, identity: teammate }) => aiAgentDisplayName(agentId, teammate.name)).filter(Boolean).join(", ")
    const role = identity.role === "WORKFLOW" ? "Workflow" : identity.role === "SPECIALIST" ? "Specialist" : "Manager"
    const functionLabel = identity.title || (identity.role === "WORKFLOW"
      ? aiAgentFunction(conversation.collabId, identity.specialty || role)
      : identity.specialty || role)
    return {
      name: identity.name,
      label: `${identity.name} - ${functionLabel}`,
      avatar: identity.avatar,
      mascotKey: conversation.collabId,
      subtitle: `${role}${identity.specialty && identity.title ? ` · ${identity.specialty}` : ""}${collaborators ? ` · works with ${collaborators}` : ""}`,
    }
  }
  const agentId = conversation.collabId.replace(/^specialist:/, "")
  const avatar = aiAgentAvatar(agentId)
  const name = aiAgentDisplayName(agentId)
  return { name, label: `${name} - ${aiAgentFunction(agentId)}`, avatar, mascotKey: conversation.collabId, subtitle: "" }
}

const DEMO_LOADING_PREVIEW_ID = "local-demo-manager-loading-preview"
const DEMO_FEATURED_WORK_PREVIEW_ID = "local-demo-featured-work-picker-preview"
const DEMO_TEXT_CHOICE_PREVIEW_ID = "local-demo-manager-text-choice-preview"
const DEMO_TEMPLATES_PREVIEW_ID = "local-demo-manager-templates-preview"
const DEMO_UNREAD_REPLY_PREVIEW_ID = "local-demo-manager-unread-reply-preview"
const MAX_MANAGER_RECORDING_MS = 3 * 60 * 1000
const DEMO_AGENT_ACTIVITY = [
  { agentId: "general-manager", agentName: "General Manager", kind: "manager" },
  { agentId: "brand-intelligence-manager", agentName: "Brand Directory Workflow", kind: "workflow" },
  { agentId: "creator-writing-manager", agentName: "Brand Outreach Workflow", kind: "workflow" },
  { agentId: "pitch-writer", agentName: "Pitch Writer", kind: "specialist" },
] as const
const HUB_STARTER_PROMPTS = ["What should I work on next?", "Help me improve my creator profile", "Find brands that fit my content", "Help me with an inbox conversation"]
const STARTER_PROMPTS_BY_COLLAB: Record<string, string[]> = {
  "general-manager": HUB_STARTER_PROMPTS,
  "creator-experience-manager": HUB_STARTER_PROMPTS,
  "creator-account-manager": ["Review my creator profile", "Help me update my account details", "What profile information is missing?"],
  "creator-account-service": ["Show me my current profile details", "Update a detail on my creator profile", "What information can you manage?"],
  "creator-template-tools": ["Show me my email templates", "Help me update a template", "Create a new pitch template"],
  "template-content-writer": ["Help me write a pitch template", "Improve the tone of my template", "Write a concise brand introduction"],
  "email-signature-designer": ["Create a polished email signature", "Add my public profile photo to my signature", "Make my email signature more compact"],
  "profile-bio-writer": ["Draft a bio that fits my niche", "Improve my current bio", "Write a shorter version of my bio"],
  "creator-affiliate-tools": ["Review my affiliate details", "Help me update my affiliate information", "What affiliate information is available?"],
  "affiliate-specialist": ["How can I improve my affiliate results?", "Help me understand an affiliate opportunity", "What should I know about affiliate partnerships?"],
  "creator-writing-manager": ["Help me plan brand outreach", "Prepare a pitch for a brand", "What should I include in my outreach?"],
  "pitch-writer": ["Draft a pitch for a brand", "Make my pitch more personal", "Write a concise PR introduction"],
  "brand-intelligence-manager": ["Find brands for my niche", "Search brands by category", "Explain why a brand matches my profile"],
  "brand-enrichment-specialist": ["Research this brand", "Check whether this brand fits my audience", "Summarize what is known about a brand"],
  "inbox-classifier": ["Explain this email's category", "Help me understand the email type", "Review the classification of a message"],
  "inbox-operations-manager": ["Help me organize an inbox conversation", "Find a message I need to review", "Explain how inbox organization works"],
  "reply-draft-assistant": ["Help me reply to this email", "Summarize what the sender is asking", "Draft a response for me to review"],
  "follow-up-operations-manager": ["Help me plan a follow-up", "Review a brand conversation that needs a follow-up", "What should I do next with this outreach?"],
  "follow-up-writer": ["Draft a polite follow-up", "Write a follow-up after no response", "Make my follow-up sound warmer"],
  "platform-knowledge-service": ["Help me find a guide in WeCollab", "Explain how a platform feature works", "Where can I manage my account settings?"],
  "platform-marketing-writer": ["Help me write an update for creators", "Draft a platform announcement", "Improve this marketing email"],
  "workflow:inbox-auto-categorize": ["Explain how inbox categories are applied", "Help me understand an email's category", "When is an email left uncategorized?"],
  "workflow:inbox-reply": ["Help me reply to this email", "Summarize the sender's question", "Prepare a reply for me to review"],
  "workflow:brand-opportunity": ["Summarize this brand offer", "Help me evaluate the compensation", "Prepare a negotiation reply for my review"],
  "workflow:outreach-followup": ["Summarize the return date in this email", "Help me plan a follow-up", "Draft a reply about when I can reconnect"],
  "workflow:brand-discovery": ["Show me brands that fit my profile", "Explain why these brands were matched", "Help me prepare outreach to a matched brand"],
}

function starterPromptsForConversation(conversation: AiTeamChatConversation | null, openingIdentity: AiTeamCollabIdentity | null) {
  const collabId = conversation?.collabId || ""
  if (!collabId && (!openingIdentity || openingIdentity.role === "LEAD")) return HUB_STARTER_PROMPTS
  const normalizedId = collabId.replace(/^specialist:/, "")
  const prompts = STARTER_PROMPTS_BY_COLLAB[collabId] || STARTER_PROMPTS_BY_COLLAB[normalizedId]
  if (prompts) return prompts

  const identity = conversation?.collabIdentity || openingIdentity
  if (identity?.role === "WORKFLOW") return ["What does this workflow handle?", "Explain the latest update", "Help me with this workflow's task"]
  if (identity?.role === "SPECIALIST") return ["What can you help me with?", `Help me with ${identity.specialty || "this topic"}`, "What should I prepare for this task?"]
  if (identity?.role === "MANAGER") return ["What can you help me coordinate?", `Help me with ${identity.specialty || "this area"}`, "What should I work on next in this area?"]
  return HUB_STARTER_PROMPTS
}
const DEFAULT_SETTINGS: AiTeamSettings = {
  automationsEnabled: true,
  collabsPresenceEnabled: true,
  hubVisualAgentId: "general-manager",
  inboxReadEnabled: false,
  inboxEmbeddingEnabled: false,
  inboxAutoIndexEnabled: false,
  inboxAutoIndexIndexedCount: 0,
  inboxCategoryWriteEnabled: false,
  autoCategorizeCreateCategoriesEnabled: true,
  inboxReplyEnabled: false,
  inboxComposeEnabled: false,
  inboxArchiveEnabled: false,
  inboxTrashEnabled: false,
  inboxPermanentDeleteEnabled: false,
  autoCategorizeEnabled: false,
  inboxReplyWorkflowEnabled: false,
  inboxReplyResponseMode: "prepare_draft",
  autoReplyPublicSocialEnabled: false,
  brandOpportunityWorkflowEnabled: false,
  brandOpportunityResponseMode: "prepare_options",
  brandOpportunityChatMode: "per_brand",
  brandOpportunityGuidance: "",
  outreachFollowupWorkflowEnabled: false,
  outOfOfficeFollowupSchedulingEnabled: false,
  brandDiscoveryEnabled: false,
  brandDiscoveryCategories: [],
  brandDiscoveryUseProfile: true,
  brandDiscoveryExcludeContacted: true,
  brandDiscoveryMaxResults: 5,
  brandDiscoveryIntervalHours: 168,
  brandDiscoveryNextRunAt: null,
  brandOutreachMode: "approval",
  brandSearchEnabled: true,
  brandPitchDraftEnabled: true,
  brandFollowupDraftEnabled: true,
  brandOpenedNoReplyDraftEnabled: true,
  brandChatSendEnabled: false,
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
  if (user?.managerChatEnabledByAdmin === false) return false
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
  const location = useLocation()
  const [mounted, setMounted] = useState(false)
  const [canOpenManager, setCanOpenManager] = useState(false)
  const [demoLoadingPreviewEnabled, setDemoLoadingPreviewEnabled] = useState(false)
  const [demoFeaturedWorkPreviewEnabled, setDemoFeaturedWorkPreviewEnabled] = useState(false)
  const [demoFeaturedWorkNotice, setDemoFeaturedWorkNotice] = useState("")
  const [demoTextChoicePreviewEnabled, setDemoTextChoicePreviewEnabled] = useState(false)
  const [demoTemplatesPreviewEnabled, setDemoTemplatesPreviewEnabled] = useState(false)
  const [profilePhotoExists, setProfilePhotoExists] = useState<boolean | null>(null)
  const [profilePhotoUrl, setProfilePhotoUrl] = useState<string | null>(null)
  const [profilePhotoBusy, setProfilePhotoBusy] = useState(false)
  const [profilePhotoNotice, setProfilePhotoNotice] = useState("")
  const [bannerBusyId, setBannerBusyId] = useState<string | null>(null)
  const [bannerNotice, setBannerNotice] = useState("")
  const [brandComposer, setBrandComposer] = useState<ManagerBrandComposer | null>(null)
  const [brandComposerLoadingId, setBrandComposerLoadingId] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [openingCollabIdentity, setOpeningCollabIdentity] = useState<AiTeamCollabIdentity | null>(null)
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [selectedId, setSelectedId] = useState("")
  const [mobileView, setMobileView] = useState<ViewMode>("list")
  const [search, setSearch] = useState("")
  const [draft, setDraft] = useState("")
  const [sending, setSending] = useState(false)
  const sendingRef = useRef(false)
  const [pendingInboxSelectionId, setPendingInboxSelectionId] = useState<string | null>(null)
  const [recording, setRecording] = useState(false)
  const [transcribing, setTranscribing] = useState(false)
  const [waveformBarCount, setWaveformBarCount] = useState(25)
  const [voiceStatus, setVoiceStatus] = useState("")
  const [loading, setLoading] = useState(true)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [managerLoadError, setManagerLoadError] = useState("")
  const [error, setError] = useState("")
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settings, setSettings] = useState<AiTeamSettings>(DEFAULT_SETTINGS)
  const [learningConsent, setLearningConsent] = useState<CreatorLearningConsent | null>(null)
  const [learningConsentBusy, setLearningConsentBusy] = useState(false)
  const [learningConsentError, setLearningConsentError] = useState("")
  const [canUseAI, setCanUseAI] = useState(false)
  const [canAutoIndexInbox, setCanAutoIndexInbox] = useState(false)
  const [voyageConfigured, setVoyageConfigured] = useState(false)
  const [voyageVectorSearchConfigured, setVoyageVectorSearchConfigured] = useState(false)
  const [voyageVectorSearchReason, setVoyageVectorSearchReason] = useState<string | undefined>()
  const [usernameActionBusy, setUsernameActionBusy] = useState(false)
  const [openActionsId, setOpenActionsId] = useState<string | null>(null)
  const [editingConversationId, setEditingConversationId] = useState<string | null>(null)
  const [editingTitle, setEditingTitle] = useState("")
  const [managerToast, setManagerToast] = useState<ManagerToast | null>(null)
  const seenMessageIds = useRef(new Set<string>())
  const panelRef = useRef<HTMLElement | null>(null)
  const messagesScrollRef = useRef<HTMLDivElement | null>(null)
  const messageScrollPositionsRef = useRef(new Map<string, number>())
  const submittedSelectorMessageIdsRef = useRef(new Set<string>())
  const pendingAutoScrollConversationIdRef = useRef<string | null>(null)
  const [showScrollToLatest, setShowScrollToLatest] = useState(false)
  const mediaRecorderRef = useRef<MediaRecorder | null>(null)
  const mediaStreamRef = useRef<MediaStream | null>(null)
  const audioChunksRef = useRef<Blob[]>([])
  const recordingWaveRef = useRef<HTMLSpanElement | null>(null)
  const audioContextRef = useRef<AudioContext | null>(null)
  const volumeFrameRef = useRef<number | null>(null)
  const recordingStartedAtRef = useRef(0)
  const discardRecordingRef = useRef(false)
  const stopRequestedRef = useRef(false)
  const currentView = useRef({ open, selectedId, mobileView })
  currentView.current = { open, selectedId, mobileView }
  useEffect(() => {
    const publishVisibility = () => {
      const current = currentView.current
      const visible = current.open && Boolean(current.selectedId)
        && (window.matchMedia("(min-width: 768px)").matches || current.mobileView === "conversation")
      window.dispatchEvent(new CustomEvent("wecollably:manager-chat-visibility", {
        detail: {
          conversationId: visible ? current.selectedId : null,
          open: visible,
        },
      }))
      if (visible) {
        setManagerToast((toast) => toast?.conversationId === current.selectedId ? null : toast)
      }
    }

    publishVisibility()
    window.addEventListener("resize", publishVisibility)
    return () => window.removeEventListener("resize", publishVisibility)
  }, [open, selectedId, mobileView])

  useEffect(() => () => {
    window.dispatchEvent(new CustomEvent("wecollably:manager-chat-visibility", {
      detail: { conversationId: null, open: false },
    }))
  }, [])
  const hubVisualAgentId = settings.hubVisualAgentId || "general-manager"
  const selectedConversation = conversations.find((conversation) => conversation.id === selectedId) || null
  const selectedDraftScope = selectedConversation?.collabId === "specialist:pitch-writer" || selectedConversation?.collabId === "pitch-writer"
  const selectedConversationIdentity = managerConversationIdentity(selectedConversation, hubVisualAgentId) || (openingCollabIdentity ? {
    name: openingCollabIdentity.name,
    label: `${openingCollabIdentity.name} - ${openingCollabIdentity.role === "LEAD" ? "General Manager" : openingCollabIdentity.title || openingCollabIdentity.specialty}`,
    avatar: openingCollabIdentity.avatar,
    mascotKey: openingCollabIdentity.role === "LEAD" ? hubVisualAgentId : openingCollabIdentity.name,
    subtitle: `${openingCollabIdentity.role === "WORKFLOW" ? "Workflow" : openingCollabIdentity.role === "SPECIALIST" ? "Specialist" : "Hub"} · ${openingCollabIdentity.specialty}`,
  } : null)
  const answeredSelectorMessageIds = new Set((selectedConversation?.messages || [])
    .filter((message) => message.role === "user" && message.metadata?.kind === "selector_response")
    .map((message) => String(message.metadata?.sourceMessageId || "")))

  useEffect(() => setMounted(true), [])

  useEffect(() => {
    if (!selectedDraftScope) { setLearningConsent(null); setLearningConsentError(""); return }
    let active = true
    setLearningConsent(null); setLearningConsentError("")
    void getCreatorLearningConsent().then((value) => { if (active) setLearningConsent(value) }).catch((cause: any) => { if (active) setLearningConsentError(cause?.message || "Learning permissions could not be loaded.") })
    return () => { active = false }
  }, [selectedId, selectedDraftScope])

  async function setLearningAuthorization(key: "personalizationAuthorized" | "sharedLearningAuthorized", value: boolean) {
    setLearningConsentBusy(true); setLearningConsentError("")
    try { setLearningConsent(await updateCreatorLearningConsent({ [key]: value })) }
    catch (cause: any) { setLearningConsentError(cause?.message || "Learning permission could not be updated.") }
    finally { setLearningConsentBusy(false) }
  }

  useEffect(() => {
    if (!canOpenManager) return
    const conversationId = new URLSearchParams(location.search).get("chatConversationId")
    if (!conversationId) return
    setOpen(true)
    void selectConversation(conversationId)
    const params = new URLSearchParams(location.search)
    params.delete("chatConversationId")
    navigate({ pathname: location.pathname, search: params.size ? `?${params.toString()}` : "" }, { replace: true })
  }, [canOpenManager, location.pathname, location.search, navigate])

  useEffect(() => {
    const openManagerChat = (event: Event) => {
      const detail = (event as CustomEvent<{ conversationId?: string | null; collabId?: string | null; collabIdentity?: AiTeamCollabIdentity | null; newConversation?: boolean }>).detail
      const conversationId = detail?.conversationId
      const collabId = detail?.collabId
      if (conversationId) {
        setOpeningCollabIdentity(null)
        void selectConversation(conversationId)
      }
      else if (detail?.newConversation && collabId) void startNewConversation(collabId, detail?.collabIdentity || null)
      else if (collabId) {
        const existing = conversations.find((item) => item.collabId === collabId)
        if (existing) {
          setOpeningCollabIdentity(null)
          void selectConversation(existing.id)
        } else void startNewConversation(collabId, detail?.collabIdentity || null)
      }
      else if (detail?.newConversation) void startNewConversation(null, detail?.collabIdentity || null)
      else {
        setOpeningCollabIdentity(null)
        setMobileView("list")
      }
      setOpen(true)
    }
    window.addEventListener("wecollably:open-manager-chat", openManagerChat)
    const openHubSettings = () => {
      void refreshSettings()
      setSettingsOpen(true)
    }
    window.addEventListener("wecollably:open-hub-settings", openHubSettings)
    return () => {
      window.removeEventListener("wecollably:open-manager-chat", openManagerChat)
      window.removeEventListener("wecollably:open-hub-settings", openHubSettings)
    }
  }, [conversations])

  useEffect(() => {
    let active = true
    setLoading(true)
    setManagerLoadError("")
    setCanOpenManager(false)
    setDemoLoadingPreviewEnabled(false)
    setDemoFeaturedWorkPreviewEnabled(false)
    setDemoTextChoicePreviewEnabled(false)
    setDemoTemplatesPreviewEnabled(false)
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
        // Only reveal the widget after the protected Manager endpoints confirm
        // both account-level and platform-wide availability.
        try {
          const [conversationResult, settingResult] = await Promise.all([listCreatorManagerConversations(), getCreatorManagerSettings()])
          if (!active) return
          const next: Conversation[] = conversationResult.conversations.map((item) => ({ ...item, messages: [] }))
          if (showDemoLoadingPreview) {
            next.unshift(createDemoLoadingPreviewConversation())
            next.splice(1, 0, createDemoFeaturedWorkPreviewConversation())
            next.splice(2, 0, createDemoTextChoicePreviewConversation())
            next.splice(3, 0, createDemoCreatorTemplatesPreviewConversation())
            next.splice(4, 0, createDemoUnreadReplyPreviewConversation())
            setSelectedId(DEMO_TEMPLATES_PREVIEW_ID)
            setMobileView("conversation")
          }
          setDemoLoadingPreviewEnabled(showDemoLoadingPreview)
          setDemoFeaturedWorkPreviewEnabled(showDemoLoadingPreview)
          setDemoTextChoicePreviewEnabled(showDemoLoadingPreview)
          setDemoTemplatesPreviewEnabled(showDemoLoadingPreview)
          setConversations(next)
          setSettings(settingResult.settings)
          setCanUseAI(settingResult.canUseAI)
          setCanAutoIndexInbox(settingResult.canAutoIndexInbox)
          setVoyageConfigured(settingResult.voyageConfigured)
          setVoyageVectorSearchConfigured(settingResult.voyageVectorSearchConfigured)
          setVoyageVectorSearchReason(settingResult.voyageVectorSearchReason)
          setCanOpenManager(true)
        } catch (cause: any) {
          if (!active) return
          if (["ai_max_plan_required", "manager_chat_disabled_for_account", "manager_chat_temporarily_unavailable"].includes(String(cause?.code || ""))) {
            setCanOpenManager(false)
            setOpen(false)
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
        if (demoTemplatesPreviewEnabled) {
          const preview = conversations.find((item) => item.id === DEMO_TEMPLATES_PREVIEW_ID) || createDemoCreatorTemplatesPreviewConversation()
          mapped.splice((demoLoadingPreviewEnabled ? 1 : 0) + (demoFeaturedWorkPreviewEnabled ? 1 : 0) + (demoTextChoicePreviewEnabled ? 1 : 0), 0, preview)
        }
        if (demoLoadingPreviewEnabled) {
          const preview = conversations.find((item) => item.id === DEMO_UNREAD_REPLY_PREVIEW_ID) || createDemoUnreadReplyPreviewConversation()
          mapped.splice((demoLoadingPreviewEnabled ? 1 : 0) + (demoFeaturedWorkPreviewEnabled ? 1 : 0) + (demoTextChoicePreviewEnabled ? 1 : 0) + (demoTemplatesPreviewEnabled ? 1 : 0), 0, preview)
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
        if (!["ai_max_plan_required", "unauthorized", "manager_chat_disabled_for_account", "manager_chat_temporarily_unavailable"].includes(String(cause?.code || ""))) return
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
  }, [canOpenManager, conversations, demoFeaturedWorkPreviewEnabled, demoLoadingPreviewEnabled, demoTextChoicePreviewEnabled, demoTemplatesPreviewEnabled])

  useEffect(() => {
    if (!open) return
    const minimizeOnOutsidePointer = (event: PointerEvent) => {
      const target = event.target
      if (!(target instanceof Node) || panelRef.current?.contains(target)) return
      if (target instanceof Element && (target.closest(".manager-chat-toast-stack") || target.closest(".manager-chat-settings-modal") || target.closest(".manager-template-preview-modal"))) return
      const scrollBox = messagesScrollRef.current
      if (scrollBox && selectedId) messageScrollPositionsRef.current.set(selectedId, scrollBox.scrollTop)
      setOpen(false)
      setSettingsOpen(false)
    }
    document.addEventListener("pointerdown", minimizeOnOutsidePointer)
    return () => document.removeEventListener("pointerdown", minimizeOnOutsidePointer)
  }, [open])

  useLayoutEffect(() => {
    if (!open || !selectedId || !messagesScrollRef.current) return
    const scrollBox = messagesScrollRef.current
    scrollBox.scrollTop = messageScrollPositionsRef.current.get(selectedId) ?? 0
    updateMessageScrollState(scrollBox)
  }, [open, selectedId])

  useLayoutEffect(() => {
    if (!open || !messagesScrollRef.current) return
    updateMessageScrollState(messagesScrollRef.current)
  }, [open, selectedConversation?.messages.length])

  useLayoutEffect(() => {
    if (!open || !selectedId || pendingAutoScrollConversationIdRef.current !== selectedId) return
    const scrollBox = messagesScrollRef.current
    if (!scrollBox) return
    // Selector replies should immediately become the visible user message, with
    // the Manager's thinking state below it. A direct scroll avoids smooth-scroll
    // being interrupted when the response changes the height of the message list.
    scrollBox.scrollTop = scrollBox.scrollHeight
    messageScrollPositionsRef.current.set(selectedId, scrollBox.scrollTop)
    pendingAutoScrollConversationIdRef.current = null
    updateMessageScrollState(scrollBox)
  }, [open, selectedId, selectedConversation?.messages.length])

  useEffect(() => {
    if (!managerToast) return
    const id = managerToast.id
    const timer = window.setTimeout(() => setManagerToast((current) => current?.id === id ? null : current), 7_000)
    return () => window.clearTimeout(timer)
  }, [managerToast?.id])

  useEffect(() => {
    if (!recording) return
    const interval = window.setInterval(() => {
      const elapsed = Date.now() - recordingStartedAtRef.current
      if (elapsed >= MAX_MANAGER_RECORDING_MS) stopVoiceRecording(false, true)
    }, 250)
    return () => window.clearInterval(interval)
  }, [recording])

  useEffect(() => {
    if (!recording) return
    const waveform = recordingWaveRef.current
    if (!waveform) return
    const resizeObserver = new ResizeObserver(() => {
      const nextCount = Math.max(20, Math.min(240, Math.ceil(waveform.clientWidth / 6)))
      setWaveformBarCount((current) => current === nextCount ? current : nextCount)
    })
    resizeObserver.observe(waveform)
    return () => resizeObserver.disconnect()
  }, [recording])

  useEffect(() => {
    if (open || !recording) return
    stopVoiceRecording(true)
  }, [open, recording])

  useEffect(() => () => {
    discardRecordingRef.current = true
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") mediaRecorderRef.current.stop()
    mediaStreamRef.current?.getTracks().forEach((track) => track.stop())
    stopVoiceLevelMeter()
  }, [])

  const totalUnread = conversations.reduce((total, item) => total + Math.max(0, item.unreadCount || 0), 0)
  const selectedConversationAgentLabel = selectedConversationIdentity?.label || ""
  const starterPrompts = starterPromptsForConversation(selectedConversation, openingCollabIdentity)
  const filteredConversations = useMemo(() => conversations.filter((conversation) => {
    const term = search.trim().toLowerCase()
    return !term || `${conversation.title} ${conversation.preview}`.toLowerCase().includes(term)
  }), [conversations, search])

  if (!mounted || loading || !canOpenManager) return null

  async function startNewConversation(collabId?: string | null, collabIdentity?: AiTeamCollabIdentity | null) {
    setError("")
    setOpeningCollabIdentity(collabIdentity || (!collabId ? {
      name: aiAgentDisplayName(hubVisualAgentId),
      title: "Manager",
      role: "LEAD",
      specialty: "your all-purpose AI partner",
      avatar: aiAgentAvatar(hubVisualAgentId),
    } : null))
    setSelectedId("")
    setMobileView("conversation")
    setDraft("")
    try {
      const { conversation } = await createCreatorManagerConversation(collabId)
      const fresh = {
        ...conversation,
        collabIdentity: collabIdentity || conversation.collabIdentity,
        messages: conversation.messages || [],
      }
      setConversations((items) => [fresh, ...items])
      setSelectedId(fresh.id)
      setOpeningCollabIdentity(null)
      setSearch("")
      setOpenActionsId(null)
      setEditingConversationId(null)
    } catch (cause: any) {
      setOpeningCollabIdentity(null)
      setError(friendlyError(cause))
    }
  }

  async function selectConversation(id: string) {
    setSelectedId(id)
    if (id === DEMO_UNREAD_REPLY_PREVIEW_ID) setConversations((items) => items.map((item) => item.id === id ? { ...item, unreadCount: 0 } : item))
    setDraft("")
    setProfilePhotoNotice("")
    setBannerNotice("")
    setOpenActionsId(null)
    setMobileView("conversation")
    setManagerToast((current) => current?.conversationId === id ? null : current)
    setDemoFeaturedWorkNotice("")
    if (id === DEMO_LOADING_PREVIEW_ID || id === DEMO_FEATURED_WORK_PREVIEW_ID || id === DEMO_TEXT_CHOICE_PREVIEW_ID || id === DEMO_TEMPLATES_PREVIEW_ID || id === DEMO_UNREAD_REPLY_PREVIEW_ID) return
    try {
      const { conversation } = await getCreatorManagerConversation(id)
      setConversations((items) => items.some((item) => item.id === id)
        ? items.map((item) => item.id === id ? { ...conversation, messages: conversation.messages || [] } : item)
        : [{ ...conversation, messages: conversation.messages || [] }, ...items])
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
    if (conversationId === DEMO_LOADING_PREVIEW_ID || conversationId === DEMO_FEATURED_WORK_PREVIEW_ID || conversationId === DEMO_TEXT_CHOICE_PREVIEW_ID || conversationId === DEMO_TEMPLATES_PREVIEW_ID || conversationId === DEMO_UNREAD_REPLY_PREVIEW_ID) {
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
    if (conversationId === DEMO_LOADING_PREVIEW_ID || conversationId === DEMO_FEATURED_WORK_PREVIEW_ID || conversationId === DEMO_TEXT_CHOICE_PREVIEW_ID || conversationId === DEMO_TEMPLATES_PREVIEW_ID || conversationId === DEMO_UNREAD_REPLY_PREVIEW_ID) {
      setConversations((items) => items.filter((conversation) => conversation.id !== conversationId))
      if (conversationId === DEMO_LOADING_PREVIEW_ID) setDemoLoadingPreviewEnabled(false)
      if (conversationId === DEMO_FEATURED_WORK_PREVIEW_ID) setDemoFeaturedWorkPreviewEnabled(false)
      if (conversationId === DEMO_TEXT_CHOICE_PREVIEW_ID) setDemoTextChoicePreviewEnabled(false)
      if (conversationId === DEMO_TEMPLATES_PREVIEW_ID) setDemoTemplatesPreviewEnabled(false)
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

  async function submitManagerRequest(content: string, context?: { selectedBrandId?: string; selectedBrandIds?: string[]; selectedTemplateId?: string; selectedBrandContactEmails?: string[]; selectedBrandBatchRecipients?: Array<{ brandId: string; emails: string[] }>; selectedInboxConversationId?: string; selectedInboxOperation?: string; selectedInboxRequestPrompt?: string; selectedInboxCategoryName?: string; selectorResponseSourceMessageId?: string; selectorResponseLabel?: string }) {
    if (!content || sendingRef.current || sending) return
    const selectorSourceId = context?.selectorResponseSourceMessageId?.trim()
    if (selectorSourceId && submittedSelectorMessageIdsRef.current.has(selectorSourceId)) return
    if (selectorSourceId) submittedSelectorMessageIdsRef.current.add(selectorSourceId)
    if (selectedConversation?.id === DEMO_UNREAD_REPLY_PREVIEW_ID) {
      setError("This unread reply is a local visual demo. Open a real conversation to send a message.")
      return
    }
    if (selectedConversation?.id === DEMO_TEMPLATES_PREVIEW_ID) {
      const createdAt = new Date().toISOString()
      const userMessage: ChatMessage = { id: `local-${Date.now()}`, role: "user", content, executionId: null, createdAt }
      const assistantMessage = createDemoTemplateReply(content, createdAt)
      setConversations((items) => items.map((conversation) => conversation.id !== DEMO_TEMPLATES_PREVIEW_ID ? conversation : {
        ...conversation, preview: content, updatedAt: createdAt, messages: [...conversation.messages, userMessage, assistantMessage],
      }))
      setDraft("")
      return
    }
    if (selectedConversation?.id === DEMO_TEXT_CHOICE_PREVIEW_ID) {
      const createdAt = new Date().toISOString()
      const userMessage: ChatMessage = {
        id: `local-${Date.now()}`, role: "user", content: context?.selectorResponseLabel?.trim() || content, executionId: null, createdAt,
        ...(context?.selectorResponseSourceMessageId ? { metadata: { kind: "selector_response", sourceMessageId: context.selectorResponseSourceMessageId } as any } : {}),
      }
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
      pendingAutoScrollConversationIdRef.current = DEMO_TEXT_CHOICE_PREVIEW_ID
      setConversations((items) => items.map((conversation) => conversation.id !== DEMO_TEXT_CHOICE_PREVIEW_ID ? conversation : {
        ...conversation, preview: content, updatedAt: createdAt, messages: [...conversation.messages, userMessage, assistantMessage],
      }))
      setDraft("")
      return
    }
    setError("")
    sendingRef.current = true
    setSending(true)
    let conversation = selectedConversation?.id === DEMO_LOADING_PREVIEW_ID || selectedConversation?.id === DEMO_FEATURED_WORK_PREVIEW_ID || selectedConversation?.id === DEMO_TEXT_CHOICE_PREVIEW_ID ? null : selectedConversation
    let optimisticSelectorResponse: { conversationId: string; messageId: string } | null = null
    try {
      if (!conversation) {
        const result = await createCreatorManagerConversation()
        conversation = { ...result.conversation, messages: result.conversation.messages || [] }
        setConversations((items) => [conversation!, ...items])
        setSelectedId(conversation.id)
      }
      const displayContent = context?.selectorResponseLabel?.trim() || content
      const userMessage: ChatMessage = {
        id: `local-${Date.now()}`, role: "user", content: displayContent, executionId: null, createdAt: new Date().toISOString(),
        ...(context?.selectorResponseSourceMessageId ? { metadata: { kind: "selector_response", sourceMessageId: context.selectorResponseSourceMessageId } as any } : {}),
      }
      const conversationId = conversation.id
      if (context?.selectorResponseSourceMessageId) optimisticSelectorResponse = { conversationId, messageId: userMessage.id }
      const title = conversation.title === "New conversation" ? makeTitle(displayContent) : conversation.title
      pendingAutoScrollConversationIdRef.current = conversationId
      setConversations((items) => items.map((item) => item.id === conversationId
        ? { ...item, title, preview: displayContent, updatedAt: new Date().toISOString(), messages: [...item.messages, userMessage] }
        : item))
      setDraft("")
      scrollToLatestMessageFor(conversationId)
      const requestId = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`
      const response = await sendCreatorManagerMessage(conversationId, content, requestId, context)
      const assistant = response.message as ChatMessage
      if (assistant.metadata?.kind === "profile_updated") {
        window.dispatchEvent(new Event("wecollably:creator-profile-updated"))
      }
      pendingAutoScrollConversationIdRef.current = conversationId
      setConversations((items) => items.map((item) => item.id === conversationId
        ? { ...item, title, preview: assistant.content, updatedAt: new Date().toISOString(), messages: [...item.messages, assistant] }
        : item))
      scrollToLatestMessageFor(conversationId)
      const inboxPending = assistant.metadata?.kind === "inbox_action" && assistant.metadata.autoSend === true
        ? assistant.metadata.pendingAction
        : null
      const inboxPendingActionId = inboxPending?.actionId
      if (inboxPendingActionId) {
        try {
          const inboxDraft = assistant.metadata?.inboxDraft
          const sent = await decideCreatorManagerAction(conversationId, inboxPendingActionId, "confirm", {
            subject: inboxDraft?.subject || "",
            html: inboxDraft?.html || "",
            text: inboxDraft?.text || "",
            recipientEmails: inboxDraft?.recipients || [],
          })
          setConversations((items) => items.map((item) => item.id !== conversationId ? item : {
            ...item,
            preview: sent.message || "Inbox message sent.",
            messages: item.messages.map((entry) => entry.id !== assistant.id ? entry : {
              ...entry,
              content: sent.message || "Inbox message sent.",
              metadata: entry.metadata ? { ...entry.metadata, autoSend: false, pendingAction: { ...inboxPending, actionId: inboxPendingActionId, status: sent.status } } : entry.metadata,
            }),
          }))
          window.dispatchEvent(new Event("wecollably:inbox-updated"))
          try {
            const fresh = await getCreatorManagerConversation(conversationId)
            setConversations((items) => items.map((item) => item.id === conversationId
              ? { ...item, messages: fresh.conversation.messages || [] }
              : item))
          } catch {}
        } catch (sendError: any) {
          const sendFailure = friendlyError(sendError)
          setError(sendFailure)
          setConversations((items) => items.map((item) => item.id !== conversationId ? item : {
            ...item,
            messages: item.messages.map((entry) => entry.id !== assistant.id ? entry : {
              ...entry,
              content: `The draft is ready, but the send did not complete: ${sendFailure}`,
              metadata: entry.metadata ? { ...entry.metadata, autoSend: false, pendingAction: { ...inboxPending, actionId: inboxPendingActionId, status: "failed" } } : entry.metadata,
            }),
          }))
          try {
            const fresh = await getCreatorManagerConversation(conversationId)
            setConversations((items) => items.map((item) => item.id === conversationId
              ? { ...item, messages: fresh.conversation.messages || [] }
              : item))
          } catch {}
        }
      }
    } catch (cause: any) {
      // The selector is only locked while this request is in flight. If the
      // server rejects it or the network fails, restore it so the user can retry.
      if (selectorSourceId) submittedSelectorMessageIdsRef.current.delete(selectorSourceId)
      setError(friendlyError(cause))
      if (conversation) {
        const failed: ChatMessage = { id: `error-${Date.now()}`, role: "assistant", content: friendlyError(cause), executionId: null, createdAt: new Date().toISOString() }
        if (optimisticSelectorResponse) {
          setConversations((items) => items.map((item) => item.id !== optimisticSelectorResponse!.conversationId ? item : {
            ...item,
            // Keep the original selector as the last actionable assistant turn
            // when the request never completed. The error is shown above the
            // composer and the selector remains available for a retry.
            messages: item.messages.filter((entry) => entry.id !== optimisticSelectorResponse!.messageId),
          }))
          try {
            const fresh = await getCreatorManagerConversation(optimisticSelectorResponse.conversationId)
            setConversations((items) => items.map((item) => item.id === optimisticSelectorResponse!.conversationId
              ? { ...item, messages: fresh.conversation.messages || [] }
              : item))
          } catch {}
        } else {
          setConversations((items) => items.map((item) => item.id === conversation!.id ? { ...item, messages: [...item.messages, failed] } : item))
        }
      }
    } finally {
      sendingRef.current = false
      setSending(false)
      setPendingInboxSelectionId(null)
    }
  }

  function stopVoiceRecording(discard = false, reachedLimit = false) {
    const recorder = mediaRecorderRef.current
    if (!recorder || stopRequestedRef.current) return
    stopRequestedRef.current = true
    discardRecordingRef.current = discard
    setRecording(false)
    stopVoiceLevelMeter()
    if (discard) setVoiceStatus("Recording cancelled.")
    else if (reachedLimit) setVoiceStatus("Transcribing your recording…")
    else setVoiceStatus("Transcribing your recording…")
    if (recorder.state === "inactive") {
      mediaStreamRef.current?.getTracks().forEach((track) => track.stop())
      mediaStreamRef.current = null
      mediaRecorderRef.current = null
      audioChunksRef.current = []
      return
    }
    recorder.stop()
  }

  function stopVoiceLevelMeter() {
    if (volumeFrameRef.current !== null) cancelAnimationFrame(volumeFrameRef.current)
    volumeFrameRef.current = null
    const context = audioContextRef.current
    audioContextRef.current = null
    if (context && context.state !== "closed") void context.close().catch(() => {})
    recordingWaveRef.current?.querySelectorAll<HTMLElement>("[data-wave-bar]").forEach((bar) => { bar.style.height = "2.5px" })
  }

  function startVoiceLevelMeter(stream: MediaStream) {
    stopVoiceLevelMeter()
    if (typeof window.AudioContext !== "function") return

    try {
      const context = new window.AudioContext()
      const source = context.createMediaStreamSource(stream)
      const analyser = context.createAnalyser()
      analyser.fftSize = 1024
      analyser.smoothingTimeConstant = 0.72
      source.connect(analyser)
      audioContextRef.current = context

      const timeSamples = new Float32Array(analyser.fftSize)
      let smoothedVolume = 0
      let barHistory: number[] = []
      let lastSampleAt = 0

      const animate = (now: number) => {
        if (audioContextRef.current !== context) return
        analyser.getFloatTimeDomainData(timeSamples)
        const meanSquare = timeSamples.reduce((sum, sample) => sum + sample * sample, 0) / timeSamples.length
        const rms = Math.sqrt(meanSquare)
        const gatedVolume = rms <= 0.006 ? 0 : Math.min(1, (rms - 0.006) * 32)
        const targetVolume = Math.pow(gatedVolume, 0.68)
        const speaking = targetVolume > 0.025
        smoothedVolume = speaking
          ? smoothedVolume + (targetVolume - smoothedVolume) * (targetVolume > smoothedVolume ? 0.85 : 0.32)
          : 0

        const bars = recordingWaveRef.current?.querySelectorAll<HTMLElement>("[data-wave-bar]")
        if (bars?.length) {
          if (barHistory.length !== bars.length) barHistory = Array(bars.length).fill(2.5)

          const trailStillVisible = barHistory.some((height) => height > 2.6)
          if (now - lastSampleAt >= 30 && (speaking || trailStillVisible)) {
            const height = speaking ? 2.5 + smoothedVolume * 29 : 2.5
            barHistory.shift()
            barHistory.push(height)
            bars.forEach((bar, index) => { bar.style.height = `${barHistory[index].toFixed(1)}px` })
            lastSampleAt = now
          }
        }
        volumeFrameRef.current = requestAnimationFrame(animate)
      }

      void context.resume().catch(() => {})
      volumeFrameRef.current = requestAnimationFrame(animate)
    } catch {
      stopVoiceLevelMeter()
    }
  }

  async function startVoiceRecording() {
    setError("")
    setVoiceStatus("")
    if (!canUseAI) {
      setError("Voice transcription is available with an active Max plan.")
      return
    }
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("This browser cannot record audio here. Open WeCollably in Safari or Chrome over HTTPS and try again.")
      return
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
      if (!currentView.current.open) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }
      const mimeCandidates = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"]
      const mimeType = mimeCandidates.find((candidate) => MediaRecorder.isTypeSupported?.(candidate))
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)
      mediaStreamRef.current = stream
      mediaRecorderRef.current = recorder
      audioChunksRef.current = []
      recordingStartedAtRef.current = Date.now()
      discardRecordingRef.current = false
      stopRequestedRef.current = false
      recorder.ondataavailable = (event) => { if (event.data.size > 0) audioChunksRef.current.push(event.data) }
      recorder.onerror = () => {
        setError("The microphone recording stopped unexpectedly. Please try again.")
        stopVoiceRecording(true)
      }
      recorder.onstop = () => {
        const durationMs = Math.min(MAX_MANAGER_RECORDING_MS, Date.now() - recordingStartedAtRef.current)
        const chunks = audioChunksRef.current
        const audio = new Blob(chunks, { type: recorder.mimeType || mimeType || "audio/mp4" })
        audioChunksRef.current = []
        mediaStreamRef.current?.getTracks().forEach((track) => track.stop())
        mediaStreamRef.current = null
        mediaRecorderRef.current = null
        if (discardRecordingRef.current) return
        if (!audio.size) {
          setVoiceStatus("")
          setError("No audio was captured. Check your microphone and try again.")
          return
        }

        setTranscribing(true)
        setVoiceStatus("Transcribing your recording…")
        void transcribeCreatorManagerAudio(audio, durationMs)
          .then((result) => {
            const transcript = String(result.text || "").trim()
            if (!transcript) throw Object.assign(new Error("manager_audio_transcription_empty"), { code: "manager_audio_transcription_empty" })
            const nextDraft = [draft.trimEnd(), transcript].filter(Boolean).join(draft.trim() ? "\n\n" : "")
            setDraft(nextDraft)
            if (nextDraft.length > 1200) setError("This transcript is over the 1,200-character message limit. Shorten it before sending.")
            const detectedLanguage = result.languages?.[0]
            setVoiceStatus(`Transcript ready${detectedLanguage ? ` · ${detectedLanguage}` : ""}. Review it before sending.`)
          })
          .catch((cause: any) => {
            setVoiceStatus("")
            setError(managerAudioError(cause))
          })
          .finally(() => setTranscribing(false))
      }
      recorder.start(1000)
      setRecording(true)
      startVoiceLevelMeter(stream)
    } catch (cause: any) {
      stopVoiceLevelMeter()
      mediaStreamRef.current?.getTracks().forEach((track) => track.stop())
      mediaStreamRef.current = null
      mediaRecorderRef.current = null
      setRecording(false)
      setError(cause?.name === "NotAllowedError" || cause?.name === "PermissionDeniedError"
        ? "Allow microphone access in your browser settings, then try again."
        : "Could not start the microphone. Check that it is connected and try again.")
    }
  }

  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (recording || transcribing) return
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

  async function openBrandComposer(brandId: string, draft: EmailDraft | null = null) {
    if (!brandId || brandComposerLoadingId) return
    setBrandComposerLoadingId(brandId)
    setError("")
    try {
      const brand = await getBrand(brandId, { globalLoading: false })
      setBrandComposer({ brand, draft })
    } catch (cause: any) {
      setError(cause?.message || "Could not open this brand's contact composer.")
    } finally {
      setBrandComposerLoadingId(null)
    }
  }

  function startBrandOutreach(brand: ManagerBrandSearchResult) {
    if (!brand?.id) return
    void openBrandComposer(String(brand.id))
  }

  async function openSavedDraft(draftId: string) {
    const normalizedDraftId = String(draftId || "").trim()
    if (!normalizedDraftId || brandComposerLoadingId) return
    setBrandComposerLoadingId(normalizedDraftId)
    setError("")
    try {
      const { drafts } = await listEmailDrafts()
      const emailDraft = (Array.isArray(drafts) ? drafts : []).find((item) => String(item?.id || "") === normalizedDraftId && item?.kind === "brand")
      if (!emailDraft?.brandId) throw new Error("This brand draft is no longer available. Open Email drafts to check its status.")
      const response: any = await getBrand(String(emailDraft.brandId), { globalLoading: false })
      const rawBrand = response?.brand && typeof response.brand === "object" ? response.brand : response
      if (!rawBrand || typeof rawBrand !== "object" || !String(rawBrand._id || "")) throw new Error("The brand for this draft could not be loaded. Your draft is still saved.")
      const brand: ApiBrand = {
        ...rawBrand,
        _id: String(rawBrand._id),
        name: String(rawBrand.name || emailDraft.brandName || "Brand"),
        description: String(rawBrand.description || ""),
        tags: Array.isArray(rawBrand.tags) ? rawBrand.tags.map((tag: unknown) => String(tag)) : [],
        emailList: Array.isArray(rawBrand.emailList) ? rawBrand.emailList : [],
      }
      const safeDraft: EmailDraft = {
        ...emailDraft,
        recipients: Array.isArray(emailDraft.recipients) ? emailDraft.recipients.filter((value): value is string => typeof value === "string") : [],
        attachments: Array.isArray(emailDraft.attachments) ? emailDraft.attachments : [],
        subject: String(emailDraft.subject || ""),
        html: String(emailDraft.html || ""),
      }
      setBrandComposer({ brand, draft: safeDraft })
    } catch (cause: any) {
      setError(cause?.message || "Could not open this brand draft.")
    } finally {
      setBrandComposerLoadingId(null)
    }
  }

  function openInboxConversation(conversationId: string) {
    setOpen(false)
    navigate(`/inbox?conv=${encodeURIComponent(conversationId)}`)
  }

  function selectInboxConversation(conversationId: string, operation: string, requestPrompt?: string, sourceMessageId?: string, subject?: string) {
    if (!conversationId || sendingRef.current || sending) return
    const prompt = requestPrompt?.trim() || ({
      read: "Open and summarize this selected inbox conversation.",
      reply: "Draft a reply to this selected inbox conversation.",
      archive: "Archive this selected inbox conversation.",
      unarchive: "Move this selected archived inbox conversation back to Inbox.",
      trash: "Move this selected inbox conversation to Trash.",
      restore: "Restore this selected inbox conversation from Trash.",
      delete_permanently: "Permanently delete this selected conversation from Trash.",
      categorize: "Categorize this selected inbox conversation.",
    } as Record<string, string>)[operation] || "Open this selected inbox conversation."
    setPendingInboxSelectionId(conversationId)
    // The selected subject is the user's visible reply. Keep the operation
    // instruction in request context so it is never rendered as user-typed text.
    void submitManagerRequest(subject || "Inbox conversation", {
      selectedInboxConversationId: conversationId,
      selectedInboxOperation: operation,
      selectedInboxRequestPrompt: prompt,
      selectorResponseSourceMessageId: sourceMessageId,
      selectorResponseLabel: subject || "Inbox conversation",
    })
  }

  function chooseInboxCategory(conversationId: string, categoryName: string, sourceMessageId?: string) {
    if (!conversationId || !categoryName || sendingRef.current || sending) return
    const prompt = `Categorize this selected inbox conversation as “${categoryName}”.`
    void submitManagerRequest(categoryName, {
      selectedInboxConversationId: conversationId,
      selectedInboxOperation: "categorize",
      selectedInboxRequestPrompt: prompt,
      selectedInboxCategoryName: categoryName,
      selectorResponseSourceMessageId: sourceMessageId,
      selectorResponseLabel: categoryName,
    })
  }

  function createInboxCategory(name: string) {
    const value = name.trim().replace(/\s+/g, " ")
    if (!value || sending) return
    void submitManagerRequest(`Create an inbox category named “${value}”.`)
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

  async function decideUsernameChange(actionId: string, decision: "confirm" | "cancel", payload?: { subject?: string; html?: string; text?: string; recipientEmails?: string[]; attachments?: ReplyAttachment[] }) {
    if (!selectedConversation || usernameActionBusy) return
    if (selectedConversation.id === DEMO_TEMPLATES_PREVIEW_ID) {
      const status = decision === "confirm" ? "confirmed" : "cancelled"
      setConversations((items) => items.map((conversation) => conversation.id !== DEMO_TEMPLATES_PREVIEW_ID ? conversation : {
        ...conversation,
        messages: conversation.messages.map((message) => {
          const pending = message.metadata?.pendingAction
          if (message.metadata?.kind !== "creator_template_change" || pending?.actionId !== actionId) return message
          const remove = pending.operation === "delete"
          return {
            ...message,
            content: decision === "confirm"
              ? `Demonstração local: ${remove ? "exclusão" : "alteração"} confirmada visualmente. Nenhum template da sua conta foi modificado.`
              : "Demonstração local: ação cancelada. Nenhum template da sua conta foi modificado.",
            metadata: { ...message.metadata, pendingAction: { ...pending, status } },
          }
        }),
      }))
      return
    }
    setUsernameActionBusy(true)
    setError("")
    try {
      const result = await decideCreatorManagerAction(selectedConversation.id, actionId, decision, payload)
      setConversations((items) => items.map((conversation) => conversation.id !== selectedConversation.id ? conversation : {
        ...conversation,
        messages: conversation.messages.map((message) => {
          const metadata = message.metadata
          const pending = metadata?.pendingAction
          if (!metadata || !pending || pending.actionId !== actionId) return message
          const isTemplateAction = metadata.kind === "creator_template_change"
          const isInboxAction = pending.type === "inbox_action"
          const isWorkflowAction = pending.type === "workflow_settings"
          return {
            ...message,
            content: isTemplateAction
              ? result.status === "confirmed"
                ? pending.operation === "delete"
                  ? `${pending.template?.type === "signature" ? "Signature" : "Template"} “${result.name || pending.template?.name || ""}” deleted. Emails already sent were not affected.`
                  : `${pending.template?.type === "signature" ? "Signature" : "Template"} “${result.name || pending.template?.name || ""}” saved.${pending.template?.type === "signature" && result.signatureKey ? ` Use {{signature_${result.signatureKey}}} to insert it into an email template.` : " It is ready to use in your email editor."}`
                : pending.operation === "delete"
                  ? "Template deletion cancelled. Your saved template is unchanged."
                  : "Template change cancelled. Your saved template is unchanged."
              : isInboxAction
                ? result.message || (result.status === "confirmed" ? "Inbox action completed." : "Inbox action cancelled. No inbox changes were made.")
              : isWorkflowAction
                ? result.status === "confirmed" ? `${pending.workflowName || "Workflow"} settings updated.` : `${pending.workflowName || "Workflow"} change cancelled. Settings are unchanged.`
              : pending.type === "affiliate_support_change"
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
      if (result.status === "confirmed" && selectedConversation.messages.some((message) => message.metadata?.pendingAction?.actionId === actionId && message.metadata?.pendingAction?.type === "inbox_action")) {
        window.dispatchEvent(new Event("wecollably:inbox-updated"))
        try {
          const fresh = await getCreatorManagerConversation(selectedConversation.id)
          setConversations((items) => items.map((item) => item.id === selectedConversation.id
            ? { ...item, messages: fresh.conversation.messages || [] }
            : item))
        } catch {}
      }
      if (result.status === "confirmed" && selectedConversation.messages.some((message) => message.metadata?.pendingAction?.actionId === actionId && message.metadata?.pendingAction?.type === "workflow_settings")) {
        try {
          const refreshedSettings = await getCreatorManagerSettings()
          setSettings(refreshedSettings.settings)
          window.dispatchEvent(new Event("wecollably:manager-workflows-updated"))
        } catch {}
      }
      if (result.status === "confirmed" && result.operation && ["create", "update", "delete"].includes(result.operation)) {
        try {
          const freshUser = await fetchCurrentUser({ globalLoading: false })
          if (freshUser) {
            localStorage.setItem("user", JSON.stringify(freshUser))
            window.dispatchEvent(new Event("wecollably:creator-templates-updated"))
          }
        } catch {}
      }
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

  function chooseTemplateAction(templateId: string, templateName: string, action: "read" | "update" | "delete") {
    if (selectedConversation?.id === DEMO_TEMPLATES_PREVIEW_ID) {
      const createdAt = new Date().toISOString()
      const assistantMessage = createDemoTemplateActionReply(templateId, templateName, action, createdAt)
      const instruction = action === "read" ? `Visualizar “${templateName}”` : action === "update" ? `Editar “${templateName}”` : `Excluir “${templateName}”`
      const userMessage: ChatMessage = { id: `local-${Date.now()}`, role: "user", content: instruction, executionId: null, createdAt }
      setConversations((items) => items.map((conversation) => conversation.id !== DEMO_TEMPLATES_PREVIEW_ID ? conversation : {
        ...conversation, preview: assistantMessage.content, updatedAt: createdAt, messages: [...conversation.messages, userMessage, assistantMessage],
      }))
      return
    }
    const instruction = action === "read"
      ? `Show me the saved template “${templateName}”.`
      : action === "update"
        ? `I want to edit the saved template “${templateName}”.`
        : `Delete the saved template “${templateName}”.`
    void submitManagerRequest(instruction, { selectedTemplateId: templateId })
  }

  async function refreshSettings() {
    try {
      const result = await getCreatorManagerSettings()
      setSettings(result.settings)
      setCanUseAI(result.canUseAI)
      setCanAutoIndexInbox(result.canAutoIndexInbox)
      setVoyageConfigured(result.voyageConfigured)
      setVoyageVectorSearchConfigured(result.voyageVectorSearchConfigured)
      setVoyageVectorSearchReason(result.voyageVectorSearchReason)
    } catch (cause: any) { setError(friendlyError(cause)) }
  }

  function retryManagerLoad() {
    setManagerLoadError("")
    setLoadAttempt((attempt) => attempt + 1)
  }

  function updateMessageScrollState(scrollBox: HTMLDivElement) {
    const distanceFromBottom = scrollBox.scrollHeight - scrollBox.clientHeight - scrollBox.scrollTop
    setShowScrollToLatest(distanceFromBottom > 72)
  }

  function recordMessageScroll(event: UIEvent<HTMLDivElement>) {
    const scrollBox = event.currentTarget
    if (selectedId) messageScrollPositionsRef.current.set(selectedId, scrollBox.scrollTop)
    updateMessageScrollState(scrollBox)
  }

  function minimizeManagerChat() {
    const scrollBox = messagesScrollRef.current
    if (scrollBox && selectedId) messageScrollPositionsRef.current.set(selectedId, scrollBox.scrollTop)
    setOpen(false)
  }

  function scrollToLatestMessage() {
    const scrollBox = messagesScrollRef.current
    if (!scrollBox) return
    scrollBox.scrollTo({ top: scrollBox.scrollHeight, behavior: "smooth" })
  }

  function scrollToLatestMessageFor(conversationId: string) {
    pendingAutoScrollConversationIdRef.current = conversationId
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (currentView.current.selectedId !== conversationId) return
      const scrollBox = messagesScrollRef.current
      if (!scrollBox) return
      scrollBox.scrollTop = scrollBox.scrollHeight
      messageScrollPositionsRef.current.set(conversationId, scrollBox.scrollTop)
      pendingAutoScrollConversationIdRef.current = null
      updateMessageScrollState(scrollBox)
    }))
  }

  return createPortal(<div className="font-sans">
    {open ? <section ref={panelRef} aria-label="WeCollably Manager chat" className="manager-chat-panel">
      <div aria-hidden="true" className="h-1 shrink-0 bg-[linear-gradient(90deg,#f3bf3f_0%,#e87428_34%,#bf2d99_68%,#5e51a8_100%)]" />
      {managerLoadError && <div role="alert" className="flex shrink-0 items-center justify-between gap-3 border-b border-rose-100 bg-rose-50 px-4 py-2.5 text-xs text-rose-700"><span className="min-w-0">{managerLoadError}</span><button type="button" onClick={retryManagerLoad} className="shrink-0 rounded-full bg-white px-2.5 py-1.5 font-bold text-rose-700 shadow-sm hover:bg-rose-100">Try again</button></div>}

      <div className="flex min-h-0 flex-1">
        <aside aria-label="Conversation history" className={`${mobileView === "list" ? "flex" : "hidden md:flex"} w-full shrink-0 flex-col border-r border-[#eeeaf4] bg-[#faf8fd] md:w-[260px]`}>
          <div className="flex items-center justify-between gap-2 px-3.5 pb-2 pt-4 sm:px-4"><div className="min-w-0"><div className="flex items-center gap-2"><h3 className="text-sm font-extrabold text-[#51417a]">Conversations</h3><span className="rounded-full bg-[#f0ebf8] px-2 py-0.5 text-[9px] font-bold text-[#66558f]">{conversations.length}</span></div><p className="mt-1 text-[11px] text-[#9690a4]">Your private chats</p></div><div className="flex shrink-0 items-center gap-1"><button type="button" onClick={() => { void refreshSettings(); setSettingsOpen(true) }} aria-label="Hub Settings" title="Settings" className="grid h-8 w-8 shrink-0 place-items-center rounded-xl border border-[#e8e2ef] bg-white text-[#766f86] transition hover:border-[#d8cce7] hover:bg-[#f7f3fb] hover:text-[#514a66]"><Settings2 size={15} /></button><button type="button" onClick={minimizeManagerChat} aria-label="Close Hub chat" title="Close chat" className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-[#e8e2ef] bg-white text-[#766f86] transition hover:border-[#d7cce5] hover:bg-[#f4eff9] hover:text-[#514a66] md:hidden"><X size={15} /></button></div></div>
          <button type="button" onClick={() => void startNewConversation()} className="mx-3.5 mt-2 inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-[#ded5eb] bg-transparent px-3 text-xs font-bold text-[#514a66] transition hover:border-[#c8b8dc] hover:bg-[#f4effa] sm:mx-4"><CollabMascot collabKey={hubVisualAgentId} name={aiAgentDisplayName(hubVisualAgentId)} size={25} /><span>New chat with {hubVisualAgentId === "general-manager" ? "Hub" : aiAgentDisplayName(hubVisualAgentId)}</span><MessageSquarePlus size={13} className="ml-auto text-[#766f86]" /></button>
          <label className="relative mx-3.5 mt-3 sm:mx-4"><Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#a39bae]" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search conversations" className="h-9 w-full rounded-lg border border-[#e9e5ef] bg-white pl-8 pr-2 text-xs text-[#514a66] outline-none placeholder:text-[#aaa4b3] focus:border-[#b7a8d1]" /></label>
          <nav className="mt-2 min-h-0 flex-1 space-y-1 overflow-y-auto px-2.5 pb-3 pt-1 sm:px-3">
            {filteredConversations.map((conversation) => editingConversationId === conversation.id ? <form key={conversation.id} onSubmit={(event) => void saveRename(event, conversation.id)} className="flex items-center gap-1 rounded-xl border border-[#dcd2e9] bg-white p-1.5">
              <input autoFocus aria-label="Conversation title" value={editingTitle} onChange={(event) => setEditingTitle(event.target.value)} onKeyDown={(event) => { if (event.key === "Escape") { setEditingConversationId(null); setEditingTitle("") } }} className="h-8 min-w-0 flex-1 rounded-lg bg-[#fbfafd] px-2 text-[9px] font-semibold text-[#514a66] outline-none" />
              <button type="submit" disabled={!editingTitle.trim()} aria-label="Save conversation title" title="Save" className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[#4b8b70] hover:bg-emerald-50 disabled:opacity-40"><Check size={13} /></button>
              <button type="button" onClick={() => { setEditingConversationId(null); setEditingTitle("") }} aria-label="Cancel rename" title="Cancel" className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[#89839a] hover:bg-[#f3f0f6]"><X size={13} /></button>
            </form> : <div key={conversation.id} className={`relative rounded-xl px-1.5 py-1.5 transition ${conversation.id === selectedId ? "bg-[#eee9f6]" : "hover:bg-white"}`}>
              <div className="group flex min-w-0 items-center gap-1">
                <button type="button" onClick={() => void selectConversation(conversation.id)} aria-current={conversation.id === selectedId ? "true" : undefined} className="flex min-w-0 flex-1 items-center gap-2 rounded-lg py-1 pl-3 pr-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-[#b7a8d1]">
                  {managerConversationIdentity(conversation, hubVisualAgentId) && <span className="relative grid h-9 w-9 shrink-0 place-items-center"><CollabMascot collabKey={managerConversationIdentity(conversation, hubVisualAgentId)?.mascotKey} name={managerConversationIdentity(conversation, hubVisualAgentId)?.name} size={34} />{conversation.unreadCount > 0 && <span aria-label={`${conversation.unreadCount} unread messages`} className="absolute -right-1 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-gradient-to-r from-[#f3bf3f] via-[#e87428] to-[#bf2d99] px-0.5 text-[7px] font-extrabold leading-none text-white shadow-sm ring-2 ring-[#faf8fd]">{conversation.unreadCount > 9 ? "9+" : conversation.unreadCount}</span>}</span>}
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5"><span className="min-w-0 flex-1 truncate text-[11px] font-bold text-[#514a66]">{`${managerConversationIdentity(conversation, hubVisualAgentId)?.name || "Hub"} · ${conversation.title}`}</span><span className="ml-auto shrink-0 text-[9px] text-[#a39bae]">{dateLabel(conversation.updatedAt)}</span></span>
                    <span className="mt-1 block truncate text-[11px] leading-4 text-[#89839a]">{conversation.preview || "Start a new conversation"}</span>
                  </span>
                </button>
                <button type="button" onClick={() => setOpenActionsId((current) => current === conversation.id ? null : conversation.id)} aria-label={`Actions for ${conversation.title}`} aria-expanded={openActionsId === conversation.id} title="Conversation options" className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-[#8c849a] transition hover:bg-white hover:text-[#514a66] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b7a8d1] md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100"><MoreHorizontal size={15} /></button>
              </div>
              {openActionsId === conversation.id && <div className="mt-1 flex justify-end gap-1 rounded-lg border-t border-[#f0edf4] pt-1">
                <button type="button" onClick={() => beginRename(conversation)} className="flex h-7 items-center gap-1.5 rounded-lg px-2 text-[10px] font-semibold text-[#514a66] hover:bg-white"><Pencil size={12} /> Rename</button>
                <button type="button" onClick={() => void deleteConversation(conversation.id)} className="flex h-7 items-center gap-1.5 rounded-lg px-2 text-[10px] font-semibold text-[#b4475d] hover:bg-rose-50"><Trash2 size={12} /> Delete</button>
              </div>}
            </div>)}
            {!filteredConversations.length && <p className="px-2.5 py-5 text-center text-[11px] text-[#9690a4]">{search ? "No conversations found." : "Your conversations will appear here."}</p>}
          </nav>
          <div className="border-t border-[#eeeaf4] px-3.5 py-2.5 text-[10px] leading-4 text-[#9a94a8] sm:px-4">Each chat stays within its chosen Collab and your account permissions.</div>
        </aside>

        <main className={`${mobileView === "conversation" ? "flex" : "hidden md:flex"} relative min-w-0 flex-1 flex-col bg-white`}>
          <div className="flex shrink-0 items-center gap-2.5 border-b border-[#eeeaf4] bg-[linear-gradient(90deg,rgba(243,191,63,0.055),rgba(232,116,40,0.035),rgba(191,45,153,0.055),rgba(94,81,168,0.07))] px-3.5 py-3 sm:px-4">
            <button type="button" onClick={() => setMobileView("list")} aria-label="Back to conversations" className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[#766f86] hover:bg-[#f5f2f8] md:hidden"><ArrowLeft size={16} /></button>
            {selectedConversationIdentity && <CollabMascot collabKey={selectedConversationIdentity.mascotKey} name={selectedConversationIdentity.name} size={32} />}
            <div className="min-w-0 flex-1">
              <h3 className="truncate text-sm font-extrabold text-[#413a55]">{selectedConversationAgentLabel || selectedConversation?.title || "New conversation"}</h3>
              {selectedConversationIdentity && <p className="mt-0.5 truncate text-[11px] text-[#89839a]">{selectedConversationIdentity.subtitle}{selectedConversation?.title && selectedConversation.title !== "New conversation" ? ` · ${selectedConversation.title}` : ""}</p>}
            </div>
            <button type="button" onClick={minimizeManagerChat} aria-label="Close Manager chat" title="Close chat" className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-[#e8e2ef] bg-white text-[#766f86] transition hover:border-[#d7cce5] hover:bg-[#f4eff9] hover:text-[#514a66]"><X size={15} /></button>
          </div>

          {selectedDraftScope && <section aria-label="Draft Learning permissions" className="shrink-0 border-b border-violet-100 bg-violet-50/60 px-4 py-3 text-[10px] text-[#50476c]">
            <div className="mb-2"><strong className="text-[11px]">Your Draft Learning choices</strong><p className="mt-0.5 leading-4">Draft access is separate from Learning. You can change either permission at any time. Consent version: {learningConsent?.version || "loading"}.</p></div>
            {learningConsentError && <p role="alert" className="mb-2 text-rose-700">{learningConsentError}</p>}
            {learningConsent ? <div className="grid gap-2 sm:grid-cols-2">
              <label className="flex items-start gap-2 rounded-xl border border-violet-100 bg-white p-2.5"><input className="mt-0.5" type="checkbox" disabled={learningConsentBusy || !learningConsent.canAccessDraft} checked={learningConsent.personalization.authorized} onChange={(event) => void setLearningAuthorization("personalizationAuthorized", event.target.checked)} /><span><strong className="block">Use my personal preferences</strong><span className="mt-0.5 block leading-4">Allows Draft to use your saved individual preferences for tone, language, length, style, emojis, and commercial goals. These stay private to your account.</span><span className="mt-1 block text-[8px] text-[#89839a]">{learningConsent.personalization.authorized ? `Authorized ${learningConsent.personalization.grantedAt ? new Date(learningConsent.personalization.grantedAt).toLocaleDateString() : ""}` : learningConsent.personalization.revokedAt ? `Revoked ${new Date(learningConsent.personalization.revokedAt).toLocaleDateString()}` : "Not authorized"}</span></span></label>
              <label className="flex items-start gap-2 rounded-xl border border-violet-100 bg-white p-2.5"><input className="mt-0.5" type="checkbox" disabled={learningConsentBusy || !learningConsent.canAccessDraft || !learningConsent.pilotParticipation} checked={learningConsent.sharedLearning.authorized} onChange={(event) => void setLearningAuthorization("sharedLearningAuthorized", event.target.checked)} /><span><strong className="block">Join shared Learning</strong><span className="mt-0.5 block leading-4">Allows your Draft feedback and selected pitch content to be reviewed, anonymized, and used in shared professional examples. Revoking removes examples derived from your content and deactivates its Learning feedback.</span><span className="mt-1 block text-[8px] text-[#89839a]">{learningConsent.sharedLearning.authorized ? `Authorized ${learningConsent.sharedLearning.grantedAt ? new Date(learningConsent.sharedLearning.grantedAt).toLocaleDateString() : ""}` : learningConsent.sharedLearning.revokedAt ? `Revoked ${new Date(learningConsent.sharedLearning.revokedAt).toLocaleDateString()}` : "Not authorized"}</span>{!learningConsent.pilotParticipation && <span className="mt-1 block text-amber-700">Shared Learning requires current pilot participation set by an administrator.</span>}</span></label>
            </div> : !learningConsentError && <p>Loading your Learning permissions…</p>}
            <p className="mt-2 text-[9px] text-[#716987]">Updated permissions apply to new generations. Your current request always takes priority over older preferences.</p>
          </section>}

          <div ref={messagesScrollRef} onScroll={recordMessageScroll} className="min-h-0 flex-1 overflow-y-auto bg-[#fcfaff] px-3.5 py-4 sm:px-5">
            {!selectedConversation?.messages.length ? <div className="mx-auto flex min-h-full max-w-xl flex-col items-center justify-center py-6 text-center">
              <span className="grid h-12 w-12 place-items-center rounded-2xl bg-[#f0ebf8] text-[#66558f]"><Sparkles size={21} /></span>
              <h4 className="mt-3 text-base font-extrabold text-[#413a55]">What can I help with?</h4>
              <p className="mt-1.5 text-sm leading-6 text-[#89839a]">I can check your profile and plan, search brands, prepare drafts, and manage eligible workflows after you review and confirm each change. For ongoing cases, I can open a separate focused chat and keep this Hub conversation intact.</p>
              {!canUseAI && <p className="mt-3 rounded-xl bg-[#f5f1fa] px-3 py-2 text-xs font-semibold leading-5 text-[#66558f]">The conversational Manager and its inbox workflows require an active Max plan. Plus AI buttons elsewhere in WeCollably remain available with Plus.</p>}
              <div className="mt-4 flex flex-wrap justify-center gap-2">{starterPrompts.map((prompt) => <button key={prompt} type="button" onClick={() => setDraft(prompt)} className="rounded-full border border-[#e7e2ef] bg-white px-3 py-2 text-[11px] font-semibold text-[#716a83] transition hover:border-[#cfc2e0] hover:text-[#51417a]">{prompt}</button>)}</div>
            </div> : <>
              <div className="mb-4 text-center"><span className="rounded-full border border-[#ece8f2] bg-white px-2.5 py-1 text-[10px] font-semibold text-[#9891a5]">Private Manager conversation</span></div>
              {selectedConversation.messages.map((message, index) => <ChatMessage
                key={message.id}
                message={message}
                onOpenKnowledgePath={(path) => { if (path.startsWith("/") && !path.startsWith("//")) navigate(path) }}
                demoFeaturedWorkPreview={selectedConversation.id === DEMO_FEATURED_WORK_PREVIEW_ID}
                demoTextChoicePreview={selectedConversation.id === DEMO_TEXT_CHOICE_PREVIEW_ID}
                demoTemplatePreview={selectedConversation.id === DEMO_TEMPLATES_PREVIEW_ID}
                textChoicePending={index === selectedConversation.messages.length - 1}
                selectorResolved={answeredSelectorMessageIds.has(message.id)}
                pendingInboxSelectionId={pendingInboxSelectionId}
                demoNotice={selectedConversation.id === DEMO_FEATURED_WORK_PREVIEW_ID ? demoFeaturedWorkNotice : ""}
                profilePhotoHasPhoto={profilePhotoExists ?? (message.metadata?.kind === "profile_photo_actions" && message.metadata.hasPhoto === true)}
                profilePhotoUrl={profilePhotoUrl}
                profilePhotoBusy={profilePhotoBusy}
                profilePhotoNotice={profilePhotoNotice}
                onUploadProfilePhoto={uploadProfilePhoto}
                onRemoveProfilePhoto={removeProfilePhoto}
                bannerBusyId={bannerBusyId}
                bannerNotice={bannerNotice}
                onChooseProfileBanner={chooseProfileBanner}
                onDraftPitch={draftPitchForBrand}
                onStartBrandOutreach={startBrandOutreach}
                brandPitchDraftEnabled={settings.brandPitchDraftEnabled}
                brandComposerLoadingId={brandComposerLoadingId}
                onApplyBioDraft={applyBioDraft}
                onOpenDraft={openSavedDraft}
                onOpenInboxConversation={openInboxConversation}
                onSelectInboxConversation={(id, operation, requestPrompt, sourceMessageId, subject) => selectInboxConversation(id, operation, requestPrompt, sourceMessageId, subject)}
                onChooseInboxCategory={(id, name, sourceMessageId) => chooseInboxCategory(id, name, sourceMessageId)}
                onCreateInboxCategory={createInboxCategory}
                onIndexNext={() => void submitManagerRequest("Index the next batch of recent inbox messages for search.")}
                onChooseFeaturedWorkAction={chooseFeaturedWorkAction}
                onChooseBrandContacts={(selection, language, groupedBatch, sourceMessageId, responseLabel) => {
                  const grouped = groupedBatch === true || (selection.length > 0 && typeof selection[0] !== "string")
                  const count = grouped ? (selection as Array<{ brandId: string; emails: string[] }>).reduce((total, group) => total + group.emails.length, 0) : (selection as string[]).length
                  const confirmation = grouped ? (language === "pt" ? "Confirmar envio para os contatos selecionados e os contatos únicos incluídos no lote." : "Confirm sending to the selected contacts and the single eligible contacts included in this batch.") : (language === "pt" ? `Enviar para ${count} contato(s) selecionado(s).` : `Send to ${count} selected contact(s).`)
                  const selectorContext = sourceMessageId ? { selectorResponseSourceMessageId: sourceMessageId, selectorResponseLabel: responseLabel || confirmation } : {}
                  void submitManagerRequest(confirmation, grouped ? { ...selectorContext, selectedBrandBatchRecipients: selection as Array<{ brandId: string; emails: string[] }> } : { ...selectorContext, selectedBrandContactEmails: selection as string[] })
                }}
                onChooseTextChoice={(option, sourceMessageId) => void submitManagerRequest(option.value, { selectorResponseSourceMessageId: sourceMessageId, selectorResponseLabel: option.label })}
                onChooseTemplate={chooseTemplateAction}
                onDecideUsername={decideUsernameChange}
                actionDisabled={sending || !canUseAI}
                usernameActionDisabled={sending || usernameActionBusy}
              />)}
              {demoLoadingPreviewEnabled && selectedConversation?.id === DEMO_LOADING_PREVIEW_ID && !sending
                ? <DemoAgentThinkingIndicator />
                : sending ? <TypingIndicator /> : null}
            </>}
          </div>

          {showScrollToLatest && (selectedConversation?.messages.length ?? 0) > 0 && <button type="button" onClick={scrollToLatestMessage} aria-label="Scroll to latest message" title="Go to latest message" className="absolute bottom-[102px] left-1/2 z-30 grid h-9 w-9 -translate-x-1/2 place-items-center rounded-full border border-[#e5dfec] bg-white text-[#66558f] transition hover:-translate-y-0.5 hover:bg-[#faf8fd] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b7a8d1]"><ChevronDown size={17} /></button>}

          {error && <div role="alert" className="mx-3 mb-1 flex items-center justify-between gap-3 rounded-xl border border-rose-100 bg-rose-50 px-3 py-2 text-[11px] text-rose-700"><span>{error}</span><button type="button" onClick={() => setError("")} aria-label="Dismiss error"><X size={12} /></button></div>}
          <footer className="shrink-0 border-t border-[#eeeaf4] bg-white p-3 sm:px-4">
            {transcribing && <p role="status" aria-live="polite" className="mb-1.5 flex items-center justify-center gap-1.5 text-[10px] font-semibold text-[#766895]"><LoaderCircle size={12} className="animate-spin" /> Transcribing · your audio is not saved in chat history</p>}
            {!recording && !transcribing && voiceStatus && <p role="status" aria-live="polite" className="mb-1.5 text-center text-[10px] font-medium text-[#766895]">{voiceStatus}</p>}
            <form onSubmit={(event) => void sendMessage(event)} className="flex items-end gap-2 rounded-2xl border border-[#e8e3ef] bg-[#fcfbfd] px-3 py-2">
              {recording
                ? <div role="status" aria-live="polite" className="flex h-8 min-w-0 flex-1 items-center justify-center overflow-hidden" aria-label="Recording voice message">
                    <span ref={recordingWaveRef} className="manager-recording-wave" aria-hidden="true">{Array.from({ length: waveformBarCount }, (_, index) => <span key={index} data-wave-bar="true" />)}</span>
                    <span className="sr-only">Recording voice message</span>
                  </div>
                : <textarea aria-label="Message Manager" value={draft} disabled={transcribing} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); event.currentTarget.form?.requestSubmit() } }} rows={1} maxLength={1200} placeholder="Ask Manager to help with your account…" className="max-h-24 min-h-9 min-w-0 flex-1 resize-y bg-transparent py-2 text-sm leading-5 text-[#514a66] outline-none placeholder:text-[#aaa4b3] disabled:opacity-60" />}
              {recording && <button type="button" onClick={() => stopVoiceRecording(true)} aria-label="Cancel voice recording" title="Discard recording" className="grid h-8 w-8 shrink-0 place-items-center rounded-xl text-[#8d8799] transition hover:bg-rose-50 hover:text-rose-600"><X size={15} /></button>}
              <button type="button" onClick={() => recording ? stopVoiceRecording() : void startVoiceRecording()} disabled={sending || transcribing || !canUseAI} aria-label={recording ? "Stop and transcribe recording" : "Record a voice message"} title={recording ? "Stop and transcribe" : "Record voice message"} className={`grid h-8 w-8 shrink-0 place-items-center rounded-xl border transition disabled:cursor-not-allowed disabled:opacity-45 ${recording ? "border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-100" : "border-[#e8e3ef] bg-white text-[#71658c] hover:border-[#cfc3e0] hover:bg-[#f5f1fa]"}`}>{transcribing ? <LoaderCircle size={14} className="animate-spin" /> : recording ? <Square size={12} fill="currentColor" /> : <Mic size={15} />}</button>
              <button type="submit" disabled={!draft.trim() || sending || recording || transcribing || draft.length > 1200} aria-label="Send message" className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-gradient-to-r from-[#66558f] to-[#8b68aa] text-white shadow-sm transition hover:brightness-105 disabled:cursor-not-allowed disabled:from-[#d8d2e1] disabled:to-[#d8d2e1]">{sending ? <LoaderCircle size={14} className="animate-spin" /> : <ArrowUp size={15} />}</button>
            </form>
          <p className="mt-2 flex items-center justify-center gap-1 text-center text-[9px] font-medium text-[#aaa4b3]"><LockKeyhole size={10} /> Account-scoped tools · AI prepares drafts; you review contacts and explicitly send</p>
          </footer>
        </main>
      </div>
    </section> : <button type="button" onClick={() => setOpen(true)} aria-label={`Open WeCollably conversations${totalUnread ? `, ${totalUnread} new messages` : ""}`} title="WeCollably conversations" className="fixed bottom-[124px] right-4 z-[400] grid h-14 w-14 place-items-center rounded-full border-[3px] border-transparent bg-white text-[#5e51a8] shadow-[0_10px_30px_rgba(58,42,94,0.22)] transition hover:-translate-y-0.5 hover:shadow-[0_14px_36px_rgba(58,42,94,0.30)] sm:bottom-16 sm:right-6" style={{ background: "linear-gradient(#fff,#fff) padding-box, linear-gradient(45deg,#f3bf3f,#e87428,#bf2d99,#5e51a8) border-box" }}>
      <CollabMascot collabKey={hubVisualAgentId} name={aiAgentDisplayName(hubVisualAgentId)} size={44} className="drop-shadow-sm" />
      {totalUnread > 0 ? <span aria-label={`${totalUnread} new messages`} className="absolute -right-1 -top-1 grid h-6 min-w-6 place-items-center rounded-full border-2 border-white bg-gradient-to-r from-[#f3bf3f] via-[#e87428] to-[#bf2d99] px-1 text-[9px] font-extrabold leading-none text-white shadow-md">{totalUnread > 9 ? "9+" : totalUnread}</span> : <span className="absolute right-0.5 top-0.5 h-3 w-3 rounded-full border-2 border-white bg-[#81dfb2]" />}
    </button>}

    {settingsOpen && <ManagerSettingsDialog settings={settings} canUseAI={canUseAI} canAutoIndexInbox={canAutoIndexInbox} voyageConfigured={voyageConfigured} voyageVectorSearchConfigured={voyageVectorSearchConfigured} voyageVectorSearchReason={voyageVectorSearchReason} onClose={() => setSettingsOpen(false)} onSaved={(next, configured, vectorConfigured, canAutoIndex, vectorReason) => { setSettings(next); window.dispatchEvent(new Event("wecollably:manager-workflows-updated")); if (configured !== undefined) setVoyageConfigured(configured); if (vectorConfigured !== undefined) setVoyageVectorSearchConfigured(vectorConfigured); if (vectorReason !== undefined) setVoyageVectorSearchReason(vectorReason); if (canAutoIndex !== undefined) setCanAutoIndexInbox(canAutoIndex) }} />}

    {brandComposer && <BrandComposerErrorBoundary key={`${brandComposer.brand._id}:${brandComposer.draft?.id || "new"}`} onClose={() => setBrandComposer(null)}>
      <BrandPopup
        brand={brandComposer.brand}
        detailsOpen={false}
        contactOpen
        onCloseDetails={() => setBrandComposer(null)}
        onCloseContact={() => setBrandComposer(null)}
        onOpenContact={() => {}}
        onDismissAll={() => setBrandComposer(null)}
        outreachDraft={brandComposer.draft}
        onOutreachDraftConsumed={() => setBrandComposer((current) => current ? { ...current, draft: null } : null)}
        managerAiPermissions={{ pitchDraft: settings.brandPitchDraftEnabled, regularFollowupDraft: settings.brandFollowupDraftEnabled, openedNoReplyDraft: settings.brandOpenedNoReplyDraftEnabled }}
      />
    </BrandComposerErrorBoundary>}

    {managerToast && <div role="region" aria-label="New Manager message" className="manager-chat-toast-stack pointer-events-none">
      <article role="status" aria-live="polite" className="wecollably-in-app-toast pointer-events-auto overflow-hidden rounded-[20px] border border-white/70 bg-white/95 shadow-[0_18px_55px_rgba(37,31,66,0.20)] ring-1 ring-[#342c5c]/[0.06] backdrop-blur-xl">
        <div className="flex items-start gap-3 p-3.5"><div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[14px] gradient-brand text-white shadow-sm"><MessageCircle size={18} strokeWidth={2.2} /></div>
          <button type="button" onClick={() => { setOpen(true); void selectConversation(managerToast.conversationId); setManagerToast(null) }} className="min-w-0 flex-1 text-left"><span className="flex min-w-0 items-center gap-2"><span className="truncate text-[13px] font-bold text-[#2f2b54]">New Manager message</span><span className="shrink-0 text-[9px] font-medium uppercase tracking-[.08em] text-[#aaa5b8]">Now</span></span><span className="mt-1 block truncate text-[11px] leading-[1.45] text-[#6c687a]">{managerToast.conversationTitle}</span><span className="mt-2 inline-flex items-center gap-1 text-[10px] font-bold text-[#6554ad]">Open conversation <ArrowLeft size={12} className="rotate-180" /></span></button>
          <span aria-label={`${managerToast.count} new messages`} className="grid h-6 min-w-6 shrink-0 place-items-center rounded-full bg-gradient-to-r from-[#f3bf3f] via-[#e87428] to-[#bf2d99] px-1 text-[9px] font-extrabold text-white">{managerToast.count > 9 ? "9+" : managerToast.count}</span>
          <button type="button" onClick={() => setManagerToast(null)} aria-label="Dismiss Manager notification" className="-mr-1 -mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#918ba0] transition hover:bg-[#f3f1f7] hover:text-[#40395c]"><X size={14} /></button>
        </div><div className="wecollably-in-app-toast-progress h-[2px] origin-left bg-gradient-to-r from-[#f3bf3f] via-[#bf2d99] to-[#5e51a8]" style={{ animation: "wecollably-in-app-toast-progress 7s linear both" }} />
      </article>
    </div>}
  </div>, document.body)
}

function ManagerSettingsDialog({ settings: initial, canUseAI, canAutoIndexInbox, voyageConfigured, voyageVectorSearchConfigured, voyageVectorSearchReason, onClose, onSaved }: { settings: AiTeamSettings; canUseAI: boolean; canAutoIndexInbox: boolean; voyageConfigured: boolean; voyageVectorSearchConfigured: boolean; voyageVectorSearchReason?: string; onClose: () => void; onSaved: (settings: AiTeamSettings, voyageConfigured?: boolean, vectorSearchConfigured?: boolean, canAutoIndex?: boolean, vectorSearchReason?: string) => void }) {
  const [draft, setDraft] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [saved, setSaved] = useState(false)

  async function save() {
    setBusy(true); setError(""); setSaved(false)
    try {
      const result = await updateCreatorManagerSettings(draft)
      onSaved(result.settings, result.voyageConfigured, result.voyageVectorSearchConfigured, result.canAutoIndexInbox, result.voyageVectorSearchReason)
      setDraft(result.settings)
      setSaved(true)
    } catch (cause: any) {
      setError(cause?.code === "ai_max_plan_required" ? "Manager and its inbox workflows require an active Max plan." : cause?.code === "automatic_inbox_workflows_creator_only" ? "Scheduled inbox workflows are available only for active Creator Max accounts." : cause?.code === "manager_chat_send_requires_pitch_writer" ? "Enable AI pitch drafts before enabling send from chat." : cause?.message || "Could not save Manager settings.")
    } finally { setBusy(false) }
  }

  function toggle(key: keyof AiTeamSettings, value: boolean) {
    setDraft((current) => {
      const next = { ...current, [key]: value }
      if (key === "inboxReadEnabled" && !value) {
        next.inboxEmbeddingEnabled = false
        next.inboxAutoIndexEnabled = false
        next.inboxCategoryWriteEnabled = false
        next.inboxReplyEnabled = false
        next.inboxComposeEnabled = false
        next.inboxArchiveEnabled = false
        next.inboxTrashEnabled = false
        next.inboxPermanentDeleteEnabled = false
        next.autoCategorizeEnabled = false
        next.inboxReplyWorkflowEnabled = false
        next.autoReplyPublicSocialEnabled = false
        next.brandOpportunityWorkflowEnabled = false
        next.outreachFollowupWorkflowEnabled = false
        next.outOfOfficeFollowupSchedulingEnabled = false
      }
      if (key === "inboxAutoIndexEnabled" && value) {
        next.inboxReadEnabled = true
      }
      if (key === "inboxCategoryWriteEnabled" && !value) next.autoCategorizeEnabled = false
      return next
    })
    setSaved(false)
  }

  function setBrandOutreachPreset(mode: "manual" | "approval" | "send_on_request") {
    setDraft((current) => ({
      ...current,
      brandOutreachMode: mode,
      brandSearchEnabled: true,
      brandPitchDraftEnabled: mode !== "manual",
      brandFollowupDraftEnabled: mode !== "manual",
      brandOpenedNoReplyDraftEnabled: mode !== "manual",
      brandChatSendEnabled: mode === "send_on_request",
    }))
    setSaved(false)
  }

  function setBrandPermission(key: "brandSearchEnabled" | "brandPitchDraftEnabled" | "brandFollowupDraftEnabled" | "brandOpenedNoReplyDraftEnabled", value: boolean) {
    setDraft((current) => {
      const next = { ...current, brandOutreachMode: "custom" as const }
      if (key === "brandSearchEnabled") next.brandSearchEnabled = value
      if (key === "brandPitchDraftEnabled") {
        next.brandPitchDraftEnabled = value
        if (!value) next.brandChatSendEnabled = false
      }
      if (key === "brandFollowupDraftEnabled") next.brandFollowupDraftEnabled = value
      if (key === "brandOpenedNoReplyDraftEnabled") next.brandOpenedNoReplyDraftEnabled = value
      return next
    })
    setSaved(false)
  }

  function setBrandChatSend(value: boolean) {
    setDraft((current) => ({ ...current, brandOutreachMode: "custom" as const, brandChatSendEnabled: value }))
    setSaved(false)
  }

  return <div className="manager-chat-settings-modal fixed inset-0 z-[1000] flex items-center justify-center bg-black/35 p-2 sm:p-4" role="presentation" onPointerDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
    <section role="dialog" aria-modal="true" aria-labelledby="manager-settings-title" className="flex h-[calc(100dvh-16px)] max-h-[920px] w-full max-w-[900px] flex-col overflow-hidden rounded-[24px] border border-[#e8e3ef] bg-white p-4 shadow-[0_24px_80px_rgba(30,23,57,.28)] sm:h-[min(920px,calc(100dvh-32px))] sm:p-6">
      <div className="mb-4 flex shrink-0 items-start gap-3 border-b border-[#eeeaf4] pb-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#f0ebf8] text-[#66558f]"><Settings2 size={18} /></span><div className="min-w-0 flex-1"><h2 id="manager-settings-title" className="text-base font-extrabold text-[#413a55]">Hub Settings</h2><p className="mt-1 text-[11px] leading-4 text-[#89839a]">Choose the Hub’s appearance and account permissions. Changes apply to this account.</p></div><button type="button" onClick={onClose} aria-label="Close Hub Settings" className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[#89839a] hover:bg-[#f6f3f9]"><X size={16} /></button></div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1">
        <div className="space-y-4">
          <div className="space-y-4">
            <section className="rounded-2xl border border-[#e5dff0] bg-gradient-to-br from-[#fbf9ff] to-white p-4 sm:p-5">
              <div className="mb-3"><h3 className="text-sm font-extrabold text-[#514a66]">Automation control</h3><p className="mt-1 text-[11px] leading-4 text-[#89839a]">Pause or resume every scheduled and event-triggered inbox workflow on this account. The Hub chat stays available.</p></div>
              <SettingToggle title="Allow automatic workflows" description="Turning this off pauses all assignments without clearing their individual settings. Work already claimed by a worker may finish." checked={draft.automationsEnabled} disabled={!canAutoIndexInbox && !draft.automationsEnabled} onChange={(value) => toggle("automationsEnabled", value)} />
              {!canAutoIndexInbox && <p className="mt-2 text-[11px] leading-5 text-[#89839a]">Automatic workflows require an active Creator Max plan. Other plans can still use the Manager and existing AI features.</p>}
            </section>
            <section className="rounded-2xl border border-[#ece7f2] bg-[#fcfbfe] p-4 sm:p-5">
              <div className="mb-3"><h3 className="text-sm font-extrabold text-[#514a66]">Inbox access &amp; search</h3><p className="mt-1 text-[11px] leading-4 text-[#89839a]">Control whether Hub can read messages and prepare private search data.</p></div>
              <div className="grid grid-cols-1 gap-2.5">
                <SettingToggle title="Allow Manager to read my inbox" description={canAutoIndexInbox && draft.inboxAutoIndexEnabled ? "Max prepares all inbound messages, including marketing, for search automatically. The configured AI model processes excerpts up to 650 characters and saves short metadata, not raw email bodies. Only derived metadata goes to Voyage when semantic search is enabled." : "When you request search, indexing, or organization, selected inbound message excerpts are processed by the configured AI service. Saved analysis contains short metadata, not the raw email body."} checked={draft.inboxReadEnabled} onChange={(value) => toggle("inboxReadEnabled", value)} />
                <SettingToggle title="Enable semantic inbox search" description="With your permission, WeCollably saves compact summaries and sends those derived summaries to Voyage AI to create private search embeddings. Raw email bodies are not sent to Voyage; provider usage may have separate charges." checked={draft.inboxEmbeddingEnabled} disabled={!draft.inboxReadEnabled} onChange={(value) => toggle("inboxEmbeddingEnabled", value)} />
                <SettingToggle title="Automatically index my inbox (Max)" description={canAutoIndexInbox ? `Max prepares old and new inbound messages for Manager search in background batches of eight. AI analysis and embeddings use this account's shared AI credits. Indexing pauses when credits are exhausted and can be paused here at any time. ${formatCompact(draft.inboxAutoIndexIndexedCount)} messages indexed so far.` : draft.inboxAutoIndexEnabled ? "Indexing is paused until this account has Max again. Turn it off to keep it paused if you upgrade later." : canUseAI ? "Automatic inbox indexing is available only for active Creator Max accounts. Admin and demo workspaces are excluded." : "Upgrade to Max to automatically prepare old and new inbound messages for Manager search."} checked={draft.inboxAutoIndexEnabled} disabled={!canAutoIndexInbox && !draft.inboxAutoIndexEnabled} onChange={(value) => toggle("inboxAutoIndexEnabled", value)} />
                <SettingToggle title="Create categories and organize inbox" description="Allow category creation and assignment to conversations. Other inbox actions have separate permissions below." checked={draft.inboxCategoryWriteEnabled} disabled={!draft.inboxReadEnabled} onChange={(value) => toggle("inboxCategoryWriteEnabled", value)} />
              </div>
              <p className="mt-3 rounded-xl bg-[#f4f0f8] px-3 py-2.5 text-xs leading-5 text-[#746b85]">Turning off semantic search removes saved embeddings but keeps metadata. Turning off inbox access removes both metadata and embeddings for this account.</p>
              {!voyageConfigured ? <p className="mt-2 rounded-xl border border-[#eeeaf4] bg-white px-3 py-2.5 text-xs leading-5 text-[#797289]">Voyage AI is not configured yet. This preference is saved, but embeddings will not be sent until the API key and Atlas Vector Search are configured.</p> : !voyageVectorSearchConfigured && <p className="mt-2 rounded-xl border border-[#eeeaf4] bg-white px-3 py-2.5 text-xs leading-5 text-[#797289]">Semantic indexing is unavailable because Atlas Vector Search is not ready ({voyageVectorSearchReason || "index_status_unknown"}). Embeddings resume automatically when the configured index is ready.</p>}
            </section>

            <section className="rounded-2xl border border-[#ece7f2] bg-[#fcfbfe] p-4 sm:p-5">
              <div className="mb-3"><h3 className="text-sm font-extrabold text-[#514a66]">Inbox actions &amp; replies</h3><p className="mt-1 text-[11px] leading-4 text-[#89839a]">Choose which changes Hub may make, and when it should ask you first.</p></div>
              <div className="grid grid-cols-1 gap-2.5">
                <SettingToggle title="Send replies from Manager chat" description="Allow replies after an explicit send request or your confirmation. Without this permission, you can still copy the prepared reply. Sending uses the inbox threading, limits, and delivery checks." checked={draft.inboxReplyEnabled} disabled={!draft.inboxReadEnabled} onChange={(value) => toggle("inboxReplyEnabled", value)} />
                <SettingToggle title="Inbox Reply workflow" description="For new incoming emails and replies, create an isolated chat when routing detects a direct question. Prepare replies in chat; sending still requires your approval." checked={draft.inboxReplyWorkflowEnabled} disabled={!draft.inboxReadEnabled} onChange={(value) => toggle("inboxReplyWorkflowEnabled", value)} />
                <SettingToggle title="Auto-handle clear, low-risk requests using public profile information" description="This permission currently covers a request for a connected public social handle saved on your profile. Requires reply permission too. Personal, sensitive, or unclear requests always go to a private chat for your review." checked={draft.autoReplyPublicSocialEnabled} disabled={!draft.inboxReadEnabled || !draft.inboxReplyWorkflowEnabled || !draft.inboxReplyEnabled} onChange={(value) => toggle("autoReplyPublicSocialEnabled", value)} />
                <SettingToggle title="Brand Opportunity workflow" description="For new incoming emails and replies, create a separate case chat for collaboration proposals, compensation, deliverables, contract terms, or usage rights. You approve every response." checked={draft.brandOpportunityWorkflowEnabled} disabled={!draft.inboxReadEnabled} onChange={(value) => toggle("brandOpportunityWorkflowEnabled", value)} />
                <SettingToggle title="Outreach Follow-up workflow" description="For new incoming emails and replies, create a separate case for out-of-office messages and return dates. Ambiguous dates stay unscheduled until you confirm them." checked={draft.outreachFollowupWorkflowEnabled} disabled={!draft.inboxReadEnabled} onChange={(value) => toggle("outreachFollowupWorkflowEnabled", value)} />
                <SettingToggle title="Schedule a follow-up reminder from explicit return dates" description="Create a reminder in the workflow chat at 9:00 AM in your selected time zone when the year and date are explicit. This does not authorize sending an email." checked={draft.outOfOfficeFollowupSchedulingEnabled} disabled={!draft.inboxReadEnabled || !draft.outreachFollowupWorkflowEnabled} onChange={(value) => toggle("outOfOfficeFollowupSchedulingEnabled", value)} />
                <SettingToggle title="Send new emails from Manager chat" description="Allow a new email after an explicit request or your confirmation. Recipient, subject, body, attachment, and monthly quota checks still apply." checked={draft.inboxComposeEnabled} disabled={!draft.inboxReadEnabled} onChange={(value) => toggle("inboxComposeEnabled", value)} />
                <SettingToggle title="Archive conversations from Manager chat" description="Allow archive and restore actions from chat. Each change is shown for confirmation before it is applied." checked={draft.inboxArchiveEnabled} disabled={!draft.inboxReadEnabled} onChange={(value) => toggle("inboxArchiveEnabled", value)} />
                <SettingToggle title="Move conversations to Trash" description="Allow moving selected conversations to Trash. The recovery window is preserved; each action asks for confirmation." checked={draft.inboxTrashEnabled} disabled={!draft.inboxReadEnabled} onChange={(value) => toggle("inboxTrashEnabled", value)} />
                <SettingToggle title="Permanently delete trashed conversations" description="Allow permanent deletion only for conversations already in Trash. Manager always asks for a separate confirmation." checked={draft.inboxPermanentDeleteEnabled} disabled={!draft.inboxReadEnabled} onChange={(value) => toggle("inboxPermanentDeleteEnabled", value)} />
              </div>
            </section>

          </div>

          <div className="space-y-4">
            <section className="rounded-2xl border border-[#ece7f2] bg-[#fcfbfe] p-4 sm:p-5">
              <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h3 className="text-sm font-extrabold text-[#514a66]">Brand outreach &amp; email permissions</h3><p className="mt-1 text-[11px] leading-4 text-[#89839a]">These controls apply to Hub actions. Your regular email composer remains available separately.</p></div><span className="shrink-0 rounded-full bg-emerald-50 px-2.5 py-1.5 text-[10px] font-bold text-emerald-700">Account-specific</span></div>
              <div className="mt-4 grid grid-cols-1 gap-2">
                <button type="button" aria-pressed={draft.brandOutreachMode === "manual"} onClick={() => setBrandOutreachPreset("manual")} className={`rounded-xl border p-3.5 text-left transition ${draft.brandOutreachMode === "manual" ? "border-[#7566b2] bg-[#f3effb] ring-1 ring-[#7566b2]/20" : "border-[#e9e5ef] bg-white hover:bg-[#faf9fc]"}`}><span className="block text-[13px] font-extrabold text-[#514a66]">Manual assistance</span><span className="mt-1 block text-xs leading-5 text-[#89839a]">Manager can search. You write and send from the email composer.</span></button>
                <button type="button" aria-pressed={draft.brandOutreachMode === "approval"} onClick={() => setBrandOutreachPreset("approval")} className={`rounded-xl border p-3.5 text-left transition ${draft.brandOutreachMode === "approval" ? "border-[#7566b2] bg-[#f3effb] ring-1 ring-[#7566b2]/20" : "border-[#e9e5ef] bg-white hover:bg-[#faf9fc]"}`}><span className="block text-[13px] font-extrabold text-[#514a66]">Prepare for my approval</span><span className="mt-1 block text-xs leading-5 text-[#89839a]">Manager drafts pitches and follow-ups. You review and send them.</span></button>
                <button type="button" aria-pressed={draft.brandOutreachMode === "send_on_request"} onClick={() => setBrandOutreachPreset("send_on_request")} className={`rounded-xl border p-3.5 text-left transition ${draft.brandOutreachMode === "send_on_request" ? "border-[#7566b2] bg-[#f3effb] ring-1 ring-[#7566b2]/20" : "border-[#e9e5ef] bg-white hover:bg-[#faf9fc]"}`}><span className="block text-[13px] font-extrabold text-[#514a66]">Send when I ask in chat</span><span className="mt-1 block text-xs leading-5 text-[#89839a]">After you explicitly ask, Manager resolves the brand, contact and message, then sends when details are complete. No background sending.</span></button>
              </div>
              <div className="mt-3 grid grid-cols-1 gap-2.5">
                <SettingToggle title="Search visible brands" description="Find directory brands with contacts available to your current plan." checked={draft.brandSearchEnabled} onChange={(value) => setBrandPermission("brandSearchEnabled", value)} />
                <SettingToggle title="Create AI pitch drafts" description="The shared Pitch Writer prepares an unsent first-contact draft for a selected brand." checked={draft.brandPitchDraftEnabled} onChange={(value) => setBrandPermission("brandPitchDraftEnabled", value)} />
                <SettingToggle title="Draft regular follow-ups with AI" description="AI can write time-based follow-ups. Selecting a saved template or typing manually remains your choice." checked={draft.brandFollowupDraftEnabled} onChange={(value) => setBrandPermission("brandFollowupDraftEnabled", value)} />
                <SettingToggle title="Draft opened-no-reply follow-ups" description="AI can write a follow-up after a brand opens but does not reply. Sending still needs your explicit action." checked={draft.brandOpenedNoReplyDraftEnabled} onChange={(value) => setBrandPermission("brandOpenedNoReplyDraftEnabled", value)} />
                <SettingToggle title="Send from chat when explicitly requested" description="Manager can send after you directly ask and the brand, eligible contact, and message are resolved. No scheduled or trigger-based outreach." checked={draft.brandChatSendEnabled} onChange={setBrandChatSend} />
              </div>
              <p className="mt-3 rounded-xl bg-[#f4f0f8] px-3 py-2.5 text-xs leading-5 text-[#746b85]">Chat sending uses existing contact, plan, quota and anti-spam checks. Scheduled or event-triggered messages are separate; attachments and follow-up sequences still require the composer.</p>
            </section>

            <section className="rounded-2xl border border-[#ece7f2] bg-[#fcfbfe] p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><h3 className="text-sm font-extrabold text-[#514a66]">Inbox automations</h3><p className="mt-1 text-[11px] leading-4 text-[#89839a]">Runs only for active Creator Max accounts. Categorization starts from inbound email events and processes the saved queue in order.</p></div><span className={`shrink-0 rounded-full px-2.5 py-1.5 text-[10px] font-bold ${canAutoIndexInbox ? "bg-emerald-50 text-emerald-700" : "bg-[#f2eef7] text-[#776f88]"}`}>{canAutoIndexInbox ? "Available with Creator Max" : canUseAI ? "Admin/demo excluded" : "Creator Max required"}</span></div>
              <div className="mt-3 grid grid-cols-1 gap-2.5">
                <SettingToggle title="Automatically organize inbox categories" description="A new email or reply is queued by the inbound webhook and processed FIFO, one conversation at a time. Existing uncategorized conversations are queued once when enabled. AI-owned labels can refresh after a reply; your manual category choices stay intact." checked={draft.autoCategorizeEnabled} disabled={!canAutoIndexInbox || !draft.inboxReadEnabled || !draft.inboxCategoryWriteEnabled} onChange={(value) => toggle("autoCategorizeEnabled", value)} />
              </div>
              {!canAutoIndexInbox && <p className="mt-3 rounded-xl bg-[#f4f0f8] px-3 py-2.5 text-xs leading-5 text-[#746b85]">{canUseAI ? "This Admin/demo workspace can use Manager chat manually under its Max entitlement, but automatic inbox indexing and categorization are disabled." : "Inbox automation requires an active Creator Max plan. Existing Plus AI buttons elsewhere are not affected."}</p>}
            </section>
          </div>

          <section className="rounded-2xl border border-[#e5dff0] bg-white p-4">
            <div className="mb-3"><h3 className="text-sm font-extrabold text-[#514a66]">Hub appearance</h3><p className="mt-1 text-[11px] leading-4 text-[#89839a]">Choose an existing Collab to represent Hub in conversations. This changes the name and character shown; Hub’s role, tools, and permissions stay the same.</p></div>
            <div className="flex flex-wrap justify-center gap-2.5">{Object.entries(AI_AGENT_DISPLAY_IDENTITIES).filter(([agentId, identity]) => agentId === "general-manager" || (identity.role !== "LEAD" && identity.role !== "WORKFLOW")).map(([agentId, identity]) => {
              const selected = (draft.hubVisualAgentId || "general-manager") === agentId
              return <button key={agentId} type="button" aria-label={identity.name} title={identity.name} aria-pressed={selected} onClick={() => { setDraft((current) => ({ ...current, hubVisualAgentId: agentId })); setSaved(false) }} className={`grid h-12 w-12 place-items-center rounded-xl border transition ${selected ? "border-[#7566b2] bg-[#f3effb] ring-1 ring-[#7566b2]/20" : "border-[#e9e5ef] bg-white hover:bg-[#faf9fc]"}`}><CollabMascot collabKey={agentId} name={identity.name} size={31} /></button>
            })}</div>
          </section>
        </div>
      </div>

      {(error || saved) && <div className="shrink-0 pt-3">{error && <p role="alert" className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">{error}</p>}{saved && <p role="status" className="rounded-xl bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-700">Manager permissions and automations saved.</p>}</div>}
      <div className="mt-3 flex shrink-0 items-center justify-end gap-2 border-t border-[#eeeaf4] pt-3 sm:mt-4 sm:pt-4"><button type="button" onClick={onClose} className="h-10 rounded-full border border-[#e7e2ef] bg-white px-5 text-xs font-bold text-[#716a83] hover:bg-[#faf9fc]">Close</button><button type="button" disabled={busy} onClick={() => void save()} className="inline-flex h-10 items-center gap-1.5 rounded-full gradient-brand px-5 text-xs font-bold text-white disabled:opacity-60">{busy ? <LoaderCircle size={14} className="animate-spin" /> : <Check size={14} />} Save settings</button></div>
    </section>
  </div>
}

function SettingToggle({ title, description, checked, disabled = false, onChange }: { title: string; description: string; checked: boolean; disabled?: boolean; onChange: (value: boolean) => void }) {
  return <label className={`flex h-full cursor-pointer items-start gap-3 rounded-xl border border-[#eeeaf4] bg-white px-3 py-2.5 ${disabled ? "cursor-not-allowed opacity-50" : ""}`}><input type="checkbox" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-[#66558f]" /><span className="min-w-0"><span className="block text-xs font-bold leading-4 text-[#514a66]">{title}</span><span className="mt-1 block text-[11px] leading-4 text-[#89839a]">{description}</span></span></label>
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

function createDemoUnreadReplyPreviewConversation(): Conversation {
  const createdAt = new Date(Date.now() - 3 * 60_000).toISOString()
  const content = "I found a few brands that match your skincare and lifestyle content. Want me to prepare a pitch for one?"
  return {
    id: DEMO_UNREAD_REPLY_PREVIEW_ID,
    title: "Hub sent you a reply",
    updatedAt: createdAt,
    preview: content,
    unreadCount: 1,
    messages: [{
      id: `${DEMO_UNREAD_REPLY_PREVIEW_ID}-message`, role: "assistant", content,
      executionId: null, createdAt,
    }],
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

function demoTemplateHtml(kind: "initial" | "followup" | "opened_noreply", variant: "saved" | "created" | "updated" = "saved") {
  const header = variant === "created" ? "A little ritual, made for you" : variant === "updated" ? "Following up with a fresh idea" : "A thoughtful skincare idea"
  const intro = kind === "initial"
    ? "Hi {{firstName}}, I’ve been following {{companyName}} and would love to create a thoughtful piece around products that fit my skincare routine."
    : kind === "followup"
      ? "Hi {{firstName}}, just bringing this idea back to the top of your inbox in case it got buried. I’d still love to explore a collaboration with {{companyName}}."
      : "Hi {{firstName}}, I noticed you had a chance to open my note and wanted to share one quick idea that may fit {{companyName}}."
  return `<div style="max-width:560px;margin:0 auto;font-family:Arial,sans-serif;color:#373148;border:1px solid #eee9f4;border-radius:18px;overflow:hidden"><div style="padding:22px 24px;background:linear-gradient(120deg,#44376b,#75639e);color:#fff"><p style="margin:0 0 6px;font-size:11px;letter-spacing:1.5px;text-transform:uppercase;opacity:.85">A creator note</p><h2 style="margin:0;font-size:22px;line-height:1.25">${header}</h2></div><div style="padding:24px"><img src="/landing/peace-out-skincare.webp" alt="Skincare product inspiration" width="512" style="display:block;width:100%;max-width:512px;height:auto;border-radius:12px;margin:0 0 20px"><p style="font-size:15px;line-height:1.7;margin:0 0 14px">${intro}</p><p style="font-size:14px;line-height:1.7;color:#6f687d;margin:0 0 20px">I create approachable skincare content focused on honest routines, clear product education, and a calm visual style.</p><a href="https://wecollably.com" target="_blank" style="display:inline-block;padding:12px 18px;border-radius:999px;background:#68558f;color:#fff;text-decoration:none;font-weight:700">See my creator profile</a><p style="font-size:12px;color:#91899d;margin:22px 0 0">Best,<br>{{firstName}}</p></div></div>`
}

type DemoCreatorTemplate = NonNullable<NonNullable<ChatMessage["metadata"]>["template"]>

const DEMO_CREATOR_TEMPLATES: DemoCreatorTemplate[] = [
  { id: "demo-template-initial", name: "Skincare First Touch", title: "A thoughtful skincare idea for Eadem", type: "initial" as const, typeLabel: "Primeiro contato", body: demoTemplateHtml("initial"), bodyPreview: "Hi {{firstName}}, I’ve been following {{companyName}} and would love to create a thoughtful piece around products that fit my skincare routine.", attachments: [], updatedAt: new Date().toISOString() },
  { id: "demo-template-followup", name: "Gentle Follow-up", title: "", type: "followup" as const, typeLabel: "Follow-up", body: demoTemplateHtml("followup"), bodyPreview: "Hi {{firstName}}, just bringing this idea back to the top of your inbox in case it got buried.", attachments: [{ filename: "creator-media-kit.pdf", contentType: "application/pdf", size: 850000 }], updatedAt: new Date().toISOString() },
  { id: "demo-template-opened", name: "Opened · No Reply", title: "", type: "opened_noreply" as const, typeLabel: "Abriu e não respondeu", body: demoTemplateHtml("opened_noreply"), bodyPreview: "I noticed you had a chance to open my note and wanted to share one quick idea.", attachments: [], updatedAt: new Date().toISOString() },
]

function createDemoTemplateExecution(id: string, includeWriter = false): NonNullable<ChatMessage["execution"]> {
  const steps: NonNullable<ChatMessage["execution"]>["steps"] = [
    { agentId: "general-manager", agentName: "General Manager", kind: "manager", status: "succeeded", promptSummary: "Understand the template request and route it to the registered template workflow.", outputSummary: "Selected the account-scoped template tools; no email was sent.", durationMs: 0, inputTokens: 0, outputTokens: 0 },
    { agentId: "creator-template-tools", agentName: "Creator Template Tools", kind: "tool", status: "succeeded", toolName: "check_creator_template_quota", promptSummary: "Check the signed-in creator's template list, plan limit, and follow-up features.", outputSummary: "Loaded only demo preview data. Nothing was read from or written to the account.", durationMs: 0, inputTokens: 0, outputTokens: 0 },
  ]
  if (includeWriter) steps.push({ agentId: "template-content-writer", agentName: "Template Content Writer", kind: "specialist", status: "succeeded", model: "Preview only", promptSummary: "Draft email-safe HTML using the creator's requested style and supported placeholders.", outputSummary: "Prepared a local visual sample. It was not generated or saved by the live AI service.", durationMs: 0, inputTokens: 0, outputTokens: 0 })
  return { id, status: "succeeded", intent: "creator_template_preview", resultSummary: "Local-only template management demo. No account templates were changed and no email was sent.", model: null, inputTokens: 0, outputTokens: 0, creditsCharged: 0, estimatedCostUsd: 0, durationMs: 0, steps }
}

function createDemoTemplateProposalMessage(operation: "create" | "update" | "delete", template: NonNullable<NonNullable<ChatMessage["metadata"]>["template"]>, createdAt: string): ChatMessage {
  const actionId = `local-template-action-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString()
  const preview = { ...template, body: operation === "delete" ? "" : template.body, bodyPreview: template.bodyPreview || "A local preview of the proposed email." }
  return {
    id: `local-template-proposal-${actionId}`, role: "assistant",
    content: operation === "delete"
      ? `Demonstração local: revise e confirme a exclusão de “${template.name}”. Isso não apagará nada da sua conta.`
      : `Demonstração local: revise a prévia de “${template.name}”. Confirmar ou cancelar aqui não altera seus templates reais.`,
    executionId: null, createdAt, execution: createDemoTemplateExecution(actionId, operation !== "delete"),
    metadata: { kind: "creator_template_change", pendingAction: { actionId, type: "template_change", status: "pending", operation, expiresAt, template: preview } },
  }
}

function createDemoTemplateActionReply(templateId: string, templateName: string, action: "read" | "update" | "delete", createdAt: string): ChatMessage {
  const template = DEMO_CREATOR_TEMPLATES.find((item) => item.id === templateId || item.name === templateName) || { ...DEMO_CREATOR_TEMPLATES[0], name: templateName }
  if (action === "read") return {
    id: `local-template-detail-${Date.now()}`, role: "assistant", content: `Prévia local do template “${template.name}”. Abaixo você vê o assunto, o HTML renderizado e os anexos de exemplo.`, executionId: null, createdAt,
    execution: createDemoTemplateExecution(`local-template-read-${Date.now()}`),
    metadata: { kind: "creator_template_detail", template: { ...template } },
  }
  if (action === "delete") return createDemoTemplateProposalMessage("delete", { ...template }, createdAt)
  const demoKind = template.type === "signature" ? "initial" : template.type
  const updatedTemplate = { ...template, body: demoTemplateHtml(demoKind, "updated"), bodyPreview: "A refreshed, more polished version of the existing email copy." }
  return createDemoTemplateProposalMessage("update", updatedTemplate, createdAt)
}

function createDemoTemplateReply(prompt: string, createdAt: string): ChatMessage {
  const value = prompt.toLowerCase()
  if (/\b(quant|quota|limite|remaining|sobr|capacidade)\b/.test(value)) return {
    id: `local-template-quota-${Date.now()}`, role: "assistant", content: "Demonstração local da cota. Os números são fictícios e servem apenas para visualizar o cartão.", executionId: null, createdAt,
    metadata: { kind: "creator_template_quota", quota: { used: 3, limit: 8, remaining: 5 }, followupsAvailable: true, openedNoReplyAvailable: true },
  }
  if (/\b(exclu|delet|apaga|remov)/.test(value)) return createDemoTemplateProposalMessage("delete", { ...DEMO_CREATOR_TEMPLATES[1] }, createdAt)
  if (/\b(edit|edita|mud|melhor|bonit|html|imagem|image|visual)/.test(value)) return createDemoTemplateProposalMessage("update", { ...DEMO_CREATOR_TEMPLATES[0], body: demoTemplateHtml("initial", "updated"), bodyPreview: "Polished HTML preview with creator-supplied image URL." }, createdAt)
  if (/\b(cri|create|novo|new|template|modelo|follow.?up)/.test(value)) return createDemoTemplateProposalMessage("create", {
    id: "", name: "Summer Skincare Intro", title: "A fresh skincare idea for Eadem", type: "initial", typeLabel: "Primeiro contato", body: demoTemplateHtml("initial", "created"), bodyPreview: "A first-contact pitch with a clean layout, an inline image, and approved profile placeholders.", attachments: [], updatedAt: null,
  }, createdAt)
  return {
    id: `local-template-demo-reply-${Date.now()}`, role: "assistant", content: "Este é um demo visual local. Peça para listar templates, consultar a cota, criar, editar ou excluir um para ver cada cartão de exemplo; nada aqui chama o backend.", executionId: null, createdAt,
  }
}

function createDemoCreatorTemplatesPreviewConversation(): Conversation {
  const createdAt = new Date().toISOString()
  const templates = DEMO_CREATOR_TEMPLATES.map((template) => ({ ...template }))
  const listMessage: ChatMessage = {
    id: `${DEMO_TEMPLATES_PREVIEW_ID}-list`, role: "assistant",
    content: "Demonstração visual local: este é o fluxo de gerenciamento de templates pelo Manager. Os dados são fictícios; os botões não alteram sua conta.",
    executionId: null, createdAt, execution: createDemoTemplateExecution(`${DEMO_TEMPLATES_PREVIEW_ID}-list-execution`),
    metadata: { kind: "creator_templates", operation: "list", quota: { used: 3, limit: 8, remaining: 5 }, followupsAvailable: true, openedNoReplyAvailable: true, templates },
  }
  const detailMessage: ChatMessage = {
    id: `${DEMO_TEMPLATES_PREVIEW_ID}-detail`, role: "assistant",
    content: "Exemplo de leitura de um template salvo: o Manager mostra o assunto, renderiza o HTML isolado e lista os anexos preservados.",
    executionId: null, createdAt, execution: createDemoTemplateExecution(`${DEMO_TEMPLATES_PREVIEW_ID}-detail-execution`),
    metadata: { kind: "creator_template_detail", template: { ...templates[0] } },
  }
  const createMessage = createDemoTemplateProposalMessage("create", {
    id: "", name: "Summer Skincare Intro", title: "A fresh skincare idea for Eadem", type: "initial", typeLabel: "Primeiro contato", body: demoTemplateHtml("initial", "created"), bodyPreview: "A first-contact pitch with a clean layout, a public HTTPS image, and supported profile placeholders.", attachments: [], updatedAt: null,
  }, createdAt)
  createMessage.id = `${DEMO_TEMPLATES_PREVIEW_ID}-create-proposal`
  const updateMessage = createDemoTemplateProposalMessage("update", {
    ...templates[1], body: demoTemplateHtml("followup", "updated"), bodyPreview: "A refreshed follow-up layout. Existing attachments stay attached when a real update is confirmed.",
  }, createdAt)
  updateMessage.id = `${DEMO_TEMPLATES_PREVIEW_ID}-update-proposal`
  const deleteMessage = createDemoTemplateProposalMessage("delete", { ...templates[2], name: "Old PR Follow-up", bodyPreview: "This saved template will be removed only after confirmation." }, createdAt)
  deleteMessage.id = `${DEMO_TEMPLATES_PREVIEW_ID}-delete-proposal`
  const messages: ChatMessage[] = [
    { id: `${DEMO_TEMPLATES_PREVIEW_ID}-request-list`, role: "user", content: "Liste meus templates, mostra a cota e o que meu plano libera.", executionId: null, createdAt }, listMessage,
    { id: `${DEMO_TEMPLATES_PREVIEW_ID}-request-detail`, role: "user", content: "Abre o template Skincare First Touch para eu ver o HTML.", executionId: null, createdAt }, detailMessage,
    { id: `${DEMO_TEMPLATES_PREVIEW_ID}-request-create`, role: "user", content: "Crie um primeiro contato mais visual, com uma imagem do produto e meu perfil.", executionId: null, createdAt }, createMessage,
    { id: `${DEMO_TEMPLATES_PREVIEW_ID}-request-update`, role: "user", content: "Melhore o visual do meu follow-up sem perder o anexo que já está nele.", executionId: null, createdAt }, updateMessage,
    { id: `${DEMO_TEMPLATES_PREVIEW_ID}-request-delete`, role: "user", content: "Exclua o template antigo Old PR Follow-up.", executionId: null, createdAt }, deleteMessage,
  ]
  return { id: DEMO_TEMPLATES_PREVIEW_ID, title: "Demonstração · templates", updatedAt: createdAt, preview: "Listar, criar, visualizar, editar e excluir templates", unreadCount: 0, messages }
}

const KNOWLEDGE_ICON_COMPONENTS = { help: CircleHelp, home: House, profile: UserRound, brands: Building2, inbox: Inbox, templates: FileText, settings: Settings2, search: Search, email: Mail, upload: Upload, sparkles: Sparkles, campaign: Megaphone }

function ChatMessage({ message, onOpenKnowledgePath, onDraftPitch, onStartBrandOutreach, brandPitchDraftEnabled = true, brandComposerLoadingId, onApplyBioDraft, onOpenDraft, onOpenInboxConversation, onSelectInboxConversation, onChooseInboxCategory, onCreateInboxCategory, onIndexNext, onChooseFeaturedWorkAction, onChooseBrandContacts, onChooseTextChoice, onChooseTemplate, onDecideUsername, onUploadProfilePhoto, onRemoveProfilePhoto, onChooseProfileBanner, actionDisabled = false, usernameActionDisabled = false, demoFeaturedWorkPreview = false, demoTextChoicePreview = false, demoTemplatePreview = false, textChoicePending = false, selectorResolved = false, pendingInboxSelectionId = null, demoNotice = "", profilePhotoHasPhoto = false, profilePhotoUrl, profilePhotoBusy = false, profilePhotoNotice = "", bannerBusyId = null, bannerNotice = "" }: { message: ChatMessage; onOpenKnowledgePath?: (path: string) => void; onDraftPitch?: (brand: ManagerBrandSearchResult) => void; onStartBrandOutreach?: (brand: ManagerBrandSearchResult) => void; brandPitchDraftEnabled?: boolean; brandComposerLoadingId?: string | null; onApplyBioDraft?: (bio: string) => void; onOpenDraft?: (draftId: string) => void; onOpenInboxConversation?: (conversationId: string) => void; onSelectInboxConversation?: (conversationId: string, operation: string, requestPrompt?: string, sourceMessageId?: string, subject?: string) => void; onChooseInboxCategory?: (conversationId: string, categoryName: string, sourceMessageId?: string) => void; onCreateInboxCategory?: (name: string) => void; onIndexNext?: () => void; onChooseFeaturedWorkAction?: (url: string, action: "remove" | "hide" | "show") => void; onChooseBrandContacts?: (selection: string[] | Array<{ brandId: string; emails: string[] }>, language: "pt" | "en", groupedBatch?: boolean, sourceMessageId?: string, responseLabel?: string) => void; onChooseTextChoice?: (option: { label: string; value: string }, sourceMessageId?: string) => void; onChooseTemplate?: (id: string, name: string, action: "read" | "update" | "delete") => void; onDecideUsername?: (actionId: string, decision: "confirm" | "cancel", payload?: { subject?: string; html?: string; text?: string; recipientEmails?: string[]; attachments?: ReplyAttachment[] }) => void; onUploadProfilePhoto?: (file?: File) => void; onRemoveProfilePhoto?: () => void; onChooseProfileBanner?: (bannerId: string) => void; actionDisabled?: boolean; usernameActionDisabled?: boolean; demoFeaturedWorkPreview?: boolean; demoTextChoicePreview?: boolean; demoTemplatePreview?: boolean; textChoicePending?: boolean; selectorResolved?: boolean; pendingInboxSelectionId?: string | null; demoNotice?: string; profilePhotoHasPhoto?: boolean; profilePhotoUrl?: string | null; profilePhotoBusy?: boolean; profilePhotoNotice?: string; bannerBusyId?: string | null; bannerNotice?: string }) {
  const [visibleBrandResultCount, setVisibleBrandResultCount] = useState(5)
  const [feedback, setFeedback] = useState<"helpful" | "needs_improvement" | null>(message.execution?.userOutcome || null)
  const [feedbackSaving, setFeedbackSaving] = useState(false)
  const [feedbackStatus, setFeedbackStatus] = useState<"" | "saved" | "failed">("")
  const feedbackExecutionId = String(message.execution?.id || "")
  const canSubmitFeedback = /^[a-f\d]{24}$/i.test(feedbackExecutionId)
  useEffect(() => setVisibleBrandResultCount(5), [message.id])
  useEffect(() => setFeedback(message.execution?.userOutcome || null), [message.id, message.execution?.userOutcome])
  const saveFeedback = async (outcome: "helpful" | "needs_improvement") => {
    if (!canSubmitFeedback || feedbackSaving) return
    setFeedbackSaving(true)
    setFeedbackStatus("")
    try {
      const result = await submitCreatorManagerExecutionFeedback(feedbackExecutionId, outcome)
      setFeedback(result.outcome)
      setFeedbackStatus("saved")
    } catch (error) {
      console.warn("Could not save Manager response feedback", error)
      setFeedbackStatus("failed")
    } finally {
      setFeedbackSaving(false)
    }
  }
  if (message.role === "user") return <div className="mb-3 flex justify-end"><div className="max-w-[88%] rounded-2xl rounded-br-md bg-[#67558f] px-4 py-3 text-white shadow-sm"><p className="whitespace-pre-wrap text-sm leading-6">{message.content}</p></div></div>
  const brandResults = message.metadata?.kind === "brand_search_results" ? message.metadata.brands || [] : []
  const totalBrandResultCount = Math.max(brandResults.length, Number(message.metadata?.brandCount || brandResults.length))
  const inboxMatches = message.metadata?.kind === "inbox_search" ? message.metadata.results || [] : []
  const brandDraftBatch = message.metadata?.kind === "email_draft_created" && Array.isArray(message.metadata.drafts) ? message.metadata.drafts : []
  const inboxPicker = message.metadata?.kind === "inbox_conversation_picker" ? message.metadata : null
  const inboxCategoriesPicker = message.metadata?.kind === "inbox_category_picker" ? message.metadata : null
  const inboxThread = message.metadata?.kind === "inbox_thread_preview" ? message.metadata : null
  const inboxClarification = message.metadata?.kind === "inbox_reply_clarification" || message.metadata?.kind === "inbox_compose_clarification" ? message.metadata : null
  const inboxAction = message.metadata?.kind === "inbox_action" ? message.metadata : null
  const inboxIndex = message.metadata?.kind === "inbox_indexed" ? message.metadata : null
  const inboxReplyReview = message.metadata?.kind === "inbox_reply_review" ? message.metadata : null
  const pendingUsername = message.metadata?.kind === "pending_username_change" ? message.metadata.pendingAction : null
  const pendingSupportCode = message.metadata?.kind === "pending_affiliate_support_change" ? message.metadata.pendingAction : null
  const bioDraft = message.metadata?.kind === "profile_bio_draft" ? message.metadata.bio : null
  const featuredWorkPicker = message.metadata?.kind === "featured_work_picker" ? message.metadata : null
  const brandSendContactPicker = message.metadata?.kind === "brand_send_contact_picker" ? message.metadata : null
  const textChoice = message.metadata?.kind === "text_choice" ? message.metadata : null
  const profilePhotoActions = message.metadata?.kind === "profile_photo_actions" ? message.metadata : null
  const profileBannerPicker = message.metadata?.kind === "profile_banner_picker" ? message.metadata : null
  const creatorTemplates = message.metadata?.kind === "creator_templates" ? message.metadata : null
  const templateDetail = message.metadata?.kind === "creator_template_detail" ? message.metadata.template : null
  const templateChange = message.metadata?.kind === "creator_template_change" ? message.metadata.pendingAction : null
  const workflowChange = message.metadata?.kind === "workflow_settings_change" ? message.metadata.pendingAction : null
  const workflowHandoff = message.metadata?.kind === "hub_workflow_handoff" ? message.metadata.handoff : null
  const templateQuota = message.metadata?.kind === "creator_template_quota" ? message.metadata : null
  const scopeGuidance = message.metadata?.kind === "collab_scope_guidance" ? message.metadata : null
  const knowledgeSources = message.metadata?.platformKnowledgeSources || []
  const execution = message.execution
  return <div className="mb-3 flex min-w-0 items-end gap-2"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-xl bg-[#f0ebf8] text-[#66558f]"><Bot size={14} /></span><div className="min-w-0 w-full flex-1 rounded-2xl rounded-bl-md border border-[#eeeaf4] bg-white p-4 shadow-[0_2px_8px_rgba(35,28,64,0.035)]">
    {(demoFeaturedWorkPreview || demoTemplatePreview) && <span className="mb-1.5 inline-flex rounded-full border border-[#e5ddf0] bg-[#f7f3fb] px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-[#776398]">Visual demo · local only</span>}
    <MarkdownMessageContent content={message.content} className="whitespace-pre-wrap text-sm leading-6 text-[#514a66]" />
    {workflowHandoff && <section className="mt-3 rounded-xl border border-[#e8dfef] bg-gradient-to-r from-[#fbf9fd] to-white p-3"><div className="flex items-start gap-2.5"><CollabMascot collabKey={workflowHandoff.collabId} name={workflowHandoff.title} size={34} /><div className="min-w-0 flex-1"><p className="text-[12px] font-extrabold text-[#514786]">Continue with {workflowHandoff.title}</p><p className="mt-1 text-[11px] leading-4 text-[#77718f]">{workflowHandoff.reason || "This focused chat keeps the case context separate. Your Hub conversation stays here."}</p><button type="button" onClick={() => window.dispatchEvent(new CustomEvent("wecollably:open-manager-chat", { detail: { conversationId: workflowHandoff.id } }))} className="mt-2 inline-flex h-8 items-center gap-1.5 rounded-full gradient-brand px-3 text-[11px] font-bold text-white shadow-sm transition hover:brightness-105"><MessageCircle size={12} /> Open focused chat <ArrowUpRight size={10} /></button></div></div></section>}
    {workflowChange && <CreatorWorkflowSettingsChange pending={workflowChange} disabled={usernameActionDisabled} onDecide={onDecideUsername} />}
    {scopeGuidance && <div className="mt-3 flex flex-wrap gap-2">
      {scopeGuidance.targetType === "collab" && scopeGuidance.targetCollabId && <button type="button" onClick={() => window.dispatchEvent(new CustomEvent("wecollably:open-manager-chat", { detail: { collabId: scopeGuidance.targetCollabId } }))} className="inline-flex h-8 items-center gap-1.5 rounded-full gradient-brand px-3 text-[12px] font-bold text-white shadow-sm transition hover:brightness-105"><MessageCircle size={12} /> Open {scopeGuidance.targetLabel || "suggested Collab"}</button>}
      {scopeGuidance.targetType === "manager" && <button type="button" onClick={() => window.dispatchEvent(new CustomEvent("wecollably:open-manager-chat", { detail: { newConversation: true } }))} className="inline-flex h-8 items-center gap-1.5 rounded-full gradient-brand px-3 text-[12px] font-bold text-white shadow-sm transition hover:brightness-105"><MessageCircle size={12} /> Start with Manager</button>}
      {scopeGuidance.targetType === "guide" && scopeGuidance.targetPath && <button type="button" onClick={() => onOpenKnowledgePath?.(scopeGuidance.targetPath!)} className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[#e4ddee] bg-white px-3 text-[12px] font-bold text-[#5e51a8] transition hover:bg-[#f8f5fc]"><BookOpen size={12} /> Open {scopeGuidance.targetLabel || "guide"} <ArrowUpRight size={11} /></button>}
    </div>}
    {knowledgeSources.length > 0 && <section className="mt-3 space-y-2" aria-label="Published WeCollab guidance used"><p className="flex items-center gap-1.5 text-[12px] font-extrabold uppercase tracking-wide text-[#776398]"><BookOpen size={11} /> WeCollab guidance</p>{knowledgeSources.map((source) => <article key={source.id} className="rounded-xl border border-[#e9e2f0] bg-[#fbf9fd] p-2.5"><div className="flex flex-wrap items-center gap-1.5"><span className="rounded-full bg-[#f1edf8] px-2 py-0.5 text-[11px] font-bold uppercase text-[#66558f]">{source.kind === "tutorial" ? "Guide" : "Playbook"}</span><span className="text-[12px] font-bold text-[#49415f]">{source.title}</span><span className="ml-auto text-[11px] text-[#9690a4]">v{source.version}</span></div>{source.summary && <p className="mt-1.5 text-[12px] leading-4 text-[#77718f]">{source.summary}</p>}{source.kind === "tutorial" && source.steps.length > 0 && <ol className="mt-2 space-y-1.5">{source.steps.slice(0, 5).map((step, index) => { const Icon = KNOWLEDGE_ICON_COMPONENTS[step.icon as keyof typeof KNOWLEDGE_ICON_COMPONENTS] || CircleHelp; return <li key={`${source.id}-${index}`} className="flex items-start gap-2 rounded-lg bg-white px-2 py-1.5"><span className="mt-0.5 text-[#7968ad]"><Icon size={11} /></span><span className="min-w-0 flex-1 text-[12px] leading-4 text-[#6f687e]"><strong className="text-[#514786]">{step.title}</strong>{step.body ? ` · ${step.body}` : ""}</span>{step.path.startsWith("/") && !step.path.startsWith("//") && <button type="button" onClick={() => onOpenKnowledgePath?.(step.path)} className="shrink-0 text-[11px] font-bold text-[#66558f] hover:underline">Open</button>}</li> })}</ol>}</article>)}</section>}
    {brandSendContactPicker && !selectorResolved && <BrandSendContactPicker metadata={brandSendContactPicker} disabled={actionDisabled || !textChoicePending} sourceMessageId={message.id} onSelect={onChooseBrandContacts} />}
    {textChoice && !selectorResolved && <TextChoicePicker metadata={textChoice} disabled={demoTextChoicePreview ? !textChoicePending : actionDisabled || !textChoicePending} pending={textChoicePending} onChoose={(option) => onChooseTextChoice?.(option, message.id)} />}
    {message.metadata?.kind === "brand_email_sent" && <section className="mt-3 rounded-xl border border-emerald-100 bg-emerald-50/70 p-2.5"><p className="text-[11px] font-extrabold text-emerald-800">Email sent · {message.metadata.brandName}{Number(message.metadata.sentCount || 1) > 1 ? ` · ${message.metadata.sentCount} contacts` : ""}</p><p className="mt-1 text-[12px] leading-4 text-emerald-800/75">{message.metadata.internal ? "Delivered through the internal WeCollab inbox; no external email provider or Creator email credits were used." : "Sent through your existing brand outreach service and recorded in your inbox."}</p></section>}
    {message.metadata?.kind === "brand_email_batch_sent" && <section className="mt-3 rounded-xl border border-emerald-100 bg-emerald-50/70 p-3">
      <div className="flex items-center gap-2"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-white text-emerald-700"><Check size={14} strokeWidth={3} /></span><p className="text-[12px] font-extrabold text-emerald-800">{message.metadata.sentCount || 0} {message.metadata.sentCount === 1 ? "email" : "emails"} sent · {message.metadata.sentBrands?.filter((brand) => brand.sentCount > 0).length || 0} {message.metadata.sentBrands?.filter((brand) => brand.sentCount > 0).length === 1 ? "brand" : "brands"}</p></div>
      <div className="mt-2 grid grid-cols-3 gap-1.5 text-center"><div className="rounded-lg bg-white/80 px-2 py-1.5"><strong className="block text-[12px] text-emerald-800">{message.metadata.sentCount || 0}</strong><span className="text-[10px] text-emerald-800/70">sent</span></div><div className="rounded-lg bg-white/80 px-2 py-1.5"><strong className="block text-[12px] text-amber-700">{message.metadata.skippedCount || 0}</strong><span className="text-[10px] text-amber-800/70">skipped</span></div><div className="rounded-lg bg-white/80 px-2 py-1.5"><strong className="block text-[12px] text-rose-700">{message.metadata.failedCount || 0}</strong><span className="text-[10px] text-rose-800/70">failed</span></div></div>
      {!!message.metadata.sentBrands?.length && <ul className="mt-2 space-y-1">{message.metadata.sentBrands.map((brand, index) => <li key={`${brand.brandName}-${index}`} className="flex flex-wrap items-center justify-between gap-1 rounded-lg bg-white/70 px-2.5 py-1.5 text-[11px]"><span className="font-semibold text-emerald-900">{brand.brandName}</span><span className="text-emerald-800/75">{brand.sentCount} sent{brand.skippedCount ? ` · ${brand.skippedCount} skipped` : ""}{brand.failedCount ? ` · ${brand.failedCount} failed` : ""}</span></li>)}</ul>}
    </section>}
    {creatorTemplates && <CreatorTemplateList metadata={creatorTemplates} disabled={demoTemplatePreview ? false : actionDisabled} onChoose={onChooseTemplate} />}
    {templateDetail && <CreatorTemplateDetail template={templateDetail} disabled={demoTemplatePreview ? false : actionDisabled} onChoose={onChooseTemplate} />}
    {templateChange && <CreatorTemplateChange pending={templateChange} disabled={demoTemplatePreview ? false : usernameActionDisabled} onDecide={onDecideUsername} />}
    {templateQuota && <TemplateQuotaCard metadata={templateQuota} />}
    {inboxIndex && <section className="mt-3 rounded-xl border border-[#e9e4f0] bg-[#fcfbfe] p-2.5"><div className="flex items-start gap-2"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-[#f0ebf8] text-[#66558f]"><Database size={13} /></span><div className="min-w-0 flex-1"><p className="text-[12px] font-extrabold text-[#514786]">Inbox search index</p><p className="mt-1 text-[12px] leading-4 text-[#77718f]">{inboxIndex.analyzedCount || 0} new message analyses · {inboxIndex.embeddedCount || 0} embeddings{inboxIndex.semanticReady ? " · semantic ready" : " · text search ready"}</p>{inboxIndex.moreAvailable && <button type="button" disabled={!onIndexNext || actionDisabled} onClick={onIndexNext} className="mt-2 h-7 rounded-full gradient-brand px-3 text-[12px] font-bold text-white disabled:opacity-50">Index next batch</button>}</div></div></section>}
    {inboxReplyReview && <InboxReplyReviewCard metadata={inboxReplyReview} disabled={actionDisabled} onOpen={onOpenInboxConversation} />}
    {inboxMatches.length > 0 && !selectorResolved && <InboxConversationResults results={inboxMatches} capabilities={message.metadata?.capabilities} selectionOperation={String(message.metadata?.selectionOperation || "read")} selectionRequestPrompt={String(message.metadata?.requestPrompt || "")} disabled={actionDisabled || !textChoicePending} pendingSelectionId={pendingInboxSelectionId} sourceMessageId={message.id} current={textChoicePending} onSelect={onSelectInboxConversation} onOpen={onOpenInboxConversation} />}
    {inboxPicker && !selectorResolved && <InboxConversationResults results={inboxPicker.results || []} capabilities={inboxPicker.capabilities} pickerPrompt={inboxPicker.requestPrompt} pickerOperation={String(inboxPicker.operation || "read")} disabled={actionDisabled || !textChoicePending} pendingSelectionId={pendingInboxSelectionId} sourceMessageId={message.id} current={textChoicePending} onSelect={onSelectInboxConversation} onOpen={onOpenInboxConversation} />}
    {inboxCategoriesPicker && !selectorResolved && <InboxCategoryPicker metadata={inboxCategoriesPicker} disabled={actionDisabled || !textChoicePending} sourceMessageId={message.id} onChoose={onChooseInboxCategory} onCreate={onCreateInboxCategory} />}
    {inboxThread && !selectorResolved && <InboxThreadPreview metadata={inboxThread} disabled={actionDisabled || !textChoicePending} sourceMessageId={message.id} onOpen={onOpenInboxConversation} onSelect={(id, operation, prompt, sourceMessageId) => onSelectInboxConversation?.(id, operation, prompt || String(message.metadata?.requestPrompt || ""), sourceMessageId, String(inboxThread.subject || "Inbox conversation"))} />}
    {inboxClarification && <InboxClarificationCard metadata={inboxClarification} disabled={actionDisabled} onOpen={onOpenInboxConversation} />}
    {inboxAction && <InboxActionCard metadata={inboxAction} disabled={actionDisabled || usernameActionDisabled} onDecide={onDecideUsername} />}
    {featuredWorkPicker && <FeaturedWorkActionPicker metadata={featuredWorkPicker} disabled={demoFeaturedWorkPreview ? false : actionDisabled} demoInteractive={demoFeaturedWorkPreview} onChoose={onChooseFeaturedWorkAction} />}
    {demoFeaturedWorkPreview && demoNotice && <p role="status" className="mt-2 rounded-lg border border-emerald-100 bg-emerald-50 px-2.5 py-2 text-[12px] leading-4 text-emerald-800">{demoNotice}</p>}
    {profilePhotoActions && <ProfilePhotoActions hasPhoto={profilePhotoHasPhoto} photoUrl={profilePhotoUrl} busy={profilePhotoBusy} notice={profilePhotoNotice} onUpload={onUploadProfilePhoto} onRemove={onRemoveProfilePhoto} />}
    {profileBannerPicker && <ProfileBannerPicker metadata={profileBannerPicker} busyId={bannerBusyId} notice={bannerNotice} onChoose={onChooseProfileBanner} />}
    {pendingUsername && <section className="mt-3 rounded-xl border border-[#e6dcef] bg-[#faf8fd] p-2.5"><p className="text-[12px] font-extrabold text-[#514786]">Confirm WeCollably email change</p><p className="mt-1 text-[12px] leading-4 text-[#665f78]">{pendingUsername.currentUsername}@{pendingUsername.domain || "wecollably.com"} <ArrowUpRight size={9} className="inline" /> {pendingUsername.requestedUsername}@{pendingUsername.domain || "wecollably.com"}</p><p className="mt-1 text-[11px] leading-4 text-[#89839a]">Uses one of your two self-service changes. Your previous address remains reserved. Login and recovery email stay the same.</p>{pendingUsername.status === "pending" ? <div className="mt-2 flex gap-2"><button type="button" disabled={usernameActionDisabled} onClick={() => onDecideUsername?.(pendingUsername.actionId, "confirm")} className="h-7 rounded-full gradient-brand px-3 text-[12px] font-bold text-white disabled:opacity-50">Confirm change</button><button type="button" disabled={usernameActionDisabled} onClick={() => onDecideUsername?.(pendingUsername.actionId, "cancel")} className="h-7 rounded-full border border-[#e7e2ef] bg-white px-3 text-[12px] font-bold text-[#716a83] disabled:opacity-50">Cancel</button><span className="self-center text-[11px] text-[#a39bae]">Expires {dateLabel(pendingUsername.expiresAt)}</span></div> : <p className="mt-2 text-[12px] font-bold text-emerald-700">{pendingUsername.status === "confirmed" ? "Change confirmed" : pendingUsername.status === "cancelled" ? "Change cancelled" : pendingUsername.status === "conflict" ? "That username became unavailable" : "Confirmation expired"}</p>}</section>}
    {pendingSupportCode && <section className="mt-3 rounded-xl border border-[#e6dcef] bg-[#faf8fd] p-2.5"><p className="text-[12px] font-extrabold text-[#514786]">Confirm Creator Support change</p><p className="mt-1 text-[12px] leading-4 text-[#665f78]">{pendingSupportCode.requestedOwnerName || "Creator"} · code <strong>{pendingSupportCode.requestedCode}</strong></p><p className="mt-1 text-[11px] leading-4 text-[#89839a]">The new attribution applies to future qualifying payments. Existing confirmed payment records stay with their original creator.</p>{pendingSupportCode.status === "pending" ? <div className="mt-2 flex gap-2"><button type="button" disabled={usernameActionDisabled} onClick={() => onDecideUsername?.(pendingSupportCode.actionId, "confirm")} className="h-7 rounded-full gradient-brand px-3 text-[12px] font-bold text-white disabled:opacity-50">Confirm change</button><button type="button" disabled={usernameActionDisabled} onClick={() => onDecideUsername?.(pendingSupportCode.actionId, "cancel")} className="h-7 rounded-full border border-[#e7e2ef] bg-white px-3 text-[12px] font-bold text-[#716a83] disabled:opacity-50">Cancel</button><span className="self-center text-[11px] text-[#a39bae]">Expires {dateLabel(pendingSupportCode.expiresAt)}</span></div> : <p className="mt-2 text-[12px] font-bold text-emerald-700">{pendingSupportCode.status === "confirmed" ? "Support updated" : pendingSupportCode.status === "cancelled" ? "Change cancelled" : pendingSupportCode.status === "conflict" ? "That code is no longer available" : "Confirmation expired"}</p>}</section>}
    {brandResults.length > 0 && <div className="mt-3 space-y-2">{brandResults.slice(0, visibleBrandResultCount).map((brand) => <article key={brand.id} className="rounded-xl border border-[#e9e4f0] bg-[#fcfbfe] p-2.5"><div className="flex items-start gap-2"><div className="min-w-0 flex-1"><div className="flex items-center gap-2"><h4 className="text-[12px] font-extrabold text-[#413a55]">{brand.name}</h4>{brand.relevanceScore != null && <span title={`Based on creator profile match and WeCollab platform history (${brand.platformEvidenceConfidence || "limited"} evidence)`} className="rounded-full bg-[#f1edf8] px-2 py-0.5 text-[9px] font-bold text-[#66558f]">{brand.relevanceScore} match</span>}</div>{brand.matchedTerms?.length ? <p className="mt-1 text-[12px] leading-4 text-[#77718f]">Matched search terms: {brand.matchedTerms.join(" · ")}{brand.tags.length ? ` · ${brand.tags.join(" · ")}` : ""}</p> : brand.tags.length ? <p className="mt-1 text-[12px] leading-4 text-[#77718f]">{brand.tags.join(" · ")}</p> : null}{brand.description && <p className="mt-1 line-clamp-2 text-[12px] leading-4 text-[#89839a]">{brand.description}</p>}{brand.platformSignals?.length ? <p className="mt-1 text-[10px] leading-4 text-[#77718f]">WeCollab signals: {brand.platformSignals.join(" · ")}</p> : null}<p className="mt-1.5 text-[11px] font-semibold text-[#9690a4]">{brand.eligibleContactCount} eligible contact{brand.eligibleContactCount === 1 ? "" : "s"}{brand.replyRate == null ? "" : ` · ${brand.replyRate}% ${brand.estimatedHumanReplyRate == null ? "reply rate" : "estimated human reply rate"}`}</p></div></div><div className="mt-2 flex flex-wrap gap-2"><button type="button" disabled={actionDisabled || brandComposerLoadingId === brand.id} onClick={() => onStartBrandOutreach?.(brand)} className="inline-flex h-7 items-center gap-1 rounded-full border border-[#e5deef] bg-white px-2.5 text-[12px] font-bold text-[#5e51a8] shadow-sm hover:bg-[#f8f5fc] disabled:opacity-50">{brandComposerLoadingId === brand.id ? <LoaderCircle size={10} className="animate-spin" /> : <Mail size={10} />} Contact this brand</button><button type="button" disabled={actionDisabled || !brandPitchDraftEnabled} title={!brandPitchDraftEnabled ? "AI pitch drafts are disabled in Manager settings" : "Create an AI pitch draft"} onClick={() => onDraftPitch?.(brand)} className="inline-flex h-7 items-center gap-1 rounded-full gradient-brand px-2.5 text-[12px] font-bold text-white shadow-sm hover:brightness-105 disabled:opacity-50"><Sparkles size={10} /> Create AI pitch draft</button></div></article>)}{brandResults.length > visibleBrandResultCount && <div className="flex items-center justify-between gap-2 rounded-xl border border-[#e9e4f0] bg-white px-3 py-2"><p className="text-[11px] text-[#77718f]">Showing {visibleBrandResultCount} of {totalBrandResultCount} brands</p><button type="button" onClick={() => setVisibleBrandResultCount((current) => Math.min(brandResults.length, current + 5))} className="shrink-0 text-[11px] font-bold text-[#5e51a8] hover:underline">Show 5 more</button></div>}{totalBrandResultCount > brandResults.length && <p className="px-1 text-[10px] leading-4 text-[#89839a]">The full result set is kept for a confirmed “send to all” flow. To review additional brand cards, narrow the search or ask for a smaller named batch.</p>}</div>}
    {message.metadata?.kind === "email_draft_created" && message.metadata.draftId && <div className="mt-3 rounded-xl border border-emerald-100 bg-emerald-50/70 p-2.5"><p className="text-[11px] font-bold text-emerald-800">Draft ready · {message.metadata.brandName}</p>{message.metadata.subject && <p className="mt-1 truncate text-[12px] text-emerald-800/80">{message.metadata.subject}</p>}<p className="mt-1 text-[12px] leading-4 text-emerald-800/75">No contact is preselected. Review the copy, choose recipients, and set attachments or follow-ups.</p><button type="button" disabled={!!brandComposerLoadingId} onClick={() => onOpenDraft?.(String(message.metadata?.draftId))} className="mt-2 inline-flex h-7 items-center gap-1 rounded-full bg-white px-2.5 text-[12px] font-bold text-[#5e51a8] shadow-sm hover:bg-[#faf8fd] disabled:opacity-50">{brandComposerLoadingId === String(message.metadata.draftId) ? <LoaderCircle size={10} className="animate-spin" /> : <Mail size={10} />} Review email and finish setup <ArrowUpRight size={10} /></button></div>}
    {brandDraftBatch.length > 1 && <div className="mt-3 rounded-xl border border-emerald-100 bg-emerald-50/70 p-2.5"><p className="text-[11px] font-bold text-emerald-800">{brandDraftBatch.length} unsent pitch drafts</p><p className="mt-1 text-[12px] leading-4 text-emerald-800/75">No contacts are preselected. Review each draft and choose recipients before sending.</p><div className="mt-2 grid gap-1.5">{brandDraftBatch.map((draft: any) => <button key={String(draft.draftId)} type="button" disabled={!!brandComposerLoadingId} onClick={() => onOpenDraft?.(String(draft.draftId))} className="inline-flex min-h-7 items-center justify-between gap-2 rounded-lg bg-white px-2.5 py-1.5 text-left text-[11px] font-bold text-[#5e51a8] shadow-sm hover:bg-[#faf8fd] disabled:opacity-50"><span className="min-w-0 truncate">{String(draft.brandName || "Brand")}{draft.subject ? ` · ${String(draft.subject)}` : ""}</span>{brandComposerLoadingId === String(draft.draftId) ? <LoaderCircle size={10} className="shrink-0 animate-spin" /> : <Mail size={10} className="shrink-0" />}</button>)}</div></div>}
    {message.metadata?.kind === "profile_updated" && <div className="mt-2 rounded-lg bg-emerald-50 px-2.5 py-2 text-[12px] font-semibold text-emerald-800">Updated: {(message.metadata.fields || []).join(", ")}</div>}
    {bioDraft && <section className="mt-3 rounded-xl border border-[#e5dcef] bg-[#faf8fd] p-2.5"><p className="text-[12px] font-extrabold text-[#514786]">Bio draft · review before applying</p><p className="mt-1.5 whitespace-pre-wrap text-[11px] leading-4 text-[#514a66]">{bioDraft}</p><button type="button" disabled={actionDisabled} onClick={() => onApplyBioDraft?.(bioDraft)} className="mt-2 inline-flex h-7 items-center gap-1 rounded-full gradient-brand px-3 text-[12px] font-bold text-white disabled:opacity-50"><Check size={10} /> Use this bio</button></section>}
    {execution?.id && <ExecutionTeamTrace
      steps={execution.steps || []}
      status={execution.status}
      feedback={feedback}
      feedbackSaving={feedbackSaving}
      feedbackStatus={feedbackStatus}
      feedbackEnabled={canSubmitFeedback}
      onFeedback={(outcome) => void saveFeedback(outcome)}
    />}
  </div></div>
}

function InboxReplyReviewCard({ metadata, disabled, onOpen }: { metadata: NonNullable<ChatMessage["metadata"]>; disabled: boolean; onOpen?: (conversationId: string) => void }) {
  const sent = metadata.state === "auto_replied"
  const conversationId = String(metadata.conversationId || "")
  return <section className={"mt-3 rounded-xl border p-2.5 " + (sent ? "border-emerald-100 bg-emerald-50/70" : "border-amber-200 bg-amber-50/70")}>
    <div className="flex items-start gap-2">
      <span className={"grid h-7 w-7 shrink-0 place-items-center rounded-lg " + (sent ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700")}><Mail size={12} /></span>
      <div className="min-w-0 flex-1">
        <p className={"text-[12px] font-extrabold " + (sent ? "text-emerald-800" : "text-amber-900")}>{sent ? "Safe PR reply sent" : "Your decision needed"}</p>
        {metadata.subject && <p className="mt-0.5 truncate text-[12px] font-semibold text-[#514a66]">{metadata.subject}</p>}
        <p className="mt-1 text-[12px] leading-4 text-[#77718f]">{metadata.summary || (sent ? "A fixed acknowledgement was sent after the safety checks passed." : "No reply was sent. Open the thread to review and respond.")}</p>
      </div>
    </div>
    {conversationId && <button type="button" disabled={disabled} onClick={() => onOpen?.(conversationId)} className="mt-2 inline-flex h-7 items-center gap-1 rounded-full border border-[#e4ddee] bg-white px-2.5 text-[12px] font-bold text-[#5e51a8] disabled:opacity-50">Open inbox conversation <ArrowUpRight size={9} /></button>}
  </section>
}

type InboxCapabilities = NonNullable<ChatMessage["metadata"]>["capabilities"]
type InboxResult = NonNullable<NonNullable<ChatMessage["metadata"]>["results"]>[number]

function InboxConversationResults({ results, capabilities, pickerPrompt, pickerOperation, selectionOperation, selectionRequestPrompt, disabled, sourceMessageId, pendingSelectionId, current, onSelect, onOpen }: {
  results: InboxResult[]
  capabilities?: InboxCapabilities
  pickerPrompt?: string
  pickerOperation?: string
  selectionOperation?: string
  selectionRequestPrompt?: string
  disabled: boolean
  sourceMessageId?: string
  pendingSelectionId?: string | null
  current: boolean
  onSelect?: (conversationId: string, operation: string, requestPrompt?: string, sourceMessageId?: string, subject?: string) => void
  onOpen?: (conversationId: string) => void
}) {
  const picker = Boolean(pickerPrompt)
  return <section className="mt-3 space-y-2" aria-label={picker ? "Select an inbox conversation" : "Inbox search results"}>
    {!current && <p className="text-[11px] leading-4 text-[#9690a4]">This selection is no longer active. Continue in the conversation below.</p>}
    {results.map((result) => {
      const selected = pendingSelectionId === result.conversationId
      const select = (operation: string, requestPrompt?: string) => onSelect?.(result.conversationId, operation, requestPrompt || selectionRequestPrompt, sourceMessageId, result.subject || "Inbox conversation")
      return <article key={result.conversationId} className={`rounded-xl border p-2.5 transition ${selected ? "border-[#a78aca] bg-[#f5effb] ring-1 ring-[#d9c8ea]" : "border-[#e9e4f0] bg-[#fcfbfe]"}`}>
      <button type="button" disabled={disabled || selected} onClick={() => picker
        ? select(pickerOperation || "read", pickerPrompt)
        : select(selectionOperation || "read")}
        className="block w-full text-left disabled:opacity-50">
        <span className="flex items-start justify-between gap-2"><span className="min-w-0 truncate text-[11px] font-extrabold text-[#413a55]">{result.subject || "(no subject)"}</span><span className="shrink-0 text-[11px] font-medium text-[#9690a4]">{dateLabel(result.receivedAt)}</span></span>
        <span className="mt-1 block line-clamp-2 text-[12px] leading-4 text-[#77718f]">{result.summary}</span>
        <span className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-[#827b92]">
          <span className="rounded-full bg-[#f0ebf8] px-1.5 py-0.5">{result.category || result.intent.replace(/_/g, " ")}</span>
          <span className="rounded-full bg-white px-1.5 py-0.5">{result.intent === "sent" ? "Sent" : result.intent === "received" ? "Received" : result.intent.replace(/_/g, " ")}</span>
          {result.status && <span className="rounded-full bg-white px-1.5 py-0.5">{result.status === "trash" ? "Trash" : result.status === "archived" ? "Archived" : "Inbox"}</span>}
          {result.unreadCount ? <span className="rounded-full bg-violet-50 px-1.5 py-0.5 text-violet-700">{result.unreadCount} unread</span> : null}
          {result.hasAttachments && <span className="inline-flex items-center gap-1"><Paperclip size={8} />Attachment</span>}
          {result.relevance != null && <span>Relevance {result.relevance}</span>}
        </span>
      </button>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {picker
          ? <button type="button" disabled={disabled || selected} onClick={() => select(pickerOperation || "read", pickerPrompt)} className="inline-flex h-7 items-center gap-1.5 rounded-full gradient-brand px-2.5 text-[12px] font-bold text-white disabled:opacity-55">{selected ? <><LoaderCircle size={11} className="animate-spin" /> Continuing…</> : "Select this conversation"}</button>
          : <>
            {result.status !== "trash" && <button type="button" disabled={disabled || selected} onClick={() => select("reply")} className="inline-flex h-7 items-center gap-1 rounded-full border border-[#e4ddee] bg-white px-2.5 text-[12px] font-bold text-[#5e51a8] disabled:opacity-50"><Mail size={9} /> Reply</button>}
            {capabilities?.categorize && <button type="button" disabled={disabled || selected} onClick={() => select("categorize")} className="h-7 rounded-full border border-[#e4ddee] bg-white px-2.5 text-[12px] font-bold text-[#5e51a8] disabled:opacity-50">Categorize</button>}
            {result.status === "trash"
              ? <>
                {capabilities?.archive && <button type="button" disabled={disabled || selected} onClick={() => select("restore")} className="h-7 rounded-full border border-[#e4ddee] bg-white px-2.5 text-[12px] font-bold text-[#5e51a8] disabled:opacity-50">Restore</button>}
                {capabilities?.permanentlyDelete && <button type="button" disabled={disabled || selected} onClick={() => select("delete_permanently")} className="h-7 rounded-full border border-rose-200 bg-white px-2.5 text-[12px] font-bold text-rose-700 disabled:opacity-50">Delete permanently</button>}
              </>
              : <>
                {result.status === "archived" && capabilities?.archive && <button type="button" disabled={disabled || selected} onClick={() => select("unarchive")} className="h-7 rounded-full border border-[#e4ddee] bg-white px-2.5 text-[12px] font-bold text-[#5e51a8] disabled:opacity-50">Move to Inbox</button>}
                {capabilities?.archive && result.status !== "archived" && <button type="button" disabled={disabled || selected} onClick={() => select("archive")} className="h-7 rounded-full border border-[#e4ddee] bg-white px-2.5 text-[12px] font-bold text-[#5e51a8] disabled:opacity-50">Archive</button>}
                {capabilities?.trash && <button type="button" disabled={disabled || selected} onClick={() => select("trash")} className="h-7 rounded-full border border-rose-100 bg-white px-2.5 text-[12px] font-bold text-rose-700 disabled:opacity-50">Trash</button>}
              </>}
            <button type="button" disabled={disabled} onClick={() => onOpen?.(result.conversationId)} className="ml-auto h-7 rounded-full px-2.5 text-[12px] font-semibold text-[#8a8299] hover:bg-white disabled:opacity-50">Open inbox</button>
          </>}
      </div>
    </article>})}
    {!results.length && <p className="rounded-lg bg-white px-3 py-2 text-[12px] text-[#827b92]">No matching conversations.</p>}
    {picker && pickerOperation === "categorize" && <p className="px-1 text-[11px] leading-4 text-[#9690a4]">Select the conversation first; then choose an existing category.</p>}
  </section>
}

function InboxCategoryPicker({ metadata, disabled, sourceMessageId, onChoose, onCreate }: {
  metadata: NonNullable<ChatMessage["metadata"]>
  disabled: boolean
  sourceMessageId?: string
  onChoose?: (conversationId: string, categoryName: string, sourceMessageId?: string) => void
  onCreate?: (name: string) => void
}) {
  const [newName, setNewName] = useState("")
  const conversationId = String(metadata.conversationId || "")
  const categories = metadata.categories || []
  return <section className="mt-3 rounded-xl border border-[#e9e4f0] bg-[#fcfbfe] p-2.5">
    <p className="text-[12px] font-extrabold text-[#514786]">Choose an inbox category</p>
    {categories.length ? <div className="mt-2 flex flex-wrap gap-1.5">{categories.map((category) => <button key={category.id} type="button" disabled={disabled} onClick={() => onChoose?.(conversationId, category.name, sourceMessageId)} className="inline-flex h-7 items-center gap-1.5 rounded-full border border-[#e4ddee] bg-white px-2.5 text-[12px] font-bold text-[#5e51a8] disabled:opacity-50"><span className="h-2 w-2 rounded-full" style={{ backgroundColor: category.color }} />{category.name}</button>)}</div> : <p className="mt-1 text-[12px] text-[#827b92]">There are no saved categories yet.</p>}
    <form className="mt-3 flex gap-1.5" onSubmit={(event) => { event.preventDefault(); if (disabled) return; onCreate?.(newName); setNewName("") }}>
      <input value={newName} onChange={(event) => setNewName(event.target.value)} maxLength={40} disabled={disabled} placeholder="Create a category" className="h-8 min-w-0 flex-1 rounded-lg border border-[#e5dfec] bg-white px-2 text-[12px] text-[#514a66] outline-none focus:border-[#b5a6ce] disabled:bg-[#f5f3f8] disabled:opacity-60" />
      <button type="submit" disabled={disabled || newName.trim().length < 2} className="h-8 rounded-lg gradient-brand px-2.5 text-[12px] font-bold text-white disabled:opacity-50">Create</button>
    </form>
  </section>
}

function InboxThreadPreview({ metadata, disabled, sourceMessageId, onOpen, onSelect }: {
  metadata: NonNullable<ChatMessage["metadata"]>
  disabled: boolean
  sourceMessageId?: string
  onOpen?: (conversationId: string) => void
  onSelect?: (conversationId: string, operation: string, requestPrompt?: string, sourceMessageId?: string) => void
}) {
  const conversationId = String(metadata.conversationId || "")
  return <section className="mt-3 rounded-xl border border-[#e9e4f0] bg-[#fcfbfe] p-2.5">
    <div className="flex items-center justify-between gap-2"><p className="min-w-0 truncate text-[11px] font-extrabold text-[#413a55]">{metadata.subject || "Inbox conversation"}</p><span className="shrink-0 rounded-full bg-[#f0ebf8] px-2 py-0.5 text-[11px] font-bold text-[#66558f]">Recent messages</span></div>
    <div className="mt-2 space-y-2">{(metadata.messages || []).map((item, index) => <div key={index} className={"max-w-[92%] rounded-xl px-2.5 py-2 " + (item.direction === "outbound" ? "ml-auto bg-[#eee9f7] text-[#514a66]" : "bg-white text-[#514a66]")}><p className="mb-1 text-[11px] font-bold uppercase tracking-wide text-[#8c839d]">{item.direction === "outbound" ? "You sent" : "Received"} · {dateLabel(item.createdAt)}</p><p className="whitespace-pre-wrap break-words text-[12px] leading-4">{item.body}</p>{item.attachmentCount > 0 && <span className="mt-1 inline-flex items-center gap-1 text-[11px] text-[#827b92]"><Paperclip size={8} />{item.attachmentCount} attachment(s)</span>}</div>)}</div>
    <div className="mt-2 flex flex-wrap gap-1.5"><button type="button" disabled={disabled} onClick={() => onSelect?.(conversationId, "reply", undefined, sourceMessageId)} className="inline-flex h-7 items-center gap-1 rounded-full gradient-brand px-2.5 text-[12px] font-bold text-white disabled:opacity-50"><Mail size={9} /> Draft a reply</button><button type="button" disabled={disabled} onClick={() => onOpen?.(conversationId)} className="h-7 rounded-full border border-[#e4ddee] bg-white px-2.5 text-[12px] font-bold text-[#5e51a8] disabled:opacity-50">Open full conversation</button></div>
    {!metadata.capabilities?.reply && <p className="mt-1 text-[11px] text-[#89839a]">You can prepare a draft; enable reply sending in Manager settings to send it.</p>}
  </section>
}

function InboxClarificationCard({ metadata, disabled, onOpen }: {
  metadata: NonNullable<ChatMessage["metadata"]>
  disabled: boolean
  onOpen?: (conversationId: string) => void
}) {
  const isReply = metadata.kind === "inbox_reply_clarification"
  const conversationId = String(metadata.conversationId || "")
  return <section className="mt-3 flex items-center gap-2 rounded-xl border border-[#e9e4f0] bg-[#fcfbfe] px-2.5 py-2">
    <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-[#f0ebf8] text-[#66558f]"><Mail size={12} /></span>
    <p className="min-w-0 flex-1 text-[12px] leading-4 text-[#77718f]">{isReply ? "Reply draft paused for your clarification. Answer in the chat to continue; nothing has been sent." : "New email paused for recipient details. Reply with one or more email addresses; nothing has been sent."}</p>
    {isReply && conversationId && <button type="button" disabled={disabled} onClick={() => onOpen?.(conversationId)} className="shrink-0 rounded-full border border-[#e4ddee] bg-white px-2.5 py-1.5 text-[11px] font-bold text-[#5e51a8] disabled:opacity-50">Open thread</button>}
  </section>
}

function InboxActionCard({ metadata, disabled, onDecide }: {
  metadata: NonNullable<ChatMessage["metadata"]>
  disabled: boolean
  onDecide?: (actionId: string, decision: "confirm" | "cancel", payload?: { subject?: string; html?: string; text?: string; recipientEmails?: string[]; attachments?: ReplyAttachment[] }) => void
}) {
  const draft = metadata.inboxDraft
  const operation = String(metadata.operation || "")
  const pending = metadata.pendingAction
  const [subject, setSubject] = useState(draft?.subject || "")
  const [html, setHtml] = useState(draft?.html || (draft?.text ? "<p>" + escapeHtmlForEmail(draft.text).replace(/\n/g, "<br>") + "</p>" : "<p></p>"))
  const [recipients, setRecipients] = useState<string[]>(draft?.recipients || [])
  const [recipientInput, setRecipientInput] = useState("")
  const [attachments, setAttachments] = useState<ReplyAttachment[]>([])
  const [attachmentBytes, setAttachmentBytes] = useState(0)
  const [notice, setNotice] = useState("")
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "failed">("idle")
  const fileInput = useRef<HTMLInputElement>(null)
  const terminal = ["confirmed", "cancelled", "expired", "failed", "conflict"].includes(String(pending?.status || ""))

  useEffect(() => {
    setSubject(draft?.subject || "")
    setHtml(draft?.html || (draft?.text ? "<p>" + escapeHtmlForEmail(draft.text).replace(/\n/g, "<br>") + "</p>" : "<p></p>"))
    setRecipients(draft?.recipients || [])
    setAttachments([])
    setAttachmentBytes(0)
    setNotice("")
    setCopyStatus("idle")
  }, [pending?.actionId, draft?.subject, draft?.html, draft?.text, (draft?.recipients || []).join(",")])

  async function copyReply() {
    const text = htmlToClipboardText(html)
    if (!text) return
    try {
      await writeClipboardText(text)
      setCopyStatus("copied")
    } catch {
      setCopyStatus("failed")
    }
  }

  function addRecipientTokens(raw: string) {
    const tokens = raw.split(/[\s,;]+/).map((value) => value.trim().toLowerCase()).filter(Boolean)
    const valid = tokens.filter((value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))
    const invalid = tokens.filter((value) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))
    setNotice(invalid.length ? "Check this email address: " + invalid[0] : "")
    setRecipients((current) => Array.from(new Set([...current, ...valid])).slice(0, 20))
    setRecipientInput("")
  }

  async function addFiles(files: FileList | null) {
    if (!files?.length) return
    setNotice("")
    const available = Array.from(files).slice(0, Math.max(0, 5 - attachments.length))
    if (available.length < files.length) setNotice("A message can have up to five attachments.")
    const accepted: ReplyAttachment[] = []
    let bytes = attachmentBytes
    for (const file of available) {
      if (bytes + file.size > 10 * 1024 * 1024) { setNotice("Attachments must total 10 MB or less."); break }
      try {
        const content = await readFileAsBase64(file)
        accepted.push({ filename: file.name.slice(0, 180), content, contentType: file.type || "application/octet-stream" })
        bytes += file.size
      } catch { setNotice("Could not read " + file.name + ". Choose it again.") }
    }
    if (accepted.length) {
      setAttachments((current) => [...current, ...accepted].slice(0, 5))
      setAttachmentBytes(bytes)
    }
  }

  function removeAttachment(index: number) {
    const attachment = attachments[index]
    if (!attachment) return
    const approxBytes = Math.floor(attachment.content.length * 0.75)
    setAttachmentBytes((value) => Math.max(0, value - approxBytes))
    setAttachments((items) => items.filter((_, i) => i !== index))
  }

  const plainText = htmlToPlainText(html)
  const validRecipients = recipients.length > 0 && recipients.every((email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
  const isMessage = operation === "reply" || operation === "compose"
  const readyToSend = Boolean(pending?.actionId && pending.status === "pending" && metadata.canSend && !disabled && (!isMessage || (subject.trim() && plainText.trim() && (operation !== "compose" || validRecipients))))
  const actionLabel = operation === "reply" ? "Send reply"
    : operation === "compose" ? "Send email"
      : operation === "archive" ? "Archive conversation"
        : operation === "unarchive" ? "Move to Inbox"
        : operation === "trash" ? "Move to Trash"
          : operation === "restore" ? "Restore conversation"
            : operation === "delete_permanently" ? "Delete permanently"
              : operation === "categorize" ? "Apply " + (draft?.categoryName ? "“" + draft.categoryName + "”" : "category")
                : "Confirm inbox action"

  return <section className="mt-3 rounded-xl border border-[#ddd4eb] bg-[#faf8fd] p-2.5">
    <div className="flex items-start gap-2"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-[#efeaf6] text-[#66558f]"><Mail size={13} /></span><div className="min-w-0 flex-1"><p className="text-[12px] font-extrabold text-[#514786]">{operation === "reply" ? "Reply draft" : operation === "compose" ? "New email draft" : actionLabel}</p><p className="mt-0.5 text-[11px] leading-4 text-[#827b92]">{operation === "delete_permanently" ? "This permanently deletes the conversation and its messages. It must already be in Trash." : isMessage ? "Edit the message below. Sending uses your existing inbox limits and delivery checks." : "Review the selected conversation and confirm the inbox change."}</p></div></div>
    {isMessage && <div className="mt-2 space-y-2">
      {operation === "compose" && <div><label className="mb-1 block text-[11px] font-bold text-[#756d86]">To</label><div className="flex min-h-9 flex-wrap items-center gap-1 rounded-lg border border-[#e5dfec] bg-white p-1.5">{recipients.map((email) => <span key={email} className="inline-flex max-w-full items-center gap-1 rounded-full bg-[#f0ebf8] px-2 py-1 text-[11px] font-semibold text-[#5e51a8]">{email}<button type="button" disabled={disabled || terminal} onClick={() => setRecipients((items) => items.filter((item) => item !== email))} aria-label={"Remove " + email} className="text-[#89839a] hover:text-rose-600"><X size={9} /></button></span>)}<input value={recipientInput} onChange={(event) => setRecipientInput(event.target.value)} onKeyDown={(event) => { if (["Enter", ",", ";"].includes(event.key)) { event.preventDefault(); addRecipientTokens(recipientInput) } }} onBlur={() => recipientInput.trim() && addRecipientTokens(recipientInput)} disabled={disabled || terminal || recipients.length >= 20} placeholder={recipients.length ? "Add recipient and press Enter" : "Enter one or more email addresses"} className="min-w-[150px] flex-1 border-0 bg-transparent px-1 py-1 text-[12px] text-[#514a66] outline-none placeholder:text-[#aaa3b4]" /></div><p className="mt-1 text-[11px] text-[#9690a4]">Only the addresses you enter are used; multiple recipients are supported.</p></div>}
      <div><label className="mb-1 block text-[11px] font-bold text-[#756d86]">Subject</label><input value={subject} onChange={(event) => { setSubject(event.target.value); setCopyStatus("idle") }} maxLength={180} disabled={disabled || terminal} placeholder="Email subject" className="h-9 w-full rounded-lg border border-[#e5dfec] bg-white px-2.5 text-[12px] text-[#514a66] outline-none focus:border-[#b5a6ce] disabled:opacity-60" /></div>
      <div className={terminal ? "pointer-events-none opacity-70" : ""}><label className="mb-1 block text-[11px] font-bold text-[#756d86]">Message</label><SimpleEmailEditor value={html} onChange={(value) => { setHtml(value); setCopyStatus("idle") }} subject={subject} /></div>
      <input ref={fileInput} type="file" multiple className="hidden" onChange={(event) => { void addFiles(event.target.files); event.currentTarget.value = "" }} />
      <div className="flex flex-wrap items-center gap-1.5"><button type="button" disabled={disabled || terminal || attachments.length >= 5} onClick={() => fileInput.current?.click()} className="inline-flex h-7 items-center gap-1 rounded-full border border-[#e5dfec] bg-white px-2.5 text-[12px] font-bold text-[#5e51a8] disabled:opacity-50"><Paperclip size={9} />Attach files</button><span className="text-[11px] text-[#9690a4]">Up to 5 files · 10 MB total</span>{operation === "reply" && <button type="button" disabled={disabled || terminal || !plainText.trim()} onClick={() => void copyReply()} className="ml-auto inline-flex h-7 items-center gap-1 rounded-full border border-[#e5dfec] bg-white px-2.5 text-[12px] font-bold text-[#5e51a8] transition hover:border-[#c9bddb] hover:bg-[#f6f2fb] disabled:opacity-50" aria-label="Copy reply text"><Copy size={10} />{copyStatus === "copied" ? "Copied" : "Copy reply"}</button>}</div>
      {operation === "reply" && copyStatus === "failed" && <p role="status" className="text-[11px] text-rose-700">Could not copy the reply. Select and copy the text manually.</p>}
      {attachments.length > 0 && <div className="flex flex-wrap gap-1.5">{attachments.map((attachment, index) => <span key={attachment.filename + index} className="inline-flex max-w-full items-center gap-1 rounded-lg border border-[#e5dfec] bg-white px-2 py-1 text-[11px] text-[#716a83]"><Paperclip size={8} /><span className="max-w-[150px] truncate">{attachment.filename}</span><button type="button" disabled={disabled || terminal} onClick={() => removeAttachment(index)} aria-label={"Remove " + attachment.filename}><X size={8} /></button></span>)}</div>}
    </div>}
    {notice && <p role="status" className="mt-2 rounded-lg bg-amber-50 px-2 py-1.5 text-[11px] text-amber-800">{notice}</p>}
    {pending?.status === "pending" && metadata.autoSend && <p role="status" className="mt-2 text-[12px] font-semibold text-[#66558f]">Sending through the protected inbox route…</p>}
    {pending?.status === "pending" && !metadata.autoSend && <div className="mt-2 flex flex-wrap items-center gap-1.5">
      <button type="button" disabled={!readyToSend} onClick={() => pending.actionId && onDecide?.(pending.actionId, "confirm", isMessage ? { subject, html, text: plainText, ...(operation === "compose" ? { recipientEmails: recipients } : {}), attachments } : undefined)} className={"inline-flex h-7 items-center gap-1 rounded-full px-3 text-[12px] font-bold text-white disabled:opacity-45 " + (operation === "trash" || operation === "delete_permanently" ? "bg-rose-600 hover:bg-rose-700" : "gradient-brand")}>{isMessage ? <Send size={9} /> : <Check size={9} />}{actionLabel}</button>
      <button type="button" disabled={disabled} onClick={() => pending.actionId && onDecide?.(pending.actionId, "cancel")} className="h-7 rounded-full border border-[#e5dfec] bg-white px-3 text-[12px] font-bold text-[#716a83] disabled:opacity-50">Cancel</button>
      <span className="text-[11px] text-[#9690a4]">{pending.expiresAt ? "Expires " + dateLabel(pending.expiresAt) : "Confirm only when ready."}</span>
    </div>}
    {(!pending || pending.status === "pending") && !metadata.canSend && <p className="mt-2 rounded-lg border border-amber-100 bg-amber-50/70 px-2.5 py-2 text-[11px] leading-4 text-amber-800">This draft is not sent. Turn on the matching permission in Manager settings to send from chat.</p>}
    {pending && pending.status !== "pending" && <p className={"mt-2 rounded-lg px-2.5 py-2 text-[12px] font-semibold " + (pending.status === "confirmed" ? "bg-emerald-50 text-emerald-800" : pending.status === "failed" ? "bg-rose-50 text-rose-700" : "bg-white text-[#827b92]")}>{pending.status === "confirmed" ? (operation === "reply" || operation === "compose" ? "Message sent." : "Inbox action completed.") : pending.status === "cancelled" ? "Cancelled. No inbox changes were made." : pending.status === "failed" ? "The action could not be completed. No further changes were made." : pending.status === "expired" ? "This confirmation expired. Ask again to create a fresh action." : "This action is no longer available."}</p>}
  </section>
}

function escapeHtmlForEmail(value: string) {
  return String(value || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;")
}

function htmlToPlainText(value: string) {
  if (typeof DOMParser !== "undefined") return new DOMParser().parseFromString(value || "", "text/html").body.textContent?.replace(/\s+/g, " ").trim() || ""
  return String(value || "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim()
}

function htmlToClipboardText(value: string) {
  if (typeof DOMParser === "undefined") return String(value || "").replace(/<br\s*\/?\s*>/gi, "\n").replace(/<\/(?:p|div|li|h[1-6])\s*>/gi, "\n").replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim()
  const body = new DOMParser().parseFromString(value || "", "text/html").body
  body.querySelectorAll("br").forEach((element) => element.replaceWith(document.createTextNode("\n")))
  body.querySelectorAll("p, div, li, h1, h2, h3, h4, h5, h6, blockquote").forEach((element) => element.append(document.createTextNode("\n")))
  return (body.textContent || "").replace(/\u00a0/g, " ").replace(/[ \t]+\n/g, "\n").replace(/\n[ \t]+/g, "\n").replace(/\n{3,}/g, "\n\n").trim()
}

async function writeClipboardText(value: string) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value)
      return
    } catch {
      // Try the selection-based fallback for browsers where clipboard permission is unavailable.
    }
  }
  const textarea = document.createElement("textarea")
  textarea.value = value
  textarea.setAttribute("readonly", "")
  textarea.style.position = "fixed"
  textarea.style.left = "-9999px"
  textarea.style.top = "0"
  textarea.style.opacity = "0"
  document.body.appendChild(textarea)
  textarea.focus()
  textarea.select()
  textarea.setSelectionRange(0, textarea.value.length)
  const copied = document.execCommand("copy")
  textarea.remove()
  if (!copied) throw new Error("clipboard_copy_failed")
}

function readFileAsBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => { const encoded = String(reader.result || ""); const comma = encoded.indexOf(","); resolve(comma >= 0 ? encoded.slice(comma + 1) : encoded) }
    reader.onerror = () => reject(reader.error || new Error("file_read_failed"))
    reader.readAsDataURL(file)
  })
}

function TextChoicePicker({ metadata, disabled, pending, onChoose }: { metadata: NonNullable<ChatMessage["metadata"]>; disabled: boolean; pending: boolean; onChoose?: (option: { label: string; value: string }) => void }) {
  const choices = (metadata.choices || []).slice(0, 8)
  if (choices.length < 2) return null
  return <section className="mt-2 w-full divide-y divide-[#eeeaf4]">
      {choices.map((option, index) => <button key={`${option.value}-${index}`} type="button" disabled={disabled || !onChoose} onClick={() => onChoose?.(option)} className="group flex min-w-0 w-full items-start gap-2 rounded-lg px-2.5 py-2.5 text-left transition hover:bg-[#faf8fd] disabled:cursor-not-allowed disabled:opacity-50">
        <span className="mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full border border-[#d9d0e5] text-[#6b5a92] group-hover:border-[#9a87ba]"><span className="h-1.5 w-1.5 rounded-full bg-transparent group-hover:bg-[#9a87ba]" /></span>
        <span className="min-w-0 flex-1"><span className="block whitespace-normal break-words text-[12px] font-semibold leading-4 text-[#514a66]">{option.label}</span>{option.description && <span className="mt-0.5 block whitespace-normal break-words text-[12px] leading-4 text-[#77718f]">{option.description}</span>}</span>
      </button>)}
      {!pending && <p className="px-2.5 py-2 text-[11px] leading-4 text-[#9690a4]">This question is no longer active. Continue in the conversation below.</p>}
  </section>
}

function BrandSendContactPicker({ metadata, disabled, sourceMessageId, onSelect }: { metadata: NonNullable<ChatMessage["metadata"]>; disabled: boolean; sourceMessageId?: string; onSelect?: (selection: string[] | Array<{ brandId: string; emails: string[] }>, language: "pt" | "en", groupedBatch?: boolean, sourceMessageId?: string, responseLabel?: string) => void }) {
  const choices = metadata.choices || []
  const groups = metadata.brandGroups || []
  const [selected, setSelected] = useState<string[]>([])
  const [selectedByBrand, setSelectedByBrand] = useState<Record<string, string[]>>({})
  useEffect(() => {
    setSelected([])
    setSelectedByBrand({})
  }, [metadata.pendingActionId])
  const language = metadata.language === "pt" ? "pt" : "en"

  if (groups.length || (metadata.automaticBrands || []).length) {
    const allContactsSelected = metadata.allContactsSelected === true
    const selectedCount = allContactsSelected
      ? groups.reduce((total, group) => total + group.choices.length, 0)
      : Object.values(selectedByBrand).reduce((total, emails) => total + emails.length, 0)
    const automaticCount = (metadata.automaticBrands || []).length
    const sendCount = selectedCount + automaticCount
    const sendSelection = () => {
      const selection = groups.map((group) => ({
        brandId: group.brandId,
        emails: [...new Set(allContactsSelected ? group.choices.map((choice) => choice.value) : selectedByBrand[group.brandId] || [])],
      })).filter((group) => group.emails.length > 0)
      const brandNames = [...new Set([...selection.map((item) => groups.find((group) => group.brandId === item.brandId)?.brandName || ""), ...(metadata.automaticBrands || [])].filter(Boolean))]
      const responseLabel = language === "pt"
        ? `${sendCount} contato(s) selecionado(s)${brandNames.length ? ` · ${brandNames.slice(0, 3).join(", ")}${brandNames.length > 3 ? ` +${brandNames.length - 3}` : ""}` : ""}`
        : `${sendCount} contact(s) selected${brandNames.length ? ` · ${brandNames.slice(0, 3).join(", ")}${brandNames.length > 3 ? ` +${brandNames.length - 3}` : ""}` : ""}`
      onSelect?.(selection, language, true, sourceMessageId, responseLabel)
    }
    const allSelectedInPicker = groups.length > 0 && groups.every((group) => {
      const selectedForBrand = selectedByBrand[group.brandId] || []
      return group.choices.length > 0 && group.choices.every((choice) => selectedForBrand.includes(choice.value))
    })
    const toggleAllInPicker = () => setSelectedByBrand(allSelectedInPicker ? {} : Object.fromEntries(groups.map((group) => [group.brandId, group.choices.map((choice) => choice.value)])))
    return <section className="mt-3 rounded-xl border border-[#e8e2ef] bg-[#fcfbfe] p-3">
      <div className="mb-3 flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-[12px] font-extrabold text-[#514786]">{metadata.title || (language === "pt" ? "Escolha os contatos por marca" : "Choose contacts by brand")}</p>
          {metadata.hint && <p className="mt-1 text-[12px] leading-4 text-[#77718f]">{metadata.hint}</p>}
          {!allContactsSelected && <button type="button" disabled={disabled} onClick={toggleAllInPicker} className="mt-2 rounded-full border border-[#e5dfec] bg-white px-2.5 py-1 text-[11px] font-bold text-[#66558f] transition hover:bg-[#f7f3fc] disabled:opacity-50">{allSelectedInPicker ? (language === "pt" ? "Limpar seleção" : "Clear selection") : (language === "pt" ? "Selecionar todos os contatos elegíveis" : "Select all eligible contacts")}</button>}
        </div>
        <span className="shrink-0 rounded-full bg-[#f0ebf8] px-2 py-1 text-[11px] font-bold text-[#66558f]">
          {metadata.brandCount || groups.length} {language === "pt" ? "marcas" : "brands"}
        </span>
      </div>
      {!!metadata.unavailableBrandNames?.length && <p className="mb-2 rounded-lg border border-amber-100 bg-amber-50 px-2.5 py-2 text-[11px] leading-4 text-amber-800">{language === "pt" ? "Sem contato elegível e serão ignoradas: " : "No eligible contact and will be skipped: "}{metadata.unavailableBrandNames.join(", ")}</p>}
      {!!metadata.preparedMessages?.length && <div className="mb-2 max-h-64 space-y-2 overflow-y-auto rounded-lg border border-[#eeeaf4] bg-white p-2.5">
        <p className="text-[11px] font-extrabold uppercase tracking-wide text-[#776398]">{language === "pt" ? "Conteúdo que será enviado" : "Content to be sent"}</p>
        {metadata.preparedMessages.map((item, index) => <article key={`${item.brandName}-${index}`} className="rounded-lg bg-[#fbfaff] p-2.5">
          <p className="text-[12px] font-bold text-[#514786]">{item.brandName}</p>
          {item.subject && <p className="mt-1 text-[11px] font-semibold text-[#514a66]">{language === "pt" ? "Assunto: " : "Subject: "}{item.subject}</p>}
          <p className="mt-1 whitespace-pre-wrap break-words text-[11px] leading-4 text-[#77718f]">{item.bodyPreview}</p>
        </article>)}
      </div>}
      {allContactsSelected
        ? <div className="max-h-72 space-y-1.5 overflow-y-auto rounded-lg border border-[#eeeaf4] bg-white p-2.5">
          {groups.map((group) => <div key={group.brandId} className="rounded-lg bg-[#fbfaff] px-3 py-2"><div className="flex items-center justify-between gap-3"><span className="min-w-0 truncate text-[12px] font-bold text-[#514786]">{group.brandName}</span><span className="shrink-0 text-[11px] font-semibold text-[#77718f]">{group.choices.length} {language === "pt" ? "contatos" : "contacts"}</span></div><p className="mt-1 break-all text-[11px] leading-4 text-[#77718f]">{group.choices.map((choice) => choice.label).join(", ")}</p></div>)}
          {(metadata.automaticBrands || []).map((brandName) => <div key={brandName} className="flex items-center justify-between gap-3 rounded-lg bg-[#fbfaff] px-3 py-2"><span className="min-w-0 truncate text-[12px] font-bold text-[#514786]">{brandName}</span><span className="shrink-0 text-[11px] font-semibold text-[#77718f]">1 {language === "pt" ? "contato" : "contact"}</span></div>)}
        </div>
        : <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
          {groups.map((group) => {
            const groupSelected = selectedByBrand[group.brandId] || []
            const groupAllSelected = group.choices.length > 0 && group.choices.every((choice) => groupSelected.includes(choice.value))
            const toggleBrandContacts = () => setSelectedByBrand((current) => ({ ...current, [group.brandId]: groupAllSelected ? [] : group.choices.map((choice) => choice.value) }))
            return <section key={group.brandId} className="overflow-hidden rounded-lg border border-[#eeeaf4] bg-white">
              <div className="flex items-center justify-between gap-2 border-b border-[#f1eef5] bg-[#fbfaff] px-3 py-2">
                <p className="min-w-0 truncate text-[12px] font-bold text-[#514786]">{group.brandName}</p>
                <div className="flex shrink-0 items-center gap-2"><span className="text-[11px] text-[#89839a]">{groupSelected.length} {language === "pt" ? "selecionado(s)" : "selected"}</span><button type="button" disabled={disabled} onClick={toggleBrandContacts} className="text-[11px] font-bold text-[#66558f] hover:underline disabled:opacity-50">{groupAllSelected ? (language === "pt" ? "Limpar" : "Clear") : (language === "pt" ? "Todos" : "All")}</button></div>
              </div>
              <div className="divide-y divide-[#f1eef5]">
                {group.choices.map((choice, index) => {
                  const checked = groupSelected.includes(choice.value)
                  return <button key={`${group.brandId}-${choice.value}-${index}`} type="button" disabled={disabled} aria-pressed={checked} onClick={() => setSelectedByBrand((current) => {
                    const values = current[group.brandId] || []
                    const next = checked ? values.filter((email) => email !== choice.value) : [...values, choice.value]
                    return { ...current, [group.brandId]: next }
                  })} className={`flex min-w-0 w-full items-start gap-2.5 px-3 py-2.5 text-left transition disabled:cursor-not-allowed disabled:opacity-50 ${checked ? "bg-[#f7f3fc]" : "hover:bg-[#faf8fd]"}`}>
                    <span className={`mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded border ${checked ? "border-[#6b5895] bg-[#6b5895] text-white" : "border-[#d9d0e5] bg-white text-transparent"}`}><Check size={11} strokeWidth={3} /></span>
                    <span className="min-w-0 flex-1"><span className="block break-all text-[12px] font-semibold leading-4 text-[#514a66]">{choice.label}</span>{choice.description && <span className="mt-0.5 block text-[11px] leading-4 text-[#77718f]">{choice.description}</span>}</span>
                  </button>
                })}
              </div>
            </section>
          })}
        </div>}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] leading-4 text-[#77718f]">
          {sendCount
            ? (language === "pt" ? `${sendCount} contato(s) em até ${metadata.brandCount || groups.length} marca(s)` : `${sendCount} contact(s) across up to ${metadata.brandCount || groups.length} brand(s)`)
            : (language === "pt" ? "Selecione pelo menos um contato" : "Select at least one contact")}
        </span>
        <button type="button" disabled={disabled || !sendCount || !onSelect || (!allContactsSelected && groups.some((group) => !(selectedByBrand[group.brandId] || []).length))} onClick={sendSelection} className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full gradient-brand px-3.5 text-[11px] font-bold text-white shadow-sm transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-45">
          <Mail size={12} /> {allContactsSelected ? (language === "pt" ? `Confirmar e enviar para todos (${sendCount})` : `Confirm and send to all (${sendCount})`) : (language === "pt" ? "Confirmar e enviar" : "Confirm and send")}
        </button>
      </div>
    </section>
  }

  if (!choices.length) return null
  const allContactsSelected = metadata.allContactsSelected === true
  const selectedEmails = allContactsSelected ? choices.map((choice) => choice.value) : choices.filter((choice) => selected.includes(choice.value)).map((choice) => choice.value)
  const allSelectedInPicker = choices.length > 0 && choices.every((choice) => selected.includes(choice.value))
  const toggleAllInPicker = () => setSelected(allSelectedInPicker ? [] : choices.map((choice) => choice.value))
  const submitSelection = () => {
    if (!selectedEmails.length) return
    const labels = choices.filter((choice) => selectedEmails.includes(choice.value)).map((choice) => choice.label)
    const responseLabel = language === "pt"
      ? `${selectedEmails.length} contato(s) selecionado(s)${labels.length ? ` · ${labels.slice(0, 3).join(", ")}${labels.length > 3 ? ` +${labels.length - 3}` : ""}` : ""}`
      : `${selectedEmails.length} contact(s) selected${labels.length ? ` · ${labels.slice(0, 3).join(", ")}${labels.length > 3 ? ` +${labels.length - 3}` : ""}` : ""}`
    onSelect?.(selectedEmails, language, false, sourceMessageId, responseLabel)
  }
  return <section className="mt-3 rounded-xl border border-[#e8e2ef] bg-[#fcfbfe] p-2.5">
    <div className="mb-2 flex items-start gap-2">
      <div className="min-w-0 flex-1"><p className="text-[11px] font-extrabold text-[#514786]">{metadata.title || (language === "pt" ? "Quem deve receber?" : "Who should receive it?")}</p>
        {metadata.hint && <p className="mt-1 text-[12px] leading-4 text-[#77718f]">{metadata.hint}</p>}
        {!allContactsSelected && <button type="button" disabled={disabled} onClick={toggleAllInPicker} className="mt-2 rounded-full border border-[#e5dfec] bg-white px-2.5 py-1 text-[11px] font-bold text-[#66558f] transition hover:bg-[#f7f3fc] disabled:opacity-50">{allSelectedInPicker ? (language === "pt" ? "Limpar seleção" : "Clear selection") : (language === "pt" ? "Selecionar todos os contatos elegíveis" : "Select all eligible contacts")}</button>}
      </div>
      <span className="shrink-0 rounded-full bg-[#f0ebf8] px-2 py-1 text-[12px] font-bold text-[#66558f]">{metadata.totalEligibleContactCount && metadata.totalEligibleContactCount > choices.length ? `${choices.length}/${metadata.totalEligibleContactCount}` : choices.length} {language === "pt" ? "elegíveis" : "eligible"}</span>
    </div>
    {allContactsSelected
      ? <div className="flex items-center justify-between gap-3 rounded-lg border border-[#eeeaf4] bg-white px-3 py-2.5"><span className="min-w-0 text-[12px] font-semibold leading-4 text-[#514a66]">{language === "pt" ? "Resumo do envio" : "Send summary"}</span><span className="shrink-0 text-[12px] font-bold text-[#66558f]">{selectedEmails.length} {language === "pt" ? "contatos elegíveis" : "eligible contacts"}</span></div>
      : <div className="max-h-56 overflow-y-auto rounded-lg border border-[#eeeaf4] bg-white">
        {choices.map((choice, index) => {
          const checked = selected.includes(choice.value)
          return <button key={`${choice.value}-${index}`} type="button" disabled={disabled} aria-pressed={checked} onClick={() => setSelected((current) => checked ? current.filter((value) => value !== choice.value) : [...current, choice.value])} className={`flex min-w-0 w-full items-start gap-2.5 border-b border-[#f1eef5] px-2.5 py-2.5 text-left transition last:border-b-0 disabled:cursor-not-allowed disabled:opacity-50 ${checked ? "bg-[#f7f3fc]" : "hover:bg-[#faf8fd]"}`}>
            <span className={`mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded border ${checked ? "border-[#6b5895] bg-[#6b5895] text-white" : "border-[#d9d0e5] bg-white text-transparent"}`}><Check size={11} strokeWidth={3} /></span>
            <span className="min-w-0 flex-1"><span className="block break-all text-[11px] font-semibold leading-4 text-[#514a66]">{choice.label}</span>{choice.description && <span className="mt-0.5 block text-[12px] leading-4 text-[#77718f]">{choice.description}</span>}</span>
          </button>
        })}
      </div>}
    <div className="mt-2.5 flex items-center justify-between gap-2">
      <span className="text-[12px] text-[#77718f]">{selectedEmails.length ? (language === "pt" ? `${selectedEmails.length} contato(s) para envio` : `${selectedEmails.length} contact(s) to send`) : (language === "pt" ? "Nenhum selecionado" : "None selected")}</span>
      <button type="button" disabled={disabled || !selectedEmails.length || !onSelect} onClick={submitSelection} className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full gradient-brand px-3 text-[11px] font-bold text-white shadow-sm transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-45">
        <Mail size={11} /> {allContactsSelected
          ? (language === "pt" ? `Confirmar envio para todos (${selectedEmails.length})` : `Confirm and send to all (${selectedEmails.length})`)
          : selected.length ? (language === "pt" ? `Enviar para ${selected.length} contato(s)` : `Send to ${selected.length} contact(s)`) : (language === "pt" ? "Selecione contatos" : "Select contacts")}
      </button>
    </div>
  </section>
}

function TemplatePreviewFrame({ body, label, subject = "" }: { body?: string; label: string; subject?: string }) {
  const [expanded, setExpanded] = useState(false)
  const [expandedViewport, setExpandedViewport] = useState<"desktop" | "mobile">("desktop")
  useEffect(() => {
    if (!expanded) return
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") setExpanded(false) }
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = "hidden"
    window.addEventListener("keydown", onKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener("keydown", onKeyDown)
    }
  }, [expanded])
  if (!body) return null
  const srcDoc = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>html,body{box-sizing:border-box;margin:0;min-height:100%;background:#f4f3f7;color:#353146;font:14px Arial,sans-serif}body{padding:24px;overflow-wrap:anywhere}img{max-width:100%!important;height:auto}*{box-sizing:border-box}</style></head><body>${body}</body></html>`
  return <>
    <div className="mt-2 overflow-hidden rounded-lg border border-[#ece8f2] bg-white">
      <div className="flex items-center justify-between gap-2 border-b border-[#f0edf4] px-2.5 py-1.5">
        <span className="truncate text-[12px] font-semibold text-[#89839a]">{label}</span>
        <button type="button" onClick={() => setExpanded(true)} aria-label={`Expand ${label}`} title="Expand preview" className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md px-1.5 text-[12px] font-bold text-[#66558f] transition hover:bg-[#f5f1fa]">
          <Maximize2 size={11} /> <span>Expand</span>
        </button>
      </div>
      <iframe title={label} sandbox="" referrerPolicy="no-referrer" srcDoc={srcDoc} className="block h-[min(54vh,520px)] min-h-[300px] w-full bg-white" />
    </div>
    {expanded && createPortal(
      <div className="manager-template-preview-modal fixed inset-0 z-[2300] flex items-center justify-center bg-[#17152a]/65 p-1.5 backdrop-blur-sm sm:p-5" onMouseDown={(event) => { if (event.target === event.currentTarget) setExpanded(false) }}>
        <section role="dialog" aria-modal="true" aria-label={`${label} expanded preview`} className="flex h-[96dvh] w-full max-w-[1180px] flex-col overflow-hidden rounded-xl border border-white/70 bg-[#f4f3f7] shadow-2xl sm:h-[94dvh] sm:rounded-3xl">
          <header className="flex shrink-0 items-center gap-2 border-b border-[#e8e3ed] bg-white px-3 py-2.5 sm:gap-3 sm:px-5 sm:py-3.5">
            <div className="min-w-0 flex-1"><h2 className="truncate text-[11px] font-extrabold text-[#413a55] sm:text-sm">Email preview · {label}</h2><p className="mt-1 truncate text-[11px] text-[#6f687d] sm:text-[11px]"><span className="font-bold text-[#89839a]">Subject:</span> {subject || "Continues in the existing email thread"}</p></div>
            <div role="group" aria-label="Email preview viewport" className="flex shrink-0 items-center gap-0.5 rounded-lg border border-[#e9e5ef] bg-[#faf9fc] p-0.5">
              <button type="button" onClick={() => setExpandedViewport("desktop")} aria-pressed={expandedViewport === "desktop"} aria-label="Desktop email preview" title="Desktop preview" className={`grid h-7 w-7 place-items-center rounded-md transition ${expandedViewport === "desktop" ? "bg-white text-[#5d4d86] shadow-sm" : "text-[#89839a] hover:text-[#66558f]"}`}><Monitor size={13} /></button>
              <button type="button" onClick={() => setExpandedViewport("mobile")} aria-pressed={expandedViewport === "mobile"} aria-label="Mobile email preview" title="Mobile preview" className={`grid h-7 w-7 place-items-center rounded-md transition ${expandedViewport === "mobile" ? "bg-white text-[#5d4d86] shadow-sm" : "text-[#89839a] hover:text-[#66558f]"}`}><Smartphone size={13} /></button>
            </div>
            <button type="button" onClick={() => setExpanded(false)} aria-label="Close expanded email preview" title="Close preview" className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[#766f86] transition hover:bg-[#f2eef7] hover:text-[#514786]"><X size={16} /></button>
          </header>
          <div className="flex min-h-0 flex-1 justify-center overflow-auto bg-[#f4f3f7] px-2 py-2 sm:px-5 sm:py-4">
            <iframe title={`${label} ${expandedViewport} preview`} sandbox="" referrerPolicy="no-referrer" srcDoc={srcDoc} style={{ width: expandedViewport === "desktop" ? 680 : 390, maxWidth: "100%" }} className="block h-[calc(94dvh-112px)] min-h-[360px] shrink-0 border-0 bg-[#f4f3f7]" />
          </div>
        </section>
      </div>, document.body,
    )}
  </>
}

function TemplateQuotaLine({ quota, signatureCount }: { quota?: { used: number; limit: number; remaining: number }; signatureCount?: number }) {
  if (!quota) return null
  return <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] font-semibold text-[#77718f]">
    <span className="rounded-full bg-[#f0ebf8] px-2 py-1 text-[#5d4d86]">{quota.used}/{quota.limit} slots</span><span>{quota.remaining} remaining</span>{signatureCount !== undefined && <span>{signatureCount} signatures</span>}
  </div>
}

function CreatorTemplateList({ metadata, disabled, onChoose }: { metadata: NonNullable<ChatMessage["metadata"]>; disabled: boolean; onChoose?: (id: string, name: string, action: "read" | "update" | "delete") => void }) {
  const templates = metadata.templates || []
  const signaturesOnly = metadata.templateGroup === "signature"
  return <section className="mt-3 rounded-xl border border-[#e8e2ef] bg-[#fcfbfe] p-2.5">
    <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-[11px] font-extrabold text-[#514786]">{signaturesOnly ? "Your email signatures" : "Your email templates"}</p><p className="mt-0.5 text-[11px] text-[#89839a]">{signaturesOnly ? "Reusable HTML footers · Pro+ · shared template limit" : `Initial pitches · regular follow-ups ${metadata.followupsAvailable ? "included" : "not on this plan"} · opened/no-reply ${metadata.openedNoReplyAvailable ? "included" : "not on this plan"} · signatures require Pro+`}</p></div><TemplateQuotaLine quota={metadata.quota} signatureCount={metadata.signatureCount} /></div>
    <div className="mt-2 space-y-1.5">
      {templates.map((template) => <article key={template.id} className="rounded-lg border border-[#ece8f2] bg-white p-2">
        <div className="min-w-0"><p className="truncate text-[11px] font-bold text-[#413a55]">{template.name}</p><p className="mt-0.5 text-[11px] text-[#827b92]">{template.typeLabel}{template.title ? ` · ${template.title}` : ""}</p>{template.type === "signature" && template.signatureKey && <code className="mt-1 inline-block rounded bg-[#f2eef8] px-1.5 py-0.5 text-[11px] text-[#5d4d86]">{`{{signature_${template.signatureKey}}}`}</code>}<p className="mt-1 line-clamp-2 text-[12px] leading-4 text-[#77718f]">{template.bodyPreview || "No body text"}</p>{template.attachments?.length > 0 && <p className="mt-1 text-[11px] text-[#89839a]">{template.attachments.length} attachment{template.attachments.length === 1 ? "" : "s"}</p>}</div>
        <div className="mt-2 flex flex-wrap gap-1.5"><button type="button" disabled={disabled || !onChoose} onClick={() => onChoose?.(template.id, template.name, "read")} className="h-7 rounded-full border border-[#e6dfef] bg-white px-2.5 text-[12px] font-bold text-[#66558f] hover:bg-[#f7f3fb] disabled:opacity-50">View</button><button type="button" disabled={disabled || !onChoose} onClick={() => onChoose?.(template.id, template.name, "update")} className="h-7 rounded-full border border-[#e6dfef] bg-white px-2.5 text-[12px] font-bold text-[#66558f] hover:bg-[#f7f3fb] disabled:opacity-50">Edit</button><button type="button" disabled={disabled || !onChoose} onClick={() => onChoose?.(template.id, template.name, "delete")} className="h-7 rounded-full border border-rose-100 bg-rose-50 px-2.5 text-[12px] font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50">Delete</button></div>
      </article>)}
      {!templates.length && <p className="rounded-lg bg-white px-2.5 py-3 text-[12px] text-[#89839a]">No saved templates yet.</p>}
    </div>
  </section>
}

function CreatorTemplateDetail({ template, disabled, onChoose }: { template: NonNullable<NonNullable<ChatMessage["metadata"]>["template"]>; disabled: boolean; onChoose?: (id: string, name: string, action: "read" | "update" | "delete") => void }) {
  return <section className="mt-3 rounded-xl border border-[#e8e2ef] bg-[#fcfbfe] p-2.5">
    <div className="flex items-start justify-between gap-2"><div className="min-w-0"><p className="text-[11px] font-extrabold text-[#514786]">{template.name}</p><p className="mt-0.5 text-[11px] text-[#827b92]">{template.typeLabel}{template.title ? ` · ${template.title}` : ""}</p></div><span className="shrink-0 rounded-full bg-[#f0ebf8] px-2 py-1 text-[11px] font-bold text-[#66558f]">Saved</span></div>
    {template.type === "signature" && template.signatureKey && <p className="mt-1 text-[11px] text-[#77718f]">Insert variable: <code className="rounded bg-white px-1.5 py-0.5 text-[#5d4d86]">{`{{signature_${template.signatureKey}}}`}</code></p>}
    <TemplatePreviewFrame body={template.body} label={`${template.name} preview`} subject={template.title} />
    {template.attachments?.length > 0 && <p className="mt-2 text-[11px] text-[#77718f]">Attachments: {template.attachments.map((file) => file.filename).join(", ")}</p>}
    <div className="mt-2 flex flex-wrap gap-1.5"><button type="button" disabled={disabled || !onChoose} onClick={() => onChoose?.(template.id, template.name, "update")} className="h-7 rounded-full gradient-brand px-3 text-[12px] font-bold text-white disabled:opacity-50">Edit this template</button><button type="button" disabled={disabled || !onChoose} onClick={() => onChoose?.(template.id, template.name, "delete")} className="h-7 rounded-full border border-rose-100 bg-rose-50 px-3 text-[12px] font-bold text-rose-700 disabled:opacity-50">Delete</button></div>
  </section>
}

function CreatorWorkflowSettingsChange({ pending, disabled, onDecide }: { pending: NonNullable<NonNullable<ChatMessage["metadata"]>["pendingAction"]>; disabled: boolean; onDecide?: (actionId: string, decision: "confirm" | "cancel") => void }) {
  const proposed = pending.settings || {}
  const changes = Object.entries(proposed).map(([key, value]) => {
    const labels: Record<string, string> = {
      autoCategorizeCreateCategoriesEnabled: "Create new categories when none fits",
      inboxReplyResponseMode: "Inbox Reply behavior",
      brandOpportunityResponseMode: "Brand Opportunity behavior",
      brandOpportunityGuidance: "Brand Opportunity guidance",
      outOfOfficeFollowupSchedulingEnabled: "Schedule follow-up suggestions from return dates",
      brandDiscoveryCategories: "Brand categories",
      brandDiscoveryUseProfile: "Match using creator profile",
      brandDiscoveryExcludeContacted: "Exclude previously contacted brands",
      brandDiscoveryMaxResults: "Brands per run",
      brandDiscoveryIntervalHours: "Run cadence",
    }
    let formatted = String(value)
    if (key.endsWith("ResponseMode")) formatted = formatted === "prepare_draft" || formatted === "prepare_options" ? "Prepare a draft/options for review" : "Summarize only"
    if (key === "brandDiscoveryIntervalHours") formatted = `${Math.round(Number(value) / 24)} days`
    if (key === "brandDiscoveryCategories") formatted = Array.isArray(value) && value.length ? value.join(", ") : "No category filter"
    if (typeof value === "boolean") formatted = value ? "On" : "Off"
    return { key, label: labels[key] || key, value: formatted }
  })
  const actionStatus = pending.workflowStatus
  const activeChange = actionStatus === "active"
  return <section className="mt-3 rounded-xl border border-[#e7dfef] bg-[#fbf9fd] p-3">
    <div className="flex items-start gap-2"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-[#f0ebf8] text-[#66558f]"><Settings2 size={14} /></span><div className="min-w-0"><p className="text-[12px] font-extrabold text-[#514786]">Review {pending.workflowName || "workflow"} changes</p><p className="mt-1 text-[10px] leading-4 text-[#77718f]">The workflow will only change after you confirm. This does not authorize sending emails or signing terms.</p></div></div>
    {(actionStatus === "active" || actionStatus === "paused") && <div className="mt-2 rounded-lg bg-white px-2.5 py-2 text-[11px] font-semibold text-[#514786]">Workflow: {actionStatus === "active" ? "Turn on" : "Pause"}</div>}
    {changes.length > 0 && <ul className="mt-2 space-y-1.5">{changes.map(change => <li key={change.key} className="flex flex-wrap justify-between gap-2 rounded-lg bg-white px-2.5 py-2 text-[10px]"><span className="font-semibold text-[#77718f]">{change.label}</span><span className="max-w-[65%] break-words text-right font-bold text-[#514786]">{change.value}</span></li>)}</ul>}
    {!!pending.permissionChanges?.length && <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2"><p className="text-[10px] font-extrabold text-amber-900">This also enables the required permission(s):</p><ul className="mt-1 list-disc pl-4 text-[10px] leading-4 text-amber-900">{pending.permissionChanges.map(key => <li key={key}>{pending.permissionLabels?.[key] || key}</li>)}</ul></div>}
    {pending.status === "pending" ? <div className="mt-2 flex flex-wrap items-center gap-2"><button type="button" disabled={disabled} onClick={() => onDecide?.(pending.actionId, "confirm")} className="h-8 rounded-full gradient-brand px-3.5 text-[11px] font-bold text-white disabled:opacity-50">{activeChange ? `Confirm${pending.permissionChanges?.length ? " and allow" : ""}` : "Confirm changes"}</button><button type="button" disabled={disabled} onClick={() => onDecide?.(pending.actionId, "cancel")} className="h-8 rounded-full border border-[#e7e2ef] bg-white px-3 text-[11px] font-bold text-[#716a83] disabled:opacity-50">Cancel</button><span className="text-[9px] text-[#a39bae]">Expires {dateLabel(pending.expiresAt)}</span></div> : <p className={`mt-2 text-[11px] font-bold ${pending.status === "confirmed" ? "text-emerald-700" : pending.status === "failed" ? "text-rose-700" : "text-[#827b92]"}`}>{pending.status === "confirmed" ? "Workflow settings updated" : pending.status === "cancelled" ? "No workflow changes made" : pending.status === "expired" ? "Confirmation expired" : pending.status === "failed" ? "The settings were not changed" : "This confirmation is no longer available"}</p>}
  </section>
}

function CreatorTemplateChange({ pending, disabled, onDecide }: { pending: NonNullable<NonNullable<ChatMessage["metadata"]>["pendingAction"]>; disabled: boolean; onDecide?: (actionId: string, decision: "confirm" | "cancel") => void }) {
  const template = pending.template
  const remove = pending.operation === "delete"
  const isSignature = template?.type === "signature"
  return <section className="mt-3 rounded-xl border border-[#e6dcef] bg-[#faf8fd] p-2.5">
    <p className="text-[12px] font-extrabold text-[#514786]">{remove ? `Confirm ${isSignature ? "signature" : "template"} deletion` : `Review ${isSignature ? "signature" : "template"} before saving`}</p>
    {template && <><p className="mt-1 text-[12px] font-semibold text-[#514a66]">{template.name} · {template.typeLabel}{template.title ? ` · ${template.title}` : ""}</p>{isSignature && template.signatureKey && <p className="mt-1 text-[11px] text-[#77718f]">Insert variable: <code className="rounded bg-white px-1.5 py-0.5 text-[#5d4d86]">{`{{signature_${template.signatureKey}}}`}</code></p>}{remove ? <p className="mt-1 text-[11px] leading-4 text-[#89839a]">This removes the saved {isSignature ? "signature" : "template"}. Previously sent emails remain unchanged.</p> : <TemplatePreviewFrame body={template.body} label={`${template.name} draft preview`} subject={template.title} />}</>}
    {pending.status === "pending" ? <div className="mt-2 flex flex-wrap gap-2"><button type="button" disabled={disabled} onClick={() => onDecide?.(pending.actionId, "confirm")} className="h-7 rounded-full gradient-brand px-3 text-[12px] font-bold text-white disabled:opacity-50">{remove ? "Confirm delete" : `Save ${isSignature ? "signature" : "template"}`}</button><button type="button" disabled={disabled} onClick={() => onDecide?.(pending.actionId, "cancel")} className="h-7 rounded-full border border-[#e7e2ef] bg-white px-3 text-[12px] font-bold text-[#716a83] disabled:opacity-50">Cancel</button><span className="self-center text-[11px] text-[#a39bae]">Expires {dateLabel(pending.expiresAt)}</span></div> : <p className="mt-2 text-[12px] font-bold text-emerald-700">{pending.status === "confirmed" ? remove ? `${isSignature ? "Signature" : "Template"} deleted` : `${isSignature ? "Signature" : "Template"} saved` : pending.status === "cancelled" ? "No changes made" : pending.status === "expired" ? "Confirmation expired" : "Saved item changed; please review again"}</p>}
  </section>
}

function TemplateQuotaCard({ metadata }: { metadata: NonNullable<ChatMessage["metadata"]> }) {
  const signaturesOnly = metadata.templateGroup === "signature"
  return <section className="mt-3 rounded-xl border border-[#e8e2ef] bg-[#fcfbfe] p-2.5"><div className="flex flex-wrap items-center justify-between gap-2"><p className="text-[11px] font-extrabold text-[#514786]">{signaturesOnly ? "Email signature capacity" : "Template capacity"}</p><TemplateQuotaLine quota={metadata.quota} signatureCount={metadata.signatureCount} /></div><p className="mt-2 text-[12px] leading-4 text-[#77718f]">{signaturesOnly ? "Signature slots share the overall template limit and require Pro or above." : `${metadata.followupsAvailable ? "Regular follow-ups are included in your plan." : "Regular follow-ups are not included in your current plan."} ${metadata.openedNoReplyAvailable ? "Opened-no-reply follow-ups are included." : "Opened-no-reply templates are not included."} Email signatures require Pro or above.`}</p></section>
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
    {(metadata.title || metadata.hint) && <div className="mb-2.5">{metadata.title && <p className="text-[12px] font-extrabold text-[#514786]">{metadata.title}</p>}{metadata.hint && <p className="mt-0.5 text-[11px] leading-4 text-[#89839a]">{metadata.hint}</p>}</div>}
    {demoInteractive && <div className="mb-2.5 grid grid-cols-3 gap-1 rounded-xl bg-[#f0ecf5] p-1" aria-label="Demo Featured Work action">
      {([
        { id: "show", label: "Mostrar", Icon: Eye },
        { id: "hide", label: "Ocultar", Icon: EyeOff },
        { id: "remove", label: "Remover", Icon: Trash2 },
      ] as const).map(({ id, label, Icon }) => <button key={id} type="button" aria-pressed={demoAction === id} onClick={() => { setDemoAction(id); setChosenUrl("") }} className={`inline-flex min-w-0 items-center justify-center gap-1 rounded-lg px-1.5 py-2 text-[12px] font-bold transition ${demoAction === id ? id === "remove" ? "bg-white text-rose-700 shadow-sm" : "bg-white text-[#5d4d86] shadow-sm" : "text-[#817890] hover:bg-white/70"}`}><Icon size={11} /><span className="truncate">{label}</span></button>)}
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
          <span className="absolute left-1.5 top-1.5 rounded-full bg-white/90 px-2 py-1 text-[11px] font-bold text-[#625780] shadow-sm">{platformName(item.platform)}</span>
          <span className="absolute left-1/2 top-1/2 grid h-7 w-7 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-[#211b35]/55 text-white shadow-sm"><Play size={12} fill="currentColor" /></span>
          <span className="absolute bottom-1.5 right-1.5 rounded-full bg-white/90 px-2 py-1 text-[11px] font-bold text-[#625780] shadow-sm">{demoInteractive ? "Prévia" : "Abrir prévia ↗"}</span>
        </>
        return <article key={item.url} className="overflow-hidden rounded-xl border border-[#e9e4f0] bg-white">
          {demoInteractive
            ? <div role="img" aria-label={`${title} preview`} className="group relative block aspect-[16/7] overflow-hidden bg-gradient-to-br from-[#f3eff9] to-[#ece7f3]">{thumbnailContent}</div>
            : <a href={item.url} target="_blank" rel="noopener noreferrer" aria-label={`Abrir ${title} em nova aba`} className="group relative block aspect-[16/7] overflow-hidden bg-gradient-to-br from-[#f3eff9] to-[#ece7f3]">{thumbnailContent}</a>}
          <div className="p-2.5">
            <div className="flex items-center justify-between gap-2"><p className="truncate text-[12px] font-extrabold text-[#413a55]">{title}</p><span className={`shrink-0 rounded-full px-1.5 py-0.5 text-[11px] font-bold ${item.visible ? "bg-emerald-50 text-emerald-700" : "bg-[#f1edf5] text-[#817890]"}`}>{item.visible ? "Visível" : "Oculto"}</span></div>
            <p className="mt-1 truncate text-[11px] text-[#918a9e]">{item.url}</p>
            <button type="button" disabled={disabled || alreadyInState || selecting || !onChoose} onClick={() => { setChosenUrl(item.url); onChoose?.(item.url, itemAction); if (demoInteractive) window.setTimeout(() => setChosenUrl((current) => current === item.url ? "" : current), 900) }} className={`mt-2 inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg px-2 text-[12px] font-bold transition disabled:cursor-not-allowed disabled:opacity-50 ${itemAction === "remove" ? "border border-rose-100 bg-rose-50 text-rose-700 hover:bg-rose-100" : "bg-[#f0ebf8] text-[#5d4d86] hover:bg-[#e9e1f3]"}`}>
              {selecting ? <><LoaderCircle size={11} className="animate-spin" /> {demoInteractive ? "Atualizando…" : "Enviando…"}</> : alreadyInState ? (itemAction === "hide" ? "Já está oculto" : itemAction === "show" ? "Já está visível" : "Remover do perfil") : actionLabel}
            </button>
          </div>
        </article>
      })}
    </div>
  </section>
}

type StepCollabIdentity = NonNullable<NonNullable<AiTeamChatMessage["execution"]>["steps"][number]["collabIdentity"]>

function agentNameForStep(agentName: string, agentId: string, identity?: StepCollabIdentity | null) {
  if (identity?.name) return identity.name
  return aiAgentDisplayName(agentId, agentName || "WeCollably Agent")
}

function agentTypeForStep(kind: string, agentId: string, identity?: StepCollabIdentity | null) {
  const role = identity?.role || AI_AGENT_DISPLAY_IDENTITIES[agentId]?.role
  if (role) return aiCollabRoleLabel(role)
  if (kind === "tool") return "Tool"
  return aiAgentType(kind)
}

function agentRoleForStep(kind: string, agentId: string, identity?: StepCollabIdentity | null) {
  if (identity?.specialty) return identity.specialty
  if (aiAgentFunction(agentId, "")) return aiAgentFunction(agentId)
  if (kind === "department_manager") return "domain coordinator"
  if (kind === "workflow") return "workflow"
  if (kind === "specialist") return "specialist"
  if (kind === "tool") return "server tool"
  return "team step"
}

function TypingIndicator() {
  const [elapsedSeconds, setElapsedSeconds] = useState(0)
  useEffect(() => {
    const startedAt = Date.now()
    const timer = window.setInterval(() => setElapsedSeconds(Math.floor((Date.now() - startedAt) / 1000)), 1000)
    return () => window.clearInterval(timer)
  }, [])
  const activity = elapsedSeconds >= 8
    ? "Still working on your response…"
    : elapsedSeconds >= 2
      ? "Understanding your request and preparing a response…"
      : "Reading your message…"
  return <div role="status" aria-live="polite" aria-label={activity} className="mb-3 flex items-end gap-2 pl-9">
    <span className="flex max-w-[min(100%,340px)] min-w-0 items-center gap-2.5 rounded-2xl rounded-bl-md border border-[#eeeaf4] bg-white px-3 py-2.5 shadow-[0_2px_8px_rgba(35,28,64,0.035)]">
      <span className="flex shrink-0 items-center gap-1" aria-hidden="true">
        <i className="manager-chat-typing-dot" />
        <i className="manager-chat-typing-dot" style={{ animationDelay: "160ms" }} />
        <i className="manager-chat-typing-dot" style={{ animationDelay: "320ms" }} />
      </span>
      <span className="min-w-0 truncate text-[11px] leading-4 text-[#81798f]">{activity}</span>
      <span aria-hidden="true" className="shrink-0 text-[10px] tabular-nums text-[#aaa4b5]">{elapsedSeconds}s</span>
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
      <CollabMascot collabKey={agent.agentId} name={agent.agentName} size={20} />
      <span key={agent.agentId} className="min-w-0 truncate text-[12px] text-[#968aa8]">
        <span className="font-bold text-[#66558f]">{agentNameForStep(agent.agentName, agent.agentId)}</span>
        <span> - {agentTypeForStep(agent.kind, agent.agentId)} · {agentRoleForStep(agent.kind, agent.agentId)}</span>
      </span>
    </span>
  </div>
}

function ExecutionTeamTrace({ steps, status, feedback, feedbackSaving, feedbackStatus, feedbackEnabled, onFeedback }: {
  steps: NonNullable<AiTeamChatMessage["execution"]>["steps"]
  status?: NonNullable<AiTeamChatMessage["execution"]>["status"]
  feedback: "helpful" | "needs_improvement" | null
  feedbackSaving: boolean
  feedbackStatus: "" | "saved" | "failed"
  feedbackEnabled: boolean
  onFeedback: (outcome: "helpful" | "needs_improvement") => void
}) {
  const [expanded, setExpanded] = useState(false)
  const participants = steps.filter((step) => step.kind !== "policy")
    .filter((step, index, visible) => index === 0 || step.agentId !== visible[index - 1].agentId)
  const lastParticipant = participants[participants.length - 1]
  const tools = steps.filter((step) => Boolean(step.toolName))
  const executionState = status === "partial" ? "Partially completed"
    : status === "failed" ? "Execution failed"
      : status === "blocked" ? "Execution blocked" : ""
  const canExpand = Boolean(lastParticipant || executionState)

  return <div className="mt-2 min-w-0 border-t border-[#f0edf5] pt-1.5">
    <div className="flex min-w-0 items-center gap-1">
      {lastParticipant || executionState ? <span className="flex min-w-0 flex-1 items-center gap-1.5 py-0.5 text-[12px] text-[#817494]">
        {lastParticipant ? <CollabMascot collabKey={lastParticipant.agentId} name={lastParticipant.agentName} size={18} /> : <span className="grid h-[18px] w-[18px] place-items-center rounded-full bg-rose-50 text-[10px] font-bold text-rose-600">!</span>}
        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${status === "failed" || status === "blocked" ? "bg-rose-500" : status === "partial" ? "bg-amber-500" : "bg-[#8b68aa]"}`} aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate">{executionState
          ? <span className={`font-semibold ${status === "partial" ? "text-amber-700" : "text-rose-700"}`}>{executionState}</span>
          : lastParticipant && <><span className="font-semibold text-[#66558f]">{agentNameForStep(lastParticipant.agentName, lastParticipant.agentId, lastParticipant.collabIdentity)}</span><span className="text-[#a39bae]"> - {agentTypeForStep(lastParticipant.kind, lastParticipant.agentId, lastParticipant.collabIdentity)} · {agentRoleForStep(lastParticipant.kind, lastParticipant.agentId, lastParticipant.collabIdentity)}</span></>}</span>
      </span> : <span className="min-w-0 flex-1 truncate text-[11px] font-semibold text-[#66558f]">Hub · response</span>}
      {feedbackEnabled && <div className="flex shrink-0 items-center gap-0.5" aria-label="Rate this response">
        <span role="status" aria-live="polite" className={`max-w-24 truncate text-[8px] ${feedbackStatus === "failed" ? "text-rose-600" : "text-[#9690a4]"}`}>
          {feedbackStatus === "saved" ? "Saved" : feedbackStatus === "failed" ? "Couldn’t save" : feedbackSaving ? "Saving…" : ""}
        </span>
        <button type="button" disabled={feedbackSaving} title="This response was useful" aria-label="This response was useful" aria-pressed={feedback === "helpful"} onClick={() => onFeedback("helpful")} className={`grid h-6 w-6 place-items-center rounded-full transition disabled:opacity-50 ${feedback === "helpful" ? "bg-[#f2eff8] text-[#5e51a8]" : "text-[#aaa4b5] hover:bg-[#f8f5fc] hover:text-[#5e51a8]"}`}><ThumbsUp size={12} /></button>
        <button type="button" disabled={feedbackSaving} title="This response needs improvement" aria-label="This response needs improvement" aria-pressed={feedback === "needs_improvement"} onClick={() => onFeedback("needs_improvement")} className={`grid h-6 w-6 place-items-center rounded-full transition disabled:opacity-50 ${feedback === "needs_improvement" ? "bg-[#fff4f6] text-[#a54661]" : "text-[#aaa4b5] hover:bg-[#fff4f6] hover:text-[#a54661]"}`}><ThumbsDown size={12} /></button>
      </div>}
      {canExpand && <button type="button" aria-expanded={expanded} aria-label={expanded ? "Hide Hub execution details" : "Show Hub execution details"} onClick={() => setExpanded((value) => !value)} className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-[#968da4] transition hover:bg-[#f7f4fa] hover:text-[#5f4b83]">
        <ChevronDown size={11} className={`transition-transform ${expanded ? "rotate-180" : ""}`} />
      </button>}
    </div>
    {expanded && canExpand && <div className="ml-0.5 mt-1 space-y-1 border-l border-[#e4dced] py-0.5 pl-2.5">
      {participants.map((step, index) => <p key={`${step.agentId}-${index}`} className="flex min-w-0 items-center gap-1.5 truncate text-[12px] leading-3.5">
        <CollabMascot collabKey={step.agentId} name={step.agentName} size={16} />
        <span className="min-w-0 flex-1 truncate"><span className="font-medium text-[#66558f]">{agentNameForStep(step.agentName, step.agentId, step.collabIdentity)}</span><span className="text-[#a39bae]"> - {agentTypeForStep(step.kind, step.agentId, step.collabIdentity)} · {agentRoleForStep(step.kind, step.agentId, step.collabIdentity)}</span></span>
      </p>)}
      {tools.map((step, index) => <p key={`${step.toolName}-${index}`} className={`truncate text-[11px] leading-4 ${step.status === "failed" || step.status === "blocked" ? "text-rose-700" : "text-[#817494]"}`}>
        Tool: {step.toolName} · {step.status}
      </p>)}
    </div>}
  </div>
}

function ProfilePhotoActions({ hasPhoto, photoUrl, busy, notice, onUpload, onRemove }: { hasPhoto: boolean; photoUrl?: string | null; busy: boolean; notice: string; onUpload?: (file?: File) => void; onRemove?: () => void }) {
  const inputRef = useRef<HTMLInputElement>(null)
  return <section className="mt-3 rounded-xl border border-[#e7e1f0] bg-[#fbf9fd] p-2.5">
    <div className="flex items-center gap-2.5">
      <span className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-xl border border-[#e8e3ef] bg-[#f0ebf8] text-[#66558f]">
        {hasPhoto && photoUrl ? <img src={photoUrl} alt="Current profile" className="h-full w-full object-cover" /> : <Camera size={17} />}
      </span>
      <div className="min-w-0 flex-1"><p className="text-[11px] font-extrabold text-[#514786]">Profile photo</p><p className="mt-0.5 text-[11px] leading-4 text-[#89839a]">Upload or remove the photo shown on your creator profile. Images go directly to your account, not to AI.</p></div>
    </div>
    <input ref={inputRef} type="file" accept="image/*,.heic,.heif" className="hidden" onChange={(event) => { onUpload?.(event.target.files?.[0]); event.currentTarget.value = "" }} />
    <div className="mt-2.5 flex flex-wrap gap-1.5">
      <button type="button" disabled={busy} onClick={() => inputRef.current?.click()} className="inline-flex h-8 items-center gap-1.5 rounded-lg gradient-brand px-3 text-[12px] font-bold text-white disabled:opacity-50">{busy ? <LoaderCircle size={11} className="animate-spin" /> : <Camera size={11} />} {busy ? "Updating…" : hasPhoto ? "Replace photo" : "Choose photo"}</button>
      {hasPhoto && <button type="button" disabled={busy} onClick={() => onRemove?.()} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-rose-100 bg-white px-3 text-[12px] font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-50"><Trash2 size={11} /> Remove photo</button>}
    </div>
    {notice && <p role="status" className="mt-2 rounded-lg border border-emerald-100 bg-emerald-50 px-2.5 py-2 text-[12px] leading-4 text-emerald-800">{notice}</p>}
    <p className="mt-2 text-[11px] leading-4 text-[#a099ab]">iPhone photos, including HEIC/HEIF, are optimized before upload.</p>
  </section>
}

function ProfileBannerPicker({ metadata, busyId, notice, onChoose }: { metadata: NonNullable<ChatMessage["metadata"]>; busyId: string | null; notice: string; onChoose?: (bannerId: string) => void }) {
  const options = metadata.bannerOptions || []
  if (!options.length) return null
  return <section className="mt-3 rounded-xl border border-[#e7e1f0] bg-[#fbf9fd] p-2.5">
    <div className="mb-2.5"><p className="text-[12px] font-extrabold text-[#514786]">Choose a profile banner</p><p className="mt-0.5 text-[11px] leading-4 text-[#89839a]">Preview the available designs here. Your plan controls which tier banners you can use.</p></div>
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      {options.map((option) => {
        const banner = CREATOR_PROFILE_BANNERS.find((candidate) => candidate.id === option.id)
        if (!banner) return null
        const current = metadata.currentBanner === option.id
        const busy = busyId === option.id
        return <button key={option.id} type="button" disabled={!option.available || current || Boolean(busyId)} aria-pressed={current} onClick={() => onChoose?.(option.id)} className={`min-w-0 overflow-hidden rounded-xl border bg-white text-left transition ${current ? "border-[#aa9bd0] ring-2 ring-[#ece6f5]" : option.available ? "border-[#e9e4f0] hover:border-[#cfc3e0]" : "border-[#eeeaf4] opacity-70"} disabled:cursor-not-allowed`}>
          <div className={`relative h-14 overflow-hidden ${banner.gradient}`}><CreatorProfileBannerArtwork theme={banner.id} /><CreatorTierBannerEffects theme={banner.id} /><span className="absolute left-1.5 top-1.5 rounded-full bg-white/90 px-1.5 py-0.5 text-[6px] font-bold text-[#625780]">{current ? "CURRENT" : option.available ? "PREVIEW" : `${String(option.requiredPlan || "").toUpperCase()} PLAN`}</span></div>
          <div className="p-2"><span className="flex items-center justify-between gap-2"><span className="truncate text-[12px] font-extrabold text-[#413a55]">{banner.name}</span>{busy ? <LoaderCircle size={11} className="shrink-0 animate-spin text-[#66558f]" /> : !option.available ? <LockKeyhole size={10} className="shrink-0 text-[#978da4]" /> : null}</span><span className="mt-1 block min-h-7 text-[11px] leading-3.5 text-[#89839a]">{banner.description}</span><span className={`mt-1.5 block text-[11px] font-bold ${current ? "text-[#66558f]" : option.available ? "text-[#8b68aa]" : "text-[#9690a4]"}`}>{current ? "Current banner" : option.available ? busy ? "Saving…" : "Use this banner" : `Requires ${option.requiredPlan}`}</span></div>
        </button>
      })}
    </div>
    {notice && <p role="status" className="mt-2 rounded-lg border border-emerald-100 bg-emerald-50 px-2.5 py-2 text-[12px] leading-4 text-emerald-800">{notice}</p>}
  </section>
}

function friendlyError(error: any) {
  const code = String(error?.code || error?.message || "")
  if (code === "manager_selector_already_answered") return "That option was already selected. Continue with the latest message in the conversation."
  if (code === "manager_selector_no_longer_available") return "That option is no longer active because the conversation moved on. Use the latest options instead."
  if (code === "manager_inbox_selection_no_longer_available") return "That inbox conversation is no longer in the displayed results. Search again to refresh the options."
  if (code === "unauthorized") return "Your session expired. Sign in again to use Manager."
  if (code === "manager_rate_limit_reached") return "Manager is receiving requests too quickly. Wait a moment and try again."
  if (code === "manager_conversation_limit_reached") return "You’ve reached the conversation limit. Delete an older Manager chat to continue."
  if (code === "ai_max_plan_required") return "The WeCollably Manager chat is available with an active Max plan."
  if (code === "ai_plan_required") return "The WeCollably Manager chat is available with an active Max plan."
  if (code === "username_taken") return "That WeCollably email username is no longer available. Your current address is unchanged."
  if (code === "platform_email_change_limit_reached") return "You’ve used both self-service WeCollably email changes. Contact support for help."
  if (code === "manager_action_expired") return "That confirmation expired. Ask Manager to prepare the change again."
  if (code === "manager_action_not_pending") return "That confirmation is no longer active. Refresh the chat and ask Manager to prepare a new change."
  if (code === "workflow_permission_required") return "The workflow still needs an account permission. Open Manager settings and enable the required permission, then try again."
  if (code === "brand_discovery_requires_matching_source") return "Brand Outreach needs a creator profile match or at least one saved brand category. Choose a source before activating it."
  if (code === "brand_discovery_category_invalid") return "One or more categories are not saved brand tags. Check the category names and try again."
  if (code === "brand_discovery_search_disabled") return "Brand directory search is off in Manager settings. Enable it before activating Brand Outreach."
  if (code === "manager_template_changed") return "That template changed or was removed. Ask Manager to reload your templates and try again."
  if (code === "template_limit_reached") return "You’ve reached your plan’s template limit. Delete a saved template or upgrade before creating another."
  if (code === "signature_feature_plan_required") return "Email signatures are available on Pro and above. No signature was changed."
  if (code === "template_feature_plan_required") return "Your current plan does not include this follow-up template type."
  return error?.message || "The Manager request could not be completed."
}

function managerAudioError(error: any) {
  const code = String(error?.code || error?.message || "")
  if (code === "ai_max_plan_required") return "Voice transcription is available with an active Max plan."
  if (code === "ai_not_configured") return "Voice transcription is not configured on the server yet."
  if (code === "manager_audio_too_large") return "That recording is too large. Try a shorter voice message."
  if (code === "manager_audio_duration_invalid") return "Recordings can be up to 3 minutes long. Please try again."
  if (code === "manager_audio_format_unsupported") return "This browser returned an unsupported audio format. Try Safari or Chrome."
  if (code === "manager_transcription_rate_limit_reached") return "You’ve recorded several messages in a short time. Wait a few minutes and try again."
  if (code === "ai_provider_rate_limited") return "Transcription is busy right now. Wait a moment and try again."
  if (code === "ai_provider_timeout" || code === "request_timeout") return "Transcription took too long. Try a shorter recording."
  if (code === "manager_audio_transcription_empty") return "No speech was detected. Try speaking closer to the microphone."
  return "Could not transcribe that recording. Check your connection and try again."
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
