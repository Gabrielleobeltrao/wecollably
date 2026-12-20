import { useEffect, useMemo, useRef, useState } from "react"
import { useNavigate, useSearchParams } from "react-router-dom"
import Portal from "../components/Portal"
import BrandLoadingLogo from "../components/BrandLoadingLogo"
import { Archive, RotateCcw, Send, Eye, AlertCircle, Clock, Repeat, ArrowLeft, Search as SearchIcon, Inbox as InboxIcon, Paperclip, Type, X, FileText, Trash2, ChevronDown, RefreshCw, Rows3, Rows4, Filter as FilterIcon, Download as DownloadIcon, Forward as ForwardIcon, Menu, Tag, Plus, Folder, CalendarDays, Gift, Briefcase, Pencil } from "lucide-react"
import ComposeEmailModal from "../components/ComposeEmailModal"
import SimpleEmailEditor from "../components/SimpleEmailEditor"
import EmailHtmlPreview, { plainTextToEmailHtml } from "../components/EmailHtmlPreview"
import { scrollElementToTopOfContainer } from "../lib/scrollToLatestMessage"
import { bindEmailHtmlLinkClicks, prepareEmailHtmlForExternalLinks } from "../lib/emailHtmlLinks"
import {
  API_ORIGIN,
  getCreatorManagerPresencePreference,
  listConversations,
  listEmailDrafts,
  deleteEmailDraft,
  getConversation,
  getInboxSummary,
  markConversationRead,
  archiveConversation,
  listInboxCategories,
  createInboxCategory,
  updateInboxCategory,
  deleteInboxCategory,
  setConversationCategory,
  bulkConversations,
  replyToConversation,
  forwardConversationMessage,
  pauseFollowup,
  pauseAllFollowups,
  resumeFollowup,
  trashConversation,
  restoreConversation,
  deleteConversationForever,
  fetchManualCooldown,
  toPublicUrl,
  downloadAttachment,
  type ConversationListItem,
  type ConversationDetail,
  type ThreadMessage,
  type ManualCooldownStatus,
  type InboxSummary,
  type InboxCategory,
  type EmailDraft,
} from "../lib/api"
import CountdownPill from "../components/CountdownPill"
import { gradientFromString, initialOf } from "../lib/brandAvatar"

type Tab = "open" | "archived" | "trash"
type MailboxFilterKey = "all" | "awaiting_you" | "awaiting_brand" | "followup"
type FilterKey = MailboxFilterKey | `category:${string}`

type Bucket = "replied" | "opened" | "awaiting" | "followup" | "cold"
const BUCKET_LABEL: Record<Bucket, string> = {
  replied:   "Brand replied",
  opened:    "Open signal · awaiting reply",
  awaiting:  "Awaiting brand reply",
  followup:  "Follow-up in progress",
  cold:      "No activity",
}
const LS_COLLAPSED_BUCKETS = "wecollably.inbox.collapsedBuckets"
const LS_DENSITY           = "wecollably.inbox.density"   // "compact" | "cozy"
const LS_SORT_BY           = "wecollably.inbox.sortBy"

type Density   = "compact" | "cozy"
type DateRange = "all" | "7d" | "30d" | "90d" | "custom"
type SortBy    = "newest" | "oldest" | "unread" | "most_replies"
type QuickFilter = "unread" | "has_attachments" | "followup" | "cold"  // "cold" = sem mensagem em 14+ dias
const CATEGORY_COLORS = ["#5e51a8", "#bf2d99", "#168a63", "#d97706", "#2563eb", "#dc2626", "#0891b2", "#7c3aed"]
const CATEGORY_ICONS = [
  { id: "tag", label: "General", component: Tag },
  { id: "calendar", label: "Events", component: CalendarDays },
  { id: "gift", label: "Gifted", component: Gift },
  { id: "briefcase", label: "Business", component: Briefcase },
] as const
type CategoryIconKey = typeof CATEGORY_ICONS[number]["id"]
const CATEGORY_ICON_COMPONENTS: Record<CategoryIconKey, typeof Tag> = {
  tag: Tag, calendar: CalendarDays, gift: Gift, briefcase: Briefcase,
}

function CategoryGlyph({ icon, color, size = 14, className = "" }: { icon?: string; color?: string; size?: number; className?: string }) {
  const Glyph = CATEGORY_ICON_COMPONENTS[(icon || "tag") as CategoryIconKey] || Tag
  return <Glyph size={size} className={className} style={color ? { color } : undefined} />
}

function getCategoryMenuPosition(rect: DOMRect): React.CSSProperties {
  const viewportWidth = window.innerWidth
  const viewportHeight = window.visualViewport?.height || window.innerHeight
  const margin = 8
  const gap = 6
  const width = Math.min(248, viewportWidth - margin * 2)
  const left = Math.max(margin, Math.min(rect.right - width, viewportWidth - width - margin))
  const spaceBelow = Math.max(0, viewportHeight - rect.bottom - margin - gap)
  const spaceAbove = Math.max(0, rect.top - margin - gap)
  const openBelow = spaceBelow >= spaceAbove
  const availableHeight = openBelow ? spaceBelow : spaceAbove
  const maxHeight = Math.min(320, viewportHeight - margin * 2, availableHeight)
  const desiredTop = openBelow ? rect.bottom + gap : rect.top - maxHeight - gap
  const top = Math.max(margin, Math.min(desiredTop, viewportHeight - maxHeight - margin))
  return { left, top, width, maxHeight }
}

function bucketFor(it: ConversationListItem): Bucket {
  if (it.lastDirection === "inbound") return "replied"
  if (it.nextFollowupAt) return "followup"
  if (it.lastDirection === "outbound") {
    // A pixel signal passed the automation heuristics; this is not proof of a read.
    if (it.lastOutboundOpenedAt) return "opened"
    return "awaiting"
  }
  return "cold"
}

function openSignalPresentation(it: ConversationListItem) {
  if (!it.lastOutboundOpenSignalAt) return null
  if (it.lastOutboundOpenedAt) {
    return {
      label: "Open signal",
      tone: "emerald" as const,
      title: `The recipient's email client fetched the tracking pixel at ${new Date(it.lastOutboundOpenedAt).toLocaleString()}. This is not proof that a person read the email.`,
    }
  }
  if (it.lastOutboundOpenClassification === "suspected_automated") {
    return {
      label: "Possible automated signal",
      tone: "amber" as const,
      title: "A pixel fetch matched an automation heuristic and was excluded from opened-no-reply follow-ups.",
    }
  }
  return {
    label: "Unverified signal",
    tone: "gray" as const,
    title: "A tracking pixel was fetched. This historical or incomplete signal cannot confirm a human read.",
  }
}

// Mascara um email: "sarahbeauty@brand.com" → "sar***@brand.com" (privacidade
// do contato real da brand — mesmo padrão do BrandPopup).
// Aplicado SÓ pra emails de brands registradas; sender desconhecido continua raw
// pra usuário conseguir identificar de quem é o email.
function maskEmail(email: string): string {
  if (!email || !email.includes("@")) return email || ""
  const [user, domain] = email.split("@")
  return user.slice(0, 3) + "***@" + domain
}

function formatRelative(iso: string): string {
  const d = new Date(iso).getTime()
  const diffMs = Date.now() - d
  const m = Math.floor(diffMs / 60000)
  if (m < 1) return "now"
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h`
  const days = Math.floor(h / 24)
  if (days < 7) return `${days}d`
  return new Date(iso).toLocaleDateString()
}

// Pra mensagens dentro da thread: data legível + hora exata.
// Ex: "Today · 14:30", "Yesterday · 09:15", "Jun 1 · 17:42"
function formatMessageStamp(iso: string): string {
  const d = new Date(iso)
  const today = new Date()
  const isSameDay = d.toDateString() === today.toDateString()
  const yesterday = new Date(today)
  yesterday.setDate(today.getDate() - 1)
  const isYesterday = d.toDateString() === yesterday.toDateString()
  const time = d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })
  if (isSameDay) return `Today · ${time}`
  if (isYesterday) return `Yesterday · ${time}`
  // Mesmo ano: omite o ano. Ano diferente: inclui ("Jun 1, 2025 · 17:42")
  const sameYear = d.getFullYear() === today.getFullYear()
  const dateStr = d.toLocaleDateString(undefined, {
    day: "numeric", month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
  })
  return `${dateStr} · ${time}`
}

// "in 5d", "in 3h", "now"
function formatRelativeFuture(iso: string): string {
  const diffMs = new Date(iso).getTime() - Date.now()
  if (diffMs <= 0) return "soon"
  const m = Math.floor(diffMs / 60000)
  if (m < 60) return `in ${m}m`
  const h = Math.floor(m / 60)
  if (h < 24) return `in ${h}h`
  const days = Math.floor(h / 24)
  if (days < 30) return `in ${days}d`
  return new Date(iso).toLocaleDateString()
}

function daysUntilPurge(deletedAtISO: string, ttlDays = 15): number {
  const deleted = new Date(deletedAtISO).getTime()
  const purgeAt = deleted + ttlDays * 24 * 60 * 60 * 1000
  return Math.max(0, Math.ceil((purgeAt - Date.now()) / (24 * 60 * 60 * 1000)))
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = String(reader.result || "")
      // FileReader retorna "data:<mime>;base64,<content>" — pegamos só o conteúdo
      const idx = result.indexOf("base64,")
      resolve(idx >= 0 ? result.slice(idx + 7) : result)
    }
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

function fmtSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

// Chip padronizado pra status badges no inbox (Reply / open signal /
// Follow-up). Mesma altura, padding, font, formato — só a cor + ícone + texto
// mudam. Acessível via title pra tooltip de detalhes.
type ChipColor = "lavender" | "pink" | "emerald" | "amber" | "gray" | "red"
function StatusChip({
  icon, text, color, title,
}: {
  icon: React.ReactNode
  text: string
  color: ChipColor
  title?: string
}) {
  // Versão clean: sem bg/border/uppercase — só ícone + texto coloridos.
  // Lê como anotação ao lado, não como bloco/tag. Ideal pra colunas com
  // múltiplos chips empilhados onde o ruído visual matava o layout.
  const palette: Record<ChipColor, string> = {
    lavender: "text-[#5e51a8]",
    pink:     "text-[#bf2d99]",
    emerald:  "text-emerald-600",
    amber:    "text-amber-600",
    gray:     "text-[#6f6aa1]",
    red:      "text-red-500",
  }
  return (
    <span
      title={title}
      className={`text-[10px] font-semibold inline-flex items-center gap-1 ${palette[color]}`}
    >
      {icon}
      {text}
    </span>
  )
}

/**
 * Keep scripts disabled in the sandbox while growing the iframe to the
 * rendered content height. That leaves scrolling to the conversation pane
 * instead of nesting a second scrollbar inside sent/received message cards.
 */
function ConversationEmailFrame({ html }: { html: string }) {
  const observerRef = useRef<ResizeObserver | null>(null)
  const safeHtml = useMemo(() => prepareEmailHtmlForExternalLinks(html), [html])

  useEffect(() => () => observerRef.current?.disconnect(), [])

  function handleLoad(event: React.SyntheticEvent<HTMLIFrameElement>) {
    const frame = event.currentTarget
    bindEmailHtmlLinkClicks(frame)
    observerRef.current?.disconnect()

    let doc: Document | null = null
    try {
      doc = frame.contentDocument
    } catch {
      return
    }
    if (!doc) return

    const resizeToContent = () => {
      if (!frame.isConnected) return
      try {
        const height = Math.ceil(Math.max(
          doc?.documentElement?.scrollHeight || 0,
          doc?.body?.scrollHeight || 0,
          doc?.body?.offsetHeight || 0,
        ))
        frame.style.height = `${Math.max(320, height)}px`
      } catch {
        // Keep the minimum height if the email document cannot be measured.
      }
    }

    resizeToContent()
    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(resizeToContent)
      if (doc.documentElement) observer.observe(doc.documentElement)
      if (doc.body) observer.observe(doc.body)
      observerRef.current = observer
    }
    requestAnimationFrame(resizeToContent)
  }

  return (
    <iframe
      title="Email message"
      sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
      scrolling="no"
      srcDoc={safeHtml}
      onLoad={handleLoad}
      className="block min-h-[320px] w-full border-0 bg-white"
      style={{ height: 320 }}
    />
  )
}

// Card de anexo com botão de download. Se `downloadable=false` (anexo legado
// sem binário no GridFS), botão fica desabilitado mostrando "no download".
function AttachmentCard({
  filename, size, contentType, messageId, idx, downloadable,
}: {
  filename: string
  size: number
  contentType: string
  messageId: string
  idx: number
  downloadable: boolean
}) {
  const [busy, setBusy] = useState(false)
  // Deriva extensão pra rotular o ícone — fallback no contentType se não tiver.
  const ext = (filename.split(".").pop() || "").toUpperCase().slice(0, 4)
  let bg = "from-[#6f6aa1] to-[#2f2b54]"
  const t = (contentType + " " + filename).toLowerCase()
  if (/pdf/.test(t))                                bg = "from-red-500 to-orange-500"
  else if (/(zip|rar|7z|tar|gz)/.test(t))           bg = "from-violet-500 to-pink-500"
  else if (/(docx?|word|odt)/.test(t))              bg = "from-blue-500 to-cyan-500"
  else if (/(xlsx?|excel|sheet|csv)/.test(t))       bg = "from-emerald-500 to-green-600"
  else if (/(pptx?|powerpoint|key)/.test(t))        bg = "from-orange-500 to-red-500"
  else if (/(jpe?g|png|gif|webp|heic|image)/.test(t)) bg = "from-pink-400 to-fuchsia-500"
  else if (/(mp4|mov|avi|video|webm)/.test(t))      bg = "from-indigo-500 to-purple-600"

  async function handleDownload() {
    if (!downloadable || busy) return
    try {
      setBusy(true)
      await downloadAttachment(messageId, idx, filename)
    } catch (e) {
      console.error(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="group flex items-center gap-3 rounded-xl border border-[#e6e8ec] bg-white px-3 py-2.5 hover:border-[#5e51a8]/40 transition">
      <div className={`w-9 h-11 rounded-md bg-gradient-to-br ${bg} flex items-center justify-center text-white text-[9px] font-bold shrink-0`}>
        {ext || "FILE"}
      </div>
      <div className="flex-1 min-w-0">
        <div className="text-sm font-semibold text-[#2f2b54] truncate">{filename}</div>
        <div className="text-[11px] text-[#98a2b3] tabular-nums">{fmtSize(size)}</div>
      </div>
      <button
        type="button"
        onClick={handleDownload}
        disabled={!downloadable || busy}
        title={downloadable ? "Download" : "Binary not available"}
        className="w-9 h-9 rounded-full flex items-center justify-center text-[#5e51a8] hover:bg-[#f7f3ff] disabled:opacity-30 disabled:cursor-not-allowed shrink-0 transition"
        aria-label="Download attachment"
      >
        {busy ? (
          <RefreshCw size={14} className="animate-spin" />
        ) : (
          <DownloadIcon size={14} />
        )}
      </button>
    </div>
  )
}

// Versão compacta — uma linha por conv. Avatar pequeno + brand + preview + tempo.
// Status chip simbólico (ponto colorido por bucket) pra não poluir.
function CategoryPicker({
  categories, currentCategoryId, onSelect, onCreate, variant = "row",
}: {
  categories: InboxCategory[]
  currentCategoryId: string | null
  onSelect: (categoryId: string | null) => void
  onCreate: () => void
  variant?: "row" | "toolbar"
}) {
  const [open, setOpen] = useState(false)
  const [menuPosition, setMenuPosition] = useState<React.CSSProperties>({})
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const current = categories.find(category => category.id === currentCategoryId)
  const toolbar = variant === "toolbar"
  function toggleMenu() {
    if (open) { setOpen(false); return }
    const rect = triggerRef.current?.getBoundingClientRect()
    if (!rect) return
    setMenuPosition(getCategoryMenuPosition(rect))
    setOpen(true)
  }
  useEffect(() => {
    if (!open) return
    const close = () => setOpen(false)
    const onScroll = (event: Event) => {
      if (menuRef.current?.contains(event.target as Node)) return
      close()
    }
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") close() }
    document.addEventListener("scroll", onScroll, true)
    window.addEventListener("resize", close)
    document.addEventListener("keydown", onKeyDown)
    return () => {
      document.removeEventListener("scroll", onScroll, true)
      window.removeEventListener("resize", close)
      document.removeEventListener("keydown", onKeyDown)
    }
  }, [open])
  return (
    <div className="self-center shrink-0" onClick={event => event.stopPropagation()}>
      <button
        ref={triggerRef}
        type="button"
        onClick={toggleMenu}
        aria-label={current ? `Category: ${current.name}` : "Assign category"}
        aria-expanded={open}
        title={current ? `Category: ${current.name}` : "Assign category"}
        className={toolbar
          ? `inline-flex h-8 max-w-[132px] items-center gap-1.5 rounded-full border px-2.5 text-[10px] font-semibold transition sm:max-w-[170px] sm:px-3 sm:text-[11px] ${current ? "" : "border-[#e2dcef] bg-white text-[#5e51a8] hover:bg-[#f7f4ff]"}`
          : `mx-1 flex h-8 w-8 items-center justify-center rounded-lg transition hover:bg-white ${current ? "" : "text-[#98a2b3] hover:text-[#5e51a8]"}`}
        style={toolbar && current ? {
          color: current.color,
          borderColor: `${current.color}55`,
          backgroundColor: `${current.color}12`,
        } : undefined}
      >
        <CategoryGlyph icon={current?.icon} color={current?.color} size={toolbar ? 14 : 15} className="shrink-0" />
        {toolbar && <>
          <span className="min-w-0 truncate">{current?.name || "Category"}</span>
          <ChevronDown size={12} className="shrink-0 opacity-70" />
        </>}
      </button>
      {open && <Portal>
        <button type="button" aria-label="Close category picker" className="fixed inset-0 z-[1400] cursor-default bg-transparent" onClick={() => setOpen(false)} />
        <div ref={menuRef} className="fixed z-[1401] flex flex-col overflow-hidden rounded-xl border border-[#e6e8ec] bg-white shadow-2xl shadow-[#2f2b54]/20" style={menuPosition} onClick={event => event.stopPropagation()}>
          <p className="shrink-0 px-3 py-2 text-[9px] font-bold uppercase tracking-wider text-[#98a2b3]">Move to category</p>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            {currentCategoryId && <button type="button" onClick={() => { onSelect(null); setOpen(false) }} className="flex min-h-9 w-full items-center gap-2 px-3 text-left text-xs text-[#64748b] hover:bg-[#f8f9fb]"><Folder size={13} /> Remove category</button>}
            {categories.map(category => <button key={category.id} type="button" onClick={() => { onSelect(category.id); setOpen(false) }} className={`flex min-h-9 w-full items-center gap-2 px-3 text-left text-xs hover:bg-[#f8f9fb] ${currentCategoryId === category.id ? "font-semibold text-[#2f2b54]" : "text-[#475467]"}`}><CategoryGlyph icon={category.icon} color={category.color} size={13} className="shrink-0" /><span className="min-w-0 flex-1 truncate">{category.name}</span>{currentCategoryId === category.id && <span className="text-[#5e51a8]">✓</span>}</button>)}
            {categories.length === 0 && <p className="px-3 py-3 text-xs text-[#98a2b3]">No categories created yet.</p>}
          </div>
          <div className="mt-1 shrink-0 border-t border-[#f0f2f6] pt-1">
            <button type="button" onClick={() => { setOpen(false); onCreate() }} className="flex min-h-9 w-full items-center gap-2 px-3 text-left text-xs font-semibold text-[#5e51a8] hover:bg-[#f8f9fb]"><Plus size={13} /> Create category</button>
          </div>
        </div>
      </Portal>}
    </div>
  )
}

function BulkCategoryPicker({
  categories, disabled, onSelect,
}: {
  categories: InboxCategory[]
  disabled: boolean
  onSelect: (categoryId: string | null) => void
}) {
  const [open, setOpen] = useState(false)
  const [menuPosition, setMenuPosition] = useState<React.CSSProperties>({})
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  function toggleMenu() {
    if (disabled) return
    if (open) { setOpen(false); return }
    const rect = triggerRef.current?.getBoundingClientRect()
    if (!rect) return
    setMenuPosition(getCategoryMenuPosition(rect))
    setOpen(true)
  }
  useEffect(() => {
    if (!open) return
    const close = () => setOpen(false)
    const onScroll = (event: Event) => {
      if (menuRef.current?.contains(event.target as Node)) return
      close()
    }
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") close() }
    document.addEventListener("scroll", onScroll, true)
    window.addEventListener("resize", close)
    document.addEventListener("keydown", onKeyDown)
    return () => {
      document.removeEventListener("scroll", onScroll, true)
      window.removeEventListener("resize", close)
      document.removeEventListener("keydown", onKeyDown)
    }
  }, [open])
  return <>
    <button ref={triggerRef} type="button" disabled={disabled} onClick={toggleMenu} aria-label="Categorize selected conversations" aria-expanded={open} title="Assign selected conversations to a category" className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[10px] font-bold text-[#5e51a8] transition hover:bg-[#f0edff] disabled:opacity-50">
      <Tag size={12} /><span className="hidden sm:inline">Categorize</span><ChevronDown size={11} />
    </button>
    {open && <Portal>
      <button type="button" aria-label="Close category picker" className="fixed inset-0 z-[1400] cursor-default bg-transparent" onClick={() => setOpen(false)} />
      <div ref={menuRef} className="fixed z-[1401] flex flex-col overflow-hidden rounded-xl border border-[#e6e8ec] bg-white shadow-2xl shadow-[#2f2b54]/20" style={menuPosition}>
        <p className="shrink-0 px-3 py-2 text-[9px] font-bold uppercase tracking-wider text-[#98a2b3]">Apply to selected</p>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <button type="button" onClick={() => { onSelect(null); setOpen(false) }} className="flex min-h-9 w-full items-center gap-2 px-3 text-left text-xs text-[#64748b] hover:bg-[#f8f9fb]"><Folder size={13} /> Remove category</button>
          {categories.map(category => <button key={category.id} type="button" onClick={() => { onSelect(category.id); setOpen(false) }} className="flex min-h-9 w-full items-center gap-2 px-3 text-left text-xs text-[#475467] hover:bg-[#f8f9fb]"><CategoryGlyph icon={category.icon} color={category.color} size={13} className="shrink-0" /><span className="min-w-0 flex-1 truncate">{category.name}</span></button>)}
          {categories.length === 0 && <p className="px-3 py-3 text-xs text-[#98a2b3]">No categories created yet.</p>}
        </div>
      </div>
    </Portal>}
  </>
}

function CompactRow({
  it, active, onClick, selected, onToggleSelected, categories, onSelectCategory, onCreateCategory, detailOpen, presence,
}: {
  it: ConversationListItem
  active: boolean
  onClick: () => void
  selected?: boolean
  onToggleSelected?: () => void
  categories: InboxCategory[]
  onSelectCategory: (categoryId: string | null) => void
  onCreateCategory: () => void
  detailOpen?: boolean
  presence?: InboxActivityPresence
}) {
  const unread = (it.unreadCount || 0) > 0
  return (
    <div data-inbox-entity-id={it.id} className={`relative w-full flex items-center gap-2 border-b border-[#f0f2f6] hover:bg-[#f0f2f6] transition ${active || selected ? "bg-[#f0f2f6]" : ""} ${presence ? "collabs-presence-highlight" : ""}`}>
      {presence && <CollabsPresenceCue presence={presence} compact />}
      {onToggleSelected && <input type="checkbox" checked={!!selected} onChange={onToggleSelected} aria-label={`Select ${it.brandName}`} className="ml-2 h-[18px] w-[18px] accent-[#5e51a8] shrink-0" />}
      <button type="button" onClick={onClick} className="min-w-0 flex-1 text-left flex items-center gap-2 py-2 pr-1">
      {/* Notification badge no lugar onde antes ficava o dot colorido por
         bucket. Bucket fica visível pelo header sticky em cima da seção, então
         não perdemos a info de status. min-w-4 reserva espaço quando NÃO há
         unread pra evitar shift de layout entre rows. */}
      <span aria-label={unread ? `${it.unreadCount} unread messages` : undefined} title={unread ? `${it.unreadCount} unread message${it.unreadCount === 1 ? "" : "s"}` : undefined} className={`min-w-4 h-4 shrink-0 inline-flex items-center justify-center ${
        unread ? "gradient-brand text-white text-[9px] font-bold rounded-full px-1 tabular-nums" : ""
      }`}>
        {unread && <span className="sr-only">Unread messages: </span>}
        {unread ? it.unreadCount : ""}
      </span>
      <div className={`w-6 h-6 rounded-full shrink-0 overflow-hidden ${
        it.brandImageUrl ? "bg-gray-200" : `bg-gradient-to-br ${gradientFromString(it.brandName)} flex items-center justify-center`
      }`}>
        {it.brandImageUrl ? (
          <img src={toPublicUrl(it.brandImageUrl)} alt={it.brandName} className="w-full h-full object-cover" />
        ) : (
          <span className="text-white text-[10px] font-bold">{initialOf(it.brandName)}</span>
        )}
      </div>
      <span className={`text-xs truncate ${detailOpen ? "w-[76px]" : "w-[76px] lg:w-[100px]"} shrink-0 ${unread ? "font-bold text-[#2f2b54]" : "font-semibold text-[#2f2b54]"}`}>
        {it.brandName}
      </span>
      <span className="text-[11px] text-[#64748b] truncate flex-1 min-w-0">
        {it.lastDirection === "outbound" ? "You: " : ""}{it.lastPreview || it.subject || ""}
      </span>
      {it.lastDirection === "inbound" && <InboxIcon size={11} aria-label="Received" className="text-[#bf2d99] shrink-0 lg:hidden" />}
      {openSignalPresentation(it) && <span title={openSignalPresentation(it)!.title} className="shrink-0 lg:hidden"><Eye size={11} aria-label="Open signal" className={openSignalPresentation(it)!.tone === "amber" ? "text-amber-600" : openSignalPresentation(it)!.tone === "gray" ? "text-[#64748b]" : "text-emerald-600"} /></span>}
      <span className="text-[10px] text-[#98a2b3] tabular-nums shrink-0 w-8 lg:hidden text-right">
        {formatRelative(it.lastMessageAt)}
      </span>
      <div className="hidden lg:flex flex-col items-end gap-1 shrink-0 w-[76px] md:w-[100px]">
        <span className="text-[10px] text-[#98a2b3] tabular-nums text-right">
          {formatRelative(it.lastMessageAt)}
        </span>
        <div className="flex max-w-full flex-col items-end gap-0.5">
          {unread && <StatusChip icon={<InboxIcon size={10} />} text={`Unread${(it.unreadCount || 0) > 1 ? ` · ${it.unreadCount}` : ""}`} color="lavender" title={`${it.unreadCount} unread message${it.unreadCount === 1 ? "" : "s"} in this conversation`} />}
          {it.lastDirection === "inbound" && <StatusChip icon={<InboxIcon size={10} />} text="Received" color="pink" title="Brand sent you a message" />}
          {openSignalPresentation(it) && <StatusChip icon={<Eye size={10} />} text={openSignalPresentation(it)!.label} color={openSignalPresentation(it)!.tone} title={openSignalPresentation(it)!.title} />}
        </div>
      </div>
      </button>
      <CategoryPicker categories={categories} currentCategoryId={it.categoryId} onSelect={onSelectCategory} onCreate={onCreateCategory} />
    </div>
  )
}

function ConversationRow({
  it, active, onClick, bucket, selected, onToggleSelected, categories, onSelectCategory, onCreateCategory, detailOpen, presence,
}: {
  it: ConversationListItem
  active: boolean
  onClick: () => void
  bucket: Bucket
  selected?: boolean
  onToggleSelected?: () => void
  categories: InboxCategory[]
  onSelectCategory: (categoryId: string | null) => void
  onCreateCategory: () => void
  detailOpen?: boolean
  presence?: InboxActivityPresence
}) {
  const unread = (it.unreadCount || 0) > 0
  const showEmail = it.brandId && it.brandEmail && it.brandEmail !== it.brandName
  const preview = `${it.lastDirection === "outbound" ? "You: " : ""}${it.lastPreview || ""}`
  return (
    <div data-inbox-entity-id={it.id} className={`relative w-full flex items-start border-b border-[#e6e8ec] hover:bg-[#f0f2f6] transition ${active || selected ? "bg-[#f0f2f6]" : ""} ${presence ? "collabs-presence-highlight" : ""}`}>
      {presence && <CollabsPresenceCue presence={presence} />}
      {onToggleSelected && <input type="checkbox" checked={!!selected} onChange={onToggleSelected} aria-label={`Select ${it.brandName}`} className={`ml-2 ${detailOpen ? "mt-[13px]" : "mt-[13px] lg:mt-[17px]"} h-[18px] w-[18px] accent-[#5e51a8] shrink-0`} />}
      <button type="button" onClick={onClick} className={`flex-1 min-w-0 text-left ${detailOpen ? "px-2 py-2" : "px-2 py-2 lg:px-3 lg:py-2.5"}`}>
      <div className={`flex items-start ${detailOpen ? "gap-2" : "gap-2 lg:gap-2.5"}`}>
        {/* Avatar com badge unread — wrapper externo é só `relative` pra que
            o badge possa estourar pra fora; a img/inicial fica num inner com
            overflow-hidden separado, senão o badge ficaria clipado. */}
        <div className={`${detailOpen ? "w-7 h-7" : "w-7 h-7 lg:w-8 lg:h-8"} shrink-0 relative`}>
          <div
            className={`w-full h-full rounded-full overflow-hidden ${
              it.brandImageUrl
                ? "bg-gray-200"
                : `bg-gradient-to-br ${gradientFromString(it.brandName)} flex items-center justify-center`
            }`}
          >
            {it.brandImageUrl ? (
              <img src={toPublicUrl(it.brandImageUrl)} alt={it.brandName} className="w-full h-full object-cover" />
            ) : (
              <span className="text-white text-xs font-bold">{initialOf(it.brandName)}</span>
            )}
          </div>
          {unread && (
            <span className="absolute -top-1 -right-1 min-w-4 h-4 px-1 rounded-full gradient-brand text-white text-[9px] font-bold flex items-center justify-center tabular-nums shadow ring-2 ring-[#f8f9fb]">
              {it.unreadCount}
            </span>
          )}
        </div>

        {/* Conteúdo principal (esquerda):
            L1 — brand · email
            L2 — subject (title destaque)
            L3 — preview, 2 linhas clamped */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <div className="flex items-center gap-1.5 min-w-0 flex-1">
              <span className={`text-[13px] truncate ${unread ? "font-bold text-[#2f2b54]" : "font-semibold text-[#2f2b54]"}`}>
                {it.brandName}
              </span>
              {unread && <span className="inline-flex shrink-0 items-center rounded-full bg-[#f7f3ff] px-1.5 py-0.5 text-[9px] font-bold text-[#5e51a8]" title={`${it.unreadCount} unread message${it.unreadCount === 1 ? "" : "s"}`}>
                Unread{(it.unreadCount || 0) > 1 ? ` · ${it.unreadCount}` : ""}
              </span>}
              {showEmail && (
                <span className={`text-[10px] text-[#6f6aa1] truncate font-mono ${detailOpen ? "hidden" : "hidden lg:inline"}`}>
                  {maskEmail(it.brandEmail!)}
                </span>
              )}
            </div>
            {bucket === "replied" && (
              <span className={`text-[9px] font-semibold text-[#bf2d99] shrink-0 ${detailOpen ? "" : "lg:hidden"}`}>Received</span>
            )}
            {!detailOpen && openSignalPresentation(it) && (
              <span
                className={`inline-flex shrink-0 items-center gap-1 text-[9px] font-semibold lg:hidden ${openSignalPresentation(it)!.tone === "amber" ? "text-amber-600" : openSignalPresentation(it)!.tone === "gray" ? "text-[#64748b]" : "text-emerald-600"}`}
                title={openSignalPresentation(it)!.title}
              >
                <Eye size={10} /> {openSignalPresentation(it)!.label}
              </span>
            )}
            <span className={`text-[10px] tabular-nums whitespace-nowrap shrink-0 ${detailOpen ? "" : "lg:hidden"} ${unread ? "font-bold text-[#bf2d99]" : "text-[#98a2b3]"}`}>
              {formatRelative(it.lastMessageAt)}
            </span>
          </div>

          <div className={`mt-0.5 text-[13px] truncate ${unread ? "font-bold text-[#2f2b54]" : "font-semibold text-[#2f2b54]"}`}>
            {it.subject || <span className="text-[#98a2b3] italic font-normal">(no subject)</span>}
          </div>

          {preview.trim() && (
            <p className="mt-0.5 text-[11px] text-[#64748b] leading-snug line-clamp-2">
              {preview}
            </p>
          )}
        </div>

        {/* Coluna direita: data + chips empilhados verticalmente.
            Data no topo (sempre visível), chips embaixo como anotação clean.
            Em mobile, oculta tudo exceto a data pra economizar espaço. */}
        {!detailOpen && <div className="hidden lg:flex flex-col items-end gap-1 shrink-0 w-[76px] md:w-[100px]">
          <span className={`text-[10px] tabular-nums whitespace-nowrap ${unread ? "font-bold text-[#bf2d99]" : "text-[#98a2b3]"}`}>
            {formatRelative(it.lastMessageAt)}
          </span>
          <div className="hidden md:flex flex-col items-end gap-0.5 max-w-full">
            {unread && (
              <StatusChip
                icon={<InboxIcon size={10} />}
                text={`Unread${(it.unreadCount || 0) > 1 ? ` · ${it.unreadCount}` : ""}`}
                color="lavender"
                title={`${it.unreadCount} unread message${it.unreadCount === 1 ? "" : "s"} in this conversation`}
              />
            )}
            {(bucket === "replied" || it.lastDirection === "inbound") && (
              <StatusChip
                icon={<InboxIcon size={10} />}
                text="Received"
                color="pink"
                title="Brand sent you a message"
              />
            )}
            {openSignalPresentation(it) && (
              <StatusChip
                icon={<Eye size={10} />}
                text={openSignalPresentation(it)!.label}
                color={openSignalPresentation(it)!.tone}
                title={openSignalPresentation(it)!.title}
              />
            )}
            {it.followupMax > 0 && it.nextFollowupAt && (
              <StatusChip
                icon={<Repeat size={10} />}
                text={`FU ${it.followupIndex + 1}/${it.followupMax}`}
                color="gray"
                title="Follow-up scheduled"
              />
            )}
            {it.hasAttachments && (
              <StatusChip
                icon={<Paperclip size={10} />}
                text="Files"
                color="gray"
                title="This thread has attachments"
              />
            )}
            {it.deletedAt && (
              <StatusChip
                icon={<Trash2 size={10} />}
                text={`${daysUntilPurge(it.deletedAt)}d`}
                color="red"
                title="Auto-delete scheduled"
              />
            )}
          </div>
        </div>}
      </div>
      </button>
      <CategoryPicker categories={categories} currentCategoryId={it.categoryId} onSelect={onSelectCategory} onCreate={onCreateCategory} />
    </div>
  )
}

function formatStopReason(reason: string): string {
  switch (reason) {
    case "conversation_replied":  return "Follow-ups stopped — brand replied"
    case "conversation_archived": return "Follow-ups stopped — archived"
    case "conversation_closed":   return "Follow-ups stopped — closed"
    case "max_followups_reached": return "Follow-up sequence complete"
    case "monthly_followup_limit_reached": return "Follow-ups stopped — monthly limit reached"
    case "monthly_email_limit_reached":    return "Follow-ups stopped — email quota reached"
    case "paused_by_user":        return "Follow-ups paused by you"
    case "disabled_by_user":      return "Follow-ups disabled in settings"
    case "no_previous_outbound":  return "Follow-ups stopped — no prior message"
    default:                      return `Follow-ups stopped (${reason})`
  }
}

const INBOX_CACHE_PREFIX = "wecollably.inbox.cache.v2"
// Keep the first paint bounded. The backend enriches each row with message
// preview/open-state data, so loading 100 threads made large inboxes fan out
// into much more work than the visible list needs.
const INBOX_PAGE_SIZE = 50
const INBOX_ACTIVITY_TTL_MS = 8_000

type InboxActivityPresence = {
  message: string
  expiresAt: number
  collabId: string
  collabName: string
}
type InboxActivityEvent = {
  eventType?: string
  entityType?: string | null
  entityId?: string | null
  collabId?: string | null
  collabName?: string | null
  changeType?: "categorized" | "uncategorized" | null
  entityLabel?: string | null
  createdAt?: string
}

function presenceAvatarGradient(collabId: string) {
  if (collabId === "inbox-classifier") return "from-[#7968c1] to-[#51458f]"
  if (collabId === "inbox-operations-manager") return "from-[#f7bd4a] to-[#e47a37]"
  return "from-[#bf2d99] to-[#5e51a8]"
}

function CollabsPresenceCue({ presence, compact = false }: { presence: InboxActivityPresence; compact?: boolean }) {
  const initials = presence.collabName.trim().split(/\s+/).map(part => part[0]).join("").slice(0, 2).toUpperCase() || "AI"
  return <span
    role="status"
    aria-live="polite"
    title={`${presence.collabName}: ${presence.message}`}
    className={`pointer-events-none absolute z-10 inline-flex max-w-[55%] items-center gap-1 rounded-full border border-[#ddd4f1] bg-white/95 font-semibold text-[#66539a] shadow-sm backdrop-blur-sm ${compact ? "right-12 top-0.5 px-1.5 py-0.5 text-[8px]" : "right-3 top-1 px-2 py-0.5 text-[9px]"}`}
  >
    <span aria-hidden="true" className={`grid h-4 w-4 shrink-0 place-items-center rounded-full bg-gradient-to-br ${presenceAvatarGradient(presence.collabId)} text-[7px] font-extrabold leading-none text-white`}>{initials}</span>
    <span className="shrink-0">{presence.collabName}</span>
    <span className="min-w-0 truncate font-medium">{presence.message}</span>
  </span>
}

function inboxCacheOwner(): string {
  try {
    const user = JSON.parse(localStorage.getItem("user") || "null") || {}
    return String(user._id || user.id || user.email || "signed-in")
  } catch {
    return "signed-in"
  }
}

function readInboxCache<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key)
    return raw ? JSON.parse(raw) as T : null
  } catch {
    return null
  }
}

function writeInboxCache(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* cache is best effort */ }
}

export default function Inbox() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const initialConv = searchParams.get("conv")
  const firstPitchSent = searchParams.get("firstPitch") === "sent"

  const [tab, setTab] = useState<Tab>("open")
  const [draftsView, setDraftsView] = useState(false)
  const [drafts, setDrafts] = useState<EmailDraft[]>([])
  const [draftsLoading, setDraftsLoading] = useState(false)
  const [draftsError, setDraftsError] = useState<string | null>(null)
  const [draftToEdit, setDraftToEdit] = useState<EmailDraft | null>(null)
  const [items, setItems] = useState<ConversationListItem[]>([])
  const [categories, setCategories] = useState<InboxCategory[]>([])
  const [categoryCreateOpen, setCategoryCreateOpen] = useState(false)
  const [categoryCreateTargetId, setCategoryCreateTargetId] = useState<string | null>(null)
  const [categoryEditTargetId, setCategoryEditTargetId] = useState<string | null>(null)
  const [categoryNameDraft, setCategoryNameDraft] = useState("")
  const [categoryColorDraft, setCategoryColorDraft] = useState(CATEGORY_COLORS[0])
  const [categoryIconDraft, setCategoryIconDraft] = useState<CategoryIconKey>("tag")
  const [categoryPendingDelete, setCategoryPendingDelete] = useState<InboxCategory | null>(null)
  const [categoryDeleteBusy, setCategoryDeleteBusy] = useState(false)
  const [categoryDeleteError, setCategoryDeleteError] = useState<string | null>(null)
  const [categoryError, setCategoryError] = useState<string | null>(null)
  const [categoryBusy, setCategoryBusy] = useState(false)
  const [loadingList, setLoadingList] = useState(false)
  const [inboxBootstrapped, setInboxBootstrapped] = useState(false)
  const [currentPage, setCurrentPage] = useState(1)
  const [totalConversations, setTotalConversations] = useState(0)
  const [loadedPageKey, setLoadedPageKey] = useState("")
  const [summary, setSummary] = useState<InboxSummary | null>(null)
  const [listErr, setListErr] = useState<string | null>(null)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [bulkBusy, setBulkBusy] = useState(false)
  const [query, setQuery] = useState("")
  const [filter, setFilter] = useState<FilterKey>(() => firstPitchSent ? "awaiting_brand" : "all")
  const categoryFilterId = filter.startsWith("category:") ? filter.slice("category:".length) : null
  useEffect(() => { setSelectedIds(new Set()) }, [tab, filter])
  const [dateRange, setDateRange] = useState<DateRange>("all")
  const [dateFrom, setDateFrom] = useState("")
  const [dateTo, setDateTo] = useState("")
  const [senderDraft, setSenderDraft] = useState("")
  const [senderFilter, setSenderFilter] = useState("")
  const [sortBy, setSortBy] = useState<SortBy>(() => {
    try { return (localStorage.getItem(LS_SORT_BY) as SortBy) || "newest" } catch { return "newest" }
  })
  const [quickFilters, setQuickFilters] = useState<Set<QuickFilter>>(new Set())
  const [filterMenuOpen, setFilterMenuOpen] = useState(false)
  const [density, setDensity] = useState<Density>(() => {
    try { return (localStorage.getItem(LS_DENSITY) as Density) || "cozy" } catch { return "cozy" }
  })
  useEffect(() => { try { localStorage.setItem(LS_DENSITY, density) } catch {} }, [density])
  useEffect(() => { try { localStorage.setItem(LS_SORT_BY, sortBy) } catch {} }, [sortBy])
  const [mobileMailboxOpen, setMobileMailboxOpen] = useState(false)
  // Compose modal — email custom (sem brand)
  const [composeOpen, setComposeOpen] = useState(false)
  // Bump pra forçar refetch da lista (usado após compose enviar)
  const [refreshKey, setRefreshKey] = useState(0)
  const lastListRefreshKey = useRef(refreshKey)
  const lastSummaryRefreshKey = useRef(refreshKey)
  const [inboxPresence, setInboxPresence] = useState<Record<string, InboxActivityPresence>>({})
  const [inboxActivityToast, setInboxActivityToast] = useState<{ entityId: string; message: string; collabId: string; collabName: string } | null>(null)
  const inboxItemIdsRef = useRef<Set<string>>(new Set())
  const inboxPresenceTimers = useRef<Map<string, number>>(new Map())
  const inboxToastTimer = useRef<number | null>(null)
  const seenInboxActivityIds = useRef<Set<string>>(new Set())

  useEffect(() => {
    inboxItemIdsRef.current = new Set(items.map(item => item.id))
  }, [items])

  useEffect(() => {
    let user: { role?: unknown; plan?: unknown } | null = null
    try {
      const parsed: unknown = JSON.parse(localStorage.getItem("user") || "null")
      if (parsed && typeof parsed === "object") user = parsed as { role?: unknown; plan?: unknown }
    } catch { /* signed out */ }
    if (!user || !["Creator", "Adm"].includes(String(user.role || "")) || String(user.plan || "").toLowerCase() !== "max") return

    let disposed = false
    let showPresence = false
    const presenceTimers = inboxPresenceTimers.current
    const stream = new EventSource(`${API_ORIGIN}/ai-team/manager/activity`, { withCredentials: true })
    void getCreatorManagerPresencePreference().then(({ collabsPresenceEnabled }) => {
      if (!disposed) showPresence = collabsPresenceEnabled
    }).catch(() => {
      // Inbox remains usable if the optional Manager presence preference cannot be loaded.
    })
    stream.onmessage = (message) => {
      if (seenInboxActivityIds.current.has(message.lastEventId)) return
      seenInboxActivityIds.current.add(message.lastEventId)
      if (seenInboxActivityIds.current.size > 200) seenInboxActivityIds.current.clear()
      try {
        const event = JSON.parse(message.data) as InboxActivityEvent
        const createdAt = Date.parse(String(event.createdAt || ""))
        if (event.eventType !== "entity_changed" || event.entityType !== "inbox_conversation" || !event.entityId || !Number.isFinite(createdAt) || Date.now() - createdAt > INBOX_ACTIVITY_TTL_MS) return

        // The category is already persisted when this event is emitted. Refresh
        // the inbox data regardless of whether the user wants visual Collabs cues.
        setRefreshKey(current => current + 1)
        if (!showPresence) return

        const changeMessage = event.changeType === "categorized"
          ? `Categorized · ${String(event.entityLabel || "Inbox").slice(0, 40)}`
          : "Removed inbox category"
        const collabId = String(event.collabId || "inbox-classifier").slice(0, 80)
        const collabName = String(event.collabName || "Inbox Collab").slice(0, 60)
        const expiresAt = Date.now() + INBOX_ACTIVITY_TTL_MS
        setInboxPresence(current => ({ ...current, [event.entityId!]: { message: changeMessage, expiresAt, collabId, collabName } }))
        const previousTimer = presenceTimers.get(event.entityId)
        if (previousTimer) window.clearTimeout(previousTimer)
        presenceTimers.set(event.entityId, window.setTimeout(() => {
          setInboxPresence(current => {
            const next = { ...current }
            if (next[event.entityId!]?.expiresAt === expiresAt) delete next[event.entityId!]
            return next
          })
          presenceTimers.delete(event.entityId!)
        }, INBOX_ACTIVITY_TTL_MS))

        if (!inboxItemIdsRef.current.has(event.entityId)) {
          setInboxActivityToast({ entityId: event.entityId, message: changeMessage, collabId, collabName })
          if (inboxToastTimer.current) window.clearTimeout(inboxToastTimer.current)
          inboxToastTimer.current = window.setTimeout(() => setInboxActivityToast(null), INBOX_ACTIVITY_TTL_MS)
        }
      } catch {
        // A malformed event must not interrupt the inbox or the event stream.
      }
    }
    return () => {
      disposed = true
      stream.close()
      presenceTimers.forEach(timer => window.clearTimeout(timer))
      presenceTimers.clear()
      if (inboxToastTimer.current) window.clearTimeout(inboxToastTimer.current)
    }
  }, [])

  async function reloadDrafts() {
    setDraftsLoading(true)
    setDraftsError(null)
    try {
      const result = await listEmailDrafts()
      setDrafts(result.drafts)
    } catch (error: any) {
      setDraftsError(error?.message || "Failed to load drafts")
    } finally {
      setDraftsLoading(false)
    }
  }

  function openCompose(draft: EmailDraft | null = null) {
    setDraftToEdit(draft)
    setComposeOpen(true)
  }

  function handleDraftSaved(draft: EmailDraft) {
    setDraftsError(null)
    setDrafts(current => [draft, ...current.filter(item => item.id !== draft.id)])
  }

  async function removeDraft(draft: EmailDraft) {
    if (!window.confirm(`Delete the draft “${draft.subject || "No subject"}”?`)) return
    try {
      await deleteEmailDraft(draft.id)
      if (draft.kind === "brand" && draft.brandId) {
        try { localStorage.removeItem(`wecollably.draft.brand.${draft.brandId}`) } catch {}
      }
      setDrafts(current => current.filter(item => item.id !== draft.id))
    } catch (error: any) {
      setDraftsError(error?.message || "Failed to delete draft")
    }
  }

  useEffect(() => {
    if (!mobileMailboxOpen) return
    function onEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setMobileMailboxOpen(false)
    }
    document.addEventListener("keydown", onEscape)
    return () => document.removeEventListener("keydown", onEscape)
  }, [mobileMailboxOpen])

  useEffect(() => {
    let alive = true
    listInboxCategories()
      .then(result => { if (alive) setCategories(result.categories) })
      .catch(() => { /* category list can be retried when the inbox reloads */ })
    return () => { alive = false }
  }, [])

  useEffect(() => {
    let alive = true
    setDraftsLoading(true)
    setDraftsError(null)
    const loadDrafts = async () => {
      let lastError: any = null
      for (let attempt = 0; attempt < 3 && alive; attempt += 1) {
        try {
          const result = await listEmailDrafts()
          if (!alive) return
          setDrafts(result.drafts)
          setDraftsError(null)
          return
        } catch (error: any) {
          lastError = error
          if (attempt < 2) {
            await new Promise(resolve => window.setTimeout(resolve, 400 * (attempt + 1)))
          }
        }
      }
      if (alive) setDraftsError(lastError?.message || "Failed to load drafts")
    }
    void loadDrafts().finally(() => { if (alive) setDraftsLoading(false) })
    return () => { alive = false }
  }, [])

  // Refs pra atalhos de teclado: focus search com Cmd+K
  const searchInputRef = useRef<HTMLInputElement | null>(null)
  useEffect(() => {
    if (!filterMenuOpen) return
    const previousOverflow = document.body.style.overflow
    const isMobile = window.matchMedia("(max-width: 1023px)").matches
    if (isMobile) document.body.style.overflow = "hidden"
    function onPointerDown(event: PointerEvent) {
      if (window.matchMedia("(min-width: 1024px)").matches && !(event.target as HTMLElement).closest('[data-tour="inbox-quickfilters"]')) {
        setFilterMenuOpen(false)
      }
    }
    function onEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setFilterMenuOpen(false)
    }
    document.addEventListener("pointerdown", onPointerDown)
    document.addEventListener("keydown", onEscape)
    return () => {
      document.removeEventListener("pointerdown", onPointerDown)
      document.removeEventListener("keydown", onEscape)
      if (isMobile) document.body.style.overflow = previousOverflow
    }
  }, [filterMenuOpen])

  const conversationFilterParams = useMemo(() => {
    let from: string | undefined
    let to: string | undefined
    if (dateRange === "custom") {
      if (dateFrom) {
        const [year, month, day] = dateFrom.split("-").map(Number)
        from = new Date(year, month - 1, day, 0, 0, 0, 0).toISOString()
      }
      if (dateTo) {
        const [year, month, day] = dateTo.split("-").map(Number)
        to = new Date(year, month - 1, day, 23, 59, 59, 999).toISOString()
      }
    } else if (dateRange !== "all") {
      const days = { "7d": 7, "30d": 30, "90d": 90 }[dateRange]
      from = new Date(Date.now() - days * 86_400_000).toISOString()
    }
    return {
      dateFrom: from,
      dateTo: to,
      sender: senderFilter.trim() || undefined,
      search: query.trim() || undefined,
      direction: filter === "awaiting_you" ? "inbound" as const : filter === "awaiting_brand" ? "outbound" as const : undefined,
      unreadOnly: quickFilters.has("unread"),
      attachmentsOnly: quickFilters.has("has_attachments"),
      followupOnly: quickFilters.has("followup") || filter === "followup",
      coldOnly: quickFilters.has("cold"),
      categoryId: categoryFilterId || undefined,
      sortBy: (filter === "all" ? "newest" : sortBy) as SortBy,
    }
  }, [dateRange, dateFrom, dateTo, senderFilter, query, quickFilters, filter, categoryFilterId, sortBy])
  const pageCacheKey = `${INBOX_CACHE_PREFIX}.page:${encodeURIComponent(inboxCacheOwner())}:${tab}:${currentPage}:${encodeURIComponent(JSON.stringify(conversationFilterParams))}`
  const summaryCacheKey = `${INBOX_CACHE_PREFIX}.summary:${encodeURIComponent(inboxCacheOwner())}:${tab === "open" ? "active" : tab}`
  useEffect(() => { setCurrentPage(1) }, [tab, conversationFilterParams, query])
  function toggleQuickFilter(q: QuickFilter) {
    setQuickFilters((prev) => {
      const next = new Set(prev)
      if (next.has(q)) next.delete(q)
      else next.add(q)
      return next
    })
  }

  // Pré-seleciona a conversa via ?conv=... (vindo da home)
  const [activeId, setActiveId] = useState<string | null>(initialConv)
  useEffect(() => {
    if (!firstPitchSent) return
    setDraftsView(false)
    setTab("open")
    setFilter("awaiting_brand")
    setActiveId(null)
    if (window.matchMedia("(max-width: 1023px)").matches) setMobileMailboxOpen(true)
    setSearchParams(current => {
      const next = new URLSearchParams(current)
      next.delete("firstPitch")
      return next
    }, { replace: true })
  }, [firstPitchSent, setSearchParams])

  useEffect(() => {
    const finishTutorial = () => {
      setMobileMailboxOpen(false)
      setSearchParams(current => {
        const next = new URLSearchParams(current)
        next.delete("firstPitch")
        return next
      }, { replace: true })
    }
    window.addEventListener("first-pitch:finish", finishTutorial)
    return () => window.removeEventListener("first-pitch:finish", finishTutorial)
  }, [setSearchParams])
  const [detail, setDetail] = useState<ConversationDetail | null>(null)
  // Buckets colapsados — persiste em localStorage entre sessões
  const [collapsedBuckets, setCollapsedBuckets] = useState<Set<Bucket>>(() => {
    try {
      const arr = JSON.parse(localStorage.getItem(LS_COLLAPSED_BUCKETS) || "[]") as Bucket[]
      return new Set(Array.isArray(arr) ? arr : [])
    } catch {
      return new Set()
    }
  })
  function toggleBucket(b: Bucket) {
    setCollapsedBuckets((prev) => {
      const next = new Set(prev)
      if (next.has(b)) next.delete(b)
      else next.add(b)
      try { localStorage.setItem(LS_COLLAPSED_BUCKETS, JSON.stringify([...next])) } catch {}
      return next
    })
  }
  const [messages, setMessages] = useState<ThreadMessage[]>([])
  const [cooldown, setCooldown] = useState<ManualCooldownStatus | null>(null)
  const [loadingDetail, setLoadingDetail] = useState(false)
  const [showInitialConversationLoader, setShowInitialConversationLoader] = useState(false)
  const [detailErr, setDetailErr] = useState<string | null>(null)

  const [replyText, setReplyText] = useState("")
  const [replyHtml, setReplyHtml] = useState("<p></p>")
  const [composerMode, setComposerMode] = useState<"text" | "rich">("text")
  const [replyPreviewOpen, setReplyPreviewOpen] = useState(false)
  const [attachments, setAttachments] = useState<Array<{ name: string; size: number; type: string; content: string }>>([])
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [sending, setSending] = useState(false)
  const [sendErr, setSendErr] = useState<string | null>(null)
  const [forwardMessage, setForwardMessage] = useState<ThreadMessage | null>(null)
  const [forwardTo, setForwardTo] = useState("")
  const [forwardNote, setForwardNote] = useState("")
  const [forwarding, setForwarding] = useState(false)
  const [forwardError, setForwardError] = useState<string | null>(null)
  const [forwardSent, setForwardSent] = useState(false)
  const [forwardedConversationId, setForwardedConversationId] = useState<string | null>(null)
  const latestMessageRef = useRef<HTMLDivElement | null>(null)
  const conversationScrollRef = useRef<HTMLDivElement | null>(null)
  const listScrollRef = useRef<HTMLDivElement | null>(null)
  const detailRequestLock = useRef(false)

  function selectConversation(id: string) {
    if (detailRequestLock.current || id === activeId) return
    detailRequestLock.current = true
    setLoadingDetail(true)
    setDetailErr(null)
    setCooldown(null)
    setActiveId(id)
  }

  function pickFiles() { fileInputRef.current?.click() }
  function removeAttachment(idx: number) {
    setAttachments(prev => prev.filter((_, i) => i !== idx))
  }
  // Aviso informativo quando o user anexa video grande — sugere usar link
  // (Loom/YouTube/etc.) em vez de mandar binário pesado pelo email. Auto-clears
  // depois de 10s pra não ficar gritando se o user já entendeu.
  const [videoTip, setVideoTip] = useState<string | null>(null)
  useEffect(() => {
    if (!videoTip) return
    const id = setTimeout(() => setVideoTip(null), 10_000)
    return () => clearTimeout(id)
  }, [videoTip])

  // O overlay de entrada só aparece quando ainda não há conversa na sessão e
  // a resposta demora. Ao trocar de e-mail, mantemos o conteúdo atual até a
  // próxima conversa estar pronta, sem piscar a tela.
  useEffect(() => {
    if (!loadingDetail || detail) {
      setShowInitialConversationLoader(false)
      return
    }
    const timer = window.setTimeout(() => setShowInitialConversationLoader(true), 320)
    return () => window.clearTimeout(timer)
  }, [loadingDetail, detail, activeId])

  async function handleFilesSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || [])
    e.target.value = "" // reset pra permitir re-select do mesmo arquivo
    const MAX_TOTAL_BYTES = 25 * 1024 * 1024
    const VIDEO_TIP_THRESHOLD = 10 * 1024 * 1024 // > 10MB de vídeo = mostrar dica
    const MAX_FILES = 5
    const existingBytes = attachments.reduce((s, a) => s + a.size, 0)
    const remainingSlots = MAX_FILES - attachments.length
    if (remainingSlots <= 0) {
      setSendErr(`Max ${MAX_FILES} files per message.`)
      return
    }
    const toAdd: typeof attachments = []
    let runningBytes = existingBytes
    let triggeredVideoTip = false
    for (const f of files.slice(0, remainingSlots)) {
      if (runningBytes + f.size > MAX_TOTAL_BYTES) {
        setSendErr(`Attachments exceed 25MB total.`)
        break
      }
      runningBytes += f.size
      if (!triggeredVideoTip && f.type.startsWith("video/") && f.size > VIDEO_TIP_THRESHOLD) {
        triggeredVideoTip = true
      }
      const b64 = await fileToBase64(f)
      toAdd.push({ name: f.name, size: f.size, type: f.type || "application/octet-stream", content: b64 })
    }
    if (toAdd.length > 0) setAttachments(prev => [...prev, ...toAdd])
    if (triggeredVideoTip) {
      setVideoTip("Heads up: videos this size often get blocked or land in spam. Brands prefer a Loom / YouTube link in the message body.")
    }
  }

  // Mostra o cache local imediatamente quando disponível, mas sempre revalida
  // a página no servidor. Sem essa atualização em segundo plano, mensagens
  // recebidas depois da última visita ficavam escondidas no cache indefinidamente.
  useEffect(() => {
    let alive = true
    const forceRefresh = lastListRefreshKey.current !== refreshKey
    lastListRefreshKey.current = refreshKey
    const cached = forceRefresh ? null : readInboxCache<{ items: ConversationListItem[]; total: number }>(pageCacheKey)
    if (cached && Array.isArray(cached.items)) {
      setItems(cached.items)
      setTotalConversations(cached.total || 0)
      setLoadedPageKey(pageCacheKey)
      setLoadingList(false)
      setListErr(null)
      setInboxBootstrapped(true)
    }
    ;(async () => {
      if (!cached) setLoadingList(true)
      setListErr(null)
      try {
        const data = await listConversations({
          status: tab === "archived" ? "archived" : undefined,
          trash:  tab === "trash",
          excludeArchived: tab === "open",
          ...conversationFilterParams,
          limit: INBOX_PAGE_SIZE,
          page: currentPage,
          includeTotalUnread: false,
        })
        if (!alive) return
        setItems(data.items)
        setTotalConversations(data.total || 0)
        writeInboxCache(pageCacheKey, { items: data.items, total: data.total || 0 })
        setLoadedPageKey(pageCacheKey)
      } catch (e: any) {
        if (alive) setListErr(e?.message || "Failed to load")
      } finally {
        if (alive) {
          setLoadingList(false)
          setInboxBootstrapped(true)
        }
      }
    })()
    return () => { alive = false }
  }, [tab, refreshKey, conversationFilterParams, currentPage, pageCacheKey])

  // Persiste também mudanças feitas localmente (ler, arquivar, categorizar etc.).
  useEffect(() => {
    if (loadedPageKey === pageCacheKey) writeInboxCache(pageCacheKey, { items, total: totalConversations })
  }, [items, totalConversations, loadedPageKey, pageCacheKey])

  // O resumo tem ciclo próprio, independente do filtro da lista. Mantemos os
  // valores atuais em tela até o escopo mudar ou chegar uma atualização pedida.
  useEffect(() => {
    let alive = true
    const scope = tab === "open" ? "active" : tab
    const forceRefresh = lastSummaryRefreshKey.current !== refreshKey
    lastSummaryRefreshKey.current = refreshKey
    const cached = readInboxCache<InboxSummary>(summaryCacheKey)
    if (cached) setSummary(cached)
    async function loadSummary() {
      // Use the local value for an instant first paint, but always verify it
      // with the server. Previously a cached zero short-circuited this effect
      // forever, leaving stale counts on the sidebar for some accounts.
      for (let attempt = 0; attempt < 12 && alive; attempt += 1) {
        try {
          const result = await getInboxSummary(scope, forceRefresh && attempt === 0)
          if (!alive) return
          if (result.summary) {
            setSummary(result.summary)
            writeInboxCache(summaryCacheKey, result.summary)
          }
          // The server refreshes its aggregate asynchronously. Retry stale or
          // not-yet-created summaries so the initial load doesn't stay blank
          // (or stuck on an old zero) until the user manually refreshes.
          if (!result.stale) return
        } catch {
          // Keep the last known value visible and retry transient API failures.
        }
        if (attempt < 11) {
          await new Promise(resolve => window.setTimeout(resolve, 500))
        }
      }
    }
    void loadSummary()
    return () => { alive = false }
  }, [tab, refreshKey, summaryCacheKey])

  // Quando activeId muda, sincroniza com a URL (?conv=...) pra refresh manter o estado
  useEffect(() => {
    const current = searchParams.get("conv")
    if (activeId && activeId !== current) {
      const next = new URLSearchParams(searchParams)
      next.set("conv", activeId)
      setSearchParams(next, { replace: true })
    } else if (!activeId && current) {
      const next = new URLSearchParams(searchParams)
      next.delete("conv")
      setSearchParams(next, { replace: true })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId])

  // Fetch detail when activeId changes
  useEffect(() => {
    if (!activeId) {
      detailRequestLock.current = false
      setDetail(null)
      setMessages([])
      setCooldown(null)
      setLoadingDetail(false)
      setDetailErr(null)
      return
    }
    let alive = true
    detailRequestLock.current = true
    ;(async () => {
      setLoadingDetail(true)
      setDetailErr(null)
      try {
        const data = await getConversation(activeId)
        if (!alive) return
        setDetail(data.conversation)
        setMessages(data.messages)
        // marca como lida em background
        if (data.conversation.unreadCount > 0) {
          markConversationRead(activeId).catch(() => {})
          // otimisticamente zera no list
          setItems(prev => prev.map(it => it.id === activeId ? { ...it, unreadCount: 0 } : it))
          setSummary(prev => prev ? { ...prev, unread: Math.max(0, prev.unread - data.conversation.unreadCount) } : prev)
        }
        // Cooldown anti-spam (envio manual) — só faz sentido se a última mensagem foi outbound.
        // Se a brand respondeu por último, a conversa está engajada → não bloqueia.
        const last = data.messages[data.messages.length - 1]
        if (data.conversation.brandEmail && last?.direction === "outbound") {
          fetchManualCooldown([data.conversation.brandEmail])
            .then(arr => { if (alive) setCooldown(arr[0] || null) })
            .catch(() => {})
        } else {
          if (alive) setCooldown(null)
        }
      } catch (e: any) {
        if (alive) setDetailErr(e?.message || "Failed to load")
      } finally {
        if (alive) {
          detailRequestLock.current = false
          setLoadingDetail(false)
        }
      }
    })()
    return () => { alive = false }
  }, [activeId])

  // Ao abrir/atualizar uma conversa, posiciona a mensagem mais recente no topo
  // da área de leitura; mensagens antigas continuam acessíveis acima dela.
  useEffect(() => {
    if (!activeId || loadingDetail || messages.length === 0) return
    const frame = window.requestAnimationFrame(() => {
      scrollElementToTopOfContainer(conversationScrollRef.current, latestMessageRef.current)
    })
    return () => window.cancelAnimationFrame(frame)
  }, [activeId, loadingDetail, messages])

  const filtered = useMemo(() => {
    // Filtering is applied before pagination on the server. Keep this page
    // limited to ordering so later pages don't lose matches to local filtering.
    const list = [...items]

    // All is the complete inbox timeline, always ordered by last activity.
    const activeSort = filter === "all" ? "newest" : sortBy
    if (activeSort === "newest") {
      list.sort((a, b) => +new Date(b.lastMessageAt) - +new Date(a.lastMessageAt))
    } else if (activeSort === "oldest") {
      list.sort((a, b) => +new Date(a.lastMessageAt) - +new Date(b.lastMessageAt))
    } else if (activeSort === "unread") {
      list.sort((a, b) => {
        if ((b.unreadCount || 0) !== (a.unreadCount || 0)) return (b.unreadCount || 0) - (a.unreadCount || 0)
        return +new Date(b.lastMessageAt) - +new Date(a.lastMessageAt)
      })
    } else if (activeSort === "most_replies") {
      list.sort((a, b) => (b.followupIndex || 0) - (a.followupIndex || 0))
    }
    return list
  }, [items, filter, sortBy])

  const filteredDrafts = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return drafts
    return drafts.filter(draft => {
      const bodyText = (draft.html || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ")
      const haystack = `${draft.brandName || ""} ${draft.recipients.join(" ")} ${draft.recipientText} ${draft.subject} ${bodyText}`.toLowerCase()
      return haystack.includes(q)
    })
  }, [drafts, query])

  const grouped = useMemo(() => {
    const buckets: Record<Bucket, ConversationListItem[]> = { replied: [], opened: [], awaiting: [], followup: [], cold: [] }
    for (const it of filtered) buckets[bucketFor(it)].push(it)
    return buckets
  }, [filtered])

  const filterCounts: Record<MailboxFilterKey, number> = {
    all: summary?.total ?? 0,
    awaiting_you: summary?.received ?? 0,
    awaiting_brand: summary?.sent ?? 0,
    followup: summary?.followups ?? 0,
  }
  const draftsCountLabel = draftsLoading || draftsError ? "—" : drafts.length
  const activeFilterCount = (dateRange !== "all" ? 1 : 0)
    + (senderFilter ? 1 : 0)
    + (filter !== "all" ? 1 : 0)
    + quickFilters.size
    + (filter !== "all" && sortBy !== "newest" ? 1 : 0)
  const totalUnread = summary?.unread ?? 0
  const weekCount = summary?.thisWeek ?? 0

  useEffect(() => {
    if (summary) window.dispatchEvent(new CustomEvent("creator-inbox-unread-count", { detail: summary.unread }))
  }, [summary])
  const pageCount = Math.max(1, Math.ceil(totalConversations / INBOX_PAGE_SIZE))
  const pageNumbers = pageCount <= 7
    ? Array.from({ length: pageCount }, (_, index) => index + 1)
    : Array.from(new Set([1, ...Array.from({ length: 5 }, (_, index) => currentPage - 2 + index).filter(page => page > 1 && page < pageCount), pageCount])).sort((a, b) => a - b)
  useEffect(() => {
    if (currentPage > pageCount) setCurrentPage(pageCount)
  }, [currentPage, pageCount])

  function goToPage(page: number) {
    const next = Math.max(1, Math.min(pageCount, page))
    if (next === currentPage) return
    setCurrentPage(next)
    listScrollRef.current?.scrollTo({ top: 0, behavior: "smooth" })
  }

  // ===== Refresh manual (puxa nova lista do backend) =====
  const [refreshing, setRefreshing] = useState(false)
  // ===== Confirm modal "Empty trash" =====
  const [emptyTrashOpen, setEmptyTrashOpen] = useState(false)
  const [emptyingTrash, setEmptyingTrash] = useState(false)
  async function confirmEmptyTrash() {
    if (emptyingTrash) return
    setEmptyingTrash(true)
    try {
      for (const it of items) {
        await deleteConversationForever(it.id).catch(() => {})
      }
      setItems([])
      setActiveId(null)
    } finally {
      setEmptyingTrash(false)
      setEmptyTrashOpen(false)
    }
  }
  async function refreshList() {
    if (refreshing) return
    setRefreshing(true)
    try {
      if (draftsView) {
        await reloadDrafts()
        return
      }
      const data = await listConversations({
        status: tab === "archived" ? "archived" : undefined,
        trash:  tab === "trash",
        excludeArchived: tab === "open",
        ...conversationFilterParams,
        limit: INBOX_PAGE_SIZE,
        page: currentPage,
        includeTotalUnread: false,
      })
      const nextItems = data.items
      setItems(nextItems)
      setTotalConversations(data.total || 0)
      writeInboxCache(pageCacheKey, { items: nextItems, total: data.total || 0 })
      setLoadedPageKey(pageCacheKey)
      const summaryScope = tab === "open" ? "active" : tab
      let summaryResult = await getInboxSummary(summaryScope, true)
      if (summaryResult.summary) {
        setSummary(summaryResult.summary)
        writeInboxCache(summaryCacheKey, summaryResult.summary)
      }
      for (let attempt = 0; summaryResult.stale && attempt < 12; attempt++) {
        await new Promise(resolve => setTimeout(resolve, 500))
        summaryResult = await getInboxSummary(summaryScope)
        if (summaryResult.summary) {
          setSummary(summaryResult.summary)
          writeInboxCache(summaryCacheKey, summaryResult.summary)
        }
      }
    } catch { /* silencioso — UI já mostra erro no fetch principal */ }
    finally { setRefreshing(false) }
  }

  function toggleSelected(id: string) {
    setSelectedIds(current => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  async function assignCategory(item: ConversationListItem, categoryId: string | null) {
    const previous = item.categoryId
    setItems(current => current.map(row => row.id === item.id ? { ...row, categoryId } : row))
    setDetail(current => current?.id === item.id ? { ...current, categoryId } : current)
    try {
      await setConversationCategory(item.id, categoryId)
    } catch (error: any) {
      setItems(current => current.map(row => row.id === item.id ? { ...row, categoryId: previous } : row))
      setDetail(current => current?.id === item.id ? { ...current, categoryId: previous } : current)
      setListErr(error?.message || "Failed to update category")
    }
  }

  async function assignActiveCategory(categoryId: string | null) {
    if (!activeId) return
    const conversationId = activeId
    const previous = detail?.categoryId ?? items.find(item => item.id === conversationId)?.categoryId ?? null
    setDetail(current => current?.id === conversationId ? { ...current, categoryId } : current)
    setItems(current => current.map(item => item.id === conversationId ? { ...item, categoryId } : item))
    setDetailErr(null)
    try {
      await setConversationCategory(conversationId, categoryId)
    } catch (error: any) {
      setDetail(current => current?.id === conversationId ? { ...current, categoryId: previous } : current)
      setItems(current => current.map(item => item.id === conversationId ? { ...item, categoryId: previous } : item))
      setDetailErr(error?.message || "Failed to update category")
    }
  }

  async function saveNewCategory() {
    const name = categoryNameDraft.trim()
    if (!name || categoryBusy) return
    setCategoryBusy(true)
    setCategoryError(null)
    try {
      const category = categoryEditTargetId
        ? (await updateInboxCategory(categoryEditTargetId, name, categoryColorDraft, categoryIconDraft)).category
        : (await createInboxCategory(name, categoryColorDraft, categoryIconDraft)).category
      if (categoryEditTargetId) {
        setCategories(current => current.map(item => item.id === category.id ? category : item))
      } else {
        setCategories(current => [...current, category])
      }
      if (!categoryEditTargetId && categoryCreateTargetId) {
        const item = items.find(row => row.id === categoryCreateTargetId)
        if (categoryCreateTargetId === activeId) await assignActiveCategory(category.id)
        else if (item) await assignCategory(item, category.id)
      }
      setCategoryNameDraft("")
      setCategoryColorDraft(CATEGORY_COLORS[0])
      setCategoryIconDraft("tag")
      setCategoryEditTargetId(null)
      setCategoryCreateTargetId(null)
      setCategoryCreateOpen(false)
    } catch (error: any) {
      setCategoryError(error?.message === "category_already_exists" ? "A category with this name already exists." : error?.message || "Could not create category.")
    } finally {
      setCategoryBusy(false)
    }
  }

  function editCategory(category: InboxCategory) {
    setCategoryEditTargetId(category.id)
    setCategoryCreateTargetId(null)
    setCategoryNameDraft(category.name)
    setCategoryColorDraft(category.color)
    const categoryIcon = category.icon as CategoryIconKey
    setCategoryIconDraft(CATEGORY_ICON_COMPONENTS[categoryIcon] ? categoryIcon : "tag")
    setCategoryError(null)
    setCategoryCreateOpen(true)
  }

  function createCategoryForConversation(conversationId: string | null = null) {
    setCategoryEditTargetId(null)
    setCategoryCreateTargetId(conversationId)
    setCategoryNameDraft("")
    setCategoryColorDraft(CATEGORY_COLORS[0])
    setCategoryIconDraft("tag")
    setCategoryError(null)
    setCategoryCreateOpen(true)
  }

  async function removeCategory(category: InboxCategory) {
    setCategoryDeleteError(null)
    setCategoryPendingDelete(category)
  }

  async function confirmDeleteCategory() {
    if (!categoryPendingDelete || categoryDeleteBusy) return
    const category = categoryPendingDelete
    setCategoryDeleteBusy(true)
    setCategoryDeleteError(null)
    try {
      await deleteInboxCategory(category.id)
      setCategories(current => current.filter(item => item.id !== category.id))
      setItems(current => current.map(item => item.categoryId === category.id ? { ...item, categoryId: null } : item))
      setDetail(current => current?.categoryId === category.id ? { ...current, categoryId: null } : current)
      if (categoryFilterId === category.id) setFilter("all")
      setCategoryPendingDelete(null)
    } catch (error: any) {
      setCategoryDeleteError(error?.message || "Failed to delete category. Please try again.")
    } finally {
      setCategoryDeleteBusy(false)
    }
  }

  async function runBulkAction(action: "archive" | "trash") {
    const ids = [...selectedIds]
    if (!ids.length || bulkBusy) return
    setBulkBusy(true)
    try {
      await bulkConversations(ids, action)
      setSelectedIds(new Set())
      if (activeId && ids.includes(activeId)) setActiveId(null)
      setRefreshKey(key => key + 1)
    } catch (error: any) {
      setListErr(error?.message || "Failed to update conversations")
    } finally {
      setBulkBusy(false)
    }
  }

  async function runBulkCategory(categoryId: string | null) {
    const ids = [...selectedIds]
    if (!ids.length || bulkBusy) return
    setBulkBusy(true)
    try {
      await bulkConversations(ids, "category", categoryId)
      setItems(current => current.map(item => ids.includes(item.id) ? { ...item, categoryId } : item))
      setSelectedIds(new Set())
    } catch (error: any) {
      setListErr(error?.message || "Failed to categorize conversations")
    } finally {
      setBulkBusy(false)
    }
  }

  // ===== Keyboard shortcuts: Cmd+K → focus search, J/K (↓/↑) → navega =====
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      // Cmd/Ctrl + K → focus search (override do browser que abriria search)
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        searchInputRef.current?.focus()
        searchInputRef.current?.select()
        return
      }
      // J/K navigation — só fora de inputs
      const tag = (e.target as HTMLElement)?.tagName?.toLowerCase()
      if (tag === "input" || tag === "textarea" || (e.target as HTMLElement)?.isContentEditable) return
      if (e.key !== "j" && e.key !== "k" && e.key !== "ArrowDown" && e.key !== "ArrowUp") return
      e.preventDefault()
      const idx = filtered.findIndex((it) => it.id === activeId)
      const dir = (e.key === "j" || e.key === "ArrowDown") ? 1 : -1
      const nextIdx = Math.max(0, Math.min(filtered.length - 1, (idx === -1 ? 0 : idx + dir)))
      const next = filtered[nextIdx]
      if (next) setActiveId(next.id)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [filtered, activeId, tab])

  async function handleSend() {
    if (!activeId || sending) return
    // valida conteúdo: depende do modo
    const isRich = composerMode === "rich"
    const stripped = isRich ? replyHtml.replace(/<[^>]+>/g, "").trim() : replyText.trim()
    if (!stripped) return
    if (cooldown && !cooldown.allowed) {
      setSendErr("Cooldown active — wait for the timer to finish before sending again.")
      return
    }
    setSending(true)
    setSendErr(null)
    try {
      const html = isRich ? replyHtml : `<p>${replyText.replace(/\n/g, "<br/>")}</p>`
      const text = isRich ? stripped : replyText
      await replyToConversation(activeId, {
        html,
        text,
        ...(attachments.length > 0 ? { attachments: attachments.map(a => ({ filename: a.name, content: a.content, contentType: a.type })) } : {}),
      })
      setReplyText("")
      setReplyHtml("<p></p>")
      setAttachments([])
      // refetch the thread
      const data = await getConversation(activeId)
      setDetail(data.conversation)
      setMessages(data.messages)
      // mover essa conversa pra topo da lista
      setItems(prev => {
        const updated = prev.map(it =>
          it.id === activeId
            ? { ...it, lastMessageAt: new Date().toISOString(), lastDirection: "outbound" as const, lastPreview: stripped.slice(0, 140) }
            : it,
        )
        updated.sort((a, b) => +new Date(b.lastMessageAt) - +new Date(a.lastMessageAt))
        return updated
      })
      // Refresh cooldown — acabou de enviar, vai estar bloqueado
      if (data.conversation.brandEmail) {
        fetchManualCooldown([data.conversation.brandEmail])
          .then(arr => setCooldown(arr[0] || null))
          .catch(() => {})
      }
    } catch (e: any) {
      // Backend devolve 429 com nextAllowedAt quando cooldown ativo
      const msg = String(e?.message || "")
      if (msg.includes("manual_cooldown") || msg.includes("429")) {
        setSendErr("You already sent to this contact recently. Wait for the timer to finish.")
        // refresh cooldown status
        if (detail?.brandEmail) {
          fetchManualCooldown([detail.brandEmail])
            .then(arr => setCooldown(arr[0] || null))
            .catch(() => {})
        }
      } else {
        setSendErr(msg || "Failed to send")
      }
    } finally {
      setSending(false)
    }
  }

  function openForward(message: ThreadMessage) {
    setForwardMessage(message)
    setForwardTo("")
    setForwardNote("")
    setForwardError(null)
    setForwardSent(false)
    setForwardedConversationId(null)
  }

  async function handleForward() {
    if (!activeId || !forwardMessage || forwarding || forwardSent) return
    const to = forwardTo.trim().toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
      setForwardError("Enter a valid email address.")
      return
    }
    setForwarding(true)
    setForwardError(null)
    try {
      const result = await forwardConversationMessage(activeId, {
        messageId: forwardMessage.id,
        to,
        note: forwardNote.trim() || undefined,
      })
      setForwardSent(true)
      setForwardedConversationId(result.conversationId)
      setRefreshKey(key => key + 1)
    } catch (error: any) {
      const code = String(error?.message || "")
      setForwardError(code === "email_month_quota_exceeded"
        ? "Your monthly plan allowance and add-on balance are used up. Add more emails or wait for your plan to renew."
        : code === "forward_attachment_unavailable"
          ? "An attachment could not be loaded, so the message was not forwarded."
          : code === "attachments_too_large"
            ? "The message attachments exceed the 10 MB forwarding limit."
            : code === "invalid_recipient_email"
              ? "Enter a valid email address."
              : "Could not forward this email. Please try again.")
    } finally {
      setForwarding(false)
    }
  }

  async function handlePauseFollowup() {
    if (!activeId) return
    try {
      await pauseFollowup(activeId)
      setDetail(d => d ? { ...d, nextFollowupAt: null, stopReason: "paused_by_user" } : d)
    } catch (e: any) {
      setSendErr(e?.message || "Failed to pause follow-ups")
    }
  }

  async function handlePauseAllFollowups() {
    const scheduledCount = items.filter(it => !!it.nextFollowupAt).length
    if (scheduledCount === 0) return
    const ok = window.confirm(
      `Pause all ${scheduledCount} scheduled follow-up${scheduledCount > 1 ? "s" : ""}? You can resume any of them individually later.`,
    )
    if (!ok) return
    try {
      await pauseAllFollowups()
      // Atualiza otimisticamente — apaga nextFollowupAt e marca como pausado
      setItems(prev => prev.map(it => it.nextFollowupAt
        ? { ...it, nextFollowupAt: null }
        : it,
      ))
      setDetail(d => d && d.nextFollowupAt
        ? { ...d, nextFollowupAt: null, stopReason: "paused_by_user" }
        : d,
      )
    } catch (e: any) {
      setSendErr(e?.message || "Failed to pause all follow-ups")
    }
  }

  async function handleResumeFollowup() {
    if (!activeId) return
    try {
      const r = await resumeFollowup(activeId)
      setDetail(d => d ? { ...d, nextFollowupAt: r.nextFollowupAt, stopReason: null } : d)
    } catch (e: any) {
      setSendErr(e?.message || "Failed to resume follow-ups")
    }
  }

  async function handleTrash() {
    if (!activeId) return
    try {
      await trashConversation(activeId)
      setItems(prev => prev.filter(it => it.id !== activeId))
      setActiveId(null)
    } catch (e: any) {
      setSendErr(e?.message || "Failed to move to trash")
    }
  }
  async function handleRestore() {
    if (!activeId) return
    try {
      await restoreConversation(activeId)
      setItems(prev => prev.filter(it => it.id !== activeId))
      setActiveId(null)
    } catch (e: any) {
      setSendErr(e?.message || "Failed to restore")
    }
  }
  async function handleDeleteForever() {
    if (!activeId) return
    if (!window.confirm("Delete this conversation forever? This cannot be undone.")) return
    try {
      await deleteConversationForever(activeId)
      setItems(prev => prev.filter(it => it.id !== activeId))
      setActiveId(null)
    } catch (e: any) {
      setSendErr(e?.message || "Failed to delete")
    }
  }

  async function handleArchive(archived: boolean) {
    if (!activeId) return
    try {
      await archiveConversation(activeId, archived)
      setItems(prev => prev.filter(it => it.id !== activeId))
      setActiveId(null)
    } catch (e: any) {
      setSendErr(e?.message || "Failed to archive")
    }
  }

  function renderFilterPanel(idSuffix: string) {
    return <section role="dialog" aria-modal={idSuffix === "mobile"} aria-labelledby={`inbox-filter-title-${idSuffix}`} className="flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[#e6e8ec] bg-white text-[#2f2b54] shadow-2xl shadow-[#2f2b54]/20 lg:max-h-[min(78vh,720px)] lg:w-[380px] lg:rounded-2xl">
      <header className="flex shrink-0 items-center justify-between border-b border-[#f0f2f6] px-5 py-4">
        <div><h2 id={`inbox-filter-title-${idSuffix}`} className="text-sm font-bold">Filters</h2><p className="mt-0.5 text-[11px] text-[#98a2b3]">Narrow down your inbox conversations.</p></div>
        <button type="button" onClick={() => setFilterMenuOpen(false)} aria-label="Close filters" className="flex h-8 w-8 items-center justify-center rounded-full text-[#98a2b3] hover:bg-[#f0f2f6] hover:text-[#2f2b54]"><X size={16} /></button>
      </header>
      <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
        <div>
          <h3 className="mb-2.5 text-[10px] font-bold uppercase tracking-wider text-[#98a2b3]">Date range</h3>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {([ ["all", "All time"], ["7d", "Last 7 days"], ["30d", "Last 30 days"], ["90d", "Last 90 days"], ["custom", "Custom range"] ] as Array<[DateRange, string]>).map(([key, label]) => <button key={key} type="button" disabled={tab !== "open"} aria-pressed={dateRange === key} onClick={() => setDateRange(key)} className={`min-h-10 rounded-xl border px-2.5 text-[11px] font-semibold transition disabled:opacity-40 ${dateRange === key ? "border-[#5e51a8]/30 bg-[#f0edff] text-[#4b3d91]" : "border-[#e6e8ec] bg-white text-[#64748b] hover:border-[#c9c3e8] hover:bg-[#faf9ff]"}`}>{label}</button>)}
          </div>
          {dateRange === "custom" && <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="text-[11px] font-semibold text-[#64748b]">From<input type="date" value={dateFrom} max={dateTo || undefined} onChange={event => setDateFrom(event.target.value)} disabled={tab !== "open"} className="mt-1 h-10 w-full rounded-lg border border-[#e6e8ec] bg-[#f8f9fb] px-3 text-xs text-[#2f2b54] [color-scheme:light] focus:border-[#5e51a8]/50 focus:outline-none" /></label>
            <label className="text-[11px] font-semibold text-[#64748b]">To<input type="date" value={dateTo} min={dateFrom || undefined} onChange={event => setDateTo(event.target.value)} disabled={tab !== "open"} className="mt-1 h-10 w-full rounded-lg border border-[#e6e8ec] bg-[#f8f9fb] px-3 text-xs text-[#2f2b54] [color-scheme:light] focus:border-[#5e51a8]/50 focus:outline-none" /></label>
          </div>}
          {dateRange === "custom" && <p className="mt-1.5 text-[10px] text-[#98a2b3]">Set either date for an open-ended range, or both for a specific period.</p>}
        </div>

        <div className="border-t border-[#f0f2f6] pt-4">
          <h3 className="mb-2.5 text-[10px] font-bold uppercase tracking-wider text-[#98a2b3]">Sender</h3>
          <div className="flex gap-2">
            <input type="text" value={senderDraft} onChange={event => setSenderDraft(event.target.value)} onKeyDown={event => { if (event.key === "Enter") setSenderFilter(senderDraft.trim()) }} placeholder="Email address" disabled={tab !== "open"} className="h-10 min-w-0 flex-1 rounded-lg border border-[#e6e8ec] bg-[#f8f9fb] px-3 text-xs text-[#2f2b54] placeholder:text-[#98a2b3] focus:border-[#5e51a8]/50 focus:outline-none disabled:opacity-40" />
            <button type="button" onClick={() => setSenderFilter(senderDraft.trim())} disabled={tab !== "open"} className="h-10 rounded-lg bg-[#f0edff] px-3 text-[11px] font-bold text-[#4b3d91] hover:bg-[#e8e3ff] disabled:opacity-40">Apply</button>
          </div>
          {senderFilter && <button type="button" onClick={() => { setSenderFilter(""); setSenderDraft("") }} className="mt-2 text-[10px] font-semibold text-[#5e51a8] hover:text-[#3d3279]">Clear sender: {senderFilter}</button>}
        </div>

        <div className="border-t border-[#f0f2f6] pt-4">
          <h3 className="mb-2.5 text-[10px] font-bold uppercase tracking-wider text-[#98a2b3]">Conversation filters</h3>
          <div className="grid grid-cols-2 gap-2">
            {([
              { k: "unread", label: "Unread only" },
              { k: "has_attachments", label: "Has attachments" },
              { k: "followup", label: "Follow-up" },
              { k: "cold", label: "No activity · 14d+" },
            ] as Array<{ k: QuickFilter; label: string }>).map(({ k, label }) => {
              const on = quickFilters.has(k)
              return <button key={k} type="button" aria-pressed={on} disabled={tab !== "open"} onClick={() => toggleQuickFilter(k)} className={`min-h-10 rounded-xl border px-3 text-left text-[11px] font-semibold transition disabled:opacity-40 ${on ? "border-[#5e51a8]/30 bg-[#f0edff] text-[#4b3d91]" : "border-[#e6e8ec] bg-white text-[#64748b] hover:border-[#c9c3e8] hover:bg-[#faf9ff]"}`}>{label}</button>
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 border-t border-[#f0f2f6] pt-4 sm:grid-cols-2">
          <label className="block min-w-0"><span className="mb-2 block text-[10px] font-bold uppercase tracking-wider text-[#98a2b3]">Sort by</span><select value={filter === "all" ? "newest" : sortBy} onChange={event => setSortBy(event.target.value as SortBy)} disabled={tab !== "open" || filter === "all"} className="h-10 w-full rounded-lg border border-[#e6e8ec] bg-[#f8f9fb] px-3 text-xs font-medium text-[#2f2b54] focus:border-[#5e51a8]/50 focus:outline-none disabled:opacity-40"><option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="unread">Unread first</option><option value="most_replies">Most replies</option></select></label>
          <div><span className="mb-2 block text-[10px] font-bold uppercase tracking-wider text-[#98a2b3]">List density</span><div className="flex h-10 rounded-lg bg-[#f8f9fb] p-1"><button type="button" onClick={() => setDensity("cozy")} aria-pressed={density === "cozy"} className={`flex-1 rounded-md text-[10px] font-semibold ${density === "cozy" ? "bg-white text-[#4b3d91] shadow-sm" : "text-[#64748b]"}`}><Rows4 size={13} className="mr-1 inline" />Comfortable</button><button type="button" onClick={() => setDensity("compact")} aria-pressed={density === "compact"} className={`flex-1 rounded-md text-[10px] font-semibold ${density === "compact" ? "bg-white text-[#4b3d91] shadow-sm" : "text-[#64748b]"}`}><Rows3 size={13} className="mr-1 inline" />Compact</button></div></div>
        </div>
      </div>
      <footer className="flex shrink-0 items-center justify-between border-t border-[#f0f2f6] bg-[#fcfcfd] px-5 py-3.5">
        <button type="button" disabled={activeFilterCount === 0} onClick={() => { setDateRange("all"); setDateFrom(""); setDateTo(""); setSenderFilter(""); setSenderDraft(""); setSortBy("newest"); setFilter("all"); setQuickFilters(new Set()) }} className="h-9 rounded-lg px-3 text-[11px] font-semibold text-[#64748b] hover:bg-[#f0f2f6] hover:text-[#2f2b54] disabled:opacity-40">Clear all</button>
        <button type="button" onClick={() => setFilterMenuOpen(false)} className="h-9 rounded-lg bg-[#5e51a8] px-5 text-[11px] font-bold text-white shadow-sm transition hover:bg-[#4b3d91]">Done</button>
      </footer>
    </section>
  }

  return (
    <main className="relative flex flex-col w-full h-full overflow-hidden" data-inbox-ready={inboxBootstrapped ? "true" : undefined}>
      {inboxActivityToast && !items.some(item => item.id === inboxActivityToast.entityId) && <div role="status" aria-live="polite" className="pointer-events-none fixed bottom-5 right-5 z-[90] max-w-[min(360px,calc(100vw-32px))] rounded-2xl border border-[#e6e0f0] bg-white/95 px-4 py-3 text-xs font-semibold text-[#66539a] shadow-lg shadow-[#2f2b54]/10 backdrop-blur-sm">
        <div className="flex items-start gap-3"><span className="min-w-0 flex-1">Inbox updated · {inboxActivityToast.message}</span><button type="button" aria-label="Dismiss inbox update" onClick={() => setInboxActivityToast(null)} className="pointer-events-auto -mr-1 -mt-1 grid h-6 w-6 shrink-0 place-items-center rounded-full text-[#8a829b] hover:bg-[#f6f3f9]"><X size={13} /></button></div>
      </div>}
      {/* Header e busca permanecem visíveis no desktop enquanto a thread está aberta. */}
      <div className={`${activeId ? "hidden lg:block" : "block"} px-4 lg:px-8 pt-6 lg:pt-7 pb-3 border-b border-[#e6e8ec]`}>
        {/* Inbox title and summary at left; mailbox actions stay at upper right. */}
        <div className="flex items-center gap-3 flex-wrap">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setMobileMailboxOpen(true)}
                aria-label="Open mailboxes"
                aria-expanded={mobileMailboxOpen}
                data-tour-mobile="inbox-tabs"
                className="lg:hidden w-8 h-8 -ml-1 rounded-full text-[#64748b] hover:bg-[#f0f2f6] flex items-center justify-center shrink-0"
              >
                <Menu size={17} />
              </button>
              <InboxIcon size={18} className="text-[#5e51a8]" />
              <span className="text-sm font-bold text-[#2f2b54]">{draftsView ? "Drafts" : "Inbox"}</span>
            </div>
            {!draftsView && <p className="hidden sm:block text-[10px] text-[#64748b] mt-0.5">
              <span className={!draftsView && summary && totalUnread > 0 ? "font-bold text-[#bf2d99]" : ""}>
                {summary ? totalUnread : "—"} unread
              </span>
              <span className="text-[#cbd5e1]"> · </span>
              <span><strong className="text-[#2f2b54]">{summary?.total ?? "—"}</strong> total</span>
              <span className="text-[#cbd5e1]"> · </span>
              <span><strong className="text-[#2f2b54]">{summary ? weekCount : "—"}</strong> this week</span>
            </p>}
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <button type="button" onClick={() => void refreshList()} disabled={refreshing || draftsLoading} title={draftsView ? "Refresh drafts" : "Refresh inbox"} aria-label={draftsView ? "Refresh drafts" : "Refresh inbox"} className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#e6e8ec] bg-white text-[#64748b] transition hover:bg-[#f8f9fb] hover:text-[#2f2b54] disabled:opacity-50">
              <RefreshCw size={14} className={refreshing || (draftsView && draftsLoading) ? "animate-spin" : ""} />
            </button>
            <button type="button" onClick={() => openCompose()} className="inline-flex h-9 items-center gap-1.5 rounded-xl gradient-brand px-3.5 text-[11px] font-bold text-white shadow-sm transition hover:opacity-90">
              <Plus size={14} /> New email
            </button>
          </div>
        </div>
      </div>

      {/* ===== Body: list full-width OR email view full-width ===== */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        <aside className={`${activeId ? "hidden" : "hidden lg:flex lg:w-[160px] xl:w-[180px]"} shrink-0 min-h-0 flex-col border-r border-[#e6e8ec] px-2 pt-3 pb-7 overflow-hidden`}>
          <div className="min-h-0 flex-1 overflow-y-auto flex flex-col gap-4 pb-3">
          <div data-tour-desktop="inbox-tabs">
            <p className="px-2 mb-1.5 text-[9px] font-bold uppercase tracking-wider text-[#98a2b3]">Mailboxes</p>
            <div className="flex flex-col gap-1">
              {([
                { k: "all", label: "All", icon: <InboxIcon size={15} /> },
                { k: "awaiting_you", label: "Received", icon: <Eye size={15} /> },
                { k: "awaiting_brand", label: "Sent", icon: <Send size={15} /> },
                { k: "followup", label: "Follow-up", icon: <Repeat size={15} /> },
              ] as Array<{ k: MailboxFilterKey; label: string; icon: React.ReactNode }>).map(({ k, label, icon }) => {
                const selected = tab === "open" && filter === k
                return (
                  <button
                    key={k}
                    type="button"
                    onClick={() => { setDraftsView(false); setTab("open"); setFilter(k); setActiveId(null) }}
                    data-first-pitch-sent-desktop={k === "awaiting_brand" ? "true" : undefined}
                    className={`w-full h-8 px-2 rounded-lg flex items-center gap-2 text-left text-[11px] font-semibold transition ${selected ? "bg-[#f0edff] text-[#4b3d91]" : "text-[#64748b] hover:bg-[#f8f9fb] hover:text-[#2f2b54]"}`}
                  >
                    <span className="shrink-0">{icon}</span>
                    <span className="flex-1">{label}</span>
                    <span className="text-[9px] tabular-nums text-[#98a2b3]">{summary ? filterCounts[k] : "—"}</span>
                  </button>
                )
              })}
            </div>
            <button type="button" onClick={() => { setDraftsView(true); setTab("open"); setFilter("all"); setActiveId(null); setSelectedIds(new Set()) }} className={`mt-1 w-full h-8 px-2 rounded-lg flex items-center gap-2 text-left text-[11px] font-semibold transition ${draftsView ? "bg-[#f0edff] text-[#4b3d91]" : "text-[#64748b] hover:bg-[#f8f9fb] hover:text-[#2f2b54]"}`}>
              <FileText size={15} className="shrink-0" /><span className="flex-1">Drafts</span><span title={draftsError ? "Draft count unavailable" : undefined} className="text-[9px] tabular-nums text-[#98a2b3]">{draftsCountLabel}</span>
            </button>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between px-2">
              <p className="text-[9px] font-bold uppercase tracking-wider text-[#98a2b3]">Categories</p>
              <button type="button" onClick={() => createCategoryForConversation()} aria-label="Create category" title="Create category" className="flex h-5 w-5 items-center justify-center rounded text-[#98a2b3] hover:bg-[#f0edff] hover:text-[#5e51a8]"><Plus size={13} /></button>
            </div>
            <div className="flex flex-col gap-1">
              {categories.map(category => <div key={category.id} className="group flex items-center gap-0.5">
                <button type="button" onClick={() => { setDraftsView(false); setTab("open"); setFilter(`category:${category.id}`); setActiveId(null) }} className={`flex h-8 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 text-left text-[11px] font-semibold transition ${tab === "open" && categoryFilterId === category.id ? "bg-[#f0edff] text-[#4b3d91]" : "text-[#64748b] hover:bg-[#f8f9fb] hover:text-[#2f2b54]"}`}>
                  <CategoryGlyph icon={category.icon} color={category.color} size={14} className="shrink-0" /><span className="truncate">{category.name}</span>
                </button>
                <button type="button" onClick={() => editCategory(category)} aria-label={`Edit ${category.name}`} title="Edit category" className="flex h-7 w-5 shrink-0 items-center justify-center rounded text-[#b7bec9] opacity-0 transition hover:bg-[#f0edff] hover:text-[#5e51a8] group-hover:opacity-100 focus:opacity-100"><Pencil size={11} /></button>
                <button type="button" onClick={() => void removeCategory(category)} aria-label={`Delete ${category.name}`} title="Delete category" className="flex h-7 w-5 shrink-0 items-center justify-center rounded text-[#b7bec9] opacity-0 transition hover:bg-red-50 hover:text-red-500 group-hover:opacity-100 focus:opacity-100"><X size={12} /></button>
              </div>)}
              {categories.length === 0 && <p className="px-2 py-1 text-[10px] text-[#98a2b3]">No categories yet</p>}
            </div>
          </div>

          <div>
            <p className="px-2 mb-1.5 text-[9px] font-bold uppercase tracking-wider text-[#98a2b3]">Other</p>
            <div className="flex flex-col gap-1">
              {([
                { k: "archived", label: "Archived", icon: <Archive size={15} /> },
                { k: "trash", label: "Trash", icon: <Trash2 size={15} /> },
              ] as const).map(({ k, label, icon }) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => { setDraftsView(false); setTab(k); setActiveId(null) }}
                  className={`w-full h-8 px-2 rounded-lg flex items-center gap-2 text-left text-[11px] font-semibold transition ${tab === k ? "bg-[#f0edff] text-[#4b3d91]" : "text-[#64748b] hover:bg-[#f8f9fb] hover:text-[#2f2b54]"}`}
                >
                  <span className="shrink-0">{icon}</span>
                  <span className="flex-1">{label}</span>
                  <span className="text-[10px] tabular-nums text-[#98a2b3]">{tab === k && summary ? summary.total : ""}</span>
                </button>
              ))}
            </div>
          </div>

          {tab === "trash" && (
            <button
              type="button"
              onClick={() => setEmptyTrashOpen(true)}
              disabled={!items.length || emptyingTrash}
              className="w-full h-8 px-3 rounded-lg flex items-center gap-2.5 text-left text-[11px] font-semibold text-red-600 hover:bg-red-50 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Trash2 size={13} /> Empty trash
            </button>
          )}
          </div>

        </aside>

        <div className="flex flex-col flex-1 min-w-0 min-h-0 overflow-hidden">
          <div className="flex flex-col lg:flex-row flex-1 min-h-0 overflow-hidden">
      <section className={`${activeId ? "hidden" : "flex lg:flex-1"} flex-col flex-1 min-w-0 overflow-hidden lg:border-r lg:border-[#e6e8ec]`}>
        <div
          data-tour="inbox-filters"
          className={`${activeId ? "hidden" : "flex"} items-center gap-2 px-3 sm:px-4 lg:px-3 py-2 border-b border-[#e6e8ec] shrink-0`}
        >
          <div className="relative flex-1 min-w-0">
            <SearchIcon size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#98a2b3] pointer-events-none" />
            <input ref={searchInputRef} value={query} onChange={e => setQuery(e.target.value)} placeholder='Search… (e.g. "nike" or "from:brand.com")' className="w-full h-9 pl-8 pr-16 rounded-full bg-[#f8f9fb] border border-[#e6e8ec] text-xs text-[#2f2b54] placeholder:text-[#98a2b3] focus:outline-none focus:bg-white focus:border-[#2f2b54]/40" />
            <span className="absolute right-9 top-1/2 -translate-y-1/2 text-[9px] font-mono text-[#cbd5e1] pointer-events-none">⌘K</span>
            {query && <button type="button" onClick={() => setQuery("")} aria-label="Clear search" className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#98a2b3] hover:text-[#2f2b54]"><X size={13} /></button>}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {!draftsView && <div className="relative" data-tour="inbox-quickfilters">
              <button
                type="button"
                onClick={() => setFilterMenuOpen(open => !open)}
                aria-label="Open inbox filters"
                aria-expanded={filterMenuOpen}
                title="Filters and display options"
                className={`relative w-9 h-9 rounded-full flex items-center justify-center transition ${filterMenuOpen || activeFilterCount > 0 ? "text-[#5e51a8] bg-[#f0edff]" : "text-[#64748b] hover:bg-[#f0f2f6] hover:text-[#2f2b54]"}`}
              >
                <FilterIcon size={15} />
                {activeFilterCount > 0 && <span className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 rounded-full bg-[#5e51a8] text-white text-[9px] font-bold leading-4">{activeFilterCount}</span>}
              </button>
              {filterMenuOpen && <>
                <div className="absolute right-0 top-full z-[100] mt-2 hidden lg:block">{renderFilterPanel("desktop")}</div>
                <Portal>
                  <div className="fixed inset-0 z-[1200] flex items-center justify-center bg-[#2f2b54]/45 p-3 backdrop-blur-[2px] lg:hidden" onMouseDown={event => { if (event.target === event.currentTarget) setFilterMenuOpen(false) }}>
                    {renderFilterPanel("mobile")}
                  </div>
                </Portal>
              </>}
            </div>}
          </div>
        </div>
        {!draftsView && tab === "open" && selectedIds.size > 0 && (
          <div className="shrink-0 flex items-center gap-2 px-3 py-2 border-b border-[#e6e8ec] bg-[#f8f9fb]">
            <span className="min-w-0 flex-1 truncate text-[11px] font-semibold text-[#64748b]">{selectedIds.size} selected</span>
            <BulkCategoryPicker categories={categories} disabled={bulkBusy} onSelect={categoryId => void runBulkCategory(categoryId)} />
            <button type="button" disabled={bulkBusy} onClick={() => runBulkAction("archive")} className="inline-flex items-center gap-1.5 rounded-full px-2.5 h-7 text-[10px] font-bold text-[#5e51a8] hover:bg-[#f0edff] disabled:opacity-50"><Archive size={12} /> Archive</button>
            <button type="button" disabled={bulkBusy} onClick={() => runBulkAction("trash")} className="inline-flex items-center gap-1.5 rounded-full px-2.5 h-7 text-[10px] font-bold text-red-600 hover:bg-red-50 disabled:opacity-50"><Trash2 size={12} /> Delete</button>
          </div>
        )}
        <div ref={listScrollRef} data-tour="inbox-list" className="flex-1 overflow-y-auto px-2 sm:px-4 lg:px-3">
          {draftsView ? <>
            {draftsLoading && <p className="text-sm text-[#64748b] p-4">Loading drafts…</p>}
            {draftsError && <p role="alert" className="text-sm text-red-600 p-4">{draftsError}</p>}
            {!draftsLoading && !draftsError && filteredDrafts.length === 0 && (
              <div className="flex flex-col items-center gap-2 p-8 text-center">
                <FileText size={28} className="text-[#98a2b3]" />
                <p className="text-sm text-[#64748b]">{query.trim() ? "No drafts match your search." : "No drafts yet."}</p>
              </div>
            )}
            {filteredDrafts.map(draft => {
              const bodyPreview = (draft.html || "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/gi, " ").replace(/\s+/g, " ").trim()
              const preview = bodyPreview || draft.recipientText || "No message content"
              return <div key={draft.id} className="group flex items-center gap-2 border-b border-[#f0f2f6] px-3 py-3 hover:bg-[#fafbfc]">
                <button type="button" onClick={() => draft.kind === "brand" ? navigate(`/brands?draftId=${encodeURIComponent(draft.id)}`) : openCompose(draft)} className="min-w-0 flex-1 text-left">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-xs font-semibold text-[#2f2b54]">{draft.kind === "brand" ? draft.brandName || "Brand outreach" : draft.recipients.join(", ") || draft.recipientText || "No recipient"}</span>
                    <span className="ml-auto shrink-0 text-[10px] text-[#98a2b3]">{formatRelative(draft.updatedAt)}</span>
                  </div>
                  <p className="truncate text-[11px] font-medium text-[#475467]">{draft.subject || "No subject"}</p>
                  <p className="truncate text-[10px] text-[#98a2b3]">{draft.kind === "brand" ? `Marketing draft${draft.recipients.length ? ` · ${draft.recipients.join(", ")}` : " · No recipients selected"}` : preview}</p>
                </button>
                <button type="button" onClick={() => void removeDraft(draft)} aria-label="Delete draft" title="Delete draft" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#98a2b3] hover:bg-red-50 hover:text-red-600"><Trash2 size={14} /></button>
              </div>
            })}
          </> : <>
          {loadingList && <p className="text-sm text-[#64748b] p-4">Loading…</p>}
          {listErr && <p className="text-sm text-red-600 p-4">{listErr}</p>}
          {!loadingList && !listErr && filtered.length === 0 && (
            <div className="flex flex-col items-center gap-2 p-8 text-center">
              <>
                <InboxIcon size={28} className="text-[#98a2b3]" />
                <p className="text-sm text-[#64748b]">
                  {tab === "archived" ? "No archived conversations."
                    : tab === "trash"  ? "Trash is empty."
                    : query || filter !== "all" ? "No matches on this page. Try another page or adjust the filters."
                    : "No conversations yet."}
                </p>
              </>
            </div>
          )}

          {tab === "open" && (filter === "all" || !!categoryFilterId) ? (
            filtered.map(it => density === "compact"
              ? <CompactRow key={it.id} it={it} active={it.id === activeId} onClick={() => selectConversation(it.id)} selected={selectedIds.has(it.id)} onToggleSelected={() => toggleSelected(it.id)} categories={categories} onSelectCategory={categoryId => void assignCategory(it, categoryId)} onCreateCategory={() => createCategoryForConversation(it.id)} detailOpen={!!activeId} presence={inboxPresence[it.id]} />
              : <ConversationRow key={it.id} it={it} active={it.id === activeId} onClick={() => selectConversation(it.id)} bucket={bucketFor(it)} selected={selectedIds.has(it.id)} onToggleSelected={() => toggleSelected(it.id)} categories={categories} onSelectCategory={categoryId => void assignCategory(it, categoryId)} onCreateCategory={() => createCategoryForConversation(it.id)} detailOpen={!!activeId} presence={inboxPresence[it.id]} />)
          ) : tab === "open" ? (
            // Agrupado em buckets (ordem importa — replied primeiro pra puxar atenção)
            (["replied", "opened", "awaiting", "followup", "cold"] as Bucket[]).map(b => {
              const list = grouped[b]
              if (list.length === 0) return null
              const collapsed = collapsedBuckets.has(b)
              // Conta quantas convs nesse bucket têm FU ativo agendado (pra mostrar Pause all)
              const scheduledFuCount = b === "followup" ? list.filter(it => !!it.nextFollowupAt).length : 0
              return (
                <div key={b}>
                  <div data-tour="inbox-bucket" className="sticky top-0 z-10 w-full bg-[#f8f9fb] border-b border-[#e6e8ec] flex items-stretch">
                    <button
                      type="button"
                      onClick={() => toggleBucket(b)}
                      aria-expanded={!collapsed}
                      className="flex-1 min-w-0 px-4 py-1.5 text-[10px] uppercase tracking-wider font-bold text-[#98a2b3] flex items-center justify-between gap-2 hover:bg-[#f0f2f6] transition"
                    >
                      <span className="flex items-center gap-1.5">
                        <ChevronDown
                          size={12}
                          className={`transition-transform ${collapsed ? "-rotate-90" : ""}`}
                        />
                        {BUCKET_LABEL[b]}
                      </span>
                      <span className="tabular-nums">{list.length}</span>
                    </button>
                    {scheduledFuCount > 0 && (
                      <button
                        type="button"
                        onClick={handlePauseAllFollowups}
                        title={`Pause all ${scheduledFuCount} scheduled follow-up${scheduledFuCount > 1 ? "s" : ""}`}
                        className="px-3 text-[10px] uppercase tracking-wider font-bold text-[#6f6aa1] hover:text-[#2f2b54] hover:bg-[#f0f2f6] transition border-l border-[#e6e8ec] flex items-center gap-1"
                      >
                        <Clock size={11} />
                        <span className="hidden sm:inline">Pause all</span>
                      </button>
                    )}
                  </div>
                  {!collapsed && list.map(it => density === "compact"
                    ? <CompactRow key={it.id} it={it} active={it.id === activeId} onClick={() => selectConversation(it.id)} selected={selectedIds.has(it.id)} onToggleSelected={tab === "open" ? () => toggleSelected(it.id) : undefined} categories={categories} onSelectCategory={categoryId => void assignCategory(it, categoryId)} onCreateCategory={() => createCategoryForConversation(it.id)} detailOpen={!!activeId} presence={inboxPresence[it.id]} />
                    : <ConversationRow key={it.id} it={it} active={it.id === activeId} onClick={() => selectConversation(it.id)} bucket={b} selected={selectedIds.has(it.id)} onToggleSelected={tab === "open" ? () => toggleSelected(it.id) : undefined} categories={categories} onSelectCategory={categoryId => void assignCategory(it, categoryId)} onCreateCategory={() => createCategoryForConversation(it.id)} detailOpen={!!activeId} presence={inboxPresence[it.id]} />,
                  )}
                </div>
              )
            })
          ) : (
            // Archived: lista simples sem buckets
            filtered.map(it => density === "compact"
              ? <CompactRow key={it.id} it={it} active={it.id === activeId} onClick={() => selectConversation(it.id)} selected={selectedIds.has(it.id)} categories={categories} onSelectCategory={categoryId => void assignCategory(it, categoryId)} onCreateCategory={() => createCategoryForConversation(it.id)} detailOpen={!!activeId} presence={inboxPresence[it.id]} />
              : <ConversationRow key={it.id} it={it} active={it.id === activeId} onClick={() => selectConversation(it.id)} bucket={bucketFor(it)} categories={categories} onSelectCategory={categoryId => void assignCategory(it, categoryId)} onCreateCategory={() => createCategoryForConversation(it.id)} detailOpen={!!activeId} presence={inboxPresence[it.id]} />)
          )}
          {!draftsView && totalConversations > INBOX_PAGE_SIZE && <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#e6e8ec] px-2 py-3 sm:px-3">
            <span className="text-[11px] text-[#64748b]">Page {currentPage} of {pageCount} · {totalConversations.toLocaleString()} conversations</span>
            <nav aria-label="Inbox pages" className="flex items-center gap-1">
              <button type="button" onClick={() => goToPage(currentPage - 1)} disabled={currentPage === 1 || loadingList} className="rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-[#5e51a8] hover:bg-[#f0edff] disabled:cursor-not-allowed disabled:opacity-40">Previous</button>
              {pageNumbers.map((page, index) => <span key={page} className="contents">
                {index > 0 && page - pageNumbers[index - 1] > 1 && <span className="px-1 text-xs text-[#98a2b3]">…</span>}
                <button type="button" onClick={() => goToPage(page)} aria-current={page === currentPage ? "page" : undefined} disabled={loadingList} className={`min-w-8 rounded-lg px-2 py-1.5 text-[11px] font-semibold disabled:opacity-50 ${page === currentPage ? "bg-[#5e51a8] text-white" : "text-[#5e51a8] hover:bg-[#f0edff]"}`}>{page}</button>
              </span>)}
              <button type="button" onClick={() => goToPage(currentPage + 1)} disabled={currentPage === pageCount || loadingList} className="rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-[#5e51a8] hover:bg-[#f0edff] disabled:cursor-not-allowed disabled:opacity-40">Next</button>
            </nav>
          </div>}
          </>}
        </div>
      </section>
      <section className={`${activeId ? "flex" : "hidden"} relative flex-col flex-1 min-w-0 overflow-hidden bg-[#f8f9fb]`}>
        {/* Top action bar: back + brand + actions */}
        <div className="px-4 lg:px-6 py-2.5 border-b border-[#e6e8ec] shrink-0">
          <div className=" flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <button
                onClick={() => setActiveId(null)}
                aria-label="Back to conversations"
                className="w-8 h-8 rounded-lg hover:bg-[#f0f2f6] flex items-center justify-center text-[#64748b] shrink-0"
                title="Back to conversations"
              >
                <ArrowLeft size={18} />
              </button>
              <div
                className={`w-9 h-9 rounded-full overflow-hidden shrink-0 ${
                  detail?.brandImageUrl
                    ? "bg-gray-200"
                    : `bg-gradient-to-br ${gradientFromString(detail?.brandName || "")} flex items-center justify-center`
                }`}
              >
                {detail?.brandImageUrl ? (
                  <img src={toPublicUrl(detail.brandImageUrl)} alt={detail.brandName} className="w-full h-full object-cover" />
                ) : (
                  <span className="text-white text-xs font-bold">{initialOf(detail?.brandName || "")}</span>
                )}
              </div>
              <div className="min-w-0">
                <div className="text-[13px] font-bold text-[#2f2b54] truncate leading-tight">
                  {detail?.brandName || "…"}
                </div>
                {detail?.brandEmail && (
                  <div className="text-[11px] text-[#6f6aa1] font-mono truncate leading-tight">
                    {maskEmail(detail.brandEmail)}
                  </div>
                )}
                {loadingDetail && detail ? (
                  <div className="mt-1 flex h-3.5 items-center" role="status" aria-label="Loading conversation" aria-live="polite">
                    <BrandLoadingLogo className="h-3.5 w-3.5" />
                  </div>
                ) : detail && detail.followupMax > 0 && (
                  <div className="text-[11px] text-[#64748b] flex items-center gap-1.5 truncate">
                    <Clock size={10} className="shrink-0" />
                    <span className="truncate">
                      {detail.nextFollowupAt ? (
                        <>FU {formatRelativeFuture(detail.nextFollowupAt)}<span className="text-[#98a2b3]"> · #{detail.followupIndex + 1}/{detail.followupMax}</span></>
                      ) : detail.stopReason ? (
                        <span className="text-[#98a2b3]">{formatStopReason(detail.stopReason)}</span>
                      ) : detail.followupIndex >= detail.followupMax ? (
                        <span className="text-[#98a2b3]">Sequence complete ({detail.followupIndex}/{detail.followupMax})</span>
                      ) : null}
                    </span>
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1 md:gap-1.5 shrink-0">
              {detail && <CategoryPicker
                variant="toolbar"
                categories={categories}
                currentCategoryId={detail.categoryId ?? null}
                onSelect={categoryId => void assignActiveCategory(categoryId)}
                onCreate={() => createCategoryForConversation(activeId)}
              />}
              {detail && (
                detail.nextFollowupAt && detail.followupIndex < detail.followupMax ? (
                  <button
                    onClick={handlePauseFollowup}
                    disabled={loadingDetail}
                    className="text-xs text-[#64748b] hover:text-[#2f2b54] flex items-center gap-1.5 w-9 h-9 md:w-auto md:h-auto md:px-3 md:py-2 rounded-full md:rounded-full hover:bg-[#f0f2f6] transition justify-center font-semibold"
                    title="Pause follow-up sequence"
                  >
                    <Repeat size={15} />
                    <span className="hidden md:inline">Pause FU</span>
                  </button>
                ) : detail.stopReason === "paused_by_user" && detail.status === "open" && detail.followupIndex < detail.followupMax ? (
                  <button
                    onClick={handleResumeFollowup}
                    disabled={loadingDetail}
                    className="text-xs text-[#6f6aa1] hover:text-[#2f2b54] flex items-center gap-1.5 w-9 h-9 md:w-auto md:h-auto md:px-3 md:py-2 rounded-full hover:bg-[#f0f2f6] transition justify-center font-semibold"
                    title="Resume follow-up sequence"
                  >
                    <Repeat size={15} />
                    <span className="hidden md:inline">Resume FU</span>
                  </button>
                ) : null
              )}
              {tab === "trash" ? (
                <>
                  <button
                    onClick={handleRestore}
                    disabled={loadingDetail}
                    className="text-xs text-[#6f6aa1] hover:text-[#2f2b54] flex items-center gap-1.5 w-9 h-9 md:w-auto md:h-auto md:px-3 md:py-2 rounded-full hover:bg-[#f0f2f6] transition justify-center font-semibold"
                    title="Restore conversation"
                  >
                    <RotateCcw size={15} />
                    <span className="hidden md:inline">Restore</span>
                  </button>
                  <button
                    onClick={handleDeleteForever}
                    disabled={loadingDetail}
                    className="text-xs text-red-500 hover:text-red-700 flex items-center gap-1.5 w-9 h-9 md:w-auto md:h-auto md:px-3 md:py-2 rounded-full hover:bg-red-50 transition justify-center font-semibold"
                    title="Delete forever"
                  >
                    <Trash2 size={15} />
                    <span className="hidden md:inline">Delete forever</span>
                  </button>
                </>
              ) : (
                <>
                  <button
                    onClick={() => handleArchive(detail?.status !== "archived")}
                    disabled={loadingDetail}
                    aria-label={detail?.status === "archived" ? "Unarchive" : "Archive"}
                    className="w-8 h-8 rounded-lg text-[#64748b] hover:text-[#2f2b54] hover:bg-[#f0f2f6] flex items-center justify-center transition"
                    title={detail?.status === "archived" ? "Unarchive" : "Archive"}
                  >
                    {detail?.status === "archived" ? <RotateCcw size={15} /> : <Archive size={15} />}
                  </button>
                  <button
                    onClick={handleTrash}
                    disabled={loadingDetail}
                    aria-label="Move to trash"
                    className="w-8 h-8 rounded-lg text-[#64748b] hover:text-red-500 hover:bg-red-50 flex items-center justify-center transition"
                    title="Move to trash (auto-delete in 15 days)"
                  >
                    <Trash2 size={15} />
                  </button>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Scrollable: subject + main email + reply (inline, não sticky) */}
        <div ref={conversationScrollRef} className="flex-1 overflow-y-auto overscroll-contain">
          <div className="px-4 lg:px-6 py-4 flex flex-col gap-4">
            {detailErr && <p className="text-sm text-red-600">{detailErr}</p>}

            {/* Subject (h1) — título da thread no topo, padrão email client */}
            {detail && (
              <header className="px-1">
                <h1 className="text-lg md:text-xl font-bold text-[#2f2b54] leading-tight">
                  {detail.subject || "(no subject)"}
                </h1>
              </header>
            )}

            {/* Mensagens em ordem cronológica (oldest first → latest at bottom).
                Sem repetir avatar/nome do sender (já está no action bar topo) — só
                meta minimalista (direção + data + chips) + HTML body em largura cheia. */}
            {messages.map((m, i) => {
              const isOut = m.direction === "outbound"
              const isFirst = i === 0
              return (
                <article
                  key={m.id}
                  className={`rounded-2xl border border-[#e6e8ec] bg-white overflow-hidden ${isFirst ? "" : "mt-1"}`}
                >
                  {/* Meta strip — direção + data + chips. Sem avatar/nome. */}
                  <div ref={i === messages.length - 1 ? latestMessageRef : undefined} className="flex items-center gap-2.5 px-4 py-2.5 border-b border-[#f0f2f6] text-[10px] flex-wrap">
                    <span className={`font-bold uppercase tracking-wider ${isOut ? "text-[#5e51a8]" : "text-[#bf2d99]"}`}>
                      {isOut ? "Sent" : "Received"}
                    </span>
                    <span className="text-[#98a2b3]">·</span>
                    <span className="text-[#64748b]">{formatMessageStamp(m.createdAt)}</span>
                    {m.isFollowup && (
                      <span className="inline-flex items-center gap-1 font-semibold text-amber-600">
                        <Repeat size={10} /> Follow-up #{m.followupIndex}
                      </span>
                    )}
                    {isOut && m.openCount > 0 && (
                      <span
                        className={`inline-flex items-center gap-1 font-semibold ${m.openSignalClassification === "suspected_automated" && !m.firstActionableOpenAt ? "text-amber-600" : m.firstActionableOpenAt ? "text-emerald-600" : "text-[#64748b]"}`}
                        title={m.firstActionableOpenAt
                          ? `Tracking pixel fetched at ${new Date(m.firstActionableOpenAt).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}. This is not proof that a person read the email.`
                          : m.openSignalClassification === "suspected_automated"
                            ? "A pixel fetch matched an automation heuristic and was excluded from opened-no-reply follow-ups."
                            : "A tracking pixel was fetched, but this signal does not confirm that a person read the email."}
                      >
                        <Eye size={10} />
                        {m.openSignalClassification === "suspected_automated" && !m.firstActionableOpenAt ? "Possible automated signal" : m.firstActionableOpenAt ? "Open signal" : "Unverified signal"}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => openForward(m)}
                      title="Forward this email"
                      aria-label="Forward this email"
                      className="ml-auto w-7 h-7 rounded-full text-[#64748b] hover:text-[#5e51a8] hover:bg-[#f0edff] flex items-center justify-center transition shrink-0"
                    >
                      <ForwardIcon size={14} />
                    </button>
                  </div>

                  {/* HTML body em largura cheia (respeita margem lateral do container) */}
                  <div className="px-4 py-4">
                    {m.html ? (
                      <ConversationEmailFrame html={m.html} />
                    ) : (
                      <div className="text-[13px] text-[#2f2b54] whitespace-pre-wrap leading-relaxed">{m.text}</div>
                    )}
                  </div>

                  {/* Anexos (metadata-only — etapa 1, sem download). Mostra cards
                      tipo Gmail com ícone do tipo de arquivo + nome + tamanho. */}
                  {m.attachments && m.attachments.length > 0 && (
                    <div className="px-6 pb-5">
                      <div className="text-[10px] uppercase tracking-wider font-bold text-[#98a2b3] mb-2 flex items-center gap-1.5">
                        <Paperclip size={11} />
                        {m.attachments.length} attachment{m.attachments.length === 1 ? "" : "s"}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {m.attachments.map((a, i) => (
                          <AttachmentCard
                            key={i}
                            messageId={m.id}
                            idx={a.idx ?? i}
                            filename={a.filename}
                            size={a.size}
                            contentType={a.contentType}
                            downloadable={a.downloadable}
                          />
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Erro de envio */}
                  {isOut && (m.status === "bounced" || m.status === "failed") && (
                    <div className="px-6 py-3 bg-red-50 border-t border-red-100 text-sm text-red-700 flex items-center gap-2">
                      <AlertCircle size={14} className="shrink-0" />
                      <span className="font-semibold">{m.status === "bounced" ? "Bounced" : "Failed"}</span>
                      {m.error && <span className="truncate opacity-80">· {m.error.slice(0, 120)}</span>}
                    </div>
                  )}
                </article>
              )
            })}

            {/* ===== REPLY — informações pra responder o email ===== */}
            {detail && (
              <section className="mt-2">
                <div className="flex items-center gap-2 mb-3 px-1">
                  <Send size={14} className="text-[#5e51a8]" />
                  <h2 className="text-sm font-bold text-[#2f2b54]">
                    Reply to {detail.brandName}
                  </h2>
                  {detail.brandEmail && (
                    <span className="text-[11px] text-[#98a2b3] font-mono truncate">
                      · {maskEmail(detail.brandEmail)}
                    </span>
                  )}
                </div>

                <div className="rounded-2xl border border-[#e6e8ec] bg-white p-5">
                  {sendErr && <p className="text-sm text-red-600 mb-2">{sendErr}</p>}
                  {cooldown && !cooldown.allowed && cooldown.nextAllowedAt && (
                    <div className="mb-3 flex items-center gap-2 text-xs text-[#6f6aa1] bg-[#f0f2f6] border border-[#e6e8ec] rounded-xl px-3 py-2">
                      <span className="font-bold text-[#2f2b54]">Anti-spam:</span>
                      <span>waiting {cooldown.cooldownHours}h between sends to the same contact.</span>
                      <CountdownPill
                        targetISO={cooldown.nextAllowedAt}
                        onExpire={() => setCooldown(c => c ? { ...c, allowed: true, remainingMs: 0 } : c)}
                      />
                    </div>
                  )}

                  {/* Attachment chips */}
                  {attachments.length > 0 && (
                    <div className="mb-3 flex flex-wrap gap-2">
                      {attachments.map((a, i) => (
                        <div key={i} className="inline-flex items-center gap-1.5 bg-[#f0f2f6] border border-[#e6e8ec] rounded-full pl-2.5 pr-1 py-1 text-xs">
                          <FileText size={12} className="text-[#6f6aa1]" />
                          <span className="font-semibold text-[#2f2b54] max-w-[180px] truncate">{a.name}</span>
                          <span className="text-[#98a2b3] tabular-nums">{fmtSize(a.size)}</span>
                          <button
                            type="button"
                            onClick={() => removeAttachment(i)}
                            aria-label="Remove attachment"
                            className="w-5 h-5 rounded-full hover:bg-white flex items-center justify-center text-[#64748b]"
                          >
                            <X size={11} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Video tip — sugere link em vez de anexo bruto. Auto-clear em 10s. */}
                  {videoTip && (
                    <div className="mb-3 flex items-start gap-2 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2.5">
                      <AlertCircle size={14} className="shrink-0 mt-0.5 text-amber-600" />
                      <div className="flex-1 leading-snug">{videoTip}</div>
                      <button
                        type="button"
                        onClick={() => setVideoTip(null)}
                        aria-label="Dismiss"
                        className="text-amber-700 hover:text-amber-900 shrink-0 -mr-1 -mt-0.5"
                      >
                        <X size={13} />
                      </button>
                    </div>
                  )}

                  {composerMode === "rich" ? (
                    <SimpleEmailEditor
                      value={replyHtml}
                      subject={detail?.subject ? (/^re:/i.test(detail.subject) ? detail.subject : `Re: ${detail.subject}`) : undefined}
                      onChange={setReplyHtml}
                    />
                  ) : (
                    <textarea
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      rows={5}
                      placeholder={cooldown && !cooldown.allowed ? "Cooldown active — wait for the timer to finish" : "Type your reply…"}
                      disabled={!!(cooldown && !cooldown.allowed)}
                      className="w-full resize-none rounded-xl border border-[#e6e8ec] bg-white px-4 py-3 text-sm focus:outline-none focus:border-[#2f2b54]/40 disabled:bg-[#f8f9fb] disabled:text-[#98a2b3]"
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                          e.preventDefault()
                          handleSend()
                        }
                      }}
                    />
                  )}

                  <div className="mt-3 flex items-center gap-1.5 pr-16 sm:pr-20">
                    <button
                      type="button"
                      onClick={() => setComposerMode(m => m === "rich" ? "text" : "rich")}
                      className={`inline-flex items-center gap-1.5 px-3 h-9 rounded-full text-xs font-bold transition ${
                        composerMode === "rich"
                          ? "bg-[#2f2b54] text-white"
                          : "text-[#64748b] hover:bg-[#f0f2f6]"
                      }`}
                      title={composerMode === "rich" ? "Switch to plain text" : "Switch to rich editor"}
                    >
                      <Type size={13} /> <span className="hidden sm:inline">Format</span>
                    </button>
                    <button
                      type="button"
                      onClick={pickFiles}
                      disabled={attachments.length >= 5}
                      className="inline-flex items-center gap-1.5 px-3 h-9 rounded-full text-xs font-bold text-[#64748b] hover:bg-[#f0f2f6] disabled:opacity-50 disabled:cursor-not-allowed"
                      title="Attach files (max 5 · 25MB total)"
                    >
                      <Paperclip size={13} /> <span className="hidden sm:inline">Attach</span>
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      className="hidden"
                      onChange={handleFilesSelected}
                    />

                    {composerMode === "text" && (
                      <button
                        type="button"
                        onClick={() => setReplyPreviewOpen(true)}
                        disabled={!replyText.trim()}
                        className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-bold text-[#5e51a8] transition hover:bg-[#f7f3ff] disabled:cursor-not-allowed disabled:opacity-40"
                        title={replyText.trim() ? "Preview your reply" : "Write a reply to preview it"}
                      >
                        <Eye size={13} /> <span className="hidden sm:inline">Preview</span>
                      </button>
                    )}

                    <div className="flex-1" />

                    <button
                      onClick={handleSend}
                      disabled={sending || loadingDetail || !!(cooldown && !cooldown.allowed)}
                      className="gradient-brand text-white rounded-full h-9 px-5 text-sm font-bold flex items-center gap-2 disabled:opacity-50 transition hover:opacity-90 shadow-sm shadow-fuchsia-500/20"
                    >
                      <Send size={14} />
                      {sending ? "Sending…" : "Send"}
                    </button>
                  </div>
                </div>
              </section>
            )}

          </div>
        </div>
      </section>
      {showInitialConversationLoader && loadingDetail && activeId && !detail && <div role="status" aria-label="Loading conversation" aria-live="polite" className="absolute inset-0 z-40 flex items-center justify-center bg-white/65 px-5 backdrop-blur-[2px]">
        <BrandLoadingLogo className="h-16 w-16" />
      </div>}
      </div>
      </div>
      </div>

      {categoryCreateOpen && <Portal>
        <div className="fixed inset-0 z-[1300] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm" onMouseDown={event => { if (event.target === event.currentTarget && !categoryBusy) { setCategoryCreateOpen(false); setCategoryCreateTargetId(null); setCategoryEditTargetId(null) } }}>
          <form onSubmit={event => { event.preventDefault(); void saveNewCategory() }} role="dialog" aria-modal="true" aria-labelledby="create-category-title" className="w-full max-w-sm rounded-2xl border border-[#e6e8ec] bg-white p-5 shadow-2xl">
            <div className="mb-4 flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#f0edff] text-[#5e51a8]"><CategoryGlyph icon={categoryIconDraft} color={categoryColorDraft} size={18} /></div>
              <div className="min-w-0 flex-1"><h2 id="create-category-title" className="text-sm font-bold text-[#2f2b54]">{categoryEditTargetId ? "Edit category" : "Create a category"}</h2><p className="mt-1 text-xs text-[#64748b]">{categoryEditTargetId ? "Change the name, color, or icon for this category." : categoryCreateTargetId ? "This conversation will be added to it." : "Use categories to organize conversations your way."}</p></div>
              <button type="button" onClick={() => { setCategoryCreateOpen(false); setCategoryCreateTargetId(null); setCategoryEditTargetId(null) }} disabled={categoryBusy} aria-label="Close" className="flex h-8 w-8 items-center justify-center rounded-full text-[#98a2b3] hover:bg-[#f0f2f6] disabled:opacity-40"><X size={16} /></button>
            </div>
            <label className="block text-xs font-semibold text-[#475467]">Category name<input autoFocus maxLength={40} value={categoryNameDraft} onChange={event => setCategoryNameDraft(event.target.value)} placeholder="e.g. Events, Gifted partnerships" className="mt-1.5 h-11 w-full rounded-xl border border-[#e6e8ec] bg-white px-3 text-sm text-[#2f2b54] placeholder:text-[#98a2b3] focus:border-[#5e51a8]/50 focus:outline-none" /></label>
            <fieldset className="mt-4"><legend className="text-xs font-semibold text-[#475467]">Category icon</legend><div className="mt-2 grid grid-cols-6 gap-2">{CATEGORY_ICONS.map(option => { const Icon = option.component; return <button key={option.id} type="button" onClick={() => setCategoryIconDraft(option.id)} aria-label={`Choose ${option.label} icon`} aria-pressed={categoryIconDraft === option.id} title={option.label} className={`flex h-9 items-center justify-center rounded-lg border transition ${categoryIconDraft === option.id ? "border-[#5e51a8] bg-[#f0edff]" : "border-[#e6e8ec] text-[#64748b] hover:bg-[#f8f9fb]"}`}><Icon size={16} style={categoryIconDraft === option.id ? { color: categoryColorDraft } : undefined} /></button> })}</div></fieldset>
            <fieldset className="mt-4"><legend className="text-xs font-semibold text-[#475467]">Category color</legend><div className="mt-2 flex flex-wrap gap-2.5">{CATEGORY_COLORS.map(color => <button key={color} type="button" onClick={() => setCategoryColorDraft(color)} aria-label={`Choose ${color} category color`} aria-pressed={categoryColorDraft === color} className={`flex h-8 w-8 items-center justify-center rounded-full transition ${categoryColorDraft === color ? "ring-2 ring-offset-2 ring-[#2f2b54]" : "hover:scale-110"}`} style={{ backgroundColor: color }}>{categoryColorDraft === color && <span className="text-sm font-bold text-white">✓</span>}</button>)}</div></fieldset>
            {categoryError && <p role="alert" className="mt-2 text-xs font-medium text-red-600">{categoryError}</p>}
            <div className="mt-5 flex justify-end gap-2"><button type="button" onClick={() => { setCategoryCreateOpen(false); setCategoryCreateTargetId(null); setCategoryEditTargetId(null) }} disabled={categoryBusy} className="h-9 rounded-lg px-3 text-xs font-semibold text-[#64748b] hover:bg-[#f8f9fb] disabled:opacity-40">Cancel</button><button type="submit" disabled={!categoryNameDraft.trim() || categoryBusy} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#5e51a8] px-4 text-xs font-bold text-white hover:bg-[#4b3d91] disabled:opacity-40">{categoryBusy ? "Saving…" : categoryEditTargetId ? "Save changes" : <><Plus size={13} />Create category</>}</button></div>
          </form>
        </div>
      </Portal>}

      {categoryPendingDelete && <Portal>
        <div className="fixed inset-0 z-[1301] flex items-center justify-center bg-[#2f2b54]/45 p-4 backdrop-blur-sm" onMouseDown={event => { if (event.target === event.currentTarget && !categoryDeleteBusy) setCategoryPendingDelete(null) }}>
          <section role="alertdialog" aria-modal="true" aria-labelledby="delete-category-title" aria-describedby="delete-category-description" className="w-full max-w-md overflow-hidden rounded-3xl border border-[#e6e8ec] bg-white shadow-2xl shadow-[#2f2b54]/25">
            <div className="p-6">
              <div className="flex items-start gap-4">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-red-50 text-red-600"><AlertCircle size={21} /></div>
                <div className="min-w-0 flex-1">
                  <h2 id="delete-category-title" className="text-base font-bold text-[#2f2b54]">Delete this category?</h2>
                  <p className="mt-1 text-sm text-[#64748b]">You’re deleting <span className="inline-flex max-w-[180px] translate-y-0.5 items-center gap-1 truncate rounded-md bg-[#f8f9fb] px-1.5 py-0.5 font-semibold text-[#2f2b54]"><CategoryGlyph icon={categoryPendingDelete.icon} color={categoryPendingDelete.color} size={12} />{categoryPendingDelete.name}</span>.</p>
                </div>
                <button type="button" onClick={() => setCategoryPendingDelete(null)} disabled={categoryDeleteBusy} aria-label="Close confirmation" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#98a2b3] hover:bg-[#f0f2f6] disabled:opacity-40"><X size={16} /></button>
              </div>
              <div id="delete-category-description" className="mt-5 rounded-2xl border border-[#f0f2f6] bg-[#f8f9fb] p-4">
                <p className="text-sm leading-6 text-[#475467]">Conversations in this category will stay in your inbox and become uncategorized. <strong className="font-semibold text-[#2f2b54]">No emails or messages will be deleted.</strong></p>
              </div>
              {categoryDeleteError && <p role="alert" className="mt-3 text-xs font-medium text-red-600">{categoryDeleteError}</p>}
            </div>
            <footer className="flex items-center justify-end gap-2 border-t border-[#f0f2f6] bg-[#fcfcfd] px-6 py-4">
              <button type="button" onClick={() => setCategoryPendingDelete(null)} disabled={categoryDeleteBusy} className="h-10 rounded-xl px-4 text-xs font-semibold text-[#64748b] hover:bg-[#f0f2f6] hover:text-[#2f2b54] disabled:opacity-40">Keep category</button>
              <button type="button" onClick={() => void confirmDeleteCategory()} disabled={categoryDeleteBusy} className="inline-flex h-10 items-center gap-2 rounded-xl bg-red-600 px-4 text-xs font-bold text-white shadow-sm transition hover:bg-red-700 disabled:opacity-50"><Trash2 size={14} />{categoryDeleteBusy ? "Deleting…" : "Delete category"}</button>
            </footer>
          </section>
        </div>
      </Portal>}

      {mobileMailboxOpen && (
        <Portal>
          <div
            className="fixed inset-0 z-[900] lg:hidden bg-black/35"
            onClick={() => setMobileMailboxOpen(false)}
          >
            <aside
              role="dialog"
              aria-modal="true"
              aria-label="Inbox mailboxes"
              onClick={event => event.stopPropagation()}
              className="absolute inset-y-0 left-0 flex w-[min(270px,84vw)] flex-col gap-5 overflow-y-auto border-r border-[#e6e8ec] bg-white px-3 pt-[max(16px,env(safe-area-inset-top))] pb-[max(16px,env(safe-area-inset-bottom))] shadow-2xl"
            >
              <div className="flex items-center justify-between px-2">
                <h2 className="text-sm font-bold text-[#2f2b54]">Mailboxes</h2>
                <button type="button" onClick={() => setMobileMailboxOpen(false)} aria-label="Close mailboxes" className="w-8 h-8 rounded-full text-[#64748b] hover:bg-[#f0f2f6] flex items-center justify-center">
                  <X size={17} />
                </button>
              </div>

              <div>
                <div className="flex flex-col gap-1">
                  {([
                    { k: "all", label: "All", icon: <InboxIcon size={16} /> },
                    { k: "awaiting_you", label: "Received", icon: <Eye size={16} /> },
                    { k: "awaiting_brand", label: "Sent", icon: <Send size={16} /> },
                    { k: "followup", label: "Follow-up", icon: <Repeat size={16} /> },
                  ] as Array<{ k: MailboxFilterKey; label: string; icon: React.ReactNode }>).map(({ k, label, icon }) => {
                    const selected = tab === "open" && filter === k
                    return (
                      <button
                        key={k}
                        type="button"
                        onClick={() => { setDraftsView(false); setTab("open"); setFilter(k); setActiveId(null); setMobileMailboxOpen(false) }}
                        data-first-pitch-sent-mobile={k === "awaiting_brand" ? "true" : undefined}
                        className={`w-full h-10 px-2.5 rounded-xl flex items-center gap-2.5 text-left text-xs font-semibold transition ${selected ? "bg-[#f0edff] text-[#4b3d91]" : "text-[#64748b] hover:bg-[#f8f9fb] hover:text-[#2f2b54]"}`}
                      >
                        <span className="shrink-0">{icon}</span>
                        <span className="flex-1">{label}</span>
                        <span className="text-[10px] tabular-nums text-[#98a2b3]">{summary ? filterCounts[k] : "—"}</span>
                      </button>
                    )
                  })}
                </div>
                <button type="button" onClick={() => { setDraftsView(true); setTab("open"); setFilter("all"); setActiveId(null); setSelectedIds(new Set()); setMobileMailboxOpen(false) }} className={`mt-1 w-full h-10 px-2.5 rounded-xl flex items-center gap-2.5 text-left text-xs font-semibold transition ${draftsView ? "bg-[#f0edff] text-[#4b3d91]" : "text-[#64748b] hover:bg-[#f8f9fb] hover:text-[#2f2b54]"}`}>
                  <FileText size={16} className="shrink-0" /><span className="flex-1">Drafts</span><span title={draftsError ? "Draft count unavailable" : undefined} className="text-[10px] tabular-nums text-[#98a2b3]">{draftsCountLabel}</span>
                </button>
              </div>

              <div className="border-t border-[#f0f2f6] pt-4">
                <div className="mb-1.5 flex items-center justify-between px-2">
                  <p className="text-[9px] font-bold uppercase tracking-wider text-[#98a2b3]">Categories</p>
                <button type="button" onClick={() => createCategoryForConversation()} aria-label="Create category" className="flex h-7 w-7 items-center justify-center rounded-lg text-[#64748b] hover:bg-[#f0edff] hover:text-[#5e51a8]"><Plus size={15} /></button>
                </div>
                <div className="flex flex-col gap-1">
                  {categories.map(category => <div key={category.id} className="flex items-center gap-1">
                    <button type="button" onClick={() => { setDraftsView(false); setTab("open"); setFilter(`category:${category.id}`); setActiveId(null); setMobileMailboxOpen(false) }} className={`flex h-10 min-w-0 flex-1 items-center gap-2.5 rounded-xl px-2.5 text-left text-xs font-semibold transition ${tab === "open" && categoryFilterId === category.id ? "bg-[#f0edff] text-[#4b3d91]" : "text-[#64748b] hover:bg-[#f8f9fb] hover:text-[#2f2b54]"}`}><CategoryGlyph icon={category.icon} color={category.color} size={15} className="shrink-0" /><span className="truncate">{category.name}</span></button>
                    <button type="button" onClick={() => editCategory(category)} aria-label={`Edit ${category.name}`} className="flex h-9 w-8 shrink-0 items-center justify-center rounded-lg text-[#98a2b3] hover:bg-[#f0edff] hover:text-[#5e51a8]"><Pencil size={13} /></button>
                    <button type="button" onClick={() => void removeCategory(category)} aria-label={`Delete ${category.name}`} className="flex h-9 w-8 shrink-0 items-center justify-center rounded-lg text-[#98a2b3] hover:bg-red-50 hover:text-red-500"><X size={13} /></button>
                  </div>)}
                  {categories.length === 0 && <p className="px-2 py-1 text-[10px] text-[#98a2b3]">No categories yet</p>}
                </div>
              </div>

              <div className="border-t border-[#f0f2f6] pt-4">
                <p className="px-2 mb-1.5 text-[9px] font-bold uppercase tracking-wider text-[#98a2b3]">Other</p>
                <div className="flex flex-col gap-1">
                  {([
                    { k: "archived", label: "Archived", icon: <Archive size={16} /> },
                    { k: "trash", label: "Trash", icon: <Trash2 size={16} /> },
                  ] as const).map(({ k, label, icon }) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => { setDraftsView(false); setTab(k); setActiveId(null); setMobileMailboxOpen(false) }}
                      className={`w-full h-10 px-2.5 rounded-xl flex items-center gap-2.5 text-left text-xs font-semibold transition ${tab === k ? "bg-[#f0edff] text-[#4b3d91]" : "text-[#64748b] hover:bg-[#f8f9fb] hover:text-[#2f2b54]"}`}
                    >
                      <span className="shrink-0">{icon}</span>
                      <span className="flex-1">{label}</span>
                      <span className="text-[10px] tabular-nums text-[#98a2b3]">{tab === k && summary ? summary.total : ""}</span>
                    </button>
                  ))}
                </div>
              </div>

              {tab === "trash" && (
                <button
                  type="button"
                  onClick={() => { setMobileMailboxOpen(false); setEmptyTrashOpen(true) }}
                  disabled={!items.length || emptyingTrash}
                  className="w-full h-9 px-3 rounded-xl flex items-center gap-2.5 text-left text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Trash2 size={15} /> Empty trash
                </button>
              )}

            </aside>
          </div>
        </Portal>
      )}

      {/* ===== Empty Trash confirm modal ===== */}
      {emptyTrashOpen && (
        <Portal>
          <div
            className="fixed inset-0 z-[1000] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => !emptyingTrash && setEmptyTrashOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-3xl bg-white shadow-2xl overflow-hidden"
              role="dialog"
              aria-modal="true"
            >
              {/* Header com ícone destacado */}
              <div className="p-6 flex items-start gap-4">
                <div className="w-12 h-12 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center shrink-0">
                  <Trash2 size={20} />
                </div>
                <div className="flex-1 min-w-0">
                  <h2 className="text-base font-bold text-[#2f2b54]">Empty trash?</h2>
                  <p className="text-sm text-[#64748b] mt-1">
                    <strong className="text-[#2f2b54] tabular-nums">{items.length}</strong>{" "}
                    conversation{items.length === 1 ? "" : "s"} will be{" "}
                    <strong className="text-red-600">deleted forever</strong>.
                    This action can't be undone.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEmptyTrashOpen(false)}
                  disabled={emptyingTrash}
                  aria-label="Close"
                  className="text-[#98a2b3] hover:text-[#2f2b54] shrink-0 disabled:opacity-40"
                >
                  <X size={18} />
                </button>
              </div>

              {/* Footer com actions */}
              <div className="px-6 py-4 bg-[#fafbfc] border-t border-[#f0f2f6] flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEmptyTrashOpen(false)}
                  disabled={emptyingTrash}
                  className="h-10 px-4 rounded-full text-sm font-bold text-[#64748b] hover:bg-[#f0f2f6] disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={confirmEmptyTrash}
                  disabled={emptyingTrash}
                  className="h-10 px-5 rounded-full bg-red-600 hover:bg-red-700 text-white text-sm font-bold inline-flex items-center gap-2 shadow-sm shadow-red-500/30 transition disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Trash2 size={14} />
                  {emptyingTrash ? "Emptying…" : "Empty trash"}
                </button>
              </div>
            </div>
          </div>
        </Portal>
      )}

      {forwardMessage && (
        <Portal>
          <div
            className="fixed inset-0 z-[1000] bg-black/40 sm:backdrop-blur-sm flex items-center justify-center p-4"
            onClick={event => { if (event.target === event.currentTarget && !forwarding) setForwardMessage(null) }}
          >
            <div className="w-full max-w-lg rounded-3xl bg-white shadow-2xl overflow-hidden" role="dialog" aria-modal="true" aria-labelledby="forward-dialog-title">
              <div className="px-5 py-4 border-b border-[#e6e8ec] flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-[#f0edff] text-[#5e51a8] flex items-center justify-center"><ForwardIcon size={17} /></div>
                  <h2 id="forward-dialog-title" className="text-base font-bold text-[#2f2b54]">Forward email</h2>
                </div>
                <button type="button" onClick={() => setForwardMessage(null)} disabled={forwarding} aria-label="Close" className="w-8 h-8 rounded-full text-[#98a2b3] hover:bg-[#f0f2f6] hover:text-[#2f2b54] flex items-center justify-center disabled:opacity-50"><X size={17} /></button>
              </div>

              <div className="p-5 flex flex-col gap-4">
                {forwardSent ? (
                  <div className="py-3 text-center">
                    <p className="text-sm font-semibold text-emerald-700">Email forwarded successfully.</p>
                    <p className="mt-1 text-xs text-[#64748b]">A new conversation was added to your inbox.</p>
                  </div>
                ) : (
                  <>
                    <label className="block">
                      <span className="mb-1.5 block text-xs font-bold text-[#2f2b54]">To</span>
                      <input
                        type="email"
                        autoFocus
                        value={forwardTo}
                        onChange={event => setForwardTo(event.target.value)}
                        onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); void handleForward() } }}
                        placeholder="name@example.com"
                        className="w-full h-10 rounded-xl border border-[#e6e8ec] px-3 text-sm text-[#2f2b54] focus:outline-none focus:border-[#5e51a8]/50"
                      />
                    </label>
                    <label className="block">
                      <span className="mb-1.5 block text-xs font-bold text-[#2f2b54]">Add a note <span className="font-normal text-[#98a2b3]">(optional)</span></span>
                      <textarea
                        value={forwardNote}
                        onChange={event => setForwardNote(event.target.value)}
                        rows={3}
                        placeholder="Write a message above the forwarded email…"
                        className="w-full resize-y rounded-xl border border-[#e6e8ec] px-3 py-2.5 text-sm text-[#2f2b54] focus:outline-none focus:border-[#5e51a8]/50"
                      />
                    </label>
                    <div className="rounded-xl border border-[#e6e8ec] bg-[#f8f9fb] px-3 py-2.5">
                      <p className="text-xs font-semibold text-[#2f2b54] truncate">Fwd: {forwardMessage.subject || "(no subject)"}</p>
                      <p className="mt-1 text-[10px] text-[#64748b]">
                        {forwardMessage.attachments.filter(attachment => attachment.downloadable).length > 0 ? `${forwardMessage.attachments.filter(attachment => attachment.downloadable).length} attachment${forwardMessage.attachments.filter(attachment => attachment.downloadable).length === 1 ? "" : "s"} included · ` : ""}Uses 1 email from your monthly quota.
                      </p>
                    </div>
                  </>
                )}
                {forwardError && <p className="text-xs text-red-600">{forwardError}</p>}
              </div>

              <div className="px-5 py-3.5 bg-[#fafbfc] border-t border-[#f0f2f6] flex items-center justify-end gap-2">
                {forwardSent ? (
                  <>
                    <button type="button" onClick={() => setForwardMessage(null)} className="h-9 px-4 rounded-full text-xs font-bold text-[#64748b] hover:bg-[#f0f2f6]">Done</button>
                    <button type="button" onClick={() => { if (forwardedConversationId) setActiveId(forwardedConversationId); setForwardMessage(null) }} className="h-9 px-4 rounded-full bg-[#5e51a8] text-white text-xs font-bold hover:bg-[#4b3d91]">Open forwarded email</button>
                  </>
                ) : (
                  <>
                    <button type="button" onClick={() => setForwardMessage(null)} disabled={forwarding} className="h-9 px-4 rounded-full text-xs font-bold text-[#64748b] hover:bg-[#f0f2f6] disabled:opacity-50">Cancel</button>
                    <button type="button" onClick={() => void handleForward()} disabled={forwarding || !forwardTo.trim()} className="h-9 px-4 rounded-full gradient-brand text-white text-xs font-bold inline-flex items-center gap-2 disabled:opacity-50">
                      <ForwardIcon size={13} />{forwarding ? "Forwarding…" : "Forward"}
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </Portal>
      )}

      {/* Compose new email — destinatário manual, sem brand. Após enviar,
         seleciona a nova conv pra que o user veja o envio (e qualquer reply
         futura cai na mesma thread). */}
      <ComposeEmailModal
        open={composeOpen}
        draft={draftToEdit}
        onClose={() => { setComposeOpen(false); setDraftToEdit(null) }}
        onDraftSaved={handleDraftSaved}
        onSent={(convIds, draftId) => {
          if (draftId) setDrafts(current => current.filter(draft => draft.id !== draftId))
          setDraftsView(false)
          setTab("open")
          setFilter("all")
          // Seleciona a primeira conv enviada — se for múltiplos destinatários,
          // todos viram threads separadas e aparecem na lista após refetch.
          if (convIds.length > 0) setActiveId(convIds[0])
          setRefreshKey(k => k + 1)
        }}
      />
      <EmailHtmlPreview
        open={replyPreviewOpen}
        onClose={() => setReplyPreviewOpen(false)}
        html={plainTextToEmailHtml(replyText)}
        subject={detail?.subject ? (/^re:/i.test(detail.subject) ? detail.subject : `Re: ${detail.subject}`) : undefined}
        title="Reply preview"
      />
    </main>
  )
}
