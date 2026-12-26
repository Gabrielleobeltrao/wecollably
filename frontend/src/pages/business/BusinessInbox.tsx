import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from "react"
import BusinessSelect from "../../components/business/BusinessSelect"
import { useSearchParams } from "react-router-dom"
import {
  Archive, ArrowLeft, CalendarDays, Check, ChevronDown, Filter, Folder, Gift,
  Download, Inbox, LockKeyhole, Mail, Menu, Paperclip, Pencil, Plus, RefreshCw, Search, Send, Tag, Trash2, X,
  Briefcase, Rows3, Rows4, UsersRound,
} from "lucide-react"
import Portal from "../../components/Portal"
import { ALL_BUSINESS_MAILBOXES, useBusinessWorkspace } from "../../components/business/BusinessLayout"
import { scrollElementToTopOfContainer } from "../../lib/scrollToLatestMessage"
import { bindEmailHtmlLinkClicks, prepareEmailHtmlForExternalLinks } from "../../lib/emailHtmlLinks"
import {
  bulkUpdateBusinessConversations,
  createBusinessInboxCategory,
  decideBusinessCampaignApplication,
  deleteBusinessInboxCategory,
  downloadBusinessMessageAttachment,
  emptyBusinessInboxTrash,
  getBusinessConversation,
  listBusinessConversations,
  listBusinessInboxCategories,
  listBusinessEmailForms,
  replyBusinessConversation,
  sendBusinessEmail,
  updateBusinessConversation,
  updateBusinessInboxCategory,
  toPublicUrl,
  type BusinessConversation,
  type BusinessInboxCategory,
  type BusinessMessage,
  type EmailForm,
} from "../../lib/api"

type FolderKey = "inbox" | "archive" | "trash" | "all"
type InboxFilter = "all" | "received" | "sent" | "unread"
type Pane = "list" | "detail"
type CategoryIcon = BusinessInboxCategory["icon"]
type Density = "cozy" | "compact"
const ALL_MAILBOXES = ALL_BUSINESS_MAILBOXES
type CategoryDraft = { id?: string; name: string; color: string; icon: CategoryIcon }
const CATEGORY_COLORS = ["#5e51a8", "#bf2d99", "#168a63", "#d97706", "#2563eb", "#dc2626", "#0891b2", "#7c3aed"]
const CATEGORY_ICONS: Array<{ id: CategoryIcon; label: string; icon: typeof Tag }> = [
  { id: "tag", label: "General", icon: Tag }, { id: "calendar", label: "Events", icon: CalendarDays },
  { id: "gift", label: "Gifted", icon: Gift }, { id: "briefcase", label: "Business", icon: Briefcase },
  { id: "users", label: "Team", icon: UsersRound },
]
const QUICK_FILTERS: Array<{ id: InboxFilter; label: string; icon: typeof Inbox }> = [
  { id: "all", label: "All mail", icon: Inbox }, { id: "received", label: "Received", icon: Mail },
  { id: "sent", label: "Sent", icon: Send }, { id: "unread", label: "Unread", icon: Mail },
]

function makeIdempotencyKey() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID().replaceAll("-", "")
    : `${Date.now()}_${Math.random().toString(36).slice(2, 18)}`
}

function cleanMailboxDisplayName(value?: string) {
  return String(value || "").trim().replace(/[,\s]+$/, "")
}

function mailboxOptionLabel(mailbox: { displayName?: string; address: string }) {
  const displayName = cleanMailboxDisplayName(mailbox.displayName)
  return displayName ? `${displayName} · ${mailbox.address}` : mailbox.address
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

function formatMessageDate(value: string) {
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return ""
  const now = new Date()
  const day = date.toDateString() === now.toDateString() ? "Today" : new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: date.getFullYear() === now.getFullYear() ? undefined : "numeric" }).format(date)
  return `${day} · ${new Intl.DateTimeFormat("en-US", { hour: "2-digit", minute: "2-digit" }).format(date)}`
}

function CategoryGlyph({ icon, color, size = 14, className = "" }: { icon?: string; color?: string; size?: number; className?: string }) {
  const Glyph = CATEGORY_ICONS.find((item) => item.id === icon)?.icon || Tag
  return <Glyph size={size} className={className} style={color ? { color } : undefined} />
}

function menuPosition(rect: DOMRect): CSSProperties {
  const margin = 8
  const gap = 6
  const height = window.visualViewport?.height || window.innerHeight
  const width = Math.min(248, window.innerWidth - margin * 2)
  const left = Math.max(margin, Math.min(rect.right - width, window.innerWidth - width - margin))
  const below = Math.max(0, height - rect.bottom - margin - gap)
  const above = Math.max(0, rect.top - margin - gap)
  const openBelow = below >= above
  const maxHeight = Math.max(120, Math.min(320, height - margin * 2, openBelow ? below : above))
  const top = openBelow ? rect.bottom + gap : Math.max(margin, rect.top - maxHeight - gap)
  return { left, top, width, maxHeight }
}

function CategoryMenu({ categories, currentId, onSelect, onCreate, disabled = false }: {
  categories: BusinessInboxCategory[]; currentId: string | null; onSelect: (id: string | null) => void; onCreate: () => void; disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [position, setPosition] = useState<CSSProperties>({})
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const current = categories.find((category) => category.id === currentId)
  function toggle() {
    if (open) return setOpen(false)
    const rect = triggerRef.current?.getBoundingClientRect()
    if (!rect) return
    setPosition(menuPosition(rect)); setOpen(true)
  }
  useEffect(() => {
    if (!open) return
    const close = () => setOpen(false)
    const onScroll = (event: Event) => { if (!menuRef.current?.contains(event.target as Node)) close() }
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") close() }
    document.addEventListener("scroll", onScroll, true); window.addEventListener("resize", close); document.addEventListener("keydown", onKeyDown)
    return () => { document.removeEventListener("scroll", onScroll, true); window.removeEventListener("resize", close); document.removeEventListener("keydown", onKeyDown) }
  }, [open])
  return <div className="shrink-0" onClick={(event) => event.stopPropagation()}>
    <button ref={triggerRef} type="button" disabled={disabled} aria-label={current ? `Category: ${current.name}` : "Add category"} title={current ? current.name : "Add category"} aria-expanded={open} onClick={toggle} className={`flex h-8 w-8 items-center justify-center rounded-lg transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-50 ${current ? "" : "text-[#98a2b3] hover:text-[#5e51a8]"}`}><CategoryGlyph icon={current?.icon} color={current?.color} size={15} /></button>
    {open && <Portal><button type="button" aria-label="Close category menu" className="fixed inset-0 z-[1400] cursor-default bg-transparent" onClick={() => setOpen(false)} /><div ref={menuRef} style={position} onClick={(event) => event.stopPropagation()} className="fixed z-[1401] flex flex-col overflow-hidden rounded-xl border border-[#e6e8ec] bg-white shadow-2xl shadow-[#2f2b54]/20">
      <p className="shrink-0 px-3 py-2 text-[9px] font-bold uppercase tracking-wider text-[#98a2b3]">Move to category</p>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {currentId && <button type="button" onClick={() => { onSelect(null); setOpen(false) }} className="flex min-h-9 w-full items-center gap-2 px-3 text-left text-xs text-[#64748b] hover:bg-[#f8f9fb]"><Folder size={13} /> Remove category</button>}
        {categories.map((category) => <button key={category.id} type="button" onClick={() => { onSelect(category.id); setOpen(false) }} className={`flex min-h-9 w-full items-center gap-2 px-3 text-left text-xs hover:bg-[#f8f9fb] ${category.id === currentId ? "font-semibold text-[#2f2b54]" : "text-[#475467]"}`}><CategoryGlyph icon={category.icon} color={category.color} size={13} /><span className="min-w-0 flex-1 truncate">{category.name}</span>{category.id === currentId && <Check size={13} className="text-[#5e51a8]" />}</button>)}
        {!categories.length && <p className="px-3 py-3 text-xs text-[#98a2b3]">No categories created yet.</p>}
      </div>
      <div className="shrink-0 border-t border-[#f0f2f6] pt-1"><button type="button" onClick={() => { setOpen(false); onCreate() }} className="flex min-h-9 w-full items-center gap-2 px-3 text-left text-xs font-semibold text-[#5e51a8] hover:bg-[#f8f9fb]"><Plus size={13} /> Create category</button></div>
    </div></Portal>}
  </div>
}

function BulkCategoryMenu({ categories, disabled, onSelect }: { categories: BusinessInboxCategory[]; disabled: boolean; onSelect: (id: string | null) => void }) {
  const [open, setOpen] = useState(false)
  const [position, setPosition] = useState<CSSProperties>({})
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  function toggle() {
    if (disabled) return
    if (open) return setOpen(false)
    const rect = triggerRef.current?.getBoundingClientRect()
    if (rect) { setPosition(menuPosition(rect)); setOpen(true) }
  }
  useEffect(() => {
    if (!open) return
    const close = () => setOpen(false)
    const onScroll = (event: Event) => { if (!menuRef.current?.contains(event.target as Node)) close() }
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") close() }
    document.addEventListener("scroll", onScroll, true); window.addEventListener("resize", close); document.addEventListener("keydown", onKeyDown)
    return () => { document.removeEventListener("scroll", onScroll, true); window.removeEventListener("resize", close); document.removeEventListener("keydown", onKeyDown) }
  }, [open])
  return <><button ref={triggerRef} type="button" disabled={disabled} onClick={toggle} aria-label="Categorize selected conversations" title="Assign category to selected" className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[10px] font-bold text-[#5e51a8] transition hover:bg-[#f0edff] disabled:opacity-50"><Tag size={12} /><span className="hidden sm:inline">Categorize</span><ChevronDown size={11} /></button>
    {open && <Portal><button type="button" aria-label="Close category menu" className="fixed inset-0 z-[1400] bg-transparent" onClick={() => setOpen(false)} /><div ref={menuRef} style={position} className="fixed z-[1401] flex flex-col overflow-hidden rounded-xl border border-[#e6e8ec] bg-white shadow-2xl shadow-[#2f2b54]/20">
      <p className="shrink-0 px-3 py-2 text-[9px] font-bold uppercase tracking-wider text-[#98a2b3]">Apply to selected</p><div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <button type="button" onClick={() => { onSelect(null); setOpen(false) }} className="flex min-h-9 w-full items-center gap-2 px-3 text-left text-xs text-[#64748b] hover:bg-[#f8f9fb]"><Folder size={13} /> Remove category</button>
        {categories.map((category) => <button key={category.id} type="button" onClick={() => { onSelect(category.id); setOpen(false) }} className="flex min-h-9 w-full items-center gap-2 px-3 text-left text-xs text-[#475467] hover:bg-[#f8f9fb]"><CategoryGlyph icon={category.icon} color={category.color} size={13} /><span className="min-w-0 flex-1 truncate">{category.name}</span></button>)}
        {!categories.length && <p className="px-3 py-3 text-xs text-[#98a2b3]">No categories created yet.</p>}
      </div></div></Portal>}
  </>
}

function CategoryEditor({ draft, busy, error, onChange, onSave, onClose }: {
  draft: CategoryDraft; busy: boolean; error: string; onChange: (draft: CategoryDraft) => void; onSave: (event: FormEvent) => void; onClose: () => void
}) {
  return <Portal><div className="fixed inset-0 z-[1300] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose() }}>
    <form onSubmit={onSave} role="dialog" aria-modal="true" aria-labelledby="business-category-title" className="w-full max-w-sm rounded-2xl border border-[#e6e8ec] bg-white p-5 shadow-2xl">
      <div className="mb-4 flex items-start gap-3"><div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#f0edff] text-[#5e51a8]"><CategoryGlyph icon={draft.icon} color={draft.color} size={18} /></div><div className="min-w-0 flex-1"><h2 id="business-category-title" className="text-sm font-bold text-[#2f2b54]">{draft.id ? "Edit category" : "Create a category"}</h2><p className="mt-1 text-xs text-[#64748b]">Organize conversations for your business team.</p></div><button type="button" onClick={onClose} disabled={busy} aria-label="Close" className="flex h-8 w-8 items-center justify-center rounded-full text-[#98a2b3] hover:bg-[#f0f2f6]"><X size={16} /></button></div>
      <label className="block text-xs font-semibold text-[#475467]">Category name<input autoFocus maxLength={40} value={draft.name} onChange={(event) => onChange({ ...draft, name: event.target.value })} placeholder="e.g. Events, Partnerships" className="mt-1.5 h-11 w-full rounded-xl border border-[#e6e8ec] bg-white px-3 text-sm text-[#2f2b54] placeholder:text-[#98a2b3] focus:border-[#5e51a8]/50 focus:outline-none" /></label>
      <fieldset className="mt-4"><legend className="text-xs font-semibold text-[#475467]">Category icon</legend><div className="mt-2 grid grid-cols-6 gap-2">{CATEGORY_ICONS.map(({ id, label, icon: Icon }) => <button key={id} type="button" onClick={() => onChange({ ...draft, icon: id })} aria-label={`Choose ${label} icon`} aria-pressed={draft.icon === id} className={`flex h-9 items-center justify-center rounded-lg border transition ${draft.icon === id ? "border-[#5e51a8] bg-[#f0edff]" : "border-[#e6e8ec] text-[#64748b] hover:bg-[#f8f9fb]"}`}><Icon size={16} style={draft.icon === id ? { color: draft.color } : undefined} /></button>)}</div></fieldset>
      <fieldset className="mt-4"><legend className="text-xs font-semibold text-[#475467]">Category color</legend><div className="mt-2 flex flex-wrap gap-2.5">{CATEGORY_COLORS.map((color) => <button key={color} type="button" onClick={() => onChange({ ...draft, color })} aria-label={`Choose ${color}`} aria-pressed={draft.color === color} className={`flex h-8 w-8 items-center justify-center rounded-full transition ${draft.color === color ? "ring-2 ring-offset-2 ring-[#2f2b54]" : "hover:scale-110"}`} style={{ backgroundColor: color }}>{draft.color === color && <Check size={14} className="text-white" />}</button>)}</div></fieldset>
      {error && <p role="alert" className="mt-2 text-xs font-medium text-red-600">{error}</p>}
      <div className="mt-5 flex justify-end gap-2"><button type="button" onClick={onClose} disabled={busy} className="h-9 rounded-lg px-3 text-xs font-semibold text-[#64748b] hover:bg-[#f8f9fb]">Cancel</button><button type="submit" disabled={!draft.name.trim() || busy} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#5e51a8] px-4 text-xs font-bold text-white hover:bg-[#4b3d91] disabled:opacity-40">{busy ? "Saving…" : draft.id ? "Save changes" : <><Plus size={13} /> Create category</>}</button></div>
    </form>
  </div></Portal>
}

function BusinessComposeField({ label, value, onChange, type = "text", placeholder, required = false }: { label: string; value: string; onChange: (value: string) => void; type?: string; placeholder: string; required?: boolean }) {
  return <label className="grid grid-cols-[90px_minmax(0,1fr)] items-center gap-2"><span className="text-[10px] font-bold text-[#8d869a]">{label}</span><input type={type} value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} required={required} className="h-9 min-w-0 rounded-xl border border-[#eeeaf2] bg-[#fdfcff] px-3 text-xs outline-none focus:border-[#8e80bf]" /></label>
}

function AutoHeightBusinessEmail({ html, title }: { html: string; title: string }) {
  const frameRef = useRef<HTMLIFrameElement | null>(null)
  const [height, setHeight] = useState(48)
  const safeHtml = useMemo(() => prepareEmailHtmlForExternalLinks(html), [html])

  useEffect(() => {
    const frame = frameRef.current
    if (!frame) return

    let observer: ResizeObserver | undefined
    let frameDocument: Document | null = null
    let contentBound = false
    const measure = () => {
      const doc = frame.contentDocument
      if (!doc) return
      const body = doc.body
      const root = doc.documentElement
      const contentHeight = Math.max(
        body?.scrollHeight || 0,
        body?.offsetHeight || 0,
        root?.scrollHeight || 0,
        root?.offsetHeight || 0,
      )
      setHeight(Math.max(40, Math.ceil(contentHeight)))
    }
    const bindContent = () => {
      if (contentBound) return
      frameDocument = frame.contentDocument
      if (!frameDocument) return
      contentBound = true
      bindEmailHtmlLinkClicks(frame)
      measure()
      frameDocument.addEventListener("load", measure, true)
      if (typeof ResizeObserver !== "undefined") {
        observer = new ResizeObserver(measure)
        if (frameDocument.documentElement) observer.observe(frameDocument.documentElement)
        if (frameDocument.body) observer.observe(frameDocument.body)
      }
      requestAnimationFrame(measure)
    }

    setHeight(48)
    frame.addEventListener("load", bindContent)
    if (frame.contentDocument?.readyState === "complete") bindContent()

    return () => {
      frame.removeEventListener("load", bindContent)
      frameDocument?.removeEventListener("load", measure, true)
      observer?.disconnect()
    }
  }, [safeHtml])

  return <iframe ref={frameRef} title={title} sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" scrolling="no" srcDoc={safeHtml} style={{ height }} className="block w-full border-0 bg-white" />
}

export default function BusinessInbox() {
  const [searchParams, setSearchParams] = useSearchParams()
  const { overview, inboxUnreadByMailbox, selectedInboxMailboxId, setSelectedInboxMailboxId, refreshInboxUnreadCounts } = useBusinessWorkspace()
  const mailboxes = useMemo(() => overview.mailboxes.filter((mailbox) => {
    const permissions = overview.membership.permissions
    const mailboxPermission = permissions.mailboxPermissions?.find((item) => item.mailboxId === mailbox.id)
    if (Array.isArray(permissions.mailboxPermissions)) return mailboxPermission?.canReadInbox === true
    return permissions.canReadInbox && (permissions.mailboxIds === null || permissions.mailboxIds.includes(mailbox.id))
  }), [overview.mailboxes, overview.membership.permissions])
  const [mailboxId, setMailboxId] = useState(selectedInboxMailboxId || overview.membership.ownMailboxId || overview.mailboxes[0]?.id || "")
  const [folder, setFolder] = useState<FolderKey>("inbox")
  const [filter, setFilter] = useState<InboxFilter>("all")
  const [categoryFilterId, setCategoryFilterId] = useState("")
  const [search, setSearch] = useState("")
  const [sortBy, setSortBy] = useState<"newest" | "oldest" | "unread">("newest")
  const [density, setDensity] = useState<Density>("cozy")
  const [filterOpen, setFilterOpen] = useState(false)
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [mailboxSelectorOpen, setMailboxSelectorOpen] = useState(false)
  const [conversations, setConversations] = useState<BusinessConversation[]>([])
  const [categories, setCategories] = useState<BusinessInboxCategory[]>([])
  const [counts, setCounts] = useState<{ inbox: number; archive: number; trash: number; categories: Record<string, number> }>({ inbox: 0, archive: 0, trash: 0, categories: {} })
  const [total, setTotal] = useState(0)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [selectedId, setSelectedId] = useState("")
  const [detail, setDetail] = useState<{ conversation: BusinessConversation; messages: BusinessMessage[] } | null>(null)
  const latestBusinessMessageRef = useRef<HTMLDivElement | null>(null)
  const conversationScrollRef = useRef<HTMLDivElement | null>(null)
  const [page, setPage] = useState(1)
  const [pages, setPages] = useState(1)
  const [loadingList, setLoadingList] = useState(true)
  const [loadingDetail, setLoadingDetail] = useState(false)
  const [sending, setSending] = useState(false)
  const [campaignDecisionId, setCampaignDecisionId] = useState("")
  const [campaignNotice, setCampaignNotice] = useState("")
  const [bulkBusy, setBulkBusy] = useState(false)
  const [categoryBusy, setCategoryBusy] = useState(false)
  const [categoryError, setCategoryError] = useState("")
  const [categoryDraft, setCategoryDraft] = useState<CategoryDraft | null>(null)
  const [deleteCategoryTarget, setDeleteCategoryTarget] = useState<BusinessInboxCategory | null>(null)
  const [emptyTrashOpen, setEmptyTrashOpen] = useState(false)
  const [emptyTrashBusy, setEmptyTrashBusy] = useState(false)
  const [pane, setPane] = useState<Pane>("list")
  const [composeOpen, setComposeOpen] = useState(false)
  const [composeMailboxId, setComposeMailboxId] = useState("")
  const [composeTo, setComposeTo] = useState("")
  const [composeName, setComposeName] = useState("")
  const [composeSubject, setComposeSubject] = useState("")
  const [composeText, setComposeText] = useState("")
  const [composeFormId, setComposeFormId] = useState("")
  const [replyFormId, setReplyFormId] = useState("")
  const [emailForms, setEmailForms] = useState<EmailForm[]>([])
  const [composeIdempotencyKey, setComposeIdempotencyKey] = useState("")
  const [replyText, setReplyText] = useState("")
  const [replyIdempotencyKey, setReplyIdempotencyKey] = useState("")
  const [error, setError] = useState("")
  const requestedConversationId = searchParams.get("conversationId") || ""
  const requestedMailboxId = searchParams.get("mailboxId") || ""

  useEffect(() => { void listBusinessEmailForms().then((data) => setEmailForms(data.forms)).catch(() => setEmailForms([])) }, [])

  useEffect(() => {
    if (mailboxId !== ALL_MAILBOXES && !mailboxes.some((mailbox) => mailbox.id === mailboxId)) setMailboxId(mailboxes[0]?.id || "")
  }, [mailboxes, mailboxId])

  useEffect(() => {
    if (!requestedConversationId) return
    if (!requestedMailboxId || (requestedMailboxId !== ALL_MAILBOXES && !mailboxes.some((mailbox) => mailbox.id === requestedMailboxId))) {
      setError("You do not have access to this inbox conversation.")
      setSearchParams((current) => {
        const next = new URLSearchParams(current)
        next.delete("conversationId")
        next.delete("mailboxId")
        return next
      }, { replace: true })
      return
    }
    setMailboxId(requestedMailboxId)
    setFolder("inbox")
    setFilter("all")
    setCategoryFilterId("")
    setSearch("")
    setPage(1)
    setSelectedIds(new Set())
    setSelectedId(requestedConversationId)
    setDetail(null)
    setPane("detail")
    setError("")
    setSearchParams((current) => {
      const next = new URLSearchParams(current)
      next.delete("conversationId")
      next.delete("mailboxId")
      return next
    }, { replace: true })
  }, [requestedConversationId, requestedMailboxId, mailboxes, setSearchParams])

  useEffect(() => {
    if (mailboxId && mailboxId !== selectedInboxMailboxId) setSelectedInboxMailboxId(mailboxId)
  }, [mailboxId, selectedInboxMailboxId, setSelectedInboxMailboxId])

  useEffect(() => {
    let active = true
    listBusinessInboxCategories().then(({ categories: result }) => { if (active) setCategories(result) }).catch((cause: any) => { if (active) setError(cause?.message || "Could not load categories.") })
    return () => { active = false }
  }, [])

  const options = useMemo(() => ({
    mailboxId: mailboxId === ALL_MAILBOXES ? undefined : mailboxId, folder, search, page, limit: 25, categoryId: categoryFilterId || undefined,
    direction: filter === "received" ? "inbound" as const : filter === "sent" ? "outbound" as const : undefined,
    unreadOnly: filter === "unread" ? true : undefined,
    sortBy,
  }), [mailboxId, folder, search, page, categoryFilterId, filter, sortBy])

  async function loadList(showLoader = true) {
    if (showLoader) setLoadingList(true)
    try {
      const response = await listBusinessConversations(options)
      setConversations(response.data); setTotal(response.total); setPages(response.pages); setCounts(response.counts || counts); setError("")
      setSelectedIds((current) => new Set([...current].filter((id) => response.data.some((item) => item.id === id))))
    } catch (cause: any) { setError(cause?.message || "Could not load the business inbox.") }
    finally { setLoadingList(false) }
  }

  useEffect(() => {
    let active = true
    setLoadingList(true); setSelectedIds(new Set())
    const timer = window.setTimeout(() => {
      listBusinessConversations(options)
        .then((response) => { if (!active) return; setConversations(response.data); setTotal(response.total); setPages(response.pages); setCounts(response.counts || { inbox: 0, archive: 0, trash: 0, categories: {} }); setError("") })
        .catch((cause: any) => { if (active) setError(cause?.message || "Could not load the business inbox.") })
        .finally(() => { if (active) setLoadingList(false) })
    }, search ? 220 : 0)
    return () => { active = false; window.clearTimeout(timer) }
  }, [options, search])

  useEffect(() => {
    if (!selectedId) { setDetail(null); setLoadingDetail(false); return }
    let active = true
    setLoadingDetail(true)
    getBusinessConversation(selectedId)
      .then((response) => { if (!active) return; setDetail(response); setMailboxId((current) => current === ALL_MAILBOXES ? current : response.conversation.mailboxId); setConversations((items) => items.map((item) => item.id === selectedId ? { ...item, unreadCount: 0 } : item)); setError(""); void refreshInboxUnreadCounts() })
      .catch((cause: any) => { if (active) { setError(cause?.message || "Could not open this conversation."); setSelectedId(""); setPane("list") } })
      .finally(() => { if (active) setLoadingDetail(false) })
    return () => { active = false }
  }, [selectedId])

  useEffect(() => {
    if (pane !== "detail" || !selectedId || loadingDetail || !detail?.messages.length) return
    const frame = window.requestAnimationFrame(() => {
      scrollElementToTopOfContainer(conversationScrollRef.current, latestBusinessMessageRef.current)
    })
    return () => window.cancelAnimationFrame(frame)
  }, [pane, selectedId, loadingDetail, detail?.messages])

  useEffect(() => {
    if (!composeOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !sending) setComposeOpen(false)
    }
    document.addEventListener("keydown", onKeyDown)
    return () => document.removeEventListener("keydown", onKeyDown)
  }, [composeOpen, sending])

  useEffect(() => {
    if (!mailboxSelectorOpen) return
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Element && !event.target.closest("[data-business-mailbox-selector]")) setMailboxSelectorOpen(false)
    }
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") setMailboxSelectorOpen(false) }
    document.addEventListener("pointerdown", closeOutside)
    document.addEventListener("keydown", closeOnEscape)
    return () => {
      document.removeEventListener("pointerdown", closeOutside)
      document.removeEventListener("keydown", closeOnEscape)
    }
  }, [mailboxSelectorOpen])

  const totalUnreadAcrossMailboxes = Object.values(inboxUnreadByMailbox).reduce((total, count) => total + (Number(count) || 0), 0)
  const activeMailboxId = mailboxId === ALL_MAILBOXES ? (pane === "detail" ? detail?.conversation.mailboxId || "" : "") : mailboxId
  const currentMailbox = useMemo(() => mailboxes.find((mailbox) => mailbox.id === activeMailboxId), [mailboxes, activeMailboxId])
  const currentMailboxUnreadCount = mailboxId === ALL_MAILBOXES ? totalUnreadAcrossMailboxes : currentMailbox ? inboxUnreadByMailbox[currentMailbox.id] || 0 : 0
  const currentMailboxPermission = currentMailbox
    ? overview.membership.permissions.mailboxPermissions?.find((item) => item.mailboxId === currentMailbox.id)
      || (overview.membership.permissions.mailboxPermissions
        ? { mailboxId: currentMailbox.id, canReadInbox: false, canSendEmail: false, canManageInbox: false }
        : {
          mailboxId: currentMailbox.id,
          canReadInbox: overview.membership.permissions.canReadInbox && (overview.membership.permissions.mailboxIds === null || overview.membership.permissions.mailboxIds.includes(currentMailbox.id)),
          canSendEmail: overview.membership.permissions.canSendEmail && (overview.membership.permissions.mailboxIds === null || overview.membership.permissions.mailboxIds.includes(currentMailbox.id)),
          canManageInbox: overview.membership.permissions.canManageInbox && (overview.membership.permissions.mailboxIds === null || overview.membership.permissions.mailboxIds.includes(currentMailbox.id)),
        })
    : null
  const canSend = currentMailboxPermission?.canSendEmail === true && currentMailbox?.isActive === true
  const sendableMailboxes = mailboxes.filter((mailbox) => {
    if (!mailbox.isActive) return false
    const mailboxPermission = overview.membership.permissions.mailboxPermissions?.find((item) => item.mailboxId === mailbox.id)
    if (Array.isArray(overview.membership.permissions.mailboxPermissions)) return mailboxPermission?.canSendEmail === true
    const inScope = overview.membership.permissions.mailboxIds === null || overview.membership.permissions.mailboxIds.includes(mailbox.id)
    return overview.membership.permissions.canSendEmail && inScope
  })
  const defaultSendMailbox = sendableMailboxes.find((mailbox) => mailbox.id === overview.membership.ownMailboxId) || sendableMailboxes[0]
  const canSendFromInboxView = mailboxId === ALL_MAILBOXES && sendableMailboxes.length > 0
  const canCompose = canSend || canSendFromInboxView
  const canOrganize = currentMailboxPermission?.canManageInbox === true
  const canManageCampaignApplications = overview.membership.permissions.canManageCampaignApplications === true
  const canManageCategories = ["owner", "admin"].includes(overview.membership.role)
  const selectedCategory = categories.find((category) => category.id === categoryFilterId)
  const activeQuickFilter = categoryFilterId ? "all" : filter

  function compose() {
    setError(""); setComposeTo(""); setComposeName(""); setComposeSubject(""); setComposeText(""); setComposeFormId(""); setComposeIdempotencyKey(""); setComposeMailboxId(currentMailbox?.id || defaultSendMailbox?.id || ""); setComposeOpen(true); setMobileNavOpen(false)
  }
  function openConversation(conversation: BusinessConversation) {
    setSelectedId(conversation.id); setPane("detail"); setError(""); setReplyText(""); setReplyFormId(""); setReplyIdempotencyKey(""); setMobileNavOpen(false)
  }
  function selectMailbox(nextMailboxId: string, mobile = false) {
    setMailboxId(nextMailboxId); setPage(1); setSelectedId(""); setDetail(null); setSelectedIds(new Set()); setPane("list"); setMailboxSelectorOpen(false)
    if (mobile) setMobileNavOpen(false)
  }
  function insertFormVariable(target: "compose" | "reply") {
    const formId = target === "compose" ? composeFormId : replyFormId
    if (!formId) return
    if (target === "compose") { setComposeText((value) => `${value}${value.trim() ? "\n\n" : ""}{{form_link}}`); setComposeIdempotencyKey("") }
    else { setReplyText((value) => `${value}${value.trim() ? "\n\n" : ""}{{form_link}}`); setReplyIdempotencyKey("") }
  }
  function changeFolder(value: FolderKey) {
    setFolder(value); setFilter("all"); setCategoryFilterId(""); setPage(1); setSelectedId(""); setDetail(null); setSelectedIds(new Set()); setPane("list"); setMobileNavOpen(false)
  }
  function changeQuickFilter(value: InboxFilter) {
    setFolder("inbox"); setFilter(value); setCategoryFilterId(""); setPage(1); setSelectedId(""); setDetail(null); setSelectedIds(new Set()); setPane("list"); setMobileNavOpen(false)
  }
  function changeCategoryFilter(id: string) {
    setFolder("inbox"); setFilter("all"); setCategoryFilterId(id); setPage(1); setSelectedId(""); setDetail(null); setSelectedIds(new Set()); setPane("list"); setMobileNavOpen(false)
  }
  function toggleSelected(id: string) {
    setSelectedIds((current) => { const next = new Set(current); next.has(id) ? next.delete(id) : next.add(id); return next })
  }
  function togglePageSelection() {
    const visibleIds = conversations.map((conversation) => conversation.id)
    const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.has(id))
    setSelectedIds((current) => { const next = new Set(current); visibleIds.forEach((id) => allSelected ? next.delete(id) : next.add(id)); return next })
  }

  async function sendNew(event: FormEvent) {
    event.preventDefault()
    const selectedSender = sendableMailboxes.find((mailbox) => mailbox.id === composeMailboxId)
    if (sending || !selectedSender || (!canSend && !canSendFromInboxView)) return
    setSending(true); setError("")
    try {
      const idempotencyKey = composeIdempotencyKey || makeIdempotencyKey()
      setComposeIdempotencyKey(idempotencyKey)
      const result = await sendBusinessEmail({ mailboxId: selectedSender.id, to: composeTo, contactName: composeName, subject: composeSubject, text: composeText, idempotencyKey, formId: composeFormId || undefined })
      setFolder("inbox"); setFilter("all"); setCategoryFilterId(""); setPage(1); setSelectedId(result.conversationId); setPane("detail"); setComposeOpen(false)
      setComposeTo(""); setComposeName(""); setComposeSubject(""); setComposeText(""); setComposeFormId(""); setComposeIdempotencyKey("")
      const refreshed = await listBusinessConversations({ ...options, page: 1 })
      setConversations(refreshed.data); setTotal(refreshed.total); setPages(refreshed.pages); setCounts(refreshed.counts || counts)
    } catch (cause: any) { setError(cause?.detail || cause?.message || "Could not send this email.") }
    finally { setSending(false) }
  }

  async function reply(event: FormEvent) {
    event.preventDefault()
    if (!detail || !replyText.trim() || sending || !canSend) return
    setSending(true); setError("")
    try {
      const idempotencyKey = replyIdempotencyKey || makeIdempotencyKey()
      setReplyIdempotencyKey(idempotencyKey)
      const result = await replyBusinessConversation(detail.conversation.id, { text: replyText, idempotencyKey, formId: replyFormId || undefined })
      setReplyText(""); setReplyFormId(""); setReplyIdempotencyKey("")
      const refreshed = await getBusinessConversation(detail.conversation.id)
      setDetail(refreshed); setConversations((items) => items.map((item) => item.id === result.conversationId ? { ...item, ...refreshed.conversation } : item))
    } catch (cause: any) { setError(cause?.detail || cause?.message || "Could not send your reply.") }
    finally { setSending(false) }
  }

  async function decideCampaign(applicationId: string, status: "accepted" | "declined") {
    if (!detail || !canManageCampaignApplications || campaignDecisionId) return
    setCampaignDecisionId(applicationId); setCampaignNotice(""); setError("")
    try {
      const result = await decideBusinessCampaignApplication(applicationId, status)
      const refreshed = await getBusinessConversation(detail.conversation.id)
      setDetail(refreshed)
      setConversations((items) => items.map((item) => item.id === refreshed.conversation.id ? { ...item, ...refreshed.conversation } : item))
      setCampaignNotice(result.notificationSent
        ? `Application ${status}. The creator was notified in their WeCollab inbox.`
        : `Application ${status}. The status was saved, but the creator notification could not be delivered.`)
    } catch (cause: any) {
      setError(cause?.detail || cause?.message || "Could not update this campaign application.")
    } finally { setCampaignDecisionId("") }
  }

  async function downloadAttachment(messageId: string, index: number) {
    try {
      const result = await downloadBusinessMessageAttachment(messageId, index)
      const url = URL.createObjectURL(result.blob)
      const link = document.createElement("a")
      link.href = url
      link.download = result.filename
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (cause: any) {
      setError(cause?.message || "Could not download this attachment.")
    }
  }

  async function updateSelected(patch: { status?: "open" | "archived" | "trash"; categoryId?: string | null }) {
    if (!detail) return
    try {
      const result = await updateBusinessConversation(detail.conversation.id, patch)
      if (patch.status && patch.status !== folder && folder !== "all") {
        setConversations((items) => items.filter((item) => item.id !== detail.conversation.id)); setSelectedId(""); setDetail(null); setPane("list"); setTotal((value) => Math.max(0, value - 1))
      } else {
        setDetail((current) => current ? { ...current, conversation: result.conversation } : current)
        setConversations((items) => items.map((item) => item.id === result.conversation.id ? result.conversation : item))
      }
    } catch (cause: any) { setError(cause?.message || "Could not update this conversation.") }
  }

  async function assignCategory(conversation: BusinessConversation, categoryId: string | null) {
    try {
      const result = await updateBusinessConversation(conversation.id, { categoryId })
      setConversations((items) => items.map((item) => item.id === conversation.id ? result.conversation : item))
      setDetail((current) => current?.conversation.id === conversation.id ? { ...current, conversation: result.conversation } : current)
    } catch (cause: any) { setError(cause?.message || "Could not update the category.") }
  }

  async function runBulk(action: "archive" | "trash" | "restore" | "category", categoryId?: string | null) {
    const ids = [...selectedIds]
    if (!ids.length || bulkBusy) return
    setBulkBusy(true)
    try {
      await bulkUpdateBusinessConversations({ ids, action, ...(action === "category" ? { categoryId } : {}) })
      if (action === "category") {
        setConversations((items) => items.map((item) => ids.includes(item.id) ? { ...item, categoryId: categoryId ?? null } : item))
        setDetail((current) => current && ids.includes(current.conversation.id) ? { ...current, conversation: { ...current.conversation, categoryId: categoryId ?? null } } : current)
      } else if (selectedId && ids.includes(selectedId)) { setSelectedId(""); setDetail(null); setPane("list") }
      setSelectedIds(new Set())
      await loadList(false)
    } catch (cause: any) { setError(cause?.message || "Could not update selected conversations.") }
    finally { setBulkBusy(false) }
  }

  function openCategoryEditor(category?: BusinessInboxCategory) {
    if (!canManageCategories) return
    setCategoryError("")
    setCategoryDraft(category ? { id: category.id, name: category.name, color: category.color, icon: CATEGORY_ICONS.some((item) => item.id === category.icon) ? category.icon : "tag" } : { name: "", color: CATEGORY_COLORS[0], icon: "tag" })
  }
  async function saveCategory(event: FormEvent) {
    event.preventDefault()
    if (!categoryDraft || categoryBusy) return
    setCategoryBusy(true); setCategoryError("")
    try {
      const payload = { name: categoryDraft.name.trim(), color: categoryDraft.color, icon: categoryDraft.icon }
      const result = categoryDraft.id ? await updateBusinessInboxCategory(categoryDraft.id, payload) : await createBusinessInboxCategory(payload)
      setCategories((current) => [...current.filter((item) => item.id !== result.category.id), result.category].sort((a, b) => a.name.localeCompare(b.name)))
      setCategoryDraft(null)
    } catch (cause: any) { setCategoryError(cause?.message || "Could not save this category.") }
    finally { setCategoryBusy(false) }
  }
  async function confirmDeleteCategory() {
    if (!deleteCategoryTarget || categoryBusy) return
    setCategoryBusy(true); setCategoryError("")
    try {
      await deleteBusinessInboxCategory(deleteCategoryTarget.id)
      setCategories((current) => current.filter((category) => category.id !== deleteCategoryTarget.id))
      setConversations((current) => current.map((item) => item.categoryId === deleteCategoryTarget.id ? { ...item, categoryId: null } : item))
      setDetail((current) => current?.conversation.categoryId === deleteCategoryTarget.id ? { ...current, conversation: { ...current.conversation, categoryId: null } } : current)
      if (categoryFilterId === deleteCategoryTarget.id) { setCategoryFilterId(""); setPage(1) }
      setDeleteCategoryTarget(null)
    } catch (cause: any) { setCategoryError(cause?.message || "Could not delete this category.") }
    finally { setCategoryBusy(false) }
  }
  async function confirmEmptyTrash() {
    if (emptyTrashBusy) return
    setEmptyTrashBusy(true)
    try { await emptyBusinessInboxTrash(); setEmptyTrashOpen(false); setSelectedIds(new Set()); setSelectedId(""); setDetail(null); await loadList(false) }
    catch (cause: any) { setError(cause?.message || "Could not empty the trash.") }
    finally { setEmptyTrashBusy(false) }
  }

  function renderNavigation(mobile = false) {
    return <div className="relative flex h-full min-h-0 flex-col px-2 pt-3">
      <div data-business-mailbox-selector className="relative z-20 mb-1">
        <button type="button" onClick={() => setMailboxSelectorOpen((open) => !open)} aria-expanded={mailboxSelectorOpen} aria-label="Choose a mailbox" className={`flex min-h-11 w-full items-center gap-2 rounded-xl border px-2.5 py-2 text-left transition ${mailboxSelectorOpen ? "border-[#d9d0eb] bg-[#faf8fd]" : "border-transparent hover:border-[#eeeaf5] hover:bg-[#faf9fc]"}`}>
          <span className="relative flex h-7 w-7 shrink-0 items-center justify-center text-[#4b3d91]"><Mail size={15}/>{currentMailboxUnreadCount > 0 && <span aria-label={`${currentMailboxUnreadCount} unread messages${mailboxId === ALL_MAILBOXES ? " across all mailboxes" : " in selected mailbox"}`} className="absolute -left-1 -top-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full gradient-brand px-1 text-[8px] font-bold leading-none tabular-nums text-white ring-2 ring-white">{currentMailboxUnreadCount > 99 ? "99+" : currentMailboxUnreadCount}</span>}</span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center justify-between gap-2 text-[9px] font-bold uppercase tracking-wider text-[#98a2b3]">Mailboxes <span className="normal-case tracking-normal">{mailboxes.length}</span></span>
            <span className="mt-1 flex min-w-0 items-center gap-1.5 text-[#4b3d91]"><span className="min-w-0 flex-1"><span className="block truncate text-[10px] font-semibold">{mailboxId === ALL_MAILBOXES ? "All mailboxes" : cleanMailboxDisplayName(currentMailbox?.displayName) || currentMailbox?.localPart || "Choose a mailbox"}</span>{mailboxId === ALL_MAILBOXES ? <span className="block truncate text-[9px] font-normal text-[#8d869a]">All accessible inboxes</span> : currentMailbox && <span className="block truncate text-[9px] font-normal text-[#8d869a]">{currentMailbox.address}</span>}</span></span>
          </span>
          <ChevronDown size={14} className={`shrink-0 text-[#83789c] transition-transform ${mailboxSelectorOpen ? "rotate-180" : ""}`} />
        </button>
        {mailboxSelectorOpen && <div className={`${mobile ? "relative mt-1 max-h-[38dvh]" : "absolute left-0 top-full z-50 mt-1 max-h-[min(60vh,28rem)] w-[360px]"} space-y-0.5 overflow-y-auto overscroll-contain rounded-xl border border-[#eeeaf5] bg-white p-1 shadow-xl`}>
          <button type="button" onClick={() => selectMailbox(ALL_MAILBOXES, mobile)} className={`flex ${mobile ? "min-h-14" : "min-h-12"} w-full items-center gap-2 rounded-lg px-2 py-2 text-left transition ${mailboxId === ALL_MAILBOXES ? "bg-[#f0edff] text-[#4b3d91]" : "text-[#64748b] hover:bg-[#f8f9fb] hover:text-[#2f2b54]"}`}>
            <span className="relative flex h-8 w-8 shrink-0 items-center justify-center"><Mail size={13}/>{totalUnreadAcrossMailboxes > 0 && <span aria-label={`${totalUnreadAcrossMailboxes} unread across all mailboxes`} className="absolute -left-1 -top-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full gradient-brand px-1 text-[8px] font-bold leading-none tabular-nums text-white ring-2 ring-white">{totalUnreadAcrossMailboxes > 99 ? "99+" : totalUnreadAcrossMailboxes}</span>}</span>
            <span className="min-w-0 flex-1"><span className="block text-[10px] font-semibold">All mailboxes</span><span className="block text-[9px] font-normal opacity-70">All accessible inboxes</span></span>
            <span className="ml-auto flex shrink-0 items-center gap-1.5">{mailboxId === ALL_MAILBOXES && <Check size={13} className="text-[#5e51a8]" />}</span>
          </button>
          {mailboxes.map((mailbox) => { const unreadCount = inboxUnreadByMailbox[mailbox.id] || 0; return <button type="button" key={mailbox.id} title={mailbox.address} onClick={() => selectMailbox(mailbox.id, mobile)} className={`flex ${mobile ? "min-h-14" : "min-h-12"} w-full items-center gap-2 rounded-lg px-2 py-2 text-left transition ${mailbox.id === mailboxId ? "bg-[#f0edff] text-[#4b3d91]" : "text-[#64748b] hover:bg-[#f8f9fb] hover:text-[#2f2b54]"}`}>
            <span className="relative flex h-8 w-8 shrink-0 items-center justify-center"><Mail size={13}/>{unreadCount > 0 && <span aria-label={`${unreadCount} unread messages`} className="absolute -left-1 -top-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full gradient-brand px-1 text-[8px] font-bold leading-none tabular-nums text-white ring-2 ring-white">{unreadCount > 99 ? "99+" : unreadCount}</span>}</span>
            <span className="min-w-0 flex-1"><span className="block whitespace-normal break-words text-[10px] font-semibold">{cleanMailboxDisplayName(mailbox.displayName) || mailbox.localPart}{mailbox.isActive ? "" : " · inactive"}</span><span className="[overflow-wrap:anywhere] block text-[9px] font-normal leading-4 opacity-70">{mailbox.address}</span></span>
            <span className="ml-auto flex shrink-0 items-center gap-1.5">{mailbox.id === mailboxId && <Check size={13} className="text-[#5e51a8]" />}</span>
          </button>})}
          {!mailboxes.length && <p className="px-2 py-2 text-[10px] text-[#98a2b3]">No mailboxes available.</p>}
        </div>}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto pb-5">
      <div className="mb-1.5 mt-5 px-2 text-[9px] font-bold uppercase tracking-wider text-[#98a2b3]">Mailbox</div>
      <div className="flex flex-col gap-1">{QUICK_FILTERS.map(({ id, label, icon: Icon }) => <button type="button" key={id} onClick={() => changeQuickFilter(id)} className={`flex h-8 w-full items-center gap-2 rounded-lg px-2 text-left text-[11px] font-semibold transition ${folder === "inbox" && activeQuickFilter === id ? "bg-[#f0edff] text-[#4b3d91]" : "text-[#64748b] hover:bg-[#f8f9fb] hover:text-[#2f2b54]"}`}><Icon size={15} className="shrink-0" /><span className="min-w-0 flex-1">{label}</span>{id === "all" && folder === "inbox" && <span className="text-[9px] tabular-nums text-[#98a2b3]">{counts.inbox}</span>}</button>)}</div>
      <div className="mb-1.5 mt-5 flex items-center justify-between px-2"><p className="text-[9px] font-bold uppercase tracking-wider text-[#98a2b3]">Categories</p>{canManageCategories && <button type="button" onClick={() => openCategoryEditor()} aria-label="Create category" title="Create category" className="flex h-5 w-5 items-center justify-center rounded text-[#98a2b3] hover:bg-[#f0edff] hover:text-[#5e51a8]"><Plus size={13} /></button>}</div>
      <div className="flex flex-col gap-1">{categories.map((category) => <div key={category.id} className="group flex min-w-0 items-center gap-0.5">
        <button type="button" onClick={() => changeCategoryFilter(category.id)} className={`flex h-8 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 text-left text-[11px] font-semibold transition ${categoryFilterId === category.id && folder === "inbox" ? "bg-[#f0edff] text-[#4b3d91]" : "text-[#64748b] hover:bg-[#f8f9fb] hover:text-[#2f2b54]"}`}><CategoryGlyph icon={category.icon} color={category.color} size={14} className="shrink-0" /><span className="truncate">{category.name}</span><span className="ml-auto text-[9px] tabular-nums text-[#98a2b3]">{counts.categories[category.id] || ""}</span></button>
        {canManageCategories && <><button type="button" onClick={() => openCategoryEditor(category)} aria-label={`Edit ${category.name}`} title="Edit category" className="flex h-7 w-5 shrink-0 items-center justify-center rounded text-[#b7bec9] opacity-0 transition hover:bg-[#f0edff] hover:text-[#5e51a8] group-hover:opacity-100 focus:opacity-100"><Pencil size={11} /></button>{category.isSystem ? <span title="Default team category — cannot be deleted" aria-label="Default category, protected from deletion" className="flex h-7 w-5 shrink-0 items-center justify-center text-[#98a2b3]"><LockKeyhole size={11} /></span> : <button type="button" onClick={() => { setCategoryError(""); setDeleteCategoryTarget(category) }} aria-label={`Delete ${category.name}`} title="Delete category" className="flex h-7 w-5 shrink-0 items-center justify-center rounded text-[#b7bec9] opacity-0 transition hover:bg-red-50 hover:text-red-500 group-hover:opacity-100 focus:opacity-100"><X size={12} /></button>}</>}
      </div>)}{!categories.length && <p className="px-2 py-1 text-[10px] text-[#98a2b3]">No categories yet</p>}</div>
      <div className="mb-1.5 mt-5 px-2 text-[9px] font-bold uppercase tracking-wider text-[#98a2b3]">Other</div>
      {[{ id: "archive" as const, label: "Archived", icon: Archive, count: counts.archive }, { id: "trash" as const, label: "Trash", icon: Trash2, count: counts.trash }].map(({ id, label, icon: Icon, count }) => <button type="button" key={id} onClick={() => changeFolder(id)} className={`mb-1 flex h-8 w-full items-center gap-2 rounded-lg px-2 text-left text-[11px] font-semibold transition ${folder === id ? "bg-[#f0edff] text-[#4b3d91]" : "text-[#64748b] hover:bg-[#f8f9fb] hover:text-[#2f2b54]"}`}><Icon size={15} className="shrink-0" /><span className="flex-1">{label}</span><span className="text-[9px] tabular-nums text-[#98a2b3]">{count || ""}</span></button>)}
      {folder === "trash" && canOrganize && <button type="button" onClick={() => setEmptyTrashOpen(true)} disabled={!counts.trash || emptyTrashBusy} className="mt-1 flex h-8 w-full items-center gap-2 rounded-lg px-2 text-left text-[11px] font-semibold text-red-600 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40"><Trash2 size={13} /> Empty trash</button>}
      </div>
    </div>
  }

  const headerHidden = pane !== "list"
  const filterTitle = selectedCategory ? selectedCategory.name : QUICK_FILTERS.find((item) => item.id === filter)?.label || "All mail"
  const allVisibleSelected = conversations.length > 0 && conversations.every((item) => selectedIds.has(item.id))

  return <main className="app-canvas relative flex h-full min-h-0 w-full flex-col overflow-hidden">
    <header className={`${headerHidden ? "hidden lg:flex" : "flex"} shrink-0 flex-col gap-3 border-b border-[#e6e8ec] bg-white px-4 pb-3 pt-6 lg:flex-row lg:items-center lg:gap-3 lg:px-8 lg:pb-3 lg:pt-7`}>
      <div className="flex w-full min-w-0 items-center gap-2 lg:flex-1">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <button type="button" onClick={() => setMobileNavOpen(true)} aria-label="Open business mailboxes and folders" className="-ml-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#64748b] hover:bg-[#f0f2f6] lg:hidden"><Menu size={17} /></button>
        <Inbox size={18} className="shrink-0 text-[#5e51a8]" />
        <div className="min-w-0"><div className="flex items-center gap-2"><span className="text-sm font-bold text-[#2f2b54]">Business Inbox</span></div><p className="mt-0.5 hidden text-[10px] text-[#64748b] lg:block">{mailboxId === ALL_MAILBOXES ? "All accessible mailboxes" : currentMailbox?.address || "No business address"}{currentMailbox?.isActive === false ? " · History only" : ""}</p></div>
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-2">
        <span className="hidden text-[10px] text-[#64748b] sm:inline">{total.toLocaleString()} conversations</span>
        <button type="button" aria-label="Refresh inbox" title="Refresh inbox" disabled={loadingList} onClick={() => void loadList()} className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#e6e8ec] bg-white text-[#64748b] transition hover:bg-[#f8f9fb] hover:text-[#2f2b54] disabled:opacity-50"><RefreshCw size={14} className={loadingList ? "animate-spin" : ""} /></button>
        {canCompose && <button type="button" onClick={compose} className="inline-flex h-9 items-center gap-1.5 rounded-xl gradient-brand px-3.5 text-[11px] font-bold text-white shadow-sm transition hover:opacity-90"><Plus size={14} /> New email</button>}
      </div>
      </div>
      <div data-business-mailbox-selector className="relative z-20 w-full lg:hidden">
        <button type="button" onClick={() => setMailboxSelectorOpen((open) => !open)} aria-expanded={mailboxSelectorOpen} aria-label="Choose a mailbox" className={`flex min-h-14 w-full items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition ${mailboxSelectorOpen ? "border-[#d9d0eb] bg-[#faf8fd]" : "border-[#eeeaf5] bg-[#fbfaff] hover:bg-white"}`}>
          <span className="relative flex h-8 w-8 shrink-0 items-center justify-center text-[#4b3d91]"><Mail size={15}/>{currentMailboxUnreadCount > 0 && <span aria-label={`${currentMailboxUnreadCount} unread messages in selected mailbox`} className="absolute -left-1 -top-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full gradient-brand px-1 text-[8px] font-bold leading-none tabular-nums text-white ring-2 ring-white">{currentMailboxUnreadCount > 99 ? "99+" : currentMailboxUnreadCount}</span>}</span>
          <span className="min-w-0 flex-1"><span className="block text-[9px] font-bold uppercase tracking-wider text-[#98a2b3]">Mailbox · {mailboxes.length}</span><span className="mt-0.5 block text-[10px] font-semibold text-[#4b3d91]">{mailboxId === ALL_MAILBOXES ? "All mailboxes" : cleanMailboxDisplayName(currentMailbox?.displayName) || currentMailbox?.localPart || "Choose a mailbox"}</span>{mailboxId === ALL_MAILBOXES ? <span className="mt-0.5 block text-[10px] leading-4 text-[#8d869a]">All accessible inboxes</span> : currentMailbox && <span className="[overflow-wrap:anywhere] mt-0.5 block text-[10px] leading-4 text-[#8d869a]">{currentMailbox.address}</span>}</span>
          <ChevronDown size={15} className={`shrink-0 text-[#83789c] transition-transform ${mailboxSelectorOpen ? "rotate-180" : ""}`} />
        </button>
        {mailboxSelectorOpen && <div className="absolute left-0 right-0 top-full z-50 mt-1 max-h-[42dvh] space-y-0.5 overflow-y-auto overscroll-contain rounded-xl border border-[#eeeaf5] bg-white p-1 shadow-xl">
          <button type="button" onClick={() => selectMailbox(ALL_MAILBOXES)} className={`flex min-h-14 w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left transition ${mailboxId === ALL_MAILBOXES ? "bg-[#f0edff] text-[#4b3d91]" : "text-[#64748b] hover:bg-[#f8f9fb] hover:text-[#2f2b54]"}`}>
            <span className="relative flex h-8 w-8 shrink-0 items-center justify-center"><Mail size={13}/>{totalUnreadAcrossMailboxes > 0 && <span aria-label={`${totalUnreadAcrossMailboxes} unread across all mailboxes`} className="absolute -left-1 -top-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full gradient-brand px-1 text-[8px] font-bold leading-none tabular-nums text-white ring-2 ring-white">{totalUnreadAcrossMailboxes > 99 ? "99+" : totalUnreadAcrossMailboxes}</span>}</span>
            <span className="min-w-0 flex-1"><span className="block text-[10px] font-semibold">All mailboxes</span><span className="block text-[9px] font-normal opacity-70">All accessible inboxes</span></span>
            <span className="ml-auto flex shrink-0 items-center gap-1.5">{mailboxId === ALL_MAILBOXES && <Check size={13} className="text-[#5e51a8]" />}</span>
          </button>
          {mailboxes.map((mailbox) => { const unreadCount = inboxUnreadByMailbox[mailbox.id] || 0; return <button type="button" key={mailbox.id} onClick={() => selectMailbox(mailbox.id)} className={`flex min-h-14 w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left transition ${mailbox.id === mailboxId ? "bg-[#f0edff] text-[#4b3d91]" : "text-[#64748b] hover:bg-[#f8f9fb] hover:text-[#2f2b54]"}`}>
            <span className="relative flex h-8 w-8 shrink-0 items-center justify-center"><Mail size={13}/>{unreadCount > 0 && <span aria-label={`${unreadCount} unread messages`} className="absolute -left-1 -top-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full gradient-brand px-1 text-[8px] font-bold leading-none tabular-nums text-white ring-2 ring-white">{unreadCount > 99 ? "99+" : unreadCount}</span>}</span>
            <span className="min-w-0 flex-1"><span className="block whitespace-normal break-words text-[10px] font-semibold">{cleanMailboxDisplayName(mailbox.displayName) || mailbox.localPart}{mailbox.isActive ? "" : " · inactive"}</span><span className="[overflow-wrap:anywhere] block text-[10px] leading-4 opacity-70">{mailbox.address}</span></span>
            <span className="ml-auto flex shrink-0 items-center gap-1.5">{mailbox.id === mailboxId && <Check size={13} className="text-[#5e51a8]" />}</span>
          </button>})}
          {!mailboxes.length && <p className="px-2 py-2 text-[10px] text-[#98a2b3]">No mailboxes available.</p>}
        </div>}
      </div>
    </header>
    {error && <div role="alert" className="mx-3 mt-2 shrink-0 rounded-xl border border-red-100 bg-red-50 px-3 py-2 text-xs text-red-700 sm:mx-5">{error}</div>}
    <div className={`grid min-h-0 flex-1 grid-cols-1 ${pane === "list" ? "lg:grid-cols-[180px_minmax(0,1fr)]" : "lg:grid-cols-1"}`}>
      <aside className={`${pane === "list" ? "hidden lg:block" : "hidden"} min-h-0 ${mailboxSelectorOpen ? "relative z-[80]" : ""} border-r border-[#e6e8ec] bg-white`}>{renderNavigation()}</aside>

      <section className={`${pane === "list" ? "flex lg:flex-1" : "hidden"} min-h-0 min-w-0 flex-col border-r border-[#e6e8ec] bg-white`}>
        <div className={`${pane !== "list" ? "hidden lg:flex" : "flex"} shrink-0 items-center gap-2 border-b border-[#e6e8ec] px-3 py-2 sm:px-4 lg:px-3`}>
          <div className="relative min-w-0 flex-1"><Search size={13} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#98a2b3]" /><input value={search} onChange={(event) => { setSearch(event.target.value); setPage(1) }} placeholder='Search… (name, address or subject)' className="h-9 w-full rounded-full border border-[#e6e8ec] bg-[#f8f9fb] pl-8 pr-3 text-xs text-[#2f2b54] outline-none placeholder:text-[#98a2b3] focus:border-[#2f2b54]/40 focus:bg-white" /></div>
          <div className="relative shrink-0"><button type="button" onClick={() => setFilterOpen((open) => !open)} aria-label="Inbox filters and sorting" title="Filters and display options" aria-expanded={filterOpen} className={`relative flex h-9 w-9 items-center justify-center rounded-full transition ${filterOpen || sortBy !== "newest" ? "bg-[#f0edff] text-[#5e51a8]" : "text-[#64748b] hover:bg-[#f0f2f6] hover:text-[#2f2b54]"}`}><Filter size={15} />{sortBy !== "newest" && <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-[#5e51a8]" />}</button>{filterOpen && <div className="absolute right-0 top-full z-50 mt-2 w-56 rounded-xl border border-[#e6e8ec] bg-white p-3 shadow-xl"><p className="px-1 text-[9px] font-bold uppercase tracking-wider text-[#98a2b3]">Sort conversations</p><div className="mt-2 space-y-1">{([{ id: "newest", label: "Newest first" }, { id: "oldest", label: "Oldest first" }, { id: "unread", label: "Unread first" }] as const).map((option) => <button type="button" key={option.id} onClick={() => { setSortBy(option.id); setPage(1); setFilterOpen(false) }} className={`flex h-8 w-full items-center justify-between rounded-lg px-2 text-left text-[11px] font-semibold ${sortBy === option.id ? "bg-[#f0edff] text-[#4b3d91]" : "text-[#64748b] hover:bg-[#f8f9fb]"}`}>{option.label}{sortBy === option.id && <Check size={13} />}</button>)}</div><div className="mt-3 border-t border-[#f0f2f6] pt-2"><p className="px-1 text-[9px] font-bold uppercase tracking-wider text-[#98a2b3]">View</p><div className="mt-1 flex gap-1"><button type="button" onClick={() => { setDensity("cozy"); setFilterOpen(false) }} aria-label="Comfortable list" className={`flex h-8 flex-1 items-center justify-center gap-1 rounded-lg text-[10px] font-semibold ${density === "cozy" ? "bg-[#f0edff] text-[#4b3d91]" : "text-[#64748b] hover:bg-[#f8f9fb]"}`}><Rows3 size={13} /> Cozy</button><button type="button" onClick={() => { setDensity("compact"); setFilterOpen(false) }} aria-label="Compact list" className={`flex h-8 flex-1 items-center justify-center gap-1 rounded-lg text-[10px] font-semibold ${density === "compact" ? "bg-[#f0edff] text-[#4b3d91]" : "text-[#64748b] hover:bg-[#f8f9fb]"}`}><Rows4 size={13} /> Compact</button></div></div></div>}</div>
        </div>
        <div className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-[#e6e8ec] px-3 py-1.5 lg:hidden">{QUICK_FILTERS.map(({ id, label }) => <button type="button" key={id} onClick={() => changeQuickFilter(id)} className={`shrink-0 rounded-full px-3 py-1.5 text-[9px] font-bold ${activeQuickFilter === id && folder === "inbox" ? "bg-[#f0edff] text-[#4b3d91]" : "bg-[#f8f9fb] text-[#8f899e]"}`}>{label}</button>)}{selectedCategory && <button type="button" onClick={() => changeCategoryFilter(selectedCategory.id)} className="shrink-0 rounded-full bg-[#f0edff] px-3 py-1.5 text-[9px] font-bold text-[#4b3d91]">{selectedCategory.name}</button>}</div>
        {selectedIds.size > 0 && <div className="flex shrink-0 items-center gap-1 border-b border-[#e6e8ec] bg-[#f8f9fb] px-2 py-2 sm:px-3">
          <span className="min-w-0 flex-1 truncate text-[11px] font-semibold text-[#64748b]">{selectedIds.size} selected</span>
          {folder === "trash" ? <button type="button" disabled={bulkBusy} onClick={() => void runBulk("restore")} className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[10px] font-bold text-[#5e51a8] hover:bg-[#f0edff] disabled:opacity-50"><Archive size={12} /> Restore</button> : <><BulkCategoryMenu categories={categories} disabled={bulkBusy} onSelect={(id) => void runBulk("category", id)} />{folder !== "archive" && <button type="button" disabled={bulkBusy} onClick={() => void runBulk("archive")} className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[10px] font-bold text-[#5e51a8] hover:bg-[#f0edff] disabled:opacity-50"><Archive size={12} /> Archive</button>}<button type="button" disabled={bulkBusy} onClick={() => void runBulk("trash")} className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[10px] font-bold text-red-600 hover:bg-red-50 disabled:opacity-50"><Trash2 size={12} /> Delete</button></>}
        </div>}

        <div className="min-h-0 flex-1 overflow-y-auto px-2 sm:px-4 lg:px-3">
          {loadingList ? <div className="space-y-2 p-3 sm:p-4">{[1, 2, 3, 4].map((item) => <div key={item} className="animate-pulse rounded-xl border border-[#f0edf4] p-4"><div className="h-3 w-1/2 rounded bg-[#f0edf4]" /><div className="mt-2 h-2 w-4/5 rounded bg-[#f4f1f7]" /><div className="mt-2 h-2 w-3/5 rounded bg-[#f4f1f7]" /></div>)}</div>
            : conversations.length === 0 ? <div className="flex min-h-64 flex-col items-center justify-center px-5 text-center"><Inbox size={28} className="text-[#98a2b3]" /><p className="mt-2 text-sm text-[#64748b]">{search || filter !== "all" || categoryFilterId ? "No matching conversations." : folder === "archive" ? "No archived conversations." : folder === "trash" ? "Trash is empty." : "No conversations yet."}</p><p className="mt-1 max-w-xs text-[11px] leading-5 text-[#9a94a7]">{search ? "Try another name, email address or subject." : mailboxId === ALL_MAILBOXES ? "Messages sent to any accessible business address will appear here." : "Messages sent to this business address will appear here."}</p></div>
              : <>
                <div className="flex h-9 items-center gap-2 border-b border-[#e6e8ec] px-2 text-[10px] text-[#98a2b3]">{canOrganize && <input type="checkbox" checked={allVisibleSelected} onChange={togglePageSelection} aria-label="Select all conversations on this page" className="h-[17px] w-[17px] accent-[#5e51a8]" />}<span>{filterTitle}</span><span className="ml-auto">{total.toLocaleString()} conversations</span></div>
                {conversations.map((conversation) => {
                  const unread = conversation.unreadCount > 0
                  const compact = density === "compact"
                  const conversationMailbox = mailboxes.find((mailbox) => mailbox.id === conversation.mailboxId)
                  return <div key={conversation.id} className={`group flex w-full items-start border-b transition hover:bg-[#f0f2f6] ${compact ? "border-[#f0f2f6]" : "border-[#e6e8ec]"} ${selectedId === conversation.id || selectedIds.has(conversation.id) ? "bg-[#f0f2f6]" : "bg-white"}`}>
                    {canOrganize && <input type="checkbox" checked={selectedIds.has(conversation.id)} onChange={() => toggleSelected(conversation.id)} onClick={(event) => event.stopPropagation()} aria-label={`Select ${conversation.contactName || conversation.contactEmail}`} className={`ml-2 h-[18px] w-[18px] shrink-0 accent-[#5e51a8] ${compact ? "mt-[10px]" : "mt-[13px] lg:mt-[17px]"}`} />}
                    <button type="button" onClick={() => openConversation(conversation)} className={`flex min-w-0 flex-1 gap-2 text-left ${compact ? "items-center py-2 pr-1" : "items-start px-2 py-2 lg:px-3 lg:py-2.5"}`}>
                      <span className={`relative flex h-7 w-7 shrink-0 items-center justify-center overflow-visible rounded-full text-[11px] font-bold text-white ${conversation.contactPhotoUrl ? "bg-white" : conversation.lastDirection === "inbound" ? "bg-gradient-to-br from-[#e6a84a] to-[#bf2d99]" : "bg-gradient-to-br from-[#8478b6] to-[#5e51a8]"}`}>{conversation.contactPhotoUrl ? <img src={toPublicUrl(conversation.contactPhotoUrl)} alt="" className="h-full w-full rounded-full object-cover" /> : (conversation.contactName || conversation.contactEmail).slice(0, 1).toUpperCase()}{unread && <span className="absolute -right-1 -top-1 flex min-h-4 min-w-4 items-center justify-center rounded-full gradient-brand px-1 text-[9px] font-bold text-white ring-2 ring-white">{conversation.unreadCount}</span>}</span>
                      {compact ? <><span className="min-w-0 flex-1"><span className={`block truncate text-xs ${unread ? "font-bold text-[#2f2b54]" : "font-semibold text-[#2f2b54]"}`}>{conversation.contactName || conversation.contactEmail}</span>{mailboxId === ALL_MAILBOXES && <span className="block truncate text-[9px] font-medium text-[#8f83b4]">{cleanMailboxDisplayName(conversationMailbox?.displayName) || conversationMailbox?.address || "Mailbox"}</span>}</span><span className="min-w-0 flex-1 truncate text-[11px] text-[#64748b]">{conversation.lastDirection === "outbound" ? "You: " : ""}{conversation.lastPreview || conversation.subject}</span><span className="w-9 shrink-0 text-right text-[10px] tabular-nums text-[#98a2b3]">{dateLabel(conversation.lastMessageAt)}</span></>
                        : <><div className="min-w-0 flex-1"><div className="flex min-w-0 items-center gap-2"><div className="flex min-w-0 flex-1 items-center gap-1.5"><span className={`truncate text-[13px] ${unread ? "font-bold text-[#2f2b54]" : "font-semibold text-[#2f2b54]"}`}>{conversation.contactName || conversation.contactEmail}</span>{conversation.contactName && <span className="hidden truncate font-mono text-[10px] text-[#6f6aa1] lg:inline">{conversation.contactEmail}</span>}</div><span className={`shrink-0 whitespace-nowrap text-[10px] tabular-nums ${unread ? "font-bold text-[#bf2d99]" : "text-[#98a2b3]"}`}>{dateLabel(conversation.lastMessageAt)}</span></div><div className={`mt-0.5 truncate text-[13px] ${unread ? "font-bold text-[#2f2b54]" : "font-semibold text-[#2f2b54]"}`}>{conversation.subject || <span className="font-normal italic text-[#98a2b3]">(no subject)</span>}</div>{conversation.lastPreview.trim() && <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-[#64748b]">{conversation.lastDirection === "outbound" ? "You: " : ""}{conversation.lastPreview}</p>}<div className="mt-1 flex items-center gap-2">{conversation.lastDirection === "inbound" ? <span className="inline-flex items-center gap-1 text-[9px] font-semibold text-[#bf2d99]"><Inbox size={10} /> Received</span> : <span className="inline-flex items-center gap-1 text-[9px] font-semibold text-[#5e51a8]"><Send size={10} /> Sent</span>}{mailboxId === ALL_MAILBOXES && <span className="inline-flex min-w-0 items-center gap-1 truncate text-[9px] font-medium text-[#8f83b4]"><Mail size={9} className="shrink-0" />{cleanMailboxDisplayName(conversationMailbox?.displayName) || conversationMailbox?.address || "Mailbox"}</span>}</div></div></>}
                    </button>
                    <div className={`flex shrink-0 items-center ${compact ? "self-center" : "self-start pt-1.5 lg:pt-2"}`}>{canOrganize ? <CategoryMenu categories={categories} currentId={conversation.categoryId} onSelect={(id) => void assignCategory(conversation, id)} onCreate={() => openCategoryEditor()} /> : conversation.categoryId && <span className="flex h-8 w-8 items-center justify-center"><CategoryGlyph icon={categories.find((item) => item.id === conversation.categoryId)?.icon} color={categories.find((item) => item.id === conversation.categoryId)?.color} size={15} /></span>}</div>
                  </div>
                })}
              </>}
        </div>
        {!loadingList && pages > 1 && <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-[#e6e8ec] px-2 py-3 sm:px-3"><span className="text-[11px] text-[#64748b]">Page {page} of {pages} · {total.toLocaleString()} conversations</span><nav aria-label="Inbox pages" className="flex items-center gap-1"><button type="button" onClick={() => setPage((value) => value - 1)} disabled={page === 1 || loadingList} className="rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-[#5e51a8] hover:bg-[#f0edff] disabled:cursor-not-allowed disabled:opacity-40">Previous</button><button type="button" onClick={() => setPage((value) => value + 1)} disabled={page === pages || loadingList} className="rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-[#5e51a8] hover:bg-[#f0edff] disabled:cursor-not-allowed disabled:opacity-40">Next</button></nav></div>}
      </section>

      <section className={`${pane === "detail" ? "flex" : "hidden"} min-h-0 min-w-0 flex-col overflow-hidden bg-[#f8f9fb]`}>
        {loadingDetail || !detail ? <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-6 text-center"><div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-[#897ea9] shadow-sm"><Mail size={20} /></div><div className="mt-4 text-sm font-bold text-[#4b4564]">Select an email</div><p className="mt-1 max-w-xs text-xs leading-5 text-[#9690a4]">Choose a conversation from the list to read and reply.</p></div>
            : <><div className="flex shrink-0 items-center justify-between gap-3 border-b border-[#e6e8ec] bg-white px-4 py-2.5 lg:px-6"><div className="flex min-w-0 flex-1 items-center gap-3"><button type="button" onClick={() => { setPane("list"); setSelectedId(""); setDetail(null) }} aria-label="Back to inbox" title="Back to inbox" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#64748b] transition hover:bg-[#f0f2f6]"><ArrowLeft size={17} /></button><span className={`flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full text-xs font-bold text-white ${detail.conversation.contactPhotoUrl ? "bg-white" : detail.conversation.lastDirection === "inbound" ? "bg-gradient-to-br from-[#e6a84a] to-[#bf2d99]" : "bg-gradient-to-br from-[#8478b6] to-[#5e51a8]"}`}>{detail.conversation.contactPhotoUrl ? <img src={toPublicUrl(detail.conversation.contactPhotoUrl)} alt="" className="h-full w-full object-cover" /> : (detail.conversation.contactName || detail.conversation.contactEmail).slice(0, 1).toUpperCase()}</span><div className="min-w-0"><div className="truncate text-[13px] font-bold leading-tight text-[#2f2b54]">{detail.conversation.contactName || detail.conversation.contactEmail}</div><div className="truncate font-mono text-[11px] leading-tight text-[#6f6aa1]">{detail.conversation.contactEmail}</div><div className="mt-0.5 truncate text-[10px] text-[#98a2b3]">to {currentMailbox?.address || "business inbox"}</div></div></div><div className="flex shrink-0 items-center gap-1"><CategoryMenu categories={categories} currentId={detail.conversation.categoryId} disabled={!canOrganize} onSelect={(id) => void updateSelected({ categoryId: id })} onCreate={() => openCategoryEditor()} />{detail.conversation.status === "trash" ? <button type="button" disabled={!canOrganize} onClick={() => void updateSelected({ status: "open" })} aria-label="Restore conversation" title="Restore conversation" className="flex h-8 w-8 items-center justify-center rounded-lg text-[#8c8699] transition hover:bg-[#f6f3f9]"><Archive size={15} /></button> : <button type="button" disabled={!canOrganize} onClick={() => void updateSelected({ status: detail.conversation.status === "archived" ? "open" : "archived" })} aria-label={detail.conversation.status === "archived" ? "Move to inbox" : "Archive conversation"} title={detail.conversation.status === "archived" ? "Move to inbox" : "Archive conversation"} className="flex h-8 w-8 items-center justify-center rounded-lg text-[#8c8699] transition hover:bg-[#f6f3f9]"><Archive size={15} /></button>}{detail.conversation.status !== "trash" && <button type="button" disabled={!canOrganize} onClick={() => void updateSelected({ status: "trash" })} aria-label="Move to trash" title="Move to trash" className="flex h-8 w-8 items-center justify-center rounded-lg text-[#8c8699] transition hover:bg-red-50 hover:text-red-600"><Trash2 size={15} /></button>}</div></div>
              <div ref={conversationScrollRef} className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 lg:px-6">
                <header className="px-1"><h1 className="text-lg font-bold leading-tight text-[#2f2b54] sm:text-xl">{detail.conversation.subject || "(no subject)"}</h1></header>
                {detail.messages.map((message, index) => <article key={message.id} className="w-full overflow-hidden rounded-2xl border border-[#e6e8ec] bg-white shadow-sm">
                  <div ref={index === detail.messages.length - 1 ? latestBusinessMessageRef : undefined} className="flex flex-wrap items-center justify-between gap-2 border-b border-[#f0f2f6] px-4 py-2.5 text-[10px]"><div className="min-w-0"><span className={`font-bold uppercase tracking-wider ${message.direction === "outbound" ? "text-[#5e51a8]" : "text-[#bf2d99]"}`}>{message.direction === "outbound" ? "Sent" : "Received"}</span><span className="mx-2 text-[#98a2b3]">·</span><span className="text-[#64748b]">{formatMessageDate(message.sentAt)}</span></div><span className="text-[10px] capitalize text-[#aaa4b8]">{message.status}</span></div>
                  <div className="px-4 py-4">{message.html ? <div className="overflow-hidden rounded-xl border border-[#f0edf4] bg-white"><AutoHeightBusinessEmail key={message.id} title={`Email from ${message.fromName || message.fromAddress}`} html={message.html} /></div> : <div className="whitespace-pre-wrap text-[13px] leading-relaxed text-[#2f2b54]">{message.text}</div>}</div>
                  {!!message.attachments?.length && <div className="flex flex-wrap gap-2 border-t border-[#f0f2f6] px-4 py-3">{message.attachments.map((attachment, index) => <button key={`${attachment.filename}-${index}`} type="button" disabled={!attachment.downloadable} onClick={() => void downloadAttachment(message.id, attachment.downloadIndex ?? index)} className="inline-flex max-w-full items-center gap-2 rounded-xl border border-[#e6e8ec] px-3 py-2 text-[11px] font-semibold text-[#5e51a8] hover:bg-[#f7f3ff] disabled:opacity-40"><Paperclip size={13} /><span className="max-w-48 truncate">{attachment.filename}</span><span className="text-[#98a2b3]">{attachment.size ? `${Math.ceil(attachment.size / 1024)} KB` : ""}</span><Download size={13} /></button>)}</div>}
                  {detail.conversation.campaignApplications?.filter((application) => application.notificationDeliveryId
                    ? application.notificationDeliveryId === message.internalDeliveryId
                    : message.direction === "inbound" && message.subject === `Campaign application: ${application.campaignTitle}`
                  ).map((application) => <section key={application.id} aria-label={`Campaign application: ${application.campaignTitle}`} className="border-t border-[#e6e0f0] bg-gradient-to-br from-[#fbf9ff] to-white px-4 py-4 sm:px-5">
                    <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><div className="text-[9px] font-bold uppercase tracking-[0.16em] text-[#8c7bb7]">Campaign application</div><h2 className="mt-1 text-sm font-bold text-[#2f2b54]">{application.campaignTitle}</h2><p className="mt-1 text-[11px] text-[#77718f]">From {application.creatorName}</p></div><span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${application.status === "pending" ? "bg-amber-50 text-amber-700" : application.status === "accepted" ? "bg-emerald-50 text-emerald-700" : application.status === "declined" ? "bg-slate-100 text-slate-600" : "bg-[#f2eef9] text-[#6c5ca6]"}`}>{application.status[0].toUpperCase() + application.status.slice(1)}</span></div>
                    {campaignNotice && campaignDecisionId === "" && <p role="status" className="mt-3 rounded-xl bg-emerald-50 px-3 py-2 text-[10px] leading-5 text-emerald-800">{campaignNotice}</p>}
                    {application.status === "pending" && canManageCampaignApplications && <div className="mt-3 flex flex-wrap justify-end gap-2"><button type="button" disabled={!!campaignDecisionId} onClick={() => void decideCampaign(application.id, "declined")} className="h-8 rounded-full border border-[#e5dfed] px-3 text-[10px] font-bold text-[#716a80] hover:bg-white disabled:opacity-50">{campaignDecisionId === application.id ? "Saving…" : "Decline"}</button><button type="button" disabled={!!campaignDecisionId} onClick={() => void decideCampaign(application.id, "accepted")} className="inline-flex h-8 items-center gap-1.5 rounded-full bg-emerald-600 px-3 text-[10px] font-bold text-white hover:bg-emerald-700 disabled:opacity-50"><Check size={12} /> Accept creator</button></div>}
                  </section>)}
                </article>)}

                {canSend && detail.conversation.status !== "trash" ? <section className="mt-2">
                  <div className="mb-3 flex items-center gap-2 px-1"><Send size={14} className="text-[#5e51a8]" /><h2 className="text-sm font-bold text-[#2f2b54]">Reply to this conversation</h2></div>
                  <form onSubmit={reply} className="rounded-2xl border border-[#e6e8ec] bg-white p-5 shadow-sm">
                    {emailForms.length > 0 && <div className="mb-2 flex flex-wrap gap-2"><BusinessSelect value={replyFormId} onChange={(event) => setReplyFormId(event.target.value)} className="h-8 rounded-lg border border-[#e6e8ec] px-2 text-[10px]"><option value="">Choose a form</option>{emailForms.filter((form) => form.isActive).map((form) => <option key={form.id} value={form.id}>{form.name}</option>)}</BusinessSelect><button type="button" disabled={!replyFormId} onClick={() => insertFormVariable("reply")} className="h-8 rounded-lg border border-[#ded6ed] px-3 text-[10px] font-bold text-[#5e51a8] disabled:opacity-40">Insert form link</button></div>}
                    <textarea value={replyText} onChange={(event) => { setReplyText(event.target.value); setReplyIdempotencyKey("") }} placeholder="Type your reply…" rows={5} required className="w-full resize-y rounded-xl border border-[#e6e8ec] bg-white px-4 py-3 text-sm text-[#2f2b54] outline-none focus:border-[#2f2b54]/40" />
                    <div className="mt-3 flex items-center justify-between gap-3"><span className="truncate text-[10px] text-[#9a94a7]">Sent from {currentMailbox?.address}</span><button type="submit" disabled={sending || !replyText.trim()} className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full gradient-brand px-4 text-xs font-bold text-white disabled:opacity-50">{sending ? "Sending…" : <><Send size={13} /> Reply</>}</button></div>
                  </form>
                </section> : <div className="rounded-2xl border border-[#e6e8ec] bg-white px-5 py-3 text-center text-[10px] text-[#9690a4]">{detail.conversation.status === "trash" ? "This conversation is in the trash. Restore it to reply." : "Your role has read-only inbox access."}</div>}
              </div></>}
      </section>
    </div>

    {composeOpen && <Portal><div className="fixed inset-0 z-[1300] flex items-center justify-center bg-black/45 p-0 backdrop-blur-sm sm:p-4" onMouseDown={(event) => { if (event.target === event.currentTarget && !sending) setComposeOpen(false) }}>
      <form onSubmit={sendNew} role="dialog" aria-modal="true" aria-labelledby="business-compose-title" className="flex h-[100dvh] w-full max-w-2xl flex-col overflow-hidden bg-white shadow-2xl sm:h-auto sm:max-h-[90vh] sm:rounded-3xl">
        <header className="flex shrink-0 items-center justify-between border-b border-[#e6e8ec] px-5 py-4">
          <div className="min-w-0"><h2 id="business-compose-title" className="text-base font-bold text-[#2f2b54]">New email</h2><p className="mt-0.5 truncate text-[10px] text-[#8d869a]">From {mailboxes.find((mailbox) => mailbox.id === composeMailboxId)?.address || "business inbox"}</p></div>
          <button type="button" onClick={() => setComposeOpen(false)} disabled={sending} aria-label="Close" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#64748b] transition hover:bg-[#f0f2f6] disabled:opacity-50"><X size={18} /></button>
        </header>
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-5">
          {mailboxId === ALL_MAILBOXES && sendableMailboxes.length > 1 && <label className="grid grid-cols-[90px_minmax(0,1fr)] items-center gap-2"><span className="text-[10px] font-bold text-[#8d869a]">From</span><BusinessSelect value={composeMailboxId} onChange={(event) => setComposeMailboxId(event.target.value)} className="h-9 min-w-0 rounded-xl border border-[#eeeaf2] bg-[#fdfcff] px-3 text-xs outline-none focus:border-[#8e80bf]">{sendableMailboxes.map((mailbox) => <option key={mailbox.id} value={mailbox.id}>{mailboxOptionLabel(mailbox)}</option>)}</BusinessSelect></label>}
          <BusinessComposeField label="To" value={composeTo} onChange={(value) => { setComposeTo(value); setComposeIdempotencyKey("") }} type="email" placeholder="creator@example.com" required />
          <BusinessComposeField label="Name (optional)" value={composeName} onChange={(value) => { setComposeName(value); setComposeIdempotencyKey("") }} placeholder="Creator name" />
          <BusinessComposeField label="Subject" value={composeSubject} onChange={(value) => { setComposeSubject(value); setComposeIdempotencyKey("") }} placeholder="Partnership opportunity" required />
          {emailForms.length > 0 && <div className="flex flex-wrap gap-2"><BusinessSelect value={composeFormId} onChange={(event) => setComposeFormId(event.target.value)} className="h-9 rounded-lg border border-[#e6e8ec] px-2 text-[10px]"><option value="">Choose a form</option>{emailForms.filter((form) => form.isActive).map((form) => <option key={form.id} value={form.id}>{form.name}</option>)}</BusinessSelect><button type="button" disabled={!composeFormId} onClick={() => insertFormVariable("compose")} className="h-9 rounded-lg border border-[#ded6ed] px-3 text-[10px] font-bold text-[#5e51a8] disabled:opacity-40">Insert form link</button></div>}
          <label className="flex min-h-48 flex-1 flex-col gap-2"><span className="text-[10px] font-bold text-[#8d869a]">Message</span><textarea value={composeText} onChange={(event) => { setComposeText(event.target.value); setComposeIdempotencyKey("") }} placeholder="Write your email…" required className="min-h-44 flex-1 resize-y rounded-2xl border border-[#eeeaf2] bg-[#fdfcff] px-4 py-3 text-sm leading-6 text-[#3d3756] outline-none placeholder:text-[#aaa4b8] focus:border-[#8e80bf]" /></label>
          {error && <p role="alert" className="rounded-xl border border-red-100 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
        </div>
        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-[#ece8f1] bg-white px-4 py-3 sm:px-5">
          <span className="text-[10px] text-[#9a94a7]">Replies will return to this business inbox.</span>
          <button type="submit" disabled={sending || !canSend} className="inline-flex h-9 items-center gap-1.5 rounded-full gradient-brand px-4 text-xs font-bold text-white disabled:opacity-50">{sending ? "Sending…" : <><Send size={13} /> Send email</>}</button>
        </footer>
      </form>
    </div></Portal>}

    {mobileNavOpen && <Portal><div className="fixed inset-0 z-[1200] bg-[#2f2b54]/35 lg:hidden" onMouseDown={(event) => { if (event.target === event.currentTarget) setMobileNavOpen(false) }}><aside className="h-full w-[min(300px,86vw)] bg-white shadow-2xl"><div className="flex h-14 items-center justify-between border-b border-[#e6e8ec] px-4"><span className="text-xs font-bold text-[#2f2b54]">Business mailboxes</span><button type="button" onClick={() => setMobileNavOpen(false)} aria-label="Close navigation" className="flex h-8 w-8 items-center justify-center rounded-full text-[#98a2b3] hover:bg-[#f0f2f6]"><X size={16} /></button></div>{renderNavigation(true)}</aside></div></Portal>}
    {categoryDraft && <CategoryEditor draft={categoryDraft} busy={categoryBusy} error={categoryError} onChange={setCategoryDraft} onSave={(event) => void saveCategory(event)} onClose={() => { if (!categoryBusy) setCategoryDraft(null) }} />}
    {deleteCategoryTarget && <Portal><div className="fixed inset-0 z-[1301] flex items-center justify-center bg-[#2f2b54]/45 p-4 backdrop-blur-sm" onMouseDown={(event) => { if (event.target === event.currentTarget && !categoryBusy) setDeleteCategoryTarget(null) }}><section role="alertdialog" aria-modal="true" aria-labelledby="delete-business-category-title" className="w-full max-w-md overflow-hidden rounded-3xl border border-[#e6e8ec] bg-white shadow-2xl shadow-[#2f2b54]/25"><div className="p-6"><div className="flex items-start gap-4"><div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-red-50 text-red-600"><Trash2 size={21} /></div><div className="min-w-0 flex-1"><h2 id="delete-business-category-title" className="text-base font-bold text-[#2f2b54]">Delete this category?</h2><p className="mt-1 text-sm text-[#64748b]">You’re deleting <span className="font-semibold text-[#2f2b54]">{deleteCategoryTarget.name}</span>.</p></div><button type="button" onClick={() => setDeleteCategoryTarget(null)} disabled={categoryBusy} aria-label="Close" className="flex h-8 w-8 items-center justify-center rounded-full text-[#98a2b3] hover:bg-[#f0f2f6]"><X size={16} /></button></div><div className="mt-5 rounded-2xl border border-[#f0f2f6] bg-[#f8f9fb] p-4"><p className="text-sm leading-6 text-[#475467]">Conversations in this category will remain in the inbox and become uncategorized. <strong className="font-semibold text-[#2f2b54]">Messages will not be deleted.</strong></p></div>{categoryError && <p role="alert" className="mt-3 text-xs font-medium text-red-600">{categoryError}</p>}</div><footer className="flex items-center justify-end gap-2 border-t border-[#f0f2f6] bg-[#fcfcfd] px-6 py-4"><button type="button" onClick={() => setDeleteCategoryTarget(null)} disabled={categoryBusy} className="h-10 rounded-xl px-4 text-xs font-semibold text-[#64748b] hover:bg-[#f0f2f6]">Keep category</button><button type="button" onClick={() => void confirmDeleteCategory()} disabled={categoryBusy} className="inline-flex h-10 items-center gap-2 rounded-xl bg-red-600 px-4 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50"><Trash2 size={14} />{categoryBusy ? "Deleting…" : "Delete category"}</button></footer></section></div></Portal>}
    {emptyTrashOpen && <Portal><div className="fixed inset-0 z-[1302] flex items-center justify-center bg-[#2f2b54]/45 p-4 backdrop-blur-sm" onMouseDown={(event) => { if (event.target === event.currentTarget && !emptyTrashBusy) setEmptyTrashOpen(false) }}><section role="alertdialog" aria-modal="true" className="w-full max-w-md rounded-3xl border border-[#e6e8ec] bg-white p-6 shadow-2xl"><div className="flex items-start gap-4"><div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-red-50 text-red-600"><Trash2 size={21} /></div><div className="min-w-0 flex-1"><h2 className="text-base font-bold text-[#2f2b54]">Empty business inbox trash?</h2><p className="mt-1 text-sm leading-6 text-[#64748b]">This permanently deletes the trashed conversations and their messages for this workspace.</p></div></div><div className="mt-6 flex justify-end gap-2"><button type="button" onClick={() => setEmptyTrashOpen(false)} disabled={emptyTrashBusy} className="h-10 rounded-xl px-4 text-xs font-semibold text-[#64748b] hover:bg-[#f0f2f6]">Cancel</button><button type="button" onClick={() => void confirmEmptyTrash()} disabled={emptyTrashBusy} className="h-10 rounded-xl bg-red-600 px-4 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50">{emptyTrashBusy ? "Deleting…" : "Empty trash"}</button></div></section></div></Portal>}
  </main>
}
