import { useEffect, useMemo, useRef, useState } from "react"
import { X, ArrowLeft, ArrowRight, Mail, Send, ChevronDown, Check, FileText, Sparkles, Paperclip, Repeat, Users, Crown, Inbox, Loader2, Globe, Save, GripVertical, Lock, Megaphone, CalendarDays, DollarSign, Gift, UserPlus } from "lucide-react"
import PopularBadge from "./PopularBadge"
import SimpleEmailEditor from "./SimpleEmailEditor"
import AiSelect from "./AiSelect"
import {
  AI_TONE_OPTIONS, AI_LENGTH_OPTIONS, AI_GOAL_OPTIONS,
  AI_LANGUAGE_OPTIONS, AI_FORMAT_OPTIONS, AI_EMOJI_OPTIONS,
} from "../lib/aiGeneratorOptions"
import { sendBrandEmails, saveEmailDraft, deleteEmailDraft, toPublicUrl, fetchManualCooldown, hasFollowups, hasOpenedNoReply, hasProContacts, hasAiWriting, aiGenerateTemplate, listCreatorBrandCampaigns, applyToBrandCampaign, type CreatorBrandCampaign, type EmailFormField, type EmailDraft, type ManualCooldownStatus, type PlanName, type PlanFeatures, type AiCreditsStatus, type AiTone, type AiLength, type AiGoal, type AiLanguage, type AiFormat, type AiEmoji } from "../lib/api"
import UpgradePlan from "../components/UpgradePlan"
import Portal from "./Portal"
import Toast from "./Toast"
import CountdownPill from "./CountdownPill"
import EmailVerifiedBadge from "./EmailVerifiedBadge"
import WeCollabVerifiedBadge from "./WeCollabVerifiedBadge"
import { getBrandReplyRate } from "../lib/brandStats"
import { formatAiCreditsBadge, formatAiCreditsCharge, formatAiCreditsTooltip } from "../lib/aiCreditsPresentation"

type TemplateAttachment = { filename: string; contentType?: string; content: string; size?: number }
type Template = {
  id: string
  name: string
  title: string
  body: string
  type?: "initial" | "followup" | "opened_noreply"
  attachments?: TemplateAttachment[]
}
type FollowupDraftStep = { mode: "manual" | "template"; templateId: string; body: string }

export type BrandEmail = {
  email: string
  firstname?: string // opcional
  pro?: boolean 
}

export type Brand = {
  _id: string
  name: string
  description: string
  tags: string[]
  emailList: BrandEmail[] | string[] // tolera legado
  imageUrl?: string
  bannerUrl?: string
  profileBannerUrl?: string
  isWeCollabBusinessBrand?: boolean
  openCampaignCount?: number
  // Stats pré-computadas — opcional pq nem todo caller passa (criar/edit forms).
  stats?: {
    conversationCount: number
    replyCount: number
    openCount: number
    score: number
    updatedAt?: string
  }
}

type Props = {
  brand: Brand | null
  detailsOpen: boolean
  contactOpen: boolean
  onCloseDetails: () => void
  onCloseContact: () => void
  onOpenContact: () => void
  onDismissAll: () => void
  // Threshold dinâmico de "Popular" — vem do listBrands. Brand com
  // stats.score >= esse valor ganha o badge.
  popularThreshold?: number
  outreachDraft?: EmailDraft | null
  onOutreachDraftConsumed?: () => void
  /** Manager-only AI permissions. Normal creator composer behavior is unchanged. */
  managerAiPermissions?: { pitchDraft: boolean; regularFollowupDraft: boolean; openedNoReplyDraft: boolean }
  /** Read-only version used inside the Business profile preview. */
  previewOnly?: boolean
  /** Constrain the read-only preview overlay to its parent panel instead of the viewport. */
  containedPreview?: boolean
}

function isPlatformMailboxAddress(email: string) {
  return String(email || "").trim().toLowerCase().endsWith("@wecollably.com")
}

function restoreSelectedEmails(recipients: unknown, options: BrandEmail[]) {
  const availableByNormalizedEmail = new Map(options.map((option) => [String(option.email).trim().toLowerCase(), option.email]))
  const values = Array.isArray(recipients) ? recipients : []
  return [...new Set(values
    .filter((value): value is string => typeof value === "string")
    .map((value) => availableByNormalizedEmail.get(value.trim().toLowerCase()))
    .filter((value): value is string => Boolean(value)))]
}

function ExpandableCampaignDescription({ description }: { description: string }) {
  const measureRef = useRef<HTMLParagraphElement>(null)
  const [expanded, setExpanded] = useState(false)
  const [canExpand, setCanExpand] = useState(false)
  const [previewText, setPreviewText] = useState(description)

  useEffect(() => {
    const element = measureRef.current
    if (!element) return
    const measure = () => {
      const textNode = element.firstChild
      if (!textNode || textNode.nodeType !== Node.TEXT_NODE || !description) {
        setCanExpand(false)
        setPreviewText(description)
        return
      }

      const range = document.createRange()
      const chars = Array.from(description)
      const renderedChars: Array<{ offset: number; length: number; top: number; right: number }> = []
      let offset = 0
      for (const char of chars) {
        range.setStart(textNode, offset)
        range.setEnd(textNode, offset + char.length)
        const rect = range.getBoundingClientRect()
        if (rect.height > 0) renderedChars.push({ offset, length: char.length, top: Math.round(rect.top), right: rect.right })
        offset += char.length
      }
      range.detach()

      const lineTops = [...new Set(renderedChars.map((char) => char.top))]
      if (lineTops.length <= 5) {
        setCanExpand(false)
        setPreviewText(description)
        return
      }

      const fifthLineTop = lineTops[4]
      const fifthLineChars = renderedChars.filter((char) => char.top === fifthLineTop)
      const fifthLineStart = fifthLineChars[0]?.offset ?? 0
      const maxTextRight = element.getBoundingClientRect().right - 76
      const fittingChars = fifthLineChars.filter((char) => char.right <= maxTextRight)
      const lastFittingChar = fittingChars[fittingChars.length - 1]
      let cutoff = lastFittingChar ? lastFittingChar.offset + lastFittingChar.length : fifthLineStart
      const visiblePrefix = description.slice(0, cutoff)
      const lastWordBoundary = Math.max(visiblePrefix.lastIndexOf(" "), visiblePrefix.lastIndexOf("\n"), visiblePrefix.lastIndexOf("\t"))
      if (lastWordBoundary >= fifthLineStart) cutoff = lastWordBoundary

      setCanExpand(true)
      setPreviewText(description.slice(0, cutoff).trimEnd())
    }
    measure()
    if (typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [description])

  return <div className="relative mt-3">
    <p className="whitespace-pre-wrap break-words text-xs leading-5 text-[#5f5a70]">
      {expanded || !canExpand ? description : <>{previewText}…</>}
      {!expanded && canExpand && <><span> </span><button type="button" onClick={() => setExpanded(true)} aria-expanded="false" className="inline font-semibold text-[#6253a0] hover:text-[#493b82] hover:underline">Read more</button></>}
    </p>
    {expanded && canExpand && <div className="mt-0.5 flex justify-end"><button type="button" onClick={() => setExpanded(false)} aria-expanded="true" className="text-xs font-semibold leading-5 text-[#6253a0] hover:text-[#493b82] hover:underline">Show less</button></div>}
    <p ref={measureRef} aria-hidden="true" className="pointer-events-none invisible absolute left-0 top-0 w-full whitespace-pre-wrap break-words text-xs leading-5">{description}</p>
  </div>
}

export default function BrandPopup(props: Props) {
  if (!props.brand || (!props.detailsOpen && !props.contactOpen)) return null
  return <BrandPopupContent {...props} brand={props.brand} />
}

function BrandPopupContent({
  brand,
  detailsOpen,
  contactOpen,
  onCloseDetails,
  onCloseContact,
  onOpenContact,
  onDismissAll,
  popularThreshold,
  outreachDraft = null,
  onOutreachDraftConsumed,
  managerAiPermissions,
  previewOnly = false,
  containedPreview = false,
}: Omit<Props, "brand"> & { brand: Brand }) {
  // normalize emailList para BrandEmail[] e mostrar apenas o email
  const options = useMemo<BrandEmail[]>(() => {
    const raw = Array.isArray(brand.emailList) ? brand.emailList : []
    return raw
      .map((x: any) => (typeof x === "string" ? { email: x } : x))
      .filter((x: BrandEmail) => x?.email && x.email.trim() !== "")
  }, [brand])

  const [selectedEmails, setSelectedEmails] = useState<string[]>([])
  const [detailsTab, setDetailsTab] = useState<"overview" | "campaigns">("overview")
  const [brandCampaigns, setBrandCampaigns] = useState<CreatorBrandCampaign[]>([])
  const [canApplyToCampaigns, setCanApplyToCampaigns] = useState(false)
  const [campaignsLoading, setCampaignsLoading] = useState(false)
  const [campaignsError, setCampaignsError] = useState("")
  const [campaignsReloadKey, setCampaignsReloadKey] = useState(0)
  const [expandedCampaignId, setExpandedCampaignId] = useState("")
  const [applyingCampaignId, setApplyingCampaignId] = useState("")
  const [campaignApplicationDrafts, setCampaignApplicationDrafts] = useState<Record<string, { message: string; rate: string }>>({})
  const [campaignFormAnswers, setCampaignFormAnswers] = useState<Record<string, Record<string, string | boolean>>>({})
  const [campaignNotice, setCampaignNotice] = useState("")
  const [platformInboxInfoOpen, setPlatformInboxInfoOpen] = useState(true)
  const [allTemplates, setAllTemplates] = useState<Template[]>([])
  const [selectedId, setSelectedId] = useState("")
  const [selectedTemplate, setSelectedTemplate] = useState<Template | null>(null)
  const [sending, setSending] = useState(false)
  const [draftTitle, setDraftTitle] = useState("")
  const [draftBody, setDraftBody] = useState("")
  const [draftSaved, setDraftSaved] = useState(false)
  const [savingDraft, setSavingDraft] = useState(false)
  const [savedBrandDraftId, setSavedBrandDraftId] = useState<string | null>(null)
  const hasOpenCampaigns = Number(brand.openCampaignCount || 0) > 0

  useEffect(() => {
    setDetailsTab("overview")
    setBrandCampaigns([])
    setCanApplyToCampaigns(false)
    setExpandedCampaignId("")
    setCampaignsError("")
    setCampaignNotice("")
  }, [brand._id])

  useEffect(() => {
    if (!hasOpenCampaigns && detailsTab === "campaigns") setDetailsTab("overview")
  }, [detailsTab, hasOpenCampaigns])

  useEffect(() => {
    if (previewOnly || !detailsOpen || contactOpen || !hasOpenCampaigns || detailsTab !== "campaigns") return
    let active = true
    setCampaignsLoading(true)
    setCampaignsError("")
    listCreatorBrandCampaigns(brand._id)
      .then((result) => { if (active) { setBrandCampaigns(result.campaigns); setCanApplyToCampaigns(result.canApply === true) } })
      .catch((cause: any) => { if (active) setCampaignsError(cause?.message || "Could not load campaigns for this brand.") })
      .finally(() => { if (active) setCampaignsLoading(false) })
    return () => { active = false }
  }, [brand._id, contactOpen, detailsOpen, detailsTab, hasOpenCampaigns, previewOnly, campaignsReloadKey])

  // ===== Auto follow-up (config por envio) =====
  // Persiste defaults no localStorage entre envios — user configura uma vez
  // e os próximos envios já abrem com a mesma config. Pode ajustar por envio.
  const FU_DELAY_MIN = 3
  const FU_DELAY_MAX = 30
  const FU_COUNT_MAX = 3
  const FU_LS_KEY = "wecollably.followupDefaults"

  function loadFuDefaults(): { enabled: boolean; delayDays: number; steps: FollowupDraftStep[] } {
    // Prioridade 1: user.followupDefaults (servidor, cross-device) via localStorage do "user"
    try {
      const u = JSON.parse(localStorage.getItem("user") || "null")
      const fd = u?.followupDefaults
      if (fd && (fd.enabled || (fd.templateIds && fd.templateIds.length) || (fd.steps && fd.steps.length))) {
        return {
          enabled:     !!fd.enabled,
          delayDays:   Math.max(FU_DELAY_MIN, Math.min(FU_DELAY_MAX, Number(fd.delayDays) || 7)),
          steps: Array.isArray(fd.steps) && fd.steps.length
            ? fd.steps.slice(0, FU_COUNT_MAX).map((step: any) => ({
                mode: step?.mode === "template" ? "template" : "manual",
                templateId: String(step?.templateId || ""),
                body: String(step?.body || ""),
              }))
            : (Array.isArray(fd.templateIds) ? fd.templateIds.filter(Boolean).slice(0, FU_COUNT_MAX) : []).map((templateId: string) => ({ mode: "template" as const, templateId, body: "" })),
        }
      }
    } catch { /* fall through */ }

    // Prioridade 2: cache local (legado / pré-server-sync)
    try {
      const raw = localStorage.getItem(FU_LS_KEY)
      if (!raw) return { enabled: false, delayDays: 7, steps: [{ mode: "manual", templateId: "", body: "" }] }
      const p = JSON.parse(raw)
      return {
        enabled:     !!p?.enabled,
        delayDays:   Math.max(FU_DELAY_MIN, Math.min(FU_DELAY_MAX, Number(p?.delayDays) || 7)),
        steps: Array.isArray(p?.steps) && p.steps.length
          ? p.steps.slice(0, FU_COUNT_MAX).map((step: any) => ({ mode: step?.mode === "template" ? "template" : "manual", templateId: String(step?.templateId || ""), body: String(step?.body || "") }))
          : (Array.isArray(p?.templateIds) ? p.templateIds.filter(Boolean).slice(0, FU_COUNT_MAX) : []).map((templateId: string) => ({ mode: "template" as const, templateId, body: "" })),
      }
    } catch { return { enabled: false, delayDays: 7, steps: [{ mode: "manual", templateId: "", body: "" }] } }
  }

  const initialFu = loadFuDefaults()
  const [fuEnabled, setFuEnabled] = useState(initialFu.enabled)
  const [fuDelayDays, setFuDelayDays] = useState(initialFu.delayDays)
  const [fuSteps, setFuSteps] = useState<FollowupDraftStep[]>(initialFu.steps.length ? initialFu.steps : [{ mode: "manual", templateId: "", body: "" }])
  const [followupPaneWidth, setFollowupPaneWidth] = useState(420)
  const [isResizingFollowupPane, setIsResizingFollowupPane] = useState(false)
  const followupResizeStart = useRef<{ pointerId: number; x: number; width: number } | null>(null)

  function startFollowupPaneResize(event: React.PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return
    event.preventDefault()
    followupResizeStart.current = { pointerId: event.pointerId, x: event.clientX, width: followupPaneWidth }
    event.currentTarget.setPointerCapture(event.pointerId)
    setIsResizingFollowupPane(true)
  }

  function moveFollowupPaneResize(event: React.PointerEvent<HTMLDivElement>) {
    const start = followupResizeStart.current
    if (!start || start.pointerId !== event.pointerId) return
    const rowWidth = event.currentTarget.parentElement?.getBoundingClientRect().width || window.innerWidth
    const maxWidth = Math.max(320, Math.min(680, rowWidth - 370))
    // The right pane grows when its divider is dragged to the left.
    setFollowupPaneWidth(Math.max(320, Math.min(maxWidth, start.width + start.x - event.clientX)))
  }

  function stopFollowupPaneResize(event: React.PointerEvent<HTMLDivElement>) {
    if (followupResizeStart.current?.pointerId !== event.pointerId) return
    followupResizeStart.current = null
    setIsResizingFollowupPane(false)
  }

  function handleFollowupPaneResizeKey(event: React.KeyboardEvent<HTMLDivElement>) {
    const rowWidth = event.currentTarget.parentElement?.getBoundingClientRect().width || window.innerWidth
    const maxWidth = Math.max(320, Math.min(680, rowWidth - 370))
    if (event.key === "ArrowLeft") {
      event.preventDefault()
      setFollowupPaneWidth(width => Math.min(maxWidth, width + 24))
    } else if (event.key === "ArrowRight") {
      event.preventDefault()
      setFollowupPaneWidth(width => Math.max(320, width - 24))
    } else if (event.key === "Home") {
      event.preventDefault()
      setFollowupPaneWidth(320)
    } else if (event.key === "End") {
      event.preventDefault()
      setFollowupPaneWidth(maxWidth)
    }
  }

  // Opened-no-reply: toggle + template picker pra follow-up condicional que
  // só dispara se o contato abriu mas não respondeu. Single template + delay
  // após open detectado. Persistido em localStorage pra recall cross-popup.
  const ONR_LS_KEY = "send.openedNoreply.defaults"
  const initialOnr = (() => {
    try {
      const raw = localStorage.getItem(ONR_LS_KEY)
      if (!raw) return { enabled: false, mode: "manual" as const, templateId: "", body: "", delayDays: 2 }
      const p = JSON.parse(raw)
      return {
        enabled: !!p.enabled,
        mode: p.mode === "template" ? "template" as const : "manual" as const,
        templateId: String(p.templateId || ""),
        body: String(p.body || ""),
        delayDays: Number.isFinite(p.delayDays) ? p.delayDays : 2,
      }
    } catch { return { enabled: false, mode: "manual" as const, templateId: "", body: "", delayDays: 2 } }
  })()
  const [onrEnabled, setOnrEnabled] = useState(initialOnr.enabled)
  const [onrMode, setOnrMode] = useState<"manual" | "template">(initialOnr.mode)
  const [onrTemplateId, setOnrTemplateId] = useState(initialOnr.templateId)
  const [onrBody, setOnrBody] = useState(initialOnr.body)
  const [onrDelayDays, setOnrDelayDays] = useState(initialOnr.delayDays)

  // Sincroniza pro localStorage sempre que algo muda (debounced trivial — useEffect já é assíncrono)
  useEffect(() => {
    if (previewOnly) return
    try {
      localStorage.setItem(FU_LS_KEY, JSON.stringify({
        enabled: fuEnabled,
        delayDays: fuDelayDays,
        steps: fuSteps,
      }))
    } catch { /* quota / private mode */ }
  }, [fuEnabled, fuDelayDays, fuSteps, previewOnly])

  useEffect(() => {
    if (previewOnly) return
    try {
      localStorage.setItem(ONR_LS_KEY, JSON.stringify({
        enabled: onrEnabled, mode: onrMode, templateId: onrTemplateId, body: onrBody, delayDays: onrDelayDays,
      }))
    } catch { /* quota / private mode */ }
  }, [onrEnabled, onrMode, onrTemplateId, onrBody, onrDelayDays, previewOnly])

  // Separa templates por tipo — initial vai no seletor principal, followup
  // alimenta os slots da seção Auto follow-up. opened_noreply é o novo tipo
  // condicional ("abriu mas não respondeu").
  const initialTemplates       = useMemo(() => allTemplates.filter((t) => (t.type || "initial") === "initial"), [allTemplates])
  const followupTemplates      = useMemo(() => allTemplates.filter((t) => t.type === "followup"), [allTemplates])
  const openedNoreplyTemplates = useMemo(() => allTemplates.filter((t) => t.type === "opened_noreply"), [allTemplates])

  const [showUpgrade, setShowUpgrade] = useState(false)
  const [upgradeDefaultPlan, setUpgradeDefaultPlan] = useState<"pro" | "plus" | "max">("pro")
  const [upgradeReason, setUpgradeReason] = useState("This contact is locked on your current plan. Upgrade to unlock PRO contacts.")

  function openUpgradeModal(defaultPlan: "pro" | "plus" | "max", reason: string) {
    setUpgradeDefaultPlan(defaultPlan)
    setUpgradeReason(reason)
    setShowUpgrade(true)
  }
  const [user, setUser] = useState<{ plan: PlanName; planFeatures?: PlanFeatures; monthEmailsSent?: number; emailsPerMonthLimit?: number } | null>(null)
  const [toast, setToast] = useState<{ type: "success" | "error" | "info"; message: string } | null>(null)

  // ===== AI generator inline (compact mode) =====
  // Gera um email só pra essa brand sem precisar salvar como template.
  // Resultado preenche subject/body direto no draft (não toca em template).
  const [aiOpen, setAiOpen] = useState(() => {
    try {
      return ["aiPanel", "aiGoal", "aiGenerate"].includes(sessionStorage.getItem("wecollably.firstPitchStep") || "")
    } catch { return false }
  })
  const [aiPrompt, setAiPrompt] = useState("")
  const [aiGenerating, setAiGenerating] = useState(false)
  const [aiCredits, setAiCredits] = useState<AiCreditsStatus | null>(null)

  // Defaults persistentes: backend (user.aiGeneratorDefaults) > localStorage > "".
  // Mesma key+ordem usadas em InfluencerTemplate — UX cross-página consistente.
  const initialAiOpts = useMemo(() => {
    try {
      const userData = JSON.parse(localStorage.getItem("user") || "null") || {}
      const ls = JSON.parse(localStorage.getItem("wecollably.aiGeneratorDefaults") || "null") || {}
      const src = userData.aiGeneratorDefaults || ls || {}
      return {
        tone:     String(src.tone     ?? ""),
        length:   String(src.length   ?? ""),
        goal:     String(src.goal     ?? ""),
        language: String(src.language ?? ""),
        format:   String(src.format   ?? ""),
        emoji:    String(src.emoji    ?? ""),
      }
    } catch {
      return { tone: "", length: "", goal: "", language: "", format: "", emoji: "" }
    }
  }, [])
  const [aiTone,     setAiTone]     = useState<AiTone     | "">(initialAiOpts.tone     as AiTone     | "")
  const [aiLength,   setAiLength]   = useState<AiLength   | "">(initialAiOpts.length   as AiLength   | "")
  const [aiGoal,     setAiGoal]     = useState<AiGoal     | "">(initialAiOpts.goal     as AiGoal     | "")
  const [aiLanguage, setAiLanguage] = useState<AiLanguage | "">(initialAiOpts.language as AiLanguage | "")
  const [aiFormat,   setAiFormat]   = useState<AiFormat   | "">(initialAiOpts.format   as AiFormat   | "")
  const [aiEmoji,    setAiEmoji]    = useState<AiEmoji    | "">(initialAiOpts.emoji    as AiEmoji    | "")

  // Sync pra localStorage em toda mudança (sobrevive reload sem precisar do backend).
  useEffect(() => {
    if (previewOnly) return
    try {
      localStorage.setItem("wecollably.aiGeneratorDefaults", JSON.stringify({
        tone: aiTone, length: aiLength, goal: aiGoal,
        language: aiLanguage, format: aiFormat, emoji: aiEmoji,
      }))
    } catch {}
  }, [aiTone, aiLength, aiGoal, aiLanguage, aiFormat, aiEmoji, previewOnly])

  // Anexos manuais + ref pro input file
  const [extraAttachments, setExtraAttachments] = useState<TemplateAttachment[]>([])
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  function pickFiles() { fileInputRef.current?.click() }
  function removeAttachment(idx: number) {
    setDraftSaved(false)
    setExtraAttachments(prev => prev.filter((_, i) => i !== idx))
  }
  async function handleFilesSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || [])
    e.target.value = ""
    const MAX_TOTAL = 10 * 1024 * 1024
    const MAX_FILES = 5
    const currentTotal = combinedAttachments.reduce((s, a) => s + (a.size || 0), 0)
    const remaining = MAX_FILES - combinedAttachments.length
    if (remaining <= 0) { setToast({ type: "info", message: `Max ${MAX_FILES} files.` }); return }
    const toAdd: TemplateAttachment[] = []
    let running = currentTotal
    for (const f of files.slice(0, remaining)) {
      if (running + f.size > MAX_TOTAL) {
        setToast({ type: "info", message: "Attachments exceed 10MB total." }); break
      }
      running += f.size
      const content = await fileToBase64(f)
      toAdd.push({ filename: f.name, contentType: f.type || "application/octet-stream", content, size: f.size })
    }
    if (toAdd.length > 0) { setDraftSaved(false); setExtraAttachments(prev => [...prev, ...toAdd]) }
  }

  // Anti-spam: cooldown por email (map para lookup rápido)
  const [cooldownMap, setCooldownMap] = useState<Map<string, ManualCooldownStatus>>(new Map())
  function isBlocked(email: string) {
    const s = cooldownMap.get(email.toLowerCase())
    return !!s && !s.allowed
  }
  function cooldownOf(email: string) {
    return cooldownMap.get(email.toLowerCase())
  }

  // Fetch cooldown sempre que o painel de contato abrir (ou trocar de brand)
  useEffect(() => {
    if (previewOnly || !contactOpen) return
    const emails = options.map(o => o.email)
    if (emails.length === 0) return
    let alive = true
    fetchManualCooldown(emails).then(arr => {
      if (!alive) return
      const m = new Map<string, ManualCooldownStatus>()
      for (const s of arr) m.set(s.email.toLowerCase(), s)
      setCooldownMap(m)
      // Remove dos selecionados qualquer email agora bloqueado
      setSelectedEmails(prev => prev.filter(e => {
        const st = m.get(e.toLowerCase())
        return !st || st.allowed
      }))
    }).catch(() => {})
    return () => { alive = false }
  }, [contactOpen, options, previewOnly])

  useEffect(() => {
    const raw = localStorage.getItem("user")
    if (raw) {
      try {
        const parsed = JSON.parse(raw)
        setUser({
          plan: (parsed?.plan as any) || "free",
          planFeatures: parsed?.planFeatures,
          monthEmailsSent: parsed?.monthEmailsSent ?? 0,
          emailsPerMonthLimit: parsed?.emailsPerMonthLimit ?? 0,
        })
      } catch {}
    }
  }, [])

  // carrega templates do localStorage
  useEffect(() => {
    const userData = localStorage.getItem("user")
    if (userData) {
      const parsed = JSON.parse(userData)
      if (parsed?.templates) setAllTemplates(parsed.templates)
    }
  }, [])

  // Draft persistence — sobrevive a F5 sem precisar persistir no Mongo. Por
  // (user implícito × brand): localStorage já é per-browser/per-user.
  // Limpa automaticamente após envio bem-sucedido (lá embaixo).
  const DRAFT_LS_PREFIX = "wecollably.draft.brand."
  const draftKey = (id: string) => `${DRAFT_LS_PREFIX}${id}`

  // Quando troca de brand: limpa seleção + tenta restaurar draft salvo
  useEffect(() => {
    setSelectedEmails([])
    setSelectedId("")
    setSelectedTemplate(null)

    if (!brand?._id) {
      setDraftTitle("")
      setDraftBody("")
      setDraftSaved(false)
      return
    }
    if (outreachDraft?.kind === "brand" && outreachDraft.brandId === brand._id) {
      setSavedBrandDraftId(outreachDraft.id)
      setDraftTitle(outreachDraft.subject || "")
      setDraftBody(outreachDraft.html || "")
      setSelectedEmails(restoreSelectedEmails(outreachDraft.recipients, options))
      setDraftSaved(true)
      try {
        localStorage.setItem(draftKey(brand._id), JSON.stringify({
          id: outreachDraft.id,
          title: outreachDraft.subject || "",
          body: outreachDraft.html || "",
          recipientEmails: outreachDraft.recipients,
          savedAt: Date.now(),
        }))
      } catch {}
      return
    }
    try {
      const raw = localStorage.getItem(draftKey(brand._id))
      if (raw) {
        const stored = JSON.parse(raw) as { id?: string; title?: string; body?: string; recipientEmails?: string[] }
        if (stored && (stored.title?.trim() || (stored.body && isBodyFilled(stored.body)) || stored.recipientEmails?.length)) {
          setSavedBrandDraftId(stored.id || null)
          setDraftTitle(stored.title || "")
          setDraftBody(stored.body || "")
          setSelectedEmails(restoreSelectedEmails(stored.recipientEmails, options))
          setDraftSaved(!!stored.id)
          return
        }
      }
    } catch {}
    setDraftTitle("")
    setDraftBody("")
    setDraftSaved(false)
    setSavedBrandDraftId(null)
  }, [brand?._id, outreachDraft?.id])

  // Salva o draft no localStorage enquanto o user digita (debounce). Se tem
  // template selecionado, persiste o ESTADO EDITADO (selectedTemplate.title/body)
  // pra não perder edições. Drafts vazios/default são REMOVIDOS — evita lixo.
  useEffect(() => {
    if (previewOnly || !brand?._id) return
    const id = brand._id
    const t = setTimeout(() => {
      const title = (selectedTemplate?.title ?? draftTitle) || ""
      const body  = (selectedTemplate?.body  ?? draftBody)  || ""
      const isEmpty = !title.trim() && !isBodyFilled(body) && selectedEmails.length === 0
      if (isEmpty) {
        localStorage.removeItem(draftKey(id))
      } else {
        try {
          localStorage.setItem(draftKey(id), JSON.stringify({
            id: savedBrandDraftId || undefined, title, body, recipientEmails: selectedEmails, savedAt: Date.now(),
          }))
        } catch {}
      }
    }, 400)
    return () => clearTimeout(t)
  }, [brand?._id, selectedTemplate, draftTitle, draftBody, selectedEmails, savedBrandDraftId, previewOnly])

  async function saveBrandDraftNow() {
    if (previewOnly || !brand?._id || savingDraft) return
    const title = (selectedTemplate?.title ?? draftTitle) || ""
    const body = (selectedTemplate?.body ?? draftBody) || ""
    if (!title.trim() && !isBodyFilled(body) && selectedEmails.length === 0) return
    setSavingDraft(true)
    try {
      const result = await saveEmailDraft({
        ...(savedBrandDraftId ? { id: savedBrandDraftId } : {}),
        kind: "brand",
        brandId: brand._id,
        brandName: brand.name,
        recipients: selectedEmails,
        recipientText: "",
        subject: title,
        html: body,
        attachments: [],
      })
      setSavedBrandDraftId(result.draft.id)
      localStorage.setItem(draftKey(brand._id), JSON.stringify({
        id: result.draft.id, title, body, recipientEmails: selectedEmails, savedAt: Date.now(),
      }))
      setDraftSaved(true)
      setToast({
        type: "success",
        message: combinedAttachments.length > 0
          ? "Draft saved for this brand. Reattach files when you return."
          : "Draft saved for this brand. You can continue it later.",
      })
    } catch {
      setToast({ type: "error", message: "Could not save this draft. Try again." })
    } finally {
      setSavingDraft(false)
    }
  }

  function toggleSelectionGuarded(email: string, isPro?: boolean) {
    if (!previewOnly && isPro && !hasProContacts(user?.planFeatures)) {
      openUpgradeModal("pro", "Upgrade to Pro to unlock PRO brand contacts.")
      return
    }
  
    setDraftSaved(false)
    setSelectedEmails(prev =>
      prev.includes(email) ? prev.filter(x => x !== email) : [...prev, email]
    )
    if (!previewOnly && !selectedEmails.includes(email)) {
      window.dispatchEvent(new Event("first-pitch:recipient-selected"))
    }
  }

  function pickTemplate(id: string) {
    setDraftSaved(false)
    setSelectedId(id)
    const found = id ? allTemplates.find(t => t.id === id) || null : null
    setSelectedTemplate(found)
    if (found) {
      setDraftTitle(found.title || "")
      setDraftBody(found.body || "")
    } else {
      setDraftTitle("")
      setDraftBody("")
    }
    setTemplateMenuOpen(false)
  }

  // Lê aiCredits inicial do localStorage user (sincronizado pelo api.ts).
  useEffect(() => {
    try {
      const u = JSON.parse(localStorage.getItem("user") || "null")
      if (u?.aiCredits) setAiCredits(u.aiCredits)
    } catch {}
  }, [])

  async function runAiGenerate() {
    if (!brand || previewOnly) return
    if (!hasAiWriting(user?.planFeatures)) {
      setAiOpen(false)
      openUpgradeModal("plus", "AI-assisted writing is available on Plus and Max.")
      return
    }
    const prompt = aiPrompt.trim()
    // Prompt opcional quando goal foi escolhido — goal + brandId já dão contexto
    // suficiente. Se nenhum dos dois, exige texto mínimo.
    if (prompt.length < 5 && !aiGoal) {
      setToast({ type: "error", message: "Tell me a bit more about what you want — or pick a goal." })
      return
    }
    const brandName = brand.name
    const brandId = brand._id
    setAiGenerating(true)
    window.dispatchEvent(new Event("first-pitch:ai-started"))
    try {
      // Manda só o prompt do usuário — backend usa brandId pra puxar contexto
      // web-cached da marca (Responses API + web_search com TTL).
      const { template: out, credits, user: freshUser } = await aiGenerateTemplate(prompt, "initial", {
        brandId,
        ...(aiTone     ? { tone:     aiTone     } : {}),
        ...(aiLength   ? { length:   aiLength   } : {}),
        ...(aiGoal     ? { goal:     aiGoal     } : {}),
        ...(aiLanguage ? { language: aiLanguage } : {}),
        ...(aiFormat   ? { format:   aiFormat   } : {}),
        ...(aiEmoji    ? { emoji:    aiEmoji    } : {}),
      })
      // Sincroniza UI com a fonte de verdade do backend (aiGeneratorDefaults).
      const srv = freshUser?.aiGeneratorDefaults
      if (srv) {
        setAiTone(    String(srv.tone     ?? "") as AiTone     | "")
        setAiLength(  String(srv.length   ?? "") as AiLength   | "")
        setAiGoal(    String(srv.goal     ?? "") as AiGoal     | "")
        setAiLanguage(String(srv.language ?? "") as AiLanguage | "")
        setAiFormat(  String(srv.format   ?? "") as AiFormat   | "")
        setAiEmoji(   String(srv.emoji    ?? "") as AiEmoji    | "")
      }
      if (credits) setAiCredits(credits)
      // Limpa template selecionado (este draft é one-off, não está vinculado a nenhum)
      setSelectedId("")
      setSelectedTemplate(null)
      setDraftTitle(out.subject || "")
      setDraftBody(out.body || "")
      setDraftSaved(false)
      setAiOpen(false)
      setAiPrompt("")
      window.dispatchEvent(new Event("first-pitch:ai-finished"))
      setToast({
        type: "success",
        message: credits?.cost
          ? `Generated for ${brandName} (${formatAiCreditsCharge(credits.cost)} used).`
          : `Generated for ${brandName}.`,
      })
    } catch (err: any) {
      window.dispatchEvent(new Event("first-pitch:ai-failed"))
      if (err?.code === "ai_plan_required") {
        openUpgradeModal("plus", "AI-assisted writing is available on Plus and Max.")
      } else if (err?.code === "ai_credits_exhausted") {
        if (user?.plan === "plus") openUpgradeModal("max", "Upgrade to Max for a higher monthly AI allowance.")
        else setToast({ type: "error", message: err?.message || "AI credits exhausted." })
      } else {
        setToast({ type: "error", message: err?.message || "Failed to generate." })
      }
    } finally {
      setAiGenerating(false)
    }
  }

  async function generateFollowupWithAi(type: "followup" | "opened_noreply", prompt: string) {
    if (!brand || previewOnly) throw new Error("AI generation is unavailable in preview.")
    if (type === "followup" && managerAiPermissions?.regularFollowupDraft === false) throw new Error("AI regular follow-up drafts are disabled in Manager settings.")
    if (type === "opened_noreply" && managerAiPermissions?.openedNoReplyDraft === false) throw new Error("AI opened-no-reply drafts are disabled in Manager settings.")
    if (!hasAiWriting(user?.planFeatures)) throw new Error("AI-assisted writing is available on Plus and Max.")
    const context = [
      `Write a concise ${type === "opened_noreply" ? "follow-up for a brand that opened the creator's pitch but did not reply" : "polite follow-up to the creator's initial brand pitch"}.`,
      `Brand: ${brand.name}.`,
      draftTitle.trim() ? `Initial email subject: ${draftTitle.trim()}.` : "",
      draftBody.trim() ? `Initial pitch context: ${htmlPreviewTpl(draftBody, 320)}` : "",
      prompt.trim(),
    ].filter(Boolean).join("\n").slice(0, 800)
    const result = await aiGenerateTemplate(context, type, {
      brandId: brand._id,
      ...(aiTone ? { tone: aiTone } : {}),
      ...(aiLength ? { length: aiLength } : {}),
      ...(aiGoal ? { goal: aiGoal } : {}),
      ...(aiLanguage ? { language: aiLanguage } : {}),
      ...(aiFormat ? { format: aiFormat } : {}),
      ...(aiEmoji ? { emoji: aiEmoji } : {}),
    })
    if (result.credits) setAiCredits(result.credits)
    if (result.user) setUser((current) => ({ ...(current || { plan: "free" as PlanName }), ...result.user }))
    return result.template.body
  }

  // ===== Template dropdown (custom) =====
  const [templateMenuOpen, setTemplateMenuOpen] = useState(false)
  const templateMenuRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    if (!templateMenuOpen) return
    function onDoc(e: MouseEvent) {
      if (!templateMenuRef.current?.contains(e.target as Node)) {
        setTemplateMenuOpen(false)
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setTemplateMenuOpen(false)
    }
    document.addEventListener("mousedown", onDoc)
    document.addEventListener("keydown", onKey)
    return () => {
      document.removeEventListener("mousedown", onDoc)
      document.removeEventListener("keydown", onKey)
    }
  }, [templateMenuOpen])

  const currentTemplate = allTemplates.find(t => t.id === selectedId) || null
  // Anexos efetivos = os do template selecionado + os adicionados manualmente
  const combinedAttachments: TemplateAttachment[] = [
    ...((selectedTemplate?.attachments || currentTemplate?.attachments || []) as TemplateAttachment[]),
    ...extraAttachments,
  ]

  // 👇 novo: envio chamando a API do backend
  async function handleSend() {
    if (!brand || previewOnly) return
    if (sending) return // evita clique duplo
    if (!hasProContacts(user?.planFeatures) && selectedEmails.some(e => options.find(o => o.email === e && o.pro))) {
      openUpgradeModal("pro", "Upgrade to Pro to unlock PRO brand contacts.")
      return
    }    
  
    // de-dupe e sanity
    const unique = Array.from(new Set(selectedEmails.map(e => String(e || "").trim()).filter(Boolean)))
    if (unique.length === 0) {
      setToast({ type: "info", message: "Select at least one email address." })
      return
    }
  
    // Subject + body são obrigatórios. Sem fallback "Hello {{firstName}}…" —
    // o user precisa preencher ou escolher um template. O botão Send já fica
    // disabled quando algum dos dois falta, mas mantemos a defesa aqui também.
    const title = (selectedTemplate?.title ?? draftTitle).trim()
    const body  = (selectedTemplate?.body  ?? draftBody).trim()
    if (!title || !isBodyFilled(body)) {
      setToast({ type: "info", message: "Fill in the subject and the message before sending." })
      return
    }

    const fuStepReady = (step: FollowupDraftStep) => {
      const templateBody = step.mode === "template"
        ? followupTemplates.find((template) => template.id === step.templateId)?.body
        : undefined
      return (step.mode !== "template" || !!step.templateId)
        && isBodyFilled(templateBody || step.body)
    }
    if (hasFollowups(user?.planFeatures) && fuEnabled && (!fuSteps.length || fuSteps.some((step) => !fuStepReady(step)))) {
      setToast({ type: "error", message: "Auto follow-up is on, but a message is empty. Add text to every enabled follow-up or turn Auto follow-up off." })
      document.querySelector<HTMLElement>('[data-tour="contact-followup"]')?.scrollIntoView({ behavior: "smooth", block: "nearest" })
      return
    }
    const onrTemplateBody = openedNoreplyTemplates.find((template) => template.id === onrTemplateId)?.body
    const onrReady = onrMode === "template"
      ? !!onrTemplateId && isBodyFilled(onrTemplateBody || onrBody)
      : isBodyFilled(onrBody)
    if (hasOpenedNoReply(user?.planFeatures) && onrEnabled && !onrReady) {
      setToast({ type: "error", message: "Opened but no reply is on, but its message is empty. Add text or turn this reminder off." })
      document.querySelector<HTMLElement>('[data-tour="contact-followup"]')?.scrollIntoView({ behavior: "smooth", block: "nearest" })
      return
    }


    try {
      setSending(true)
  
      // Follow-up can be typed here, selected from a saved template, or generated by AI.
      const fuPayload = (hasFollowups(user?.planFeatures) && fuEnabled)
        ? {
            enabled: true,
            delayDays: fuDelayDays,
            templateIds: fuSteps.map((step) => step.mode === "template" ? step.templateId : ""),
            messages: fuSteps,
          }
        : undefined

      const onrPayload = (hasOpenedNoReply(user?.planFeatures) && onrEnabled)
        ? { enabled: true, mode: onrMode, templateId: onrTemplateId, body: onrBody, delayDays: onrDelayDays }
        : undefined

      const resp = await sendBrandEmails({
        brandId: brand._id,
        emails: unique,
        template: { title, body },
        ...(combinedAttachments.length > 0 ? { attachments: combinedAttachments } : {}),
        ...(fuPayload ? { followup: fuPayload } : {}),
        ...(onrPayload ? { openedNoreply: onrPayload } : {}),
      })

      if (resp.sent > 0) window.dispatchEvent(new Event("first-pitch:sent"))

      // Atualiza o cache do user no localStorage com user fresco (inclui o
      // novo followupDefaults persistido pelo backend) pra próxima abertura
      // do popup já hidratar com a config correta cross-device.
      if ((resp as any).user) {
        try { localStorage.setItem("user", JSON.stringify((resp as any).user)) } catch {}
      }

      // Atualiza cooldownMap com os bloqueados retornados (UI mostra timer)
      const cooldownFails = resp.failed.filter(f => f.error === "manual_cooldown" && f.nextAllowedAt)
      if (cooldownFails.length > 0) {
        setCooldownMap(m => {
          const n = new Map(m)
          for (const f of cooldownFails) {
            n.set(f.email.toLowerCase(), {
              email: f.email.toLowerCase(),
              allowed: false,
              lastSentAt: null,
              lastReplyAt: null,
              nextAllowedAt: f.nextAllowedAt!,
              remainingMs: f.remainingMs || 0,
              cooldownHours: f.cooldownHours || 24,
            })
          }
          return n
        })
        setSelectedEmails(prev => prev.filter(e => !cooldownFails.some(f => f.email.toLowerCase() === e.toLowerCase())))
      }

      if (resp.failed.length === 0) {
        setToast({
          type: "success",
          message: `${resp.sent} ${resp.sent === 1 ? "contact reached" : "contacts reached"} successfully.`,
        })
        // Draft enviado com sucesso — descarta do localStorage e reseta editor
        if (brand?._id) localStorage.removeItem(draftKey(brand._id))
        if (savedBrandDraftId) await deleteEmailDraft(savedBrandDraftId).catch(() => {})
        setSavedBrandDraftId(null)
        onOutreachDraftConsumed?.()
        setSelectedTemplate(null)
        setSelectedId("")
        setDraftTitle("")
        setDraftBody("")
        setSelectedEmails([])
        setDraftSaved(false)
        // Refresh cooldown pra refletir os recém-enviados
        const sentEmails = unique.filter(e => !cooldownFails.some(f => f.email.toLowerCase() === e.toLowerCase()))
        if (sentEmails.length > 0) {
          fetchManualCooldown(options.map(o => o.email)).then(arr => {
            const m = new Map<string, ManualCooldownStatus>()
            for (const s of arr) m.set(s.email.toLowerCase(), s)
            setCooldownMap(m)
          }).catch(() => {})
        }
      } else {
        const cooldownCount = cooldownFails.length
        const others = resp.failed.filter(f => f.error !== "manual_cooldown")
        const parts: string[] = []
        if (resp.sent > 0) parts.push(`Sent: ${resp.sent}`)
        if (cooldownCount > 0) parts.push(`${cooldownCount} blocked by cooldown`)
        if (others.length > 0) parts.push(`Errors: ${others.slice(0, 2).map(f => `${f.email}: ${f.error}`).join(" | ")}`)
        setToast({
          type: cooldownCount === resp.failed.length && resp.sent === 0 ? "info" : "error",
          message: parts.join(" · "),
        })
      }
    } catch (e: any) {
      // quando o api.ts detecta google_reauth_required ele:
      // 1) busca a URL de reconnect
      // 2) redireciona para o Google
      // 3) lança "GOOGLE_REAUTH_REDIRECT" para interromper a UI
      if (String(e?.message) === "GOOGLE_REAUTH_REDIRECT") return
      setToast({
        type: "error",
        message: `Failed to send: ${e?.message || e}`,
      })
    } finally {
      setSending(false)
    }
  }

  async function submitCampaignApplication(campaign: CreatorBrandCampaign) {
    if (applyingCampaignId) return
    const draft = campaignApplicationDrafts[campaign.id] || { message: "", rate: "" }
    const proposedRateUsd = draft.rate.trim() ? Number(draft.rate) : null
    if (!campaign.applicationForm && proposedRateUsd != null && (!Number.isFinite(proposedRateUsd) || proposedRateUsd < 0)) {
      setCampaignsError("Enter a valid proposed rate or leave it blank.")
      return
    }
    setApplyingCampaignId(campaign.id)
    setCampaignsError("")
    setCampaignNotice("")
    try {
      await applyToBrandCampaign(brand._id, campaign.id, campaign.applicationForm
        ? { answers: campaignFormAnswers[campaign.id] || {} }
        : { message: draft.message.trim(), proposedRateUsd })
      setCampaignNotice("Your application was sent to the brand. You’ll receive the decision in your WeCollab inbox.")
      setExpandedCampaignId("")
      setCampaignsReloadKey((value) => value + 1)
    } catch (cause: any) {
      const error = String(cause?.message || "Could not send your application.")
      setCampaignsError(error.replaceAll("_", " "))
    } finally {
      setApplyingCampaignId("")
    }
  }

  function updateCampaignAnswer(campaignId: string, fieldId: string, value: string | boolean) {
    setCampaignFormAnswers((current) => ({ ...current, [campaignId]: { ...(current[campaignId] || {}), [fieldId]: value } }))
  }

  function updateCampaignDraft(campaignId: string, patch: Partial<{ message: string; rate: string }>) {
    setCampaignApplicationDrafts((current) => ({
      ...current,
      [campaignId]: { ...(current[campaignId] || { message: "", rate: "" }), ...patch },
    }))
  }

  function maskEmail(email: string) {
    const [user, domain] = email.split("@")
    return user.slice(0, 3) + "***@" + domain
  }  

  const tags = (brand.tags ?? []).filter(t => t && t.trim() !== "")
  const firstPitchRecipientEmail = options.find(opt => !opt.pro && !isBlocked(opt.email))?.email
  // contactOpen tem precedência (substitui details mesmo se detailsOpen=true)
  const view: "contact" | "details" | null = contactOpen ? "contact" : detailsOpen ? "details" : null

  const popup = <section
      className={`${containedPreview && previewOnly
        ? view === "details"
          ? "absolute inset-0 z-[20] flex overflow-hidden bg-black/45 backdrop-blur-sm"
          : "absolute inset-0 z-[20] flex items-center justify-center bg-black/45 p-2 backdrop-blur-sm sm:p-4"
        : `fixed inset-0 flex items-center justify-center ${previewOnly
          ? "z-[1300] bg-black/40 p-3 backdrop-blur-sm sm:p-6"
          : "z-[1000] bg-black/50 p-0 sm:p-4 lg:px-8 lg:py-2 sm:backdrop-blur-sm"}`}`}
      onClick={onDismissAll}
    >
      <div
        onClick={e => e.stopPropagation()}
        className={`relative flex flex-col overflow-hidden bg-white shadow-2xl ${previewOnly
          ? containedPreview
            ? view === "details"
              ? "h-full w-full max-w-none rounded-none"
              : "h-full w-full max-w-[64rem] rounded-[20px] sm:rounded-[24px]"
            : "h-[min(84dvh,50rem)] w-[min(92vw,64rem)] rounded-[24px]"
          : view === "contact"
            ? "h-full w-full rounded-none sm:h-[min(92vh,56rem)] sm:max-h-[92vh] sm:rounded-[24px] lg:max-w-[min(96vw,1440px)]"
            : "h-full w-full max-w-2xl rounded-none sm:h-[min(94dvh,64rem)] sm:max-h-[94dvh] sm:rounded-[24px] lg:max-w-4xl"}`}
      >

        {/* ===================== DETAILS VIEW ===================== */}
        {view === "details" && (
          <>
            {/* HERO image — full-width, same vibe do card */}
            <div className="relative h-[260px] shrink-0 overflow-hidden bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1]">
              {(brand.profileBannerUrl || brand.bannerUrl || brand.imageUrl) ? (
                <img
                  src={toPublicUrl(brand.profileBannerUrl || brand.bannerUrl || brand.imageUrl)}
                  alt={brand.name}
                  className="absolute inset-0 w-full h-full min-w-full min-h-full object-cover object-center"
                />
              ) : (
                <div className="absolute inset-0 flex items-center justify-center">
                  <span className="text-white/40 text-7xl font-bold tracking-tight">{brand.name.charAt(0)}</span>
                </div>
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent pointer-events-none" />

              {/* Close X discreto */}
              <button
                onClick={onCloseDetails}
                aria-label="Close"
                className="absolute top-4 right-4 w-9 h-9 rounded-full bg-black/30 hover:bg-black/50 backdrop-blur-md flex items-center justify-center text-white transition"
              >
                <X size={18} strokeWidth={2.5} />
              </button>

              {brand.isWeCollabBusinessBrand && <span className="absolute left-4 top-4 grid h-11 w-11 place-items-center rounded-full border border-white/90 bg-white/95 shadow-lg backdrop-blur" title="Official WeCollab Business brand"><WeCollabVerifiedBadge iconOnly size={25} title="Official WeCollab Business brand" /></span>}

              {/* Brand identity sobreposto */}
              <div className="absolute bottom-0 left-0 right-0 p-6 text-white">
                <h2 className="text-2xl font-bold tracking-tight drop-shadow-sm">{brand.name}</h2>
                {tags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mt-2.5">
                    {tags.map(t => (
                      <span
                        key={t}
                        className="text-[11px] font-medium px-2.5 py-1 rounded-full bg-white/15 backdrop-blur-sm border border-white/20"
                      >
                        {t}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {!previewOnly && hasOpenCampaigns && <div className="flex shrink-0 items-center gap-2 border-b border-[#eeeaf4] px-6 py-3" role="tablist" aria-label={`${brand.name} information`}>
              <button type="button" role="tab" aria-selected={detailsTab === "overview"} onClick={() => setDetailsTab("overview")} className={`rounded-full px-4 py-2 text-xs font-bold transition ${detailsTab === "overview" ? "bg-[#2f2b54] text-white" : "text-[#77718f] hover:bg-[#f6f3fa]"}`}>Overview</button>
              <button type="button" role="tab" aria-selected={detailsTab === "campaigns"} onClick={() => { setDetailsTab("campaigns"); setCampaignNotice("") }} className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-bold transition ${detailsTab === "campaigns" ? "bg-[#2f2b54] text-white" : "text-[#77718f] hover:bg-[#f6f3fa]"}`}><Megaphone size={14} /> Campaigns<span className={`rounded-full px-1.5 py-0.5 text-[9px] ${detailsTab === "campaigns" ? "bg-white/20" : "bg-[#f0ebf8] text-[#6656a0]"}`}>{brand.openCampaignCount}</span></button>
            </div>}

            {detailsTab === "overview" || previewOnly || !hasOpenCampaigns ? <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-6 py-5 flex flex-col gap-4">
              <BrandDetailsStats brand={brand} popularThreshold={popularThreshold} />
              <p className="text-sm text-[#475569] leading-relaxed whitespace-pre-wrap">{brand.description}</p>
            </div> : <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6 sm:py-5">
              {campaignNotice && <div role="status" className="mb-4 rounded-2xl border border-emerald-100 bg-emerald-50 px-4 py-3 text-xs leading-5 text-emerald-800">{campaignNotice}</div>}
              {campaignsError && <div role="alert" className="mb-4 rounded-2xl border border-red-100 bg-red-50 px-4 py-3 text-xs leading-5 text-red-700">{campaignsError}</div>}
              {campaignsLoading ? <div className="space-y-3">{[1, 2].map((item) => <div key={item} className="h-44 animate-pulse rounded-2xl bg-[#f6f4fa]" />)}</div>
                : brandCampaigns.length === 0 ? <div className="flex min-h-64 flex-col items-center justify-center rounded-2xl border border-dashed border-[#e2ddec] px-5 py-10 text-center"><span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#f1edf8] text-[#6656a0]"><Megaphone size={21} /></span><h3 className="mt-4 text-sm font-bold text-[#2f2b54]">No open campaigns right now</h3><p className="mt-1 max-w-sm text-xs leading-5 text-[#827b92]">Check back later for new opportunities from {brand.name}.</p></div>
                  : <div className="space-y-4">{brandCampaigns.map((campaign) => {
                    const compensation = campaign.compensation.type === "paid"
                      ? campaign.compensation.minUsd == null || campaign.compensation.maxUsd == null
                        ? "Paid collaboration"
                        : campaign.compensation.minUsd === campaign.compensation.maxUsd
                          ? `$${campaign.compensation.minUsd.toLocaleString("en-US")}`
                          : `$${campaign.compensation.minUsd.toLocaleString("en-US")}–$${campaign.compensation.maxUsd.toLocaleString("en-US")}`
                      : campaign.compensation.type === "gift" ? "Gift / product" : "Unpaid collaboration"
                    const deadline = campaign.applicationDeadline
                      ? `Apply by ${new Date(campaign.applicationDeadline).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`
                      : "No application deadline"
                    return <article key={campaign.id} className="overflow-hidden rounded-2xl border border-[#e8e4ef] bg-white shadow-sm">
                      <div className="flex flex-col p-4 sm:p-5">
                        <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><div className="mb-1.5 flex flex-wrap items-center gap-2"><span className="rounded-full bg-[#f2eef9] px-2.5 py-1 text-[10px] font-bold text-[#62539a]">{compensation}</span>{campaign.creatorSlots != null && <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#8a839b]"><UserPlus size={12} />{campaign.remainingSlots ?? 0} spot{campaign.remainingSlots === 1 ? "" : "s"} left</span>}</div><h3 className="text-base font-black leading-6 text-[#2f2b54]">{campaign.title}</h3></div><span className="inline-flex shrink-0 items-center gap-1.5 text-[10px] font-semibold text-[#8b849c]"><CalendarDays size={13} />{deadline}</span></div>
                        <div className="flex flex-col">
                        <ExpandableCampaignDescription description={campaign.description} />
                        <div className="mt-3 flex flex-wrap gap-1.5">{campaign.deliverables.map((deliverable) => <span key={deliverable} className="rounded-full border border-[#ece8f2] bg-[#fcfbfd] px-2.5 py-1 text-[10px] font-semibold capitalize text-[#69627b]">{deliverable.replace("_", " ")}</span>)}</div>
                        {campaign.deliverableNotes && <p className="mt-2 text-[11px] leading-5 text-[#827b92]">{campaign.deliverableNotes}</p>}
                        {campaign.compensation.details && campaign.compensation.type !== "paid" && <div className="mt-3 flex items-start gap-2 rounded-xl bg-[#fbf9fd] px-3 py-2.5 text-[11px] leading-5 text-[#6f687e]"><Gift size={14} className="mt-0.5 shrink-0 text-[#8d70ae]" />{campaign.compensation.details}</div>}
                        {campaign.myApplication ? <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#f8f6fb] px-3 py-2.5"><span className="text-xs font-bold text-[#51476d]">Application {campaign.myApplication.status}</span>{campaign.myApplication.proposedRateUsd != null && <span className="text-[10px] font-semibold text-[#817a92]">Your proposed rate: ${campaign.myApplication.proposedRateUsd.toLocaleString("en-US")}</span>}</div>
                          : canApplyToCampaigns ? <button type="button" onClick={() => { setExpandedCampaignId(campaign.id); setCampaignsError("") }} className="mt-4 inline-flex h-10 w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#2f2b54] to-[#6f6aa1] text-xs font-bold text-white transition hover:opacity-90"><UserPlus size={14} />Apply now</button>
                            : <div className="mt-4 rounded-xl border border-[#eeeaf4] bg-[#faf9fc] px-3 py-2.5 text-[10px] leading-5 text-[#817a92]">Sign in with a Creator account to apply to this campaign.</div>}
                        </div>
                      </div>
                    </article>
                  })}</div>}
            </div>}

            {detailsTab === "overview" && <div className="shrink-0 border-t border-[#e6e8ec] px-6 py-4">
              <button
                onClick={() => {
                  onOpenContact()
                  if (!previewOnly) {
                    window.dispatchEvent(new CustomEvent("first-pitch:contact-opened", { detail: { brandId: brand._id } }))
                  }
                }}
                data-tour="brand-details-contact-btn"
                className="flex w-full items-center justify-center gap-2 bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white rounded-full h-[44px] text-sm font-bold hover:opacity-90 transition"
              >
                <Mail size={16} />
                Contact this brand
              </button>
            </div>}
          </>
        )}

        {/* ===================== CONTACT VIEW ===================== */}
        {view === "contact" && (
          <>
            {/* Header compacto: back + brand info + close */}
            <div className="flex items-start gap-3 px-5 py-4 border-b border-[#e6e8ec] shrink-0">
              {detailsOpen && (
                <button
                  onClick={onCloseContact}
                  aria-label="Back to details"
                  className="w-9 h-9 rounded-full hover:bg-[#f0f2f6] flex items-center justify-center text-[#64748b] transition shrink-0"
                >
                  <ArrowLeft size={18} />
                </button>
              )}
              <div className="flex items-start gap-3 min-w-0 flex-1">
                <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] flex items-center justify-center shrink-0 overflow-hidden">
                  {brand.imageUrl ? (
                    <img src={toPublicUrl(brand.imageUrl)} alt={brand.name} className="w-full h-full object-cover" />
                  ) : (
                    <span className="text-white text-base font-bold">{brand.name.charAt(0)}</span>
                  )}
                </div>
                <div className="min-w-0">
                  <div className="flex min-w-0 items-center gap-1.5"><div className="truncate text-base font-bold text-[#2f2b54]">{brand.name}</div>{brand.isWeCollabBusinessBrand && <WeCollabVerifiedBadge iconOnly size={16} title="Official WeCollab Business brand" />}</div>
                  <div className="mt-0.5 line-clamp-2 text-[10px] leading-4 text-[#7b8494]">{brand.description || "Brand contact"}</div>
                </div>
              </div>
              <button
                onClick={onCloseContact}
                aria-label="Close"
                className="w-9 h-9 rounded-full hover:bg-[#f0f2f6] flex items-center justify-center text-[#64748b] transition shrink-0"
              >
                <X size={18} />
              </button>
            </div>

            {previewOnly ? (
              <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-5">
                <div>
                  <label className="mb-2 block text-xs font-bold uppercase tracking-wide text-[#2f2b54]">Recipients</label>
                  <p className="mb-3 text-xs leading-relaxed text-[#64748b]">Free contacts are available to every plan. PRO contacts require Pro or above. WeCollab inbox messages stay inside the platform and do not use creator email credits. Select an address to preview its selected state; sending is disabled here.</p>
                </div>
                {options.length === 0 ? (
                  <p className="text-sm text-[#64748b]">No email available for this brand.</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {options.map((option, index) => {
                      const active = selectedEmails.includes(option.email)
                      return <button
                        key={`${option.email}-${index}`}
                        type="button"
                        aria-pressed={active}
                        onClick={() => toggleSelectionGuarded(option.email, option.pro)}
                        className={`flex items-center gap-2 rounded-full border-2 px-3 py-1.5 text-sm font-semibold transition ${active
                          ? "border-[#2f2b54] bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white"
                          : "border-[#e6e8ec] bg-white text-[#2f2b54]"}`}
                      >
                        {option.pro && (
                          <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${active ? "bg-white/25" : "gradient-brand text-white"}`}>PRO</span>
                        )}
                        {maskEmail(option.email)}
                        {isPlatformMailboxAddress(option.email) && <WeCollabVerifiedBadge iconOnly size={14} variant={active ? "inverse" : "soft"} title="Verified WeCollab inbox. Messages stay inside the platform and do not use Creator email credits." />}
                        {!isPlatformMailboxAddress(option.email) && <EmailVerifiedBadge
                          lastDeliveredAt={(option as any).lastDeliveredAt}
                          bouncedAt={(option as any).bouncedAt}
                          bounceReason={(option as any).bounceReason}
                          size={16}
                        />}
                      </button>
                    })}
                  </div>
                )}
              </div>
            ) : <>
            {/* Compose + follow-up: one vertical flow on mobile, two independent
                scroll panes on desktop. The send footer stays pinned below. */}
            <div className={`min-h-0 flex-1 overflow-y-auto lg:flex lg:flex-row lg:overflow-hidden ${isResizingFollowupPane ? "lg:select-none" : ""}`}>
            <div className="px-5 py-5 flex flex-col gap-5 lg:min-h-0 lg:min-w-[360px] lg:flex-1 lg:overflow-y-auto">
              {/* Recipients */}
              <div data-tour="contact-recipients">
                <label className="text-xs font-bold text-[#2f2b54] mb-2 block uppercase tracking-wide">Recipients</label>
                {options.length === 0 ? (
                  <p className="text-sm text-[#64748b]">No email available for this brand.</p>
                ) : (
                  <>
                  {options.some(opt => isPlatformMailboxAddress(opt.email)) && platformInboxInfoOpen && <div className="mb-3 flex items-start gap-3 rounded-xl border border-[#e7def7] bg-[#f8f5fc] px-3 py-2 text-[11px] leading-relaxed text-[#62577e]">
                    <p className="min-w-0 flex-1">
                      <span className="inline-flex items-center gap-1.5 font-bold text-[#5e51a8]"><WeCollabVerifiedBadge iconOnly size={14} title="Verified WeCollab inbox. Messages stay inside the platform and do not use Creator email credits." /> WeCollab inbox</span>
                      <span className="ml-1">Verified internal contact. Messages stay inside the platform and do not use Creator email credits. Free contacts are open to every plan; PRO contacts require Pro or above.</span>
                    </p>
                    <button type="button" onClick={() => setPlatformInboxInfoOpen(false)} aria-label="Dismiss WeCollab inbox information" title="Dismiss" className="-mr-1 -mt-1 grid h-7 w-7 shrink-0 place-items-center rounded-full text-[#82799a] transition hover:bg-white hover:text-[#5e51a8]">
                      <X size={14} />
                    </button>
                  </div>}
                  <div className="flex flex-wrap gap-2">
                    {options.map(opt => {
                      const active = selectedEmails.includes(opt.email)
                      const blocked = isBlocked(opt.email)
                      const cool = cooldownOf(opt.email)
                      return (
                        <button
                          key={opt.email}
                          type="button"
                          aria-pressed={active}
                          onClick={() => !blocked && toggleSelectionGuarded(opt.email, opt.pro)}
                          data-first-pitch-recipient={opt.email === firstPitchRecipientEmail ? "true" : undefined}
                          disabled={blocked}
                          title={blocked && cool?.nextAllowedAt
                            ? `Last sent ${new Date(cool.lastSentAt!).toLocaleString()} — wait ${cool.cooldownHours}h between manual sends`
                            : undefined}
                          className={`flex items-center gap-2 px-3 py-1.5 rounded-full text-sm font-semibold border-2 transition
                            ${blocked
                              ? "bg-[#f8f9fb] text-[#98a2b3] border-[#e6e8ec] cursor-not-allowed"
                              : active
                                ? "bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white border-[#2f2b54]"
                                : "bg-white text-[#2f2b54] border-[#e6e8ec] hover:border-[#2f2b54]/40"}`}
                        >
                          {opt.pro && (
                            <span className={`text-[10px] font-bold rounded px-1.5 py-0.5 ${active ? "bg-white/25" : "gradient-brand text-white"}`}>
                              PRO
                            </span>
                          )}
                          {maskEmail(opt.email)}
                          {isPlatformMailboxAddress(opt.email) && <WeCollabVerifiedBadge iconOnly size={14} variant={active ? "inverse" : "soft"} title="Verified WeCollab inbox. Messages stay inside the platform and do not use Creator email credits." />}
                          {/* Badge de validação DENTRO da pílula. Trigger é span (não button)
                              então pode aninhar legal sem violar HTML. */}
                          {!isPlatformMailboxAddress(opt.email) && <EmailVerifiedBadge
                            lastDeliveredAt={(opt as any).lastDeliveredAt}
                            bouncedAt={(opt as any).bouncedAt}
                            bounceReason={(opt as any).bounceReason}
                            size={16}
                          />}
                          {blocked && cool?.nextAllowedAt && (
                            <CountdownPill
                              targetISO={cool.nextAllowedAt}
                              onExpire={() => setCooldownMap(m => {
                                const n = new Map(m)
                                n.delete(opt.email.toLowerCase())
                                return n
                              })}
                            />
                          )}
                        </button>
                      )
                    })}
                  </div>
                  </>
                )}
              </div>

              {/* Template (custom dropdown) */}
              <div ref={templateMenuRef} data-tour="contact-template">
                <label className="text-xs font-bold text-[#2f2b54] mb-2 block uppercase tracking-wide">Template</label>
                <div className="flex items-center gap-2">
                <div className="relative flex-1 min-w-0">
                  <button
                    type="button"
                    onClick={() => setTemplateMenuOpen(o => !o)}
                    aria-haspopup="listbox"
                    aria-expanded={templateMenuOpen}
                    className={`w-full h-[44px] flex items-center justify-between gap-2 pl-3 pr-3 rounded-2xl border-2 text-sm font-semibold transition
                      ${templateMenuOpen
                        ? "border-[#2f2b54] bg-white"
                        : currentTemplate
                          ? "border-[#e6e8ec] bg-white text-[#2f2b54] hover:border-[#2f2b54]/40"
                          : "border-dashed border-[#cbd5e1] bg-white text-[#64748b] hover:border-[#2f2b54]/40"}`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
                        currentTemplate ? "bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white" : "bg-[#f0f2f6] text-[#64748b]"
                      }`}>
                        {currentTemplate ? <FileText size={14} /> : <Sparkles size={14} />}
                      </span>
                      <span className="flex flex-col items-start min-w-0">
                        <span className="text-sm font-semibold truncate max-w-[280px]">
                          {currentTemplate ? currentTemplate.name : "Write from scratch"}
                        </span>
                        {currentTemplate?.title && (
                          <span className="text-[11px] font-normal text-[#64748b] truncate max-w-[280px]">
                            {currentTemplate.title}
                          </span>
                        )}
                      </span>
                    </span>
                    <ChevronDown
                      size={16}
                      className={`text-[#64748b] shrink-0 transition-transform ${templateMenuOpen ? "rotate-180" : ""}`}
                    />
                  </button>

                  {/* Dropdown panel */}
                  {templateMenuOpen && (
                    <div
                      role="listbox"
                      className="absolute left-0 right-0 top-[calc(100%+6px)] z-30 bg-white border border-[#e6e8ec] rounded-2xl shadow-xl overflow-hidden max-h-[280px] overflow-y-auto"
                    >
                      {/* "Write from scratch" option */}
                      <button
                        type="button"
                        role="option"
                        aria-selected={!selectedId}
                        onClick={() => pickTemplate("")}
                        className={`w-full flex items-center gap-3 px-3 py-2.5 text-left text-sm transition hover:bg-[#f8f9fb] ${
                          !selectedId ? "bg-[#f8f9fb]" : ""
                        }`}
                      >
                        <span className="w-7 h-7 rounded-full bg-[#f0f2f6] text-[#64748b] flex items-center justify-center shrink-0">
                          <Sparkles size={14} />
                        </span>
                        <span className="flex-1 min-w-0">
                          <div className="font-semibold text-[#2f2b54]">Write from scratch</div>
                          <div className="text-[11px] text-[#64748b]">Start with an empty draft</div>
                        </span>
                        {!selectedId && <Check size={14} className="text-[#2f2b54] shrink-0" />}
                      </button>

                      {initialTemplates.length > 0 && <div className="h-px bg-[#e6e8ec]" />}

                      {initialTemplates.map(t => {
                        const active = t.id === selectedId
                        return (
                          <button
                            key={t.id}
                            type="button"
                            role="option"
                            aria-selected={active}
                            onClick={() => pickTemplate(t.id)}
                            className={`w-full flex items-center gap-3 px-3 py-2.5 text-left text-sm transition hover:bg-[#f8f9fb] ${
                              active ? "bg-[#f8f9fb]" : ""
                            }`}
                          >
                            <span className="w-7 h-7 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white flex items-center justify-center shrink-0">
                              <FileText size={14} />
                            </span>
                            <span className="flex-1 min-w-0">
                              <div className="font-semibold text-[#2f2b54] truncate">{t.name || "(untitled)"}</div>
                              {t.title && (
                                <div className="text-[11px] text-[#64748b] truncate">{t.title}</div>
                              )}
                            </span>
                            {active && <Check size={14} className="text-[#2f2b54] shrink-0" />}
                          </button>
                        )
                      })}

                      {allTemplates.length === 0 && (
                        <div className="px-3 py-4 text-center text-xs text-[#64748b]">
                          No saved templates yet. Create one in the Templates page.
                        </div>
                      )}
                    </div>
                  )}
                </div>
                  {/* AI button — mesma linha do select, altura igual ao trigger (44px) */}
                  <button
                    type="button"
                    onClick={() => {
                      if (managerAiPermissions?.pitchDraft === false) return
                      if (!hasAiWriting(user?.planFeatures)) {
                        openUpgradeModal("plus", "AI-assisted writing is available on Plus and Max.")
                        return
                      }
                      const opening = !aiOpen
                      setAiOpen(opening)
                      if (opening) {
                        window.dispatchEvent(new CustomEvent("first-pitch:ai-opened", {
                          detail: { ready: !!aiGoal || aiPrompt.trim().length >= 5 },
                        }))
                      }
                    }}
                    disabled={managerAiPermissions?.pitchDraft === false}
                    data-first-pitch-ai-toggle="true"
                    aria-expanded={aiOpen}
                    title={managerAiPermissions?.pitchDraft === false ? "AI pitch drafts are disabled in Manager settings" : hasAiWriting(user?.planFeatures) ? "Generate an email for this brand" : "AI writing is locked. Upgrade to Plus"}
                    aria-label={managerAiPermissions?.pitchDraft === false ? "AI pitch drafts are disabled in Manager settings" : hasAiWriting(user?.planFeatures) ? "Generate an email for this brand" : "AI writing locked. Upgrade to Plus"}
                    className={`shrink-0 inline-flex items-center gap-1.5 h-[44px] px-3 sm:px-5 rounded-2xl text-xs font-bold transition shadow-sm disabled:cursor-not-allowed disabled:opacity-45 ${
                      aiOpen
                        ? "bg-[#2f2b54] text-white"
                        : hasAiWriting(user?.planFeatures)
                          ? "gradient-brand text-white hover:opacity-90"
                          : "bg-[#f2eff8] text-[#766b95] border border-[#e6e0f0] hover:bg-[#ebe6f4]"
                    }`}
                  >
                    {hasAiWriting(user?.planFeatures) ? <Sparkles size={14} /> : <Lock size={13} />}
                    <span className="hidden sm:inline">{hasAiWriting(user?.planFeatures) ? (aiOpen ? "Close" : "AI generate") : "Plus"}</span>
                  </button>
                </div>

                {/* AI generator inline — preenche subject/body sem salvar template */}
                {aiOpen && hasAiWriting(user?.planFeatures) && (
                  <div className="mt-3 rounded-2xl border border-[#e9e3ff] bg-[#faf7ff] p-3" data-first-pitch-ai-panel>
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#5e51a8] uppercase tracking-wider">
                        <Sparkles size={12} /> Generate for {brand.name}
                      </div>
                      {aiCredits && (
                        <span
                          title={formatAiCreditsTooltip(aiCredits.remaining, aiCredits.limit)}
                          className={`inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider rounded-full px-2 py-0.5 ${aiCredits.remaining === 0 ? "bg-red-50 text-red-700 border border-red-200" : aiCredits.remaining < 10 ? "bg-amber-50 text-amber-700 border border-amber-200" : "bg-white text-[#5e51a8] border border-[#e9e3ff]"}`}
                        >
                          {formatAiCreditsBadge(aiCredits.remaining, aiCredits.limit)}
                        </span>
                      )}
                    </div>

                    {/* Info: pitch usa dados reais da brand pesquisados na web */}
                    <div className="mb-3 flex items-start gap-2 rounded-xl bg-white border border-[#e9e3ff] px-3 py-2">
                      <Globe size={13} className="text-[#5e51a8] shrink-0 mt-0.5" />
                      <p className="text-[11px] text-[#615a8a] leading-snug">
                        Your email will land with real <strong className="text-[#2f2b54]">{brand.name}</strong> context — products, recent launches and brand voice.
                      </p>
                    </div>

                    {/* Controles iguais aos da página de Templates */}
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mb-3">
                      <AiSelect label="Tone"     value={aiTone}     disabled={aiGenerating} options={AI_TONE_OPTIONS}     onChange={(v) => setAiTone(v as AiTone | "")} />
                      <AiSelect label="Length"   value={aiLength}   disabled={aiGenerating} options={AI_LENGTH_OPTIONS}   onChange={(v) => setAiLength(v as AiLength | "")} />
                      <div data-first-pitch-ai-goal>
                        <AiSelect
                          label="Goal"
                          value={aiGoal}
                          disabled={aiGenerating}
                          options={AI_GOAL_OPTIONS}
                          onChange={(v) => {
                            setAiGoal(v as AiGoal | "")
                            if (v) window.dispatchEvent(new Event("first-pitch:ai-input-ready"))
                          }}
                        />
                      </div>
                      <AiSelect label="Language" value={aiLanguage} disabled={aiGenerating} options={AI_LANGUAGE_OPTIONS} onChange={(v) => setAiLanguage(v as AiLanguage | "")} />
                      <AiSelect label="Format"   value={aiFormat}   disabled={aiGenerating} options={AI_FORMAT_OPTIONS}   onChange={(v) => setAiFormat(v as AiFormat | "")} />
                      <AiSelect label="Emoji"    value={aiEmoji}    disabled={aiGenerating} options={AI_EMOJI_OPTIONS}    onChange={(v) => setAiEmoji(v as AiEmoji | "")} />
                    </div>

                    {/* Goal já dá intenção e brandId dá contexto da marca — o
                        prompt vira opcional ("Extra details"). Sem nenhum dos
                        dois sinais, o user precisa escrever pelo menos 5 chars. */}
                    {(() => {
                      const promptOptional = !!aiGoal // brandId sempre presente aqui (BrandPopup)
                      const promptLabel = promptOptional ? "Extra details" : "Describe your pitch"
                      const promptHelper = promptOptional ? "optional" : "required"
                      const placeholder = promptOptional
                        ? "Optional: any extra angle, recent news, or specifics you want to mention"
                        : "e.g. Pitch a PR seeding collab for their new launch — mention my 32k IG audience"
                      const canGenerate = aiPrompt.trim().length >= 5 || promptOptional
                      return (
                        <>
                          <div className="flex items-center justify-between mb-1">
                            <label className="text-[10px] font-bold text-[#98a2b3] uppercase tracking-wider">{promptLabel}</label>
                            <span className="text-[10px] text-[#98a2b3]">{promptHelper}</span>
                          </div>
                          <p className="text-[10px] text-[#98a2b3] leading-snug mb-1.5">
                            Pick a goal above to skip this — or describe your angle for a more specific pitch.
                          </p>
                          <textarea
                            value={aiPrompt}
                            onChange={(e) => {
                              const value = e.target.value.slice(0, 800)
                              setAiPrompt(value)
                              if (!aiGoal && value.trim().length >= 5) {
                                window.dispatchEvent(new Event("first-pitch:ai-input-ready"))
                              }
                            }}
                            disabled={aiGenerating}
                            placeholder={placeholder}
                            rows={3}
                            className="w-full rounded-xl border border-[#e6e8ec] bg-white px-3 py-2 text-sm text-[#2f2b54] placeholder:text-[#98a2b3] focus:outline-none focus:border-[#5e51a8] focus:ring-2 focus:ring-[#5e51a8]/15 transition disabled:opacity-60"
                          />
                          <div className="mt-2 flex items-center justify-between gap-2">
                            <span className="text-[10px] text-[#98a2b3]">{aiPrompt.length}/800</span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setAiOpen(false)
                                  setAiPrompt("")
                                  window.dispatchEvent(new Event("first-pitch:ai-closed"))
                                }}
                                disabled={aiGenerating}
                                className="h-8 px-3 rounded-full text-xs font-bold text-[#64748b] hover:bg-white disabled:opacity-50"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                onClick={runAiGenerate}
                                data-first-pitch-ai-generate="true"
                                disabled={aiGenerating || !canGenerate}
                                className="h-8 px-4 rounded-full gradient-brand text-white text-xs font-bold inline-flex items-center gap-1.5 hover:opacity-90 transition disabled:opacity-50 disabled:cursor-not-allowed"
                              >
                                {aiGenerating ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
                                {aiGenerating ? "Generating…" : "Generate"}
                              </button>
                            </div>
                          </div>
                        </>
                      )
                    })()}
                  </div>
                )}
              </div>

              {/* Subject + body */}
              <div className="flex flex-col gap-3">
                <div>
                  <label className="text-xs font-bold text-[#2f2b54] mb-2 block uppercase tracking-wide">Subject</label>
                  <input
                    type="text"
                    placeholder="Email subject"
                    value={selectedTemplate?.title ?? draftTitle}
                    onChange={(e) => {
                      setDraftSaved(false)
                      if (selectedTemplate) {
                        setSelectedTemplate((prev) => (prev ? { ...prev, title: e.target.value } : prev))
                      } else {
                        setDraftTitle(e.target.value)
                      }
                    }}
                    className="w-full h-11 px-4 rounded-2xl border border-[#e6e8ec] bg-white text-sm text-[#2f2b54] placeholder:text-[#98a2b3] focus:outline-none focus:border-[#2f2b54]/40 focus:ring-2 focus:ring-[#2f2b54]/10 transition"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-[#2f2b54] mb-2 block uppercase tracking-wide">Message</label>
                  <SimpleEmailEditor
                    value={selectedTemplate?.body ?? draftBody}
                    subject={selectedTemplate?.title ?? draftTitle}
                    onChange={(newBody) => {
                      setDraftSaved(false)
                      if (selectedTemplate) {
                        setSelectedTemplate((prev) => (prev ? { ...prev, body: newBody } : prev))
                      } else {
                        setDraftBody(newBody)
                      }
                    }}
                  />
                </div>
              </div>

            </div>

            <div
              role="separator"
              aria-label="Resize email and follow-up panels"
              aria-orientation="vertical"
              aria-valuemin={320}
              aria-valuemax={680}
              aria-valuenow={followupPaneWidth}
              tabIndex={0}
              onPointerDown={startFollowupPaneResize}
              onPointerMove={moveFollowupPaneResize}
              onPointerUp={stopFollowupPaneResize}
              onPointerCancel={stopFollowupPaneResize}
              onKeyDown={handleFollowupPaneResizeKey}
              className="group relative hidden w-3 shrink-0 cursor-col-resize touch-none items-center justify-center bg-[#fbfbfd] outline-none transition-colors hover:bg-[#f3f1fa] focus-visible:bg-[#f3f1fa] lg:flex"
              title="Drag to resize the email and follow-up panels"
            >
              <span className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-[#e6e8ec] group-hover:bg-[#b9b0dc] group-focus-visible:bg-[#8d80bd]" />
              <span className="relative z-10 flex h-10 w-3 items-center justify-center rounded-full border border-[#e6e8ec] bg-white text-[#98a2b3] shadow-sm group-hover:border-[#c9c2e2] group-hover:text-[#5e51a8] group-focus-visible:border-[#8d80bd] group-focus-visible:text-[#5e51a8]">
                <GripVertical size={12} />
              </span>
            </div>

            {/* Follow-up settings stay visible. On mobile they follow the
                message editor; on desktop they form their own scrollable pane. */}
            <div
              className="w-full shrink-0 border-t border-[#e6e8ec] bg-[#fbfbfd] px-5 py-5 lg:min-h-0 lg:w-[var(--followup-pane-width)] lg:overflow-y-auto lg:border-l lg:border-t-0"
              style={{ "--followup-pane-width": `${followupPaneWidth}px` } as React.CSSProperties}
              data-tour="contact-followup"
            >
              <FollowupSection
                canUseFollowups={hasFollowups(user?.planFeatures)}
                enabled={fuEnabled}
                onEnabledChange={setFuEnabled}
                delayDays={fuDelayDays}
                onDelayChange={(v) => setFuDelayDays(Math.max(FU_DELAY_MIN, Math.min(FU_DELAY_MAX, v)))}
                steps={fuSteps}
                onStepsChange={setFuSteps}
                followupTemplates={followupTemplates}
                maxCount={FU_COUNT_MAX}
                onUpgrade={() => openUpgradeModal("plus", "Upgrade to Plus to automate follow-ups and unlock opened-without-reply reminders.")}
                onGenerateAi={(type, prompt) => generateFollowupWithAi(type, prompt)}
                // Opened but no reply props — nested dentro do auto follow-up
                onrEnabled={onrEnabled}
                onOnrEnabledChange={setOnrEnabled}
                onrMode={onrMode}
                onOnrModeChange={setOnrMode}
                onrTemplateId={onrTemplateId}
                onOnrTemplateIdChange={setOnrTemplateId}
                onrBody={onrBody}
                onOnrBodyChange={setOnrBody}
                onrDelayDays={onrDelayDays}
                onrDelayChange={(v) => setOnrDelayDays(Math.max(0, Math.min(14, v)))}
                openedNoreplyTemplates={openedNoreplyTemplates}
                allowAiFollowupDrafts={managerAiPermissions?.regularFollowupDraft !== false}
                allowAiOpenedNoReplyDrafts={managerAiPermissions?.openedNoReplyDraft !== false}
              />
            </div>
            </div>

            {/* Send sticky bottom */}
            <div className="shrink-0 border-t border-[#e6e8ec] px-5 py-3 flex flex-col gap-2.5">
              {/* Attachment chips */}
              {combinedAttachments.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {combinedAttachments.map((a, i) => {
                    const isFromTemplate = i < combinedAttachments.length - extraAttachments.length
                    return (
                      <div key={i} className="inline-flex items-center gap-1.5 bg-[#f0f2f6] border border-[#e6e8ec] rounded-full pl-2.5 pr-1 py-1 text-xs">
                        <FileText size={11} className="text-[#6f6aa1]" />
                        <span className="font-semibold text-[#2f2b54] max-w-[180px] truncate">{a.filename}</span>
                        {a.size != null && <span className="text-[#98a2b3] tabular-nums">{fmtSize(a.size)}</span>}
                        {!isFromTemplate && (
                          <button
                            type="button"
                            onClick={() => removeAttachment(i - (combinedAttachments.length - extraAttachments.length))}
                            aria-label="Remove attachment"
                            className="w-5 h-5 rounded-full hover:bg-white flex items-center justify-center text-[#64748b]"
                          >
                            <X size={11} />
                          </button>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}

              {/* Attach + Send row */}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={pickFiles}
                  disabled={combinedAttachments.length >= 5}
                  className="inline-flex items-center gap-1.5 px-3 h-[44px] rounded-full text-xs font-bold text-[#64748b] hover:bg-[#f0f2f6] disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
                  title="Attach files (max 5 · 10MB total)"
                >
                  <Paperclip size={14} /> <span className="hidden sm:inline">Attach</span>
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={handleFilesSelected}
                />
                {(() => {
                  const title = (selectedTemplate?.title ?? draftTitle).trim()
                  const body = selectedTemplate?.body ?? draftBody
                  const canSave = !!title || isBodyFilled(body) || selectedEmails.length > 0
                  return <button
                    type="button"
                    onClick={saveBrandDraftNow}
                    disabled={!canSave || sending || savingDraft}
                    title={draftSaved ? "Draft saved for this brand" : "Save draft for this brand"}
                    className={`inline-flex h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-full border px-3 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-40 ${draftSaved ? "border-[#d8d2f1] bg-[#f0edff] text-[#5e51a8]" : "border-[#e6e8ec] text-[#64748b] hover:bg-[#f0f2f6] hover:text-[#2f2b54]"}`}
                  >
                    {savingDraft ? <Loader2 size={14} className="animate-spin" /> : draftSaved ? <Check size={14} /> : <Save size={14} />}
                    <span className="hidden sm:inline">{savingDraft ? "Saving…" : draftSaved ? "Draft saved" : "Save draft"}</span>
                  </button>
                })()}
                {(() => {
                  const currentTitle = (selectedTemplate?.title ?? draftTitle).trim()
                  const currentBody  = (selectedTemplate?.body  ?? draftBody)
                  const subjectMissing = !currentTitle
                  const bodyMissing    = !isBodyFilled(currentBody)
                  const recipientsMissing = selectedEmails.length === 0
                  const blocked = sending || recipientsMissing || subjectMissing || bodyMissing
                  const label =
                    sending           ? "Sending…" :
                    recipientsMissing ? "Select a recipient" :
                    subjectMissing    ? "Add a subject" :
                    bodyMissing       ? "Write a message" :
                    `Send to ${selectedEmails.length} ${selectedEmails.length === 1 ? "recipient" : "recipients"}`
                  return (
                <button
                  disabled={blocked}
                  onClick={handleSend}
                  data-tour="contact-send"
                  aria-label={label}
                  className="flex min-w-0 flex-1 items-center justify-center gap-2 bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white rounded-full h-[44px] text-sm font-bold hover:opacity-90 transition-opacity disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Send size={16} />
                  <span key={label} className="min-w-0 truncate whitespace-nowrap leading-none">{label}</span>
                </button>
                  )
                })()}
              </div>
            </div>
            </>}
          </>
        )}
      </div>

      <UpgradePlan
        open={showUpgrade}
        onClose={() => setShowUpgrade(false)}
        user={{
          plan: user?.plan,
          monthEmailsSent: user?.monthEmailsSent,
          emailsPerMonthLimit: user?.emailsPerMonthLimit,
        }}
        reason={upgradeReason}
        defaultPlan={upgradeDefaultPlan}
      />
    </section>

  return <>
    {containedPreview && previewOnly ? popup : <Portal>{popup}</Portal>}
    {!previewOnly && expandedCampaignId && (() => {
      const campaign = brandCampaigns.find((item) => item.id === expandedCampaignId)
      if (!campaign || campaign.myApplication || !canApplyToCampaigns) return null
      const draft = campaignApplicationDrafts[campaign.id] || { message: "", rate: "" }
      const answers = campaignFormAnswers[campaign.id] || {}
      return <Portal><div className="fixed inset-0 z-[1500] flex items-center justify-center bg-[#211d36]/60 p-0 backdrop-blur-sm sm:p-4" onMouseDown={(event) => { if (event.target === event.currentTarget && !applyingCampaignId) setExpandedCampaignId("") }}>
        <form role="dialog" aria-modal="true" aria-labelledby="campaign-application-title" onSubmit={(event) => { event.preventDefault(); void submitCampaignApplication(campaign) }} className="flex h-[100dvh] w-full max-w-xl flex-col overflow-hidden bg-white shadow-2xl sm:h-auto sm:max-h-[88vh] sm:rounded-3xl">
          <header className="flex shrink-0 items-start justify-between gap-4 border-b border-[#eeeaf4] px-5 py-4 sm:px-6"><div><div className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#8f83b4]">Campaign application · {brand.name}</div><h2 id="campaign-application-title" className="mt-1 text-lg font-black text-[#2f2b54]">{campaign.title}</h2><p className="mt-1 text-xs text-[#817a92]">{campaign.applicationForm ? `Complete ${campaign.applicationForm.name} to apply.` : "Send your application to the brand."}</p></div><button type="button" onClick={() => setExpandedCampaignId("")} disabled={!!applyingCampaignId} aria-label="Close application form" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#817a92] hover:bg-[#f5f3f8]"><X size={18} /></button></header>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-5 sm:px-6">
            {campaignsError && <p role="alert" className="rounded-xl border border-red-100 bg-red-50 px-3 py-2 text-xs text-red-700">{campaignsError.replaceAll("_", " ")}</p>}
            {campaign.applicationForm ? <>
              {campaign.applicationForm.description && <p className="text-xs leading-5 text-[#77718f]">{campaign.applicationForm.description}</p>}
              {campaign.applicationForm.fields.map((field: EmailFormField) => <label key={field.id} className="block"><span className="mb-1.5 block text-[11px] font-bold text-[#514b63]">{field.label}{field.required && <span className="ml-1 text-[#bf2d99]">*</span>}</span>
                {field.type === "textarea" ? <textarea required={field.required} maxLength={5000} rows={4} value={String(answers[field.id] ?? "")} onChange={(event) => updateCampaignAnswer(campaign.id, field.id, event.target.value)} className="w-full resize-y rounded-xl border border-[#e6e1ef] px-3 py-2.5 text-xs leading-5 text-[#2f2b54] outline-none focus:border-[#8273b7]" />
                  : field.type === "select" ? <select required={field.required} value={String(answers[field.id] ?? "")} onChange={(event) => updateCampaignAnswer(campaign.id, field.id, event.target.value)} className="h-10 w-full rounded-xl border border-[#e6e1ef] bg-white px-3 text-xs text-[#2f2b54] outline-none focus:border-[#8273b7]"><option value="">Select an option</option>{field.options.map((option) => <option key={option} value={option}>{option}</option>)}</select>
                    : field.type === "checkbox" ? <span className="flex items-center gap-2 rounded-xl border border-[#e6e1ef] px-3 py-3 text-xs text-[#6f687e]"><input type="checkbox" required={field.required} checked={answers[field.id] === true} onChange={(event) => updateCampaignAnswer(campaign.id, field.id, event.target.checked)} className="accent-[#6f4bad]" />Yes</span>
                      : <input required={field.required} type={field.type === "email" ? "email" : field.type === "number" ? "number" : "text"} maxLength={field.type === "number" ? undefined : 5000} value={String(answers[field.id] ?? "")} onChange={(event) => updateCampaignAnswer(campaign.id, field.id, event.target.value)} className="h-10 w-full rounded-xl border border-[#e6e1ef] px-3 text-xs text-[#2f2b54] outline-none focus:border-[#8273b7]" />}</label>)}
            </> : <>
              <label className="block"><span className="mb-1.5 block text-[11px] font-bold text-[#514b63]">Message to the brand <span className="font-normal text-[#9a94a7]">(optional)</span></span><textarea maxLength={2000} rows={5} value={draft.message} onChange={(event) => updateCampaignDraft(campaign.id, { message: event.target.value })} placeholder="Share why you’re a good fit for this opportunity." className="min-h-28 w-full resize-y rounded-xl border border-[#e6e1ef] px-3 py-2.5 text-xs leading-5 text-[#2f2b54] outline-none focus:border-[#8273b7]" /></label>
              {campaign.compensation.type === "paid" && <label className="block text-[11px] font-bold text-[#514b63]">Your proposed rate <span className="font-normal text-[#9a94a7]">(optional)</span><span className="mt-1 flex h-10 items-center rounded-xl border border-[#e6e1ef] px-3"><DollarSign size={14} className="text-[#9a94a7]" /><input type="number" min="0" max="1000000" step="1" value={draft.rate} onChange={(event) => updateCampaignDraft(campaign.id, { rate: event.target.value })} placeholder="0" className="w-full border-0 bg-transparent px-2 text-xs text-[#2f2b54] outline-none" /></span></label>}
            </>}
          </div>
          <footer className="flex shrink-0 justify-end gap-2 border-t border-[#eeeaf4] px-5 py-4 sm:px-6"><button type="button" onClick={() => setExpandedCampaignId("")} disabled={!!applyingCampaignId} className="h-10 rounded-full px-4 text-xs font-bold text-[#77718f] hover:bg-[#f8f7fa]">Cancel</button><button type="submit" disabled={!!applyingCampaignId} className="h-10 rounded-full bg-gradient-to-r from-[#2f2b54] to-[#6f6aa1] px-5 text-xs font-bold text-white disabled:opacity-50">{applyingCampaignId ? "Sending…" : "Send application"}</button></footer>
        </form>
      </div></Portal>
    })()}
    <Toast
      open={!!toast}
      type={toast?.type}
      message={toast?.message || ""}
      onClose={() => setToast(null)}
    />
  </>
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => {
      const s = String(r.result || "")
      const i = s.indexOf("base64,")
      resolve(i >= 0 ? s.slice(i + 7) : s)
    }
    r.onerror = () => reject(r.error)
    r.readAsDataURL(file)
  })
}

function fmtSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

/** Editor HTML pode ter <p></p> ou <p><br></p> "vazio" — strip tags e checa
 *  se sobra texto real antes de habilitar o Send. */
function isBodyFilled(html: string): boolean {
  return html.replace(/<[^>]+>/g, "").replace(/&nbsp;/g, "").trim().length > 0
}

/**
 * Stats no popup de detalhes da brand. Mais espaço que no card → mostramos
 * tile completo com label + valor (não só os badges curtos).
 */
function BrandDetailsStats({
  brand, popularThreshold,
}: {
  brand: Brand
  popularThreshold?: number
}) {
  const replyRate = getBrandReplyRate(brand.stats)

  const emails = Array.isArray(brand.emailList) ? brand.emailList : []
  const contactCount = emails.length
  const proCount = emails.filter((e: any) => typeof e === "object" && e?.pro === true).length

  const isPopular = !!(
    popularThreshold !== undefined
    && Number.isFinite(popularThreshold)
    && (brand.stats?.score || 0) >= popularThreshold
  )

  // Se não tem nada útil pra mostrar, esconde o bloco inteiro (brand nova
  // sem atividade nenhuma + sem contatos).
  if (!isPopular && replyRate === null && contactCount === 0 && !brand.isWeCollabBusinessBrand) return null

  const rateColor = replyRate === null
    ? "text-[#98a2b3]"
    : replyRate >= 30
      ? "text-emerald-600"
      : replyRate >= 10
        ? "text-amber-600"
        : "text-[#64748b]"

  return (
    <div className="flex flex-col gap-3">
      {brand.isWeCollabBusinessBrand && <p className="text-[11px] font-semibold text-[#6c5d9e]">Official WeCollab brand · verified and created through WeCollab Business</p>}
      {isPopular && (
        <div className="self-start">
          <PopularBadge variant="inline" />
        </div>
      )}
      <div className="grid grid-cols-2 gap-2.5">
        {replyRate !== null && (
          <StatTile
            icon={<Inbox size={12} />}
            label="Reply rate"
            value={`${replyRate}%`}
            valueClass={rateColor}
          />
        )}
        {contactCount > 0 && (
          <StatTile
            icon={<Users size={12} />}
            label="Contacts"
            value={String(contactCount)}
            // PRO indicator inline com o número, separado por barra vertical
            // (1px × 20px) que cresce só no flex sibling sem afetar layout.
            valueSuffix={proCount > 0 ? (
              <span className="inline-flex items-center gap-2 text-xs font-bold text-amber-700">
                <span className="w-px h-5 bg-[#e6e8ec]" aria-hidden />
                <Crown size={12} className="text-amber-500" /> {proCount} PRO
              </span>
            ) : null}
          />
        )}
      </div>
    </div>
  )
}

function StatTile({
  icon, label, value, valueClass, valueSuffix,
}: {
  icon: React.ReactNode
  label: string
  value: string
  valueClass?: string
  // Renderiza inline ao lado do value (ex: badge PRO ao lado do count).
  // Mais informativo que `hint` abaixo e gasta menos altura no tile.
  valueSuffix?: React.ReactNode
}) {
  return (
    <div className="rounded-xl border border-[#e6e8ec] bg-white px-3 py-2.5 flex flex-col gap-0.5">
      <div className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#98a2b3]">
        {icon} {label}
      </div>
      <div className="flex items-center gap-2 flex-wrap">
        <div className={`text-xl font-bold tabular-nums ${valueClass || "text-[#2f2b54]"}`}>
          {value}
        </div>
        {valueSuffix}
      </div>
    </div>
  )
}


// Helper local — extrai preview de texto plano de um HTML.
function htmlPreviewTpl(html: string, max = 80): string {
  const text = (html || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()
  return text.length > max ? text.slice(0, max) + "…" : text
}

// ============================================================
// Follow-up composers — manual message, saved template, or AI draft.
// ============================================================
type FollowupSectionProps = {
  canUseFollowups: boolean
  enabled: boolean
  onEnabledChange: (value: boolean) => void
  delayDays: number
  onDelayChange: (value: number) => void
  steps: FollowupDraftStep[]
  onStepsChange: (steps: FollowupDraftStep[]) => void
  followupTemplates: Template[]
  maxCount: number
  onUpgrade: () => void
  onGenerateAi: (type: "followup" | "opened_noreply", prompt: string) => Promise<string>
  allowAiFollowupDrafts: boolean
  allowAiOpenedNoReplyDrafts: boolean
  onrEnabled: boolean
  onOnrEnabledChange: (value: boolean) => void
  onrMode: "manual" | "template"
  onOnrModeChange: (mode: "manual" | "template") => void
  onrTemplateId: string
  onOnrTemplateIdChange: (id: string) => void
  onrBody: string
  onOnrBodyChange: (body: string) => void
  onrDelayDays: number
  onrDelayChange: (value: number) => void
  openedNoreplyTemplates: Template[]
}

function FollowupSection(props: FollowupSectionProps) {
  const followupContentRef = useRef<HTMLDivElement | null>(null)
  const [availableWidth, setAvailableWidth] = useState(0)
  const [prompts, setPrompts] = useState<Record<string, string>>({})
  const [aiOpenKeys, setAiOpenKeys] = useState<Record<string, boolean>>({})
  const [openTemplateKey, setOpenTemplateKey] = useState<string | null>(null)
  const [generating, setGenerating] = useState<string | null>(null)
  const [aiError, setAiError] = useState("")
  const canAddMore = props.steps.length < props.maxCount
  const compactAiLabels = availableWidth < 340

  useEffect(() => {
    const element = followupContentRef.current
    if (!element || typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width
      if (typeof width === "number") setAvailableWidth(width)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!openTemplateKey) return
    function closeOnOutsidePointer(event: PointerEvent) {
      if (!(event.target instanceof Element) || !event.target.closest("[data-followup-template-picker]")) {
        setOpenTemplateKey(null)
      }
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setOpenTemplateKey(null)
    }
    document.addEventListener("pointerdown", closeOnOutsidePointer)
    document.addEventListener("keydown", closeOnEscape)
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer)
      document.removeEventListener("keydown", closeOnEscape)
    }
  }, [openTemplateKey])

  function updateStep(index: number, patch: Partial<FollowupDraftStep>) {
    props.onStepsChange(props.steps.map((step, current) => current === index ? { ...step, ...patch } : step))
  }
  async function generate(key: string, type: "followup" | "opened_noreply", onApply: (body: string) => void) {
    setGenerating(key)
    setAiError("")
    try {
      const body = await props.onGenerateAi(type, prompts[key] || "")
      onApply(body)
      setPrompts((current) => ({ ...current, [key]: "" }))
      setAiOpenKeys((current) => ({ ...current, [key]: false }))
    } catch (error: any) {
      setAiError(error?.message || "Could not generate a follow-up. Try again.")
    } finally {
      setGenerating(null)
    }
  }

  function TemplatePicker({ pickerKey, value, onChange, templates, pink = false }: { pickerKey: string; value: string; onChange: (id: string) => void; templates: Template[]; pink?: boolean }) {
    const open = openTemplateKey === pickerKey
    const selected = templates.find((template) => template.id === value) || null
    return <div className="relative min-w-0 flex-1" data-followup-template-picker>
      <button
        type="button"
        onClick={() => setOpenTemplateKey((current) => current === pickerKey ? null : pickerKey)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={`flex h-[44px] w-full items-center justify-between gap-2 rounded-2xl border-2 px-3 text-sm font-semibold transition ${open
          ? pink ? "border-[#bf2d99] bg-white" : "border-[#2f2b54] bg-white"
          : selected
            ? "border-[#e6e8ec] bg-white text-[#2f2b54] hover:border-[#2f2b54]/40"
            : "border-dashed border-[#cbd5e1] bg-white text-[#64748b] hover:border-[#2f2b54]/40"}`}
      >
        <span className="flex min-w-0 items-center gap-2">
          <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${selected
            ? pink ? "bg-gradient-to-br from-pink-500 to-[#bf2d99] text-white" : "bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white"
            : "bg-[#f0f2f6] text-[#64748b]"}`}>
            {selected ? <FileText size={14} /> : <Sparkles size={14} />}
          </span>
          <span className="flex min-w-0 flex-col items-start text-left">
            <span className="max-w-full truncate text-xs font-semibold">{selected ? (selected.name || "(untitled)") : "Insert a saved template"}</span>
            {selected?.title && <span className="max-w-full truncate text-[10px] font-normal text-[#64748b]">{selected.title}</span>}
          </span>
        </span>
        <ChevronDown size={16} className={`shrink-0 text-[#64748b] transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && <div role="listbox" className="absolute left-0 right-0 top-[calc(100%+6px)] z-40 max-h-[280px] overflow-y-auto overflow-x-hidden rounded-2xl border border-[#e6e8ec] bg-white shadow-xl">
        <button
          type="button"
          role="option"
          aria-selected={!value}
          onClick={() => { onChange(""); setOpenTemplateKey(null) }}
          className={`flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm transition hover:bg-[#f8f9fb] ${!value ? "bg-[#f8f9fb]" : ""}`}
        >
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#f0f2f6] text-[#64748b]"><Sparkles size={14} /></span>
          <span className="min-w-0 flex-1"><span className="block font-semibold text-[#2f2b54]">Write from scratch</span><span className="block text-[11px] text-[#64748b]">Start with an empty message</span></span>
          {!value && <Check size={14} className="shrink-0 text-[#2f2b54]" />}
        </button>
        {templates.length > 0 && <div className="h-px bg-[#e6e8ec]" />}
        {templates.map((template) => <button
          key={template.id}
          type="button"
          role="option"
          aria-selected={template.id === value}
          onClick={() => { onChange(template.id); setOpenTemplateKey(null) }}
          className={`flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm transition hover:bg-[#f8f9fb] ${template.id === value ? "bg-[#f8f9fb]" : ""}`}
        >
          <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white ${pink ? "bg-gradient-to-br from-pink-500 to-[#bf2d99]" : "bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1]"}`}><FileText size={14} /></span>
          <span className="min-w-0 flex-1"><span className="block truncate font-semibold text-[#2f2b54]">{template.name || "(untitled)"}</span>{template.title && <span className="block truncate text-[11px] text-[#64748b]">{template.title}</span>}</span>
          {template.id === value && <Check size={14} className="shrink-0 text-[#2f2b54]" />}
        </button>)}
        {templates.length === 0 && <div className="px-3 py-4 text-center text-xs text-[#64748b]">No saved templates yet. Create one in Templates.</div>}
      </div>}
    </div>
  }

  function AiWriter({ id, enabled = true }: { id: string; enabled?: boolean }) {
    const open = !!aiOpenKeys[id]
    return <button
      type="button"
      disabled={!enabled}
      aria-label={enabled ? "Generate with AI" : "AI follow-up drafts are disabled in Manager settings"}
      aria-expanded={open}
      title={enabled ? "Generate with AI" : "AI follow-up drafts are disabled in Manager settings"}
      onClick={() => enabled && setAiOpenKeys((current) => ({ ...current, [id]: !current[id] }))}
      className={`inline-flex h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-2xl px-3 text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8e80bf] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-45 ${compactAiLabels ? "w-[68px]" : "min-w-[132px]"} ${open ? "bg-[#2f2b54] text-white" : "gradient-brand text-white hover:opacity-90"}`}
    >
      <Sparkles size={14} />
      <span>{enabled ? (compactAiLabels ? "AI" : "Generate with AI") : "AI off"}</span>
    </button>
  }

  function AiPrompt({ id, type, onApply, enabled = true }: { id: string; type: "followup" | "opened_noreply"; onApply: (body: string) => void; enabled?: boolean }) {
    if (!enabled || !aiOpenKeys[id]) return null
    return <div className="rounded-xl border border-[#e8e4f5] bg-white p-2.5">
      <textarea value={prompts[id] || ""} onChange={(event) => setPrompts((current) => ({ ...current, [id]: event.target.value.slice(0, 800) }))} rows={2} maxLength={800} placeholder="Optional direction for this follow-up" className="w-full resize-y rounded-lg border border-[#e6e8ec] px-2.5 py-2 text-[11px] text-[#2f2b54] outline-none focus:border-[#8e80bf]" />
      <button type="button" disabled={generating !== null} onClick={() => void generate(id, type, onApply)} className="mt-2 inline-flex h-8 items-center gap-1.5 rounded-full bg-[#f1edff] px-3 text-[10px] font-bold text-[#5e51a8] hover:bg-[#e8e0ff] disabled:opacity-50">
        {generating === id ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
        {generating === id ? "Generating…" : compactAiLabels ? "Generate" : "Generate with AI"}
      </button>
    </div>
  }

  return <div ref={followupContentRef}>
    <div className="flex flex-col gap-4">
      {!props.canUseFollowups ? <div className="rounded-2xl border border-[#e7e2f4] bg-white p-4 shadow-sm">
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#f2edff] text-[#5e51a8]"><Crown size={16} /></span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-xs font-extrabold text-[#2f2b54]">Automated follow-ups</h3>
              <span className="rounded-full bg-[#f5f1ff] px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-[#6f62a8]">Plus &amp; Max</span>
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-[#716b83]">Stay top of mind with scheduled messages in the same conversation. Follow-ups stop when a brand replies, and you can send a gentle reminder after an open.</p>
          </div>
        </div>
        <button type="button" onClick={props.onUpgrade} className="mt-3 inline-flex h-9 w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#2f2b54] to-[#6f6aa1] px-4 text-xs font-bold text-white shadow-sm transition hover:opacity-90">
          Upgrade account <ArrowRight size={14} />
        </button>
      </div> : <>
        <section>
          <div className="mb-3 flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#f0eaff] text-[#5e51a8]"><Repeat size={12} /></span><span><span className="block text-xs font-bold text-[#5e51a8]">Auto follow-up</span><span className="block text-[10px] text-[#98a2b3]">Time-based pings on the same thread</span></span></div>
            <button type="button" onClick={() => props.onEnabledChange(!props.enabled)} aria-pressed={props.enabled} className={"relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition " + (props.enabled ? "bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1]" : "bg-gray-300")}><span className={"inline-block h-5 w-5 rounded-full bg-white shadow transition " + (props.enabled ? "translate-x-5" : "translate-x-0.5")} /></button>
          </div>
          {props.enabled && <div className="flex flex-col gap-3 rounded-2xl border border-[#e9e3ff] bg-gradient-to-br from-[#faf7ff] to-white p-3">
            <div className="flex items-center gap-2 text-xs text-[#2f2b54]"><span>Wait</span><input type="number" min={3} max={30} value={props.delayDays} onChange={(event) => props.onDelayChange(Number(event.target.value || 0))} className="no-spinner h-8 w-14 rounded-lg border border-[#e6e8ec] bg-white px-2 text-sm focus:border-[#2f2b54]/40 focus:outline-none" /><span>days between each follow-up</span></div>
            {props.steps.map((step, index) => {
              const savedTemplate = step.mode === "template"
                ? props.followupTemplates.find((template) => template.id === step.templateId)
                : null
              return <div key={index} className="rounded-xl border border-[#ece7fb] bg-white p-2.5">
                {props.steps.length > 1 && <div className="mb-2 flex justify-end"><button type="button" onClick={() => props.onStepsChange(props.steps.filter((_, i) => i !== index))} className="text-[10px] font-semibold text-[#98a2b3] hover:text-red-500">Remove</button></div>}
                <div className="flex flex-col gap-2">
                  <div className="flex min-w-0 items-start gap-2">
                  <TemplatePicker
                    pickerKey={`fu-template-${index}`}
                    value={step.templateId}
                    onChange={(templateId) => {
                      const template = props.followupTemplates.find((item) => item.id === templateId)
                      updateStep(index, { mode: "manual", templateId, body: template?.body || "" })
                    }}
                    templates={props.followupTemplates}
                  />
                    <AiWriter id={`fu-${index}`} enabled={props.allowAiFollowupDrafts} />
                  </div>
                  <AiPrompt id={`fu-${index}`} type="followup" enabled={props.allowAiFollowupDrafts} onApply={(body) => updateStep(index, { mode: "manual", templateId: "", body })} />
                  <SimpleEmailEditor
                    value={step.mode === "template" ? (savedTemplate?.body || step.body) : step.body}
                    subject="Follow-up"
                    onChange={(body) => updateStep(index, { mode: "manual", templateId: "", body })}
                  />
                </div>
              </div>
            })}
            {canAddMore && <button type="button" onClick={() => props.onStepsChange([...props.steps, { mode: "manual", templateId: "", body: "" }])} className="self-start text-xs font-bold text-[#5e51a8] hover:text-[#bf2d99]">+ Add another follow-up (max {props.maxCount})</button>}
            <p className="text-[10px] leading-relaxed text-[#98a2b3]">Follow-ups stop automatically when the brand replies. Minimum wait: 3 days.</p>
          </div>}
        </section>

        <section className="border-t border-[#f0f2f6] pt-4">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-pink-100 bg-pink-50 text-[#bf2d99]"><Mail size={12} /></span><span><span className="block text-xs font-bold text-[#bf2d99]">Opened but no reply</span><span className="block text-[10px] text-[#98a2b3]">Send a gentle ping after an open</span></span></div>
            <button type="button" onClick={() => props.onOnrEnabledChange(!props.onrEnabled)} aria-pressed={props.onrEnabled} className={"relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition " + (props.onrEnabled ? "bg-gradient-to-br from-pink-500 to-[#bf2d99]" : "bg-gray-300")}><span className={"inline-block h-5 w-5 rounded-full bg-white shadow transition " + (props.onrEnabled ? "translate-x-5" : "translate-x-0.5")} /></button>
          </div>
          {props.onrEnabled && <div className="flex flex-col gap-3 rounded-2xl border border-pink-100 bg-gradient-to-br from-pink-50/60 to-violet-50/30 p-3">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#2f2b54]"><span>Wait</span><input type="number" min={0} max={14} value={props.onrDelayDays} onChange={(event) => props.onrDelayChange(Number(event.target.value || 0))} className="no-spinner h-8 w-14 rounded-lg border border-pink-200 bg-white px-2 text-sm focus:border-[#bf2d99]/40 focus:outline-none" /><span>days after open</span></div>
            <div className="flex min-w-0 items-start gap-2">
              <TemplatePicker
                pickerKey="onr-template"
                value={props.onrTemplateId}
                onChange={(templateId) => {
                  const template = props.openedNoreplyTemplates.find((item) => item.id === templateId)
                  props.onOnrModeChange("manual")
                  props.onOnrTemplateIdChange(templateId)
                  props.onOnrBodyChange(template?.body || "")
                }}
                templates={props.openedNoreplyTemplates}
              />
            <AiWriter id="onr" enabled={props.allowAiOpenedNoReplyDrafts} />
            </div>
            <AiPrompt id="onr" type="opened_noreply" enabled={props.allowAiOpenedNoReplyDrafts} onApply={(body) => { props.onOnrModeChange("manual"); props.onOnrTemplateIdChange(""); props.onOnrBodyChange(body) }} />
            <SimpleEmailEditor
              value={props.onrMode === "template"
                ? (props.openedNoreplyTemplates.find((template) => template.id === props.onrTemplateId)?.body || props.onrBody)
                : props.onrBody}
              subject="Opened but no reply"
              onChange={(body) => {
                props.onOnrModeChange("manual")
                props.onOnrTemplateIdChange("")
                props.onOnrBodyChange(body)
              }}
            />
          </div>}
        </section>
      </>}
    </div>
    {aiError && <p role="alert" className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-[10px] leading-4 text-red-700">{aiError}</p>}
  </div>
}
