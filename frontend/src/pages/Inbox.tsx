import { useEffect, useMemo, useRef, useState } from "react"
import { useSearchParams } from "react-router-dom"
import Portal from "../components/Portal"
import { Archive, RotateCcw, Send, Eye, AlertCircle, Clock, Repeat, ArrowLeft, Search as SearchIcon, Inbox as InboxIcon, Paperclip, Type, X, FileText, Trash2, ChevronDown, Megaphone, RefreshCw, Rows3, Rows4, Filter as FilterIcon, Download as DownloadIcon, PenSquare } from "lucide-react"
import ComposeEmailModal from "../components/ComposeEmailModal"
import SimpleEmailEditor from "../components/SimpleEmailEditor"
import {
  listConversations,
  getConversation,
  getInboxSummary,
  markConversationRead,
  archiveConversation,
  replyToConversation,
  pauseFollowup,
  pauseAllFollowups,
  resumeFollowup,
  trashConversation,
  restoreConversation,
  deleteConversationForever,
  fetchManualCooldown,
  toPublicUrl,
  listCampaigns,
  getCampaign,
  downloadAttachment,
  type ConversationListItem,
  type ConversationDetail,
  type ThreadMessage,
  type ManualCooldownStatus,
  type InboxSummary,
} from "../lib/api"
import CountdownPill from "../components/CountdownPill"
import { gradientFromString, initialOf } from "../lib/brandAvatar"

type Tab = "open" | "archived" | "trash"
type FilterKey = "all" | "awaiting_you" | "awaiting_brand" | "followup" | "campaign"

type Bucket = "replied" | "opened" | "awaiting" | "followup" | "cold"
const BUCKET_LABEL: Record<Bucket, string> = {
  replied:   "Brand replied",
  opened:    "Email opened · awaiting reply",
  awaiting:  "Awaiting brand reply",
  followup:  "Follow-up in progress",
  cold:      "No activity",
}
const LS_COLLAPSED_BUCKETS = "wecollably.inbox.collapsedBuckets"
const LS_DENSITY           = "wecollably.inbox.density"   // "compact" | "cozy"
const LS_SORT_BY           = "wecollably.inbox.sortBy"

type Density   = "compact" | "cozy"
type DateRange = "all" | "7d" | "30d" | "90d"
type SortBy    = "newest" | "oldest" | "unread" | "most_replies"
type QuickFilter = "unread" | "has_attachments" | "cold"  // "cold" = sem mensagem em 14+ dias
function bucketFor(it: ConversationListItem): Bucket {
  if (it.lastDirection === "inbound") return "replied"
  if (it.nextFollowupAt) return "followup"
  if (it.lastDirection === "outbound") {
    // Brand abriu o email mas ainda não respondeu — sinal de interesse
    if (it.lastOutboundOpenedAt) return "opened"
    return "awaiting"
  }
  return "cold"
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

// Chip padronizado pra status badges no inbox (Campaign / Reply / Opened /
// Follow-up). Mesma altura, padding, font, formato — só a cor + ícone + texto
// mudam. Acessível via title pra tooltip de detalhes.
type ChipColor = "lavender" | "pink" | "emerald" | "gray" | "red"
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
function CompactRow({
  it, active, onClick, fromCampaign,
}: {
  it: ConversationListItem
  active: boolean
  onClick: () => void
  fromCampaign?: boolean
}) {
  const unread = (it.unreadCount || 0) > 0
  return (
    <button
      onClick={onClick}
      className={`w-full text-left flex items-center gap-2 px-3 py-2 border-b border-[#f0f2f6] hover:bg-[#f0f2f6] transition ${
        active ? "bg-[#f0f2f6]" : ""
      }`}
    >
      {/* Notification badge no lugar onde antes ficava o dot colorido por
         bucket. Bucket fica visível pelo header sticky em cima da seção, então
         não perdemos a info de status. min-w-4 reserva espaço quando NÃO há
         unread pra evitar shift de layout entre rows. */}
      <span className={`min-w-4 h-4 shrink-0 inline-flex items-center justify-center ${
        unread ? "gradient-brand text-white text-[9px] font-bold rounded-full px-1 tabular-nums" : ""
      }`}>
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
      <span className={`text-xs truncate w-[100px] shrink-0 ${unread ? "font-bold text-[#2f2b54]" : "font-semibold text-[#2f2b54]"}`}>
        {it.brandName}
      </span>
      <span className="text-[11px] text-[#64748b] truncate flex-1 min-w-0">
        {it.lastDirection === "outbound" ? "You: " : ""}{it.lastPreview || it.subject || ""}
      </span>
      {fromCampaign && <Megaphone size={10} className="text-[#5e51a8] shrink-0" />}
      <span className="text-[10px] text-[#98a2b3] tabular-nums shrink-0 w-10 text-right">
        {formatRelative(it.lastMessageAt)}
      </span>
    </button>
  )
}

function ConversationRow({
  it, active, onClick, bucket, fromCampaign,
}: {
  it: ConversationListItem
  active: boolean
  onClick: () => void
  bucket: Bucket
  fromCampaign?: boolean
}) {
  const unread = (it.unreadCount || 0) > 0
  const showEmail = it.brandId && it.brandEmail && it.brandEmail !== it.brandName
  const preview = `${it.lastDirection === "outbound" ? "You: " : ""}${it.lastPreview || ""}`
  return (
    <button
      onClick={onClick}
      className={`w-full text-left px-4 py-3 border-b border-[#e6e8ec] hover:bg-[#f0f2f6] transition ${
        active ? "bg-[#f0f2f6]" : ""
      }`}
    >
      <div className="flex items-start gap-3">
        {/* Avatar com badge unread — wrapper externo é só `relative` pra que
            o badge possa estourar pra fora; a img/inicial fica num inner com
            overflow-hidden separado, senão o badge ficaria clipado. */}
        <div className="w-9 h-9 shrink-0 relative">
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
              <span className="text-white text-sm font-bold">{initialOf(it.brandName)}</span>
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
            <span className={`text-sm truncate ${unread ? "font-bold text-[#2f2b54]" : "font-semibold text-[#2f2b54]"}`}>
              {it.brandName}
            </span>
            {showEmail && (
              <span className="text-[11px] text-[#6f6aa1] truncate font-mono hidden sm:inline">
                {maskEmail(it.brandEmail!)}
              </span>
            )}
          </div>

          <div className={`mt-0.5 text-sm truncate ${unread ? "font-bold text-[#2f2b54]" : "font-semibold text-[#2f2b54]"}`}>
            {it.subject || <span className="text-[#98a2b3] italic font-normal">(no subject)</span>}
          </div>

          {preview.trim() && (
            <p className="mt-0.5 text-xs text-[#64748b] leading-snug line-clamp-2">
              {preview}
            </p>
          )}
        </div>

        {/* Coluna direita: data + chips empilhados verticalmente.
            Data no topo (sempre visível), chips embaixo como anotação clean.
            Em mobile, oculta tudo exceto a data pra economizar espaço. */}
        <div className="flex flex-col items-end gap-1 shrink-0 w-[90px] md:w-[120px]">
          <span className={`text-[11px] tabular-nums whitespace-nowrap ${unread ? "font-bold text-[#bf2d99]" : "text-[#98a2b3]"}`}>
            {formatRelative(it.lastMessageAt)}
          </span>
          <div className="hidden md:flex flex-col items-end gap-0.5 max-w-full">
            {fromCampaign && (
              <StatusChip
                icon={<Megaphone size={10} />}
                text="Campaign"
                color="lavender"
                title="Sent as part of your campaign"
              />
            )}
            {bucket === "replied" && (
              <StatusChip
                icon={<InboxIcon size={10} />}
                text="Received"
                color="pink"
                title="Brand sent you a message"
              />
            )}
            {bucket === "opened" && it.lastOutboundOpenedAt && (
              <StatusChip
                icon={<Eye size={10} />}
                text="Opened"
                color="emerald"
                title={`Opened ${new Date(it.lastOutboundOpenedAt).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}`}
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
        </div>
      </div>
    </button>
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

export default function Inbox() {
  const [searchParams, setSearchParams] = useSearchParams()
  const initialConv = searchParams.get("conv")

  const [tab, setTab] = useState<Tab>("open")
  const [items, setItems] = useState<ConversationListItem[]>([])
  const [loadingList, setLoadingList] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [hasMore, setHasMore] = useState(false)
  const [nextCursor, setNextCursor] = useState<{ before: string; beforeId: string } | null>(null)
  const [summary, setSummary] = useState<InboxSummary | null>(null)
  const [listErr, setListErr] = useState<string | null>(null)
  const [query, setQuery] = useState("")
  const [filter, setFilter] = useState<FilterKey>("all")
  const [dateRange, setDateRange] = useState<DateRange>("all")
  const [sortBy, setSortBy] = useState<SortBy>(() => {
    try { return (localStorage.getItem(LS_SORT_BY) as SortBy) || "newest" } catch { return "newest" }
  })
  const [quickFilters, setQuickFilters] = useState<Set<QuickFilter>>(new Set())
  const [density, setDensity] = useState<Density>(() => {
    try { return (localStorage.getItem(LS_DENSITY) as Density) || "cozy" } catch { return "cozy" }
  })
  useEffect(() => { try { localStorage.setItem(LS_DENSITY, density) } catch {} }, [density])
  useEffect(() => { try { localStorage.setItem(LS_SORT_BY, sortBy) } catch {} }, [sortBy])
  // Toggle pra colapsar filtros no mobile — desktop sempre vê tudo (sm:hidden no botão).
  const [showFilters, setShowFilters] = useState(false)
  // Compose modal — email custom (sem brand)
  const [composeOpen, setComposeOpen] = useState(false)
  // Bump pra forçar refetch da lista (usado após compose enviar)
  const [refreshKey, setRefreshKey] = useState(0)

  // ProductTour listener: quando o tour quer apontar pros filtros/quickfilters
  // (que ficam `hidden` no mobile), abrimos eles aqui pra evitar o tour pular
  // os steps por achar o target em 0×0.
  useEffect(() => {
    function onShowFilters() { setShowFilters(true) }
    window.addEventListener("product-tour:inbox:show-filters", onShowFilters as any)
    return () => window.removeEventListener("product-tour:inbox:show-filters", onShowFilters as any)
  }, [])

  // Refs pra atalhos de teclado: focus search com Cmd+K
  const searchInputRef = useRef<HTMLInputElement | null>(null)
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
  const [detailErr, setDetailErr] = useState<string | null>(null)

  const [replyText, setReplyText] = useState("")
  const [replyHtml, setReplyHtml] = useState("<p></p>")
  const [composerMode, setComposerMode] = useState<"text" | "rich">("text")
  const [attachments, setAttachments] = useState<Array<{ name: string; size: number; type: string; content: string }>>([])
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [sending, setSending] = useState(false)
  const [sendErr, setSendErr] = useState<string | null>(null)
  const threadEndRef = useRef<HTMLDivElement | null>(null)
  const listScrollRef = useRef<HTMLDivElement | null>(null)
  const listEndRef = useRef<HTMLDivElement | null>(null)
  const loadMoreLock = useRef(false)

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

  // Conversas que pertencem à campanha ativa — usado pra mostrar selo
  // "Campaign" na lista + filtrar. Match feito por (brandId + email) já que
  // o scheduler ainda não popula queue.conversationId (quando popular, basta
  // adicionar o id direto no set). Aqui matchamos qualquer conversa cujo
  // brandId + email coincida com algum item do queue da campanha — assim o
  // user já visualiza como vai ficar mesmo sem scheduler real rodando.
  const [campaignConvIds, setCampaignConvIds] = useState<Set<string>>(new Set())
  const [campaignTargets, setCampaignTargets] = useState<Set<string>>(new Set())
  function makeTargetKey(brandId: string | null | undefined, email: string | null | undefined): string {
    return `${brandId || ""}|${(email || "").toLowerCase()}`
  }
  useEffect(() => {
    let alive = true
    listCampaigns()
      .then(async (items) => {
        if (!alive) return
        const order: Record<string, number> = {
          active: 0, paused: 1, draft: 2, completed: 3, archived: 4,
        }
        const sorted = [...items].sort((a, b) => (order[a.status] ?? 99) - (order[b.status] ?? 99))
        const top = sorted[0]
        if (!top) return
        try {
          const detail = await getCampaign(top._id)
          if (!alive) return
          const ids = new Set<string>()
          const targets = new Set<string>()
          for (const q of detail.queue || []) {
            if (q.conversationId) ids.add(String(q.conversationId))
            for (const em of q.emails || []) {
              targets.add(makeTargetKey(String(q.brandId), em))
            }
          }
          setCampaignConvIds(ids)
          setCampaignTargets(targets)
        } catch { /* silencioso */ }
      })
      .catch(() => { /* idem */ })
    return () => { alive = false }
  }, [])

  // Helper: decide se uma conversa pertence à campanha (id direto OU
  // target match por brandId + email).
  function isFromCampaign(it: ConversationListItem): boolean {
    if (campaignConvIds.has(it.id)) return true
    return campaignTargets.has(makeTargetKey(it.brandId, it.brandEmail))
  }

  async function loadMoreConversations() {
    if (loadMoreLock.current || !hasMore || !nextCursor) return
    loadMoreLock.current = true
    setLoadingMore(true)
    try {
      const data = await listConversations({
        status: tab === "archived" ? "archived" : undefined,
        trash: tab === "trash",
        limit: 100,
        includeTotalUnread: false,
        before: nextCursor.before,
        beforeId: nextCursor.beforeId,
      })
      const nextItems = tab === "open" ? data.items.filter(c => c.status !== "archived") : data.items
      setItems(prev => {
        const seen = new Set(prev.map(item => item.id))
        return [...prev, ...nextItems.filter(item => !seen.has(item.id))]
      })
      setHasMore(data.hasMore)
      setNextCursor(data.nextCursor)
    } catch (e: any) {
      setListErr(e?.message || "Failed to load more conversations")
    } finally {
      loadMoreLock.current = false
      setLoadingMore(false)
    }
  }

  // Fetch list
  useEffect(() => {
    let alive = true
    loadMoreLock.current = false
    setItems([])
    setHasMore(false)
    setNextCursor(null)
    setSummary(null)
    ;(async () => {
      setLoadingList(true)
      setListErr(null)
      try {
        const data = await listConversations({
          status: tab === "archived" ? "archived" : undefined,
          trash:  tab === "trash",
          limit: 100,
          includeTotalUnread: false,
        })
        if (!alive) return
        const filtered = tab === "open"
          ? data.items.filter(c => c.status !== "archived")
          : data.items
        setItems(filtered)
        setHasMore(data.hasMore)
        setNextCursor(data.nextCursor)
      } catch (e: any) {
        if (alive) setListErr(e?.message || "Failed to load")
      } finally {
        if (alive) setLoadingList(false)
      }
    })()
    return () => { alive = false }
  }, [tab, refreshKey])

  // Resumo persistido no backend, independente dos 100 itens da lista.
  // A leitura do cache é rápida; se estiver vencido, o backend atualiza em background.
  useEffect(() => {
    let alive = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const scope = tab === "open" ? "active" : tab
    async function loadSummary() {
      try {
        const result = await getInboxSummary(scope)
        if (!alive) return
        if (result.summary) setSummary(result.summary)
        timer = setTimeout(loadSummary, result.stale ? 1_500 : 15_000)
      } catch {
        if (alive) timer = setTimeout(loadSummary, 15_000)
      }
    }
    void loadSummary()
    return () => {
      alive = false
      if (timer) clearTimeout(timer)
    }
  }, [tab, refreshKey])

  // Carrega o próximo lote quando o marcador no fim da lista entra na área visível.
  useEffect(() => {
    const root = listScrollRef.current
    const target = listEndRef.current
    if (!root || !target || !hasMore || loadingList || loadingMore) return
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) void loadMoreConversations()
    }, { root, rootMargin: "500px" })
    observer.observe(target)
    return () => observer.disconnect()
  }, [hasMore, loadingList, loadingMore, tab, refreshKey, items])

  // Quando activeId muda, sincroniza com a URL (?conv=...) pra refresh manter o estado
  useEffect(() => {
    const current = searchParams.get("conv")
    if (activeId && activeId !== current) {
      setSearchParams({ conv: activeId }, { replace: true })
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
      setDetail(null)
      setMessages([])
      setCooldown(null)
      return
    }
    let alive = true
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
        if (alive) setLoadingDetail(false)
      }
    })()
    return () => { alive = false }
  }, [activeId])

  // Scroll to bottom when messages change
  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ block: "end" })
  }, [messages.length])

  const filtered = useMemo(() => {
    // Parse search: suporta `from:email.com nike` (filtra POR EMAIL + texto livre).
    // Mantém compat com query plana — só ativa o split se detectar "from:".
    let fromQ = ""
    let textQ = query.trim().toLowerCase()
    const m = textQ.match(/(?:^|\s)from:(\S+)/i)
    if (m) {
      fromQ = m[1].toLowerCase()
      textQ = textQ.replace(/(?:^|\s)from:\S+/gi, "").trim()
    }

    // Date range cutoff
    const cutoff = (() => {
      if (dateRange === "all") return null
      const days = { "7d": 7, "30d": 30, "90d": 90 }[dateRange]
      return Date.now() - days * 86_400_000
    })()
    const COLD_MS = 14 * 86_400_000

    const list = items.filter(it => {
      // Search livre — name/subject/preview
      if (textQ) {
        const hay = `${it.brandName} ${it.subject} ${it.lastPreview}`.toLowerCase()
        if (!hay.includes(textQ)) return false
      }
      // from: filtra por email do contato
      if (fromQ && !(it.brandEmail || "").toLowerCase().includes(fromQ)) return false
      // Date range
      if (cutoff !== null && +new Date(it.lastMessageAt) < cutoff) return false
      // Primary filter pill
      if (filter === "awaiting_you"   && it.lastDirection !== "inbound") return false
      if (filter === "awaiting_brand" && it.lastDirection !== "outbound") return false
      if (filter === "followup"       && (it.followupIndex || 0) <= 0) return false
      if (filter === "campaign"       && !isFromCampaign(it)) return false
      // Quick filters (AND entre eles)
      if (quickFilters.has("unread") && (it.unreadCount || 0) === 0) return false
      if (quickFilters.has("has_attachments") && !it.hasAttachments) return false
      if (quickFilters.has("cold")) {
        const age = Date.now() - +new Date(it.lastMessageAt)
        if (age < COLD_MS || it.lastDirection === "inbound") return false
      }
      return true
    })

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
  }, [items, query, filter, dateRange, sortBy, quickFilters, campaignConvIds, campaignTargets])

  const grouped = useMemo(() => {
    const buckets: Record<Bucket, ConversationListItem[]> = { replied: [], opened: [], awaiting: [], followup: [], cold: [] }
    for (const it of filtered) buckets[bucketFor(it)].push(it)
    return buckets
  }, [filtered])

  const filterCounts = {
    all: summary?.total ?? 0,
    awaiting_you: summary?.received ?? 0,
    awaiting_brand: summary?.sent ?? 0,
    followup: summary?.followups ?? 0,
    campaign: summary?.campaign ?? 0,
  }
  const totalUnread = summary?.unread ?? 0
  const weekCount = summary?.thisWeek ?? 0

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
      const data = await listConversations({
        status: tab === "archived" ? "archived" : undefined,
        trash:  tab === "trash",
        limit: 100,
        includeTotalUnread: false,
      })
      setItems(tab === "open" ? data.items.filter(c => c.status !== "archived") : data.items)
      setHasMore(data.hasMore)
      setNextCursor(data.nextCursor)
      const summaryResult = await getInboxSummary(tab === "open" ? "active" : tab, true)
      if (summaryResult.summary) setSummary(summaryResult.summary)
    } catch { /* silencioso — UI já mostra erro no fetch principal */ }
    finally { setRefreshing(false) }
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

  return (
    <main className="flex flex-col w-full h-full overflow-hidden">
      {/* ===== HEADER full-width — escondido quando lendo um email pra dar
            a tela inteira ao conteúdo (sem distração de busca/filtros). ===== */}
      {!activeId && (
      <div className="px-4 lg:px-10 pt-6 lg:pt-10 pb-3 border-b border-[#e6e8ec]">
        {/* Row 1: título+stats (esquerda) + tabs (centro) + date+sort+match (direita) */}
        <div className="flex items-center gap-3 flex-wrap">
          <div className="shrink-0 flex-1 sm:flex-initial">
            <div className="flex items-center gap-2">
              <InboxIcon size={18} className="text-[#5e51a8]" />
              <span className="text-sm font-bold text-[#2f2b54]">Inbox</span>
              {summary && totalUnread > 0 && (
                <span className="text-[10px] font-bold gradient-brand text-white rounded-full px-1.5 py-0.5 tabular-nums">
                  {totalUnread}
                </span>
              )}
              {/* Compose button — mobile only, à direita da linha do título.
                 No desktop fica na linha dos quick filters (ver abaixo). */}
              <button
                type="button"
                onClick={() => setComposeOpen(true)}
                className="ml-auto sm:hidden inline-flex items-center gap-1 h-7 px-2.5 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white text-[11px] font-bold hover:opacity-90 transition"
              >
                <PenSquare size={11} /> New
              </button>
            </div>
            <p className="hidden sm:block text-[10px] text-[#64748b] mt-0.5">
              <span className={summary && totalUnread > 0 ? "font-bold text-[#bf2d99]" : ""}>
                {summary ? totalUnread : "—"} unread
              </span>
              <span className="text-[#cbd5e1]"> · </span>
              <span><strong className="text-[#2f2b54]">{summary?.total ?? "—"}</strong> total</span>
              <span className="text-[#cbd5e1]"> · </span>
              <span><strong className="text-[#2f2b54]">{summary ? weekCount : "—"}</strong> this week</span>
            </p>
          </div>

          {/* Tabs centralizadas — toggle de filtros (mobile-only) fica colado nelas */}
          <div className="flex-1 flex justify-center items-center gap-2" data-tour="inbox-tabs">
            <div className="flex items-center gap-1 rounded-full bg-[#f0f2f6] p-1">
              {(["open", "archived", "trash"] as const).map(t => (
                <button
                  key={t}
                  onClick={() => { setTab(t); setActiveId(null) }}
                  className={`px-3 h-7 rounded-full text-[11px] font-bold transition ${
                    tab === t
                      ? "bg-white text-[#2f2b54] shadow-sm"
                      : "text-[#64748b] hover:text-[#2f2b54]"
                  }`}
                >
                  {t === "open" ? "Active" : t === "archived" ? "Archived" : "Trash"}
                </button>
              ))}
            </div>
            {/* Toggle de filtros — mobile only. Esconde search/date-sort/pílulas
                pra ganhar tela. Quick filters ativos viram badge pra dar feedback. */}
            <button
              type="button"
              onClick={() => setShowFilters(v => !v)}
              aria-expanded={showFilters}
              aria-label={showFilters ? "Hide filters" : "Show filters"}
              className="sm:hidden inline-flex items-center gap-1 h-7 px-2.5 rounded-full bg-[#f0f2f6] text-[#64748b] hover:bg-[#e6e8ec] text-[10px] font-bold transition"
            >
              <FilterIcon size={11} />
              {showFilters ? "Hide" : "Filters"}
              {!showFilters && quickFilters.size > 0 && (
                <span className="text-[9px] tabular-nums bg-[#5e51a8] text-white rounded-full px-1.5 py-0.5">
                  {quickFilters.size}
                </span>
              )}
              <ChevronDown size={10} className={`transition-transform ${showFilters ? "rotate-180" : ""}`} />
            </button>
          </div>

          {/* Date + Sort + match counter (direita). Em tabs Archived/Trash
              os controles ficam INVISÍVEIS mas reservam o espaço — assim o
              layout do header não pula quando troca de tab.
              Mobile: escondido por default, toggle pra mostrar. */}
          <div
            className={`${showFilters ? "flex" : "hidden sm:flex"} items-center gap-2 shrink-0 ${tab !== "open" ? "sm:invisible" : ""}`}
            aria-hidden={tab !== "open"}
          >
            <select
              value={dateRange}
              onChange={(e) => setDateRange(e.target.value as DateRange)}
              disabled={tab !== "open"}
              className="h-8 pl-2.5 pr-7 rounded-full bg-[#f8f9fb] border border-[#e6e8ec] text-[10px] font-bold text-[#64748b] focus:outline-none cursor-pointer appearance-none bg-no-repeat"
              style={{ backgroundImage: "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='10' height='10' viewBox='0 0 24 24' fill='none' stroke='%2364748b' stroke-width='3'><path d='m6 9 6 6 6-6'/></svg>\")", backgroundPosition: "right 8px center" }}
            >
              <option value="all">All time</option>
              <option value="7d">Last 7d</option>
              <option value="30d">Last 30d</option>
              <option value="90d">Last 90d</option>
            </select>
            <select
              value={filter === "all" ? "newest" : sortBy}
              onChange={(e) => setSortBy(e.target.value as SortBy)}
              disabled={tab !== "open" || filter === "all"}
              className="h-8 pl-2.5 pr-7 rounded-full bg-[#f8f9fb] border border-[#e6e8ec] text-[10px] font-bold text-[#64748b] focus:outline-none cursor-pointer appearance-none bg-no-repeat"
              style={{ backgroundImage: "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='10' height='10' viewBox='0 0 24 24' fill='none' stroke='%2364748b' stroke-width='3'><path d='m6 9 6 6 6-6'/></svg>\")", backgroundPosition: "right 8px center" }}
            >
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="unread">Unread first</option>
              <option value="most_replies">Most replies</option>
            </select>
            <span className="text-[10px] text-[#98a2b3] tabular-nums">
              {filtered.length} match{filtered.length === 1 ? "" : "es"}
            </span>
          </div>
        </div>

        {/* Row 2: search (cresce até a direita) + density/refresh no canto direito.
            Mobile: escondido por default, abre pelo toggle de filtros. */}
        <div data-tour="inbox-filters" className={`mt-3 ${showFilters ? "flex" : "hidden sm:flex"} items-center gap-2`}>
          <div className="relative flex-1">
            <SearchIcon size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#98a2b3] pointer-events-none" />
            <input
              ref={searchInputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder='Search… (e.g. "nike" or "from:brand.com")'
              className="w-full h-9 pl-8 pr-16 rounded-full bg-[#f8f9fb] border border-[#e6e8ec] text-xs text-[#2f2b54] placeholder:text-[#98a2b3] focus:outline-none focus:bg-white focus:border-[#2f2b54]/40"
            />
            <span className="absolute right-9 top-1/2 -translate-y-1/2 text-[9px] font-mono text-[#cbd5e1] pointer-events-none">
              ⌘K
            </span>
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#98a2b3] hover:text-[#2f2b54]"
              >
                <X size={13} />
              </button>
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setDensity(d => d === "cozy" ? "compact" : "cozy")}
              title={`Switch to ${density === "cozy" ? "compact" : "cozy"} view`}
              aria-label="Toggle density"
              className="w-9 h-9 rounded-full text-[#64748b] hover:bg-[#f0f2f6] hover:text-[#2f2b54] flex items-center justify-center transition"
            >
              {density === "cozy" ? <Rows4 size={15} /> : <Rows3 size={15} />}
            </button>
            <button
              type="button"
              onClick={refreshList}
              disabled={refreshing}
              title="Refresh inbox"
              aria-label="Refresh"
              className="w-9 h-9 rounded-full text-[#64748b] hover:bg-[#f0f2f6] hover:text-[#2f2b54] flex items-center justify-center transition disabled:opacity-50"
            >
              <RefreshCw size={14} className={refreshing ? "animate-spin" : ""} />
            </button>
          </div>
        </div>

        {/* Row 3: contextual por tab.
            Active   = filter pills primários + quick filters
            Archived = count + nota explicativa
            Trash    = count + nota auto-purge + botão Empty trash
            Mobile: pills do Active escondem por default (Archived/Trash messages
            ficam sempre pra dar contexto). */}
        <div data-tour="inbox-quickfilters" className={`mt-3 ${tab === "open" && !showFilters ? "hidden sm:flex" : "flex"} flex-wrap items-center gap-1.5 min-h-[28px]`}>
          {tab === "open" && (
            <>
              {([
                { k: "all",            label: "All" },
                { k: "awaiting_you",   label: "Received" },
                { k: "awaiting_brand", label: "Sent" },
                { k: "followup",       label: "Follow-up" },
                { k: "campaign",       label: "Campaign" },
              ] as Array<{ k: FilterKey; label: string }>).map(({ k, label }) => (
                <button
                  key={k}
                  onClick={() => setFilter(k)}
                  className={`text-[11px] font-bold px-2.5 h-7 rounded-full whitespace-nowrap inline-flex items-center gap-1.5 transition ${
                    filter === k
                      ? "bg-[#2f2b54] text-white"
                      : "text-[#64748b] hover:bg-[#f0f2f6]"
                  }`}
                >
                  {label}
                  <span className={`text-[10px] tabular-nums ${filter === k ? "text-white/70" : "text-[#98a2b3]"}`}>
                    {summary ? filterCounts[k] : "—"}
                  </span>
                </button>
              ))}
              <span className="w-px h-5 bg-[#e6e8ec] mx-2" aria-hidden />
              <FilterIcon size={11} className="text-[#cbd5e1] shrink-0" />
              {([
                { k: "unread",          label: "Unread" },
                { k: "has_attachments", label: "Attachments" },
                { k: "cold",            label: "Cold (14d+)" },
              ] as Array<{ k: QuickFilter; label: string }>).map(({ k, label }) => {
                const on = quickFilters.has(k)
                return (
                  <button
                    key={k}
                    onClick={() => toggleQuickFilter(k)}
                    className={`text-[10px] font-bold px-2 h-6 rounded-full whitespace-nowrap inline-flex items-center gap-1 transition border ${
                      on
                        ? "bg-[#f7f3ff] border-[#5e51a8] text-[#5e51a8]"
                        : "bg-white border-[#e6e8ec] text-[#98a2b3] hover:border-[#5e51a8]/40 hover:text-[#64748b]"
                    }`}
                  >
                    {on && <span className="text-[8px]">●</span>}
                    {label}
                  </button>
                )
              })}
              {quickFilters.size > 0 && (
                <button
                  onClick={() => setQuickFilters(new Set())}
                  className="text-[10px] text-[#98a2b3] hover:text-[#bf2d99] ml-auto"
                >
                  Clear
                </button>
              )}
              {/* Compose button — desktop only, à direita da linha de quick
                 filters. No mobile fica na linha do título (sm:hidden lá).
                 ml-auto empurra pra direita; quando o Clear acima existe ele
                 já consumiu o ml-auto, então este fica colado à direita do Clear. */}
              <button
                type="button"
                onClick={() => setComposeOpen(true)}
                className={`hidden sm:inline-flex items-center gap-1 h-7 px-2.5 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white text-[11px] font-bold hover:opacity-90 transition ${
                  quickFilters.size > 0 ? "" : "ml-auto"
                }`}
              >
                <PenSquare size={11} /> New email
              </button>
            </>
          )}

          {tab === "archived" && (
            <div className="w-full flex items-center gap-2 text-[11px] text-[#64748b]">
              <Archive size={12} className="text-[#98a2b3] shrink-0" />
              <span>
                <strong className="text-[#2f2b54] tabular-nums">{summary?.total ?? "—"}</strong> archived
                <span className="text-[#cbd5e1]"> · </span>
                These don't count toward your active inbox. Open one to <strong className="text-[#5e51a8]">Unarchive</strong>.
              </span>
            </div>
          )}

          {tab === "trash" && (
            <div className="w-full flex items-center justify-between gap-3 text-[11px] text-[#64748b]">
              <div className="inline-flex items-center gap-2 min-w-0">
                <Trash2 size={12} className="text-[#98a2b3] shrink-0" />
                <span className="truncate">
                  <strong className="text-[#2f2b54] tabular-nums">{summary?.total ?? "—"}</strong> in trash
                  <span className="text-[#cbd5e1]"> · </span>
                  Auto-deleted after <strong className="text-[#2f2b54]">15 days</strong>. Open one to restore or delete now.
                </span>
              </div>
              {items.length > 0 && (
                <button
                  type="button"
                  onClick={() => setEmptyTrashOpen(true)}
                  className="text-[10px] font-bold text-red-600 hover:text-red-700 inline-flex items-center gap-1 shrink-0"
                >
                  <Trash2 size={11} /> Empty trash
                </button>
              )}
            </div>
          )}
        </div>
      </div>
      )}

      {/* ===== Body: list full-width OR email view full-width ===== */}
      <div className="flex flex-col flex-1 overflow-hidden">
      {!activeId ? (
      /* ========== LIST VIEW (full-width) ========== */
      <section className="flex flex-col flex-1 overflow-hidden">
        <div ref={listScrollRef} className="flex-1 overflow-y-auto px-2 sm:px-4 lg:px-10">
          {loadingList && <p className="text-sm text-[#64748b] p-4">Loading…</p>}
          {listErr && <p className="text-sm text-red-600 p-4">{listErr}</p>}
          {!loadingList && !listErr && filtered.length === 0 && (
            <div className="flex flex-col items-center gap-2 p-8 text-center">
              <InboxIcon size={28} className="text-[#98a2b3]" />
              <p className="text-sm text-[#64748b]">
                {tab === "archived" ? "No archived conversations."
                  : tab === "trash"  ? "Trash is empty."
                  : query || filter !== "all" ? "No matches for the current filter."
                  : "No conversations yet."}
              </p>
            </div>
          )}

          {tab === "open" && filter === "all" ? (
            filtered.map(it => density === "compact"
              ? <CompactRow key={it.id} it={it} active={it.id === activeId} onClick={() => setActiveId(it.id)} fromCampaign={isFromCampaign(it)} />
              : <ConversationRow key={it.id} it={it} active={it.id === activeId} onClick={() => setActiveId(it.id)} bucket={bucketFor(it)} fromCampaign={isFromCampaign(it)} />)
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
                    ? <CompactRow key={it.id} it={it} active={it.id === activeId} onClick={() => setActiveId(it.id)} fromCampaign={isFromCampaign(it)} />
                    : <ConversationRow key={it.id} it={it} active={it.id === activeId} onClick={() => setActiveId(it.id)} bucket={b} fromCampaign={isFromCampaign(it)} />,
                  )}
                </div>
              )
            })
          ) : (
            // Archived: lista simples sem buckets
            filtered.map(it => density === "compact"
              ? <CompactRow key={it.id} it={it} active={it.id === activeId} onClick={() => setActiveId(it.id)} fromCampaign={isFromCampaign(it)} />
              : <ConversationRow key={it.id} it={it} active={it.id === activeId} onClick={() => setActiveId(it.id)} bucket={bucketFor(it)} fromCampaign={isFromCampaign(it)} />)
          )}
          {hasMore && (
            <div ref={listEndRef} className="flex justify-center p-4 text-xs text-[#64748b]">
              {loadingMore ? "Loading more conversations…" : "Scroll to load more"}
            </div>
          )}
        </div>
      </section>
      ) : (
      /* ========== EMAIL VIEW (full-width, centered) ========== */
      <section className="flex flex-col flex-1 overflow-hidden bg-[#f8f9fb]">
        {/* Top action bar: back + brand + actions */}
        <div className="px-6 lg:px-16 py-3 border-b border-[#e6e8ec] shrink-0">
          <div className=" flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <button
                onClick={() => setActiveId(null)}
                aria-label="Back to inbox"
                className="w-9 h-9 rounded-full hover:bg-[#f0f2f6] flex items-center justify-center text-[#64748b] shrink-0"
                title="Back to inbox"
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
                  <span className="text-white text-sm font-bold">{initialOf(detail?.brandName || "")}</span>
                )}
              </div>
              <div className="min-w-0">
                <div className="text-sm font-bold text-[#2f2b54] truncate leading-tight">
                  {detail?.brandName || "…"}
                </div>
                {detail?.brandEmail && (
                  <div className="text-[11px] text-[#6f6aa1] font-mono truncate leading-tight">
                    {maskEmail(detail.brandEmail)}
                  </div>
                )}
                {detail && detail.followupMax > 0 && (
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
              {detail && (
                detail.nextFollowupAt && detail.followupIndex < detail.followupMax ? (
                  <button
                    onClick={handlePauseFollowup}
                    className="text-xs text-[#64748b] hover:text-[#2f2b54] flex items-center gap-1.5 w-9 h-9 md:w-auto md:h-auto md:px-3 md:py-2 rounded-full md:rounded-full hover:bg-[#f0f2f6] transition justify-center font-semibold"
                    title="Pause follow-up sequence"
                  >
                    <Repeat size={15} />
                    <span className="hidden md:inline">Pause FU</span>
                  </button>
                ) : detail.stopReason === "paused_by_user" && detail.status === "open" && detail.followupIndex < detail.followupMax ? (
                  <button
                    onClick={handleResumeFollowup}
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
                    className="text-xs text-[#6f6aa1] hover:text-[#2f2b54] flex items-center gap-1.5 w-9 h-9 md:w-auto md:h-auto md:px-3 md:py-2 rounded-full hover:bg-[#f0f2f6] transition justify-center font-semibold"
                    title="Restore conversation"
                  >
                    <RotateCcw size={15} />
                    <span className="hidden md:inline">Restore</span>
                  </button>
                  <button
                    onClick={handleDeleteForever}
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
                    className="text-xs text-[#64748b] hover:text-[#2f2b54] flex items-center gap-1.5 w-9 h-9 md:w-auto md:h-auto md:px-3 md:py-2 rounded-full hover:bg-[#f0f2f6] transition justify-center font-semibold"
                    title={detail?.status === "archived" ? "Unarchive" : "Archive"}
                  >
                    {detail?.status === "archived" ? <RotateCcw size={15} /> : <Archive size={15} />}
                    <span className="hidden md:inline">{detail?.status === "archived" ? "Unarchive" : "Archive"}</span>
                  </button>
                  <button
                    onClick={handleTrash}
                    className="text-xs text-[#64748b] hover:text-red-500 flex items-center gap-1.5 w-9 h-9 md:w-auto md:h-auto md:px-3 md:py-2 rounded-full hover:bg-red-50 transition justify-center font-semibold"
                    title="Move to trash (auto-delete in 15 days)"
                  >
                    <Trash2 size={15} />
                    <span className="hidden md:inline">Trash</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Scrollable: subject + main email + reply (inline, não sticky) */}
        <div className="flex-1 overflow-y-auto">
          <div className=" px-6 lg:px-16 py-6 flex flex-col gap-5">
            {loadingDetail && <p className="text-sm text-[#64748b]">Loading…</p>}
            {detailErr && <p className="text-sm text-red-600">{detailErr}</p>}

            {/* Subject (h1) — título da thread no topo, padrão email client */}
            {detail && !loadingDetail && (
              <header className="px-1">
                <h1 className="text-xl md:text-2xl font-bold text-[#2f2b54] leading-tight">
                  {detail.subject || "(no subject)"}
                </h1>
              </header>
            )}

            {/* Mensagens em ordem cronológica (oldest first → latest at bottom).
                Sem repetir avatar/nome do sender (já está no action bar topo) — só
                meta minimalista (direção + data + chips) + HTML body em largura cheia. */}
            {!loadingDetail && messages.map((m, i) => {
              const isOut = m.direction === "outbound"
              const isFirst = i === 0
              return (
                <article
                  key={m.id}
                  className={`rounded-2xl border border-[#e6e8ec] bg-white overflow-hidden ${isFirst ? "" : "mt-1"}`}
                >
                  {/* Meta strip — direção + data + chips. Sem avatar/nome. */}
                  <div className="flex items-center gap-3 px-6 py-3 border-b border-[#f0f2f6] text-[11px] flex-wrap">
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
                        className="inline-flex items-center gap-1 font-semibold text-emerald-600"
                        title={m.firstOpenAt
                          ? `Opened on ${new Date(m.firstOpenAt).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}`
                          : "Opened"}
                      >
                        <Eye size={10} />
                        Opened
                      </span>
                    )}
                  </div>

                  {/* HTML body em largura cheia (respeita margem lateral do container) */}
                  <div className="px-6 py-6">
                    {m.html ? (
                      <div
                        className="prose prose-base max-w-none text-[#2f2b54]"
                        dangerouslySetInnerHTML={{ __html: m.html }}
                      />
                    ) : (
                      <div className="text-sm text-[#2f2b54] whitespace-pre-wrap leading-relaxed">{m.text}</div>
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
            {detail && !loadingDetail && (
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
                    <SimpleEmailEditor value={replyHtml} onChange={setReplyHtml} />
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

                  <div className="mt-3 flex items-center gap-1.5">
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

                    <div className="flex-1" />

                    <button
                      onClick={handleSend}
                      disabled={sending || !!(cooldown && !cooldown.allowed)}
                      className="gradient-brand text-white rounded-full h-9 px-5 text-sm font-bold flex items-center gap-2 disabled:opacity-50 transition hover:opacity-90 shadow-sm shadow-fuchsia-500/20"
                    >
                      <Send size={14} />
                      {sending ? "Sending…" : "Send"}
                    </button>
                  </div>
                </div>
              </section>
            )}

            <div ref={threadEndRef} />
          </div>
        </div>
      </section>
      )}
      </div>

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

      {/* Compose new email — destinatário manual, sem brand. Após enviar,
         seleciona a nova conv pra que o user veja o envio (e qualquer reply
         futura cai na mesma thread). */}
      <ComposeEmailModal
        open={composeOpen}
        onClose={() => setComposeOpen(false)}
        onSent={(convIds) => {
          // Seleciona a primeira conv enviada — se for múltiplos destinatários,
          // todos viram threads separadas e aparecem na lista após refetch.
          if (convIds.length > 0) setActiveId(convIds[0])
          setRefreshKey(k => k + 1)
        }}
      />
    </main>
  )
}
