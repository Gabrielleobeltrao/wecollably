import { type FormEvent, useEffect, useMemo, useRef, useState } from "react"
import { useOutletContext, useSearchParams } from "react-router-dom"
import { ArrowLeft, Briefcase, CalendarDays, ChevronDown, Download, Eye, FileText, Folder, Gift, Inbox, LoaderCircle, Mail, Paperclip, Pencil, Plus, RefreshCw, Search, Send, Tag, Trash2, Type, X } from "lucide-react"
import {
  createTalentInboxCategory, deleteTalentInboxCategory, downloadTalentCreatorAttachment, getTalentCreatorConversation, getTalentManagerInbox, replyToTalentCreatorConversation, setTalentInboxCategory, updateTalentInboxCategory,
  sendTalentCreatorEmail, type TalentManagerInboxResponse, type TalentWorkspaceOverview,
} from "../lib/api"
import TalentTemplatePicker from "../components/talent/TalentTemplatePicker"
import Portal from "../components/Portal"
import SimpleEmailEditor from "../components/SimpleEmailEditor"

function escapeHtml(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replace(/\n/g, "<br/>")
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = String(reader.result || "")
      const index = result.indexOf("base64,")
      resolve(index >= 0 ? result.slice(index + 7) : result)
    }
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

function htmlToPlainText(html: string) {
  if (typeof DOMParser === "undefined") return html.replace(/<[^>]*>/g, " ").trim()
  const document = new DOMParser().parseFromString(html, "text/html")
  return String(document.body.innerText || document.body.textContent || "").replace(/\u00a0/g, " ").trim()
}

function formatFileSize(size: number) {
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`
  return `${(size / (1024 * 1024)).toFixed(1)} MB`
}

function messagePreview(value?: string) {
  return String(value || "").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<[^>]*>/g, " ").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/\s+/g, " ").trim().slice(0, 120)
}

function formatInboxRelative(value?: string | null) {
  if (!value) return ""
  const minutes = Math.floor((Date.now() - new Date(value).getTime()) / 60_000)
  if (minutes < 1) return "now"
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h`
  const days = Math.floor(hours / 24)
  return days < 7 ? `${days}d` : new Date(value).toLocaleDateString()
}

function messageBody(message: { text?: string; html?: string }) {
  const text = String(message.text || "").trim()
  if (text) return text
  const html = String(message.html || "").trim()
  if (!html || typeof DOMParser === "undefined") return ""
  const document = new DOMParser().parseFromString(html, "text/html")
  document.querySelectorAll("script, style, head, title, meta, link, noscript").forEach((element) => element.remove())
  return String(document.body.innerText || document.body.textContent || "")
    .replace(/\u00a0/g, " ")
    .replace(/[\t ]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}

function TalentEmailBody({ message }: { message: { text?: string; html?: string } }) {
  if (message.html?.trim()) return <iframe
    title="Email content"
    sandbox=""
    srcDoc={message.html}
    onLoad={(event) => {
      const frame = event.currentTarget
      try {
        const doc = frame.contentDocument
        const height = Math.ceil(Math.max(doc?.documentElement?.scrollHeight || 0, doc?.body?.scrollHeight || 0, 320))
        frame.style.height = `${height}px`
      } catch { /* Keep a readable minimum height for isolated email content. */ }
    }}
    className="block min-h-[320px] w-full border-0 bg-white"
  />
  return <div className="whitespace-pre-wrap break-words text-[13px] leading-6 text-[#2f2b54]">{message.text || "(No message content available)"}</div>
}

const TALENT_CATEGORY_COLORS = ["#5e51a8", "#bf2d99", "#168a63", "#d97706", "#2563eb", "#dc2626", "#0891b2", "#7c3aed"]
const TALENT_CATEGORY_ICONS = [
  { id: "tag", label: "General", component: Tag },
  { id: "calendar", label: "Events", component: CalendarDays },
  { id: "gift", label: "Gifted", component: Gift },
  { id: "briefcase", label: "Business", component: Briefcase },
] as const

function TalentCategoryGlyph({ icon, color, size = 14, className = "" }: { icon?: string; color?: string; size?: number; className?: string }) {
  const Glyph = TALENT_CATEGORY_ICONS.find((option) => option.id === icon)?.component || Tag
  return <Glyph size={size} className={className} style={color ? { color } : undefined} />
}

function TalentInboxAccountPicker({ options, selectedId, unreadByCreator, onSelect }: {
  options: { id: string; name: string }[]
  selectedId: string
  unreadByCreator: Record<string, number>
  onSelect: (creatorId: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [menuPosition, setMenuPosition] = useState<React.CSSProperties>({})
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const selected = options.find((option) => option.id === selectedId)
  const unreadTotal = options.reduce((total, option) => total + (unreadByCreator[option.id] || 0), 0)

  useEffect(() => {
    if (!open) return
    const close = () => setOpen(false)
    const onScroll = (event: Event) => { if (!menuRef.current?.contains(event.target as Node)) close() }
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

  function toggleMenu() {
    if (open) { setOpen(false); return }
    const rect = triggerRef.current?.getBoundingClientRect()
    if (!rect) return
    const margin = 8
    const width = Math.min(320, window.innerWidth - margin * 2)
    const height = Math.min(420, window.innerHeight - margin * 2)
    const left = Math.max(margin, Math.min(rect.left, window.innerWidth - width - margin))
    const below = window.innerHeight - rect.bottom >= rect.top
    const top = below ? Math.min(rect.bottom + 6, window.innerHeight - height - margin) : Math.max(margin, rect.top - height - 6)
    setMenuPosition({ left, top, width, maxHeight: height })
    setOpen(true)
  }

  return <div className="relative">
    <button ref={triggerRef} type="button" onClick={toggleMenu} aria-expanded={open} aria-label={`Choose inbox: ${selected?.name || "All inboxes"}`} className="flex h-9 w-full items-center gap-2 rounded-lg border border-[#e6e2ef] bg-white px-2.5 text-left transition hover:border-[#c9bce4] hover:bg-[#fcfbfe] focus:outline-none focus:ring-2 focus:ring-[#9985ca]/20">
      {(selected ? unreadByCreator[selected.id] || 0 : unreadTotal) > 0 && <span className="inline-flex min-w-5 shrink-0 items-center justify-center rounded-full bg-[#f0edff] px-1.5 text-[8px] font-bold leading-4 text-[#67569a]">{(selected ? unreadByCreator[selected.id] || 0 : unreadTotal) > 99 ? "99+" : selected ? unreadByCreator[selected.id] : unreadTotal}</span>}
      <span className="min-w-0 flex-1 truncate text-[10px] font-semibold text-[#2f2b54]">{selected?.name || "All inboxes"}</span>
      <ChevronDown size={13} className={`shrink-0 text-[#898398] transition-transform ${open ? "rotate-180" : ""}`}/>
    </button>
    {open && <Portal>
      <button type="button" aria-label="Close inbox selector" className="fixed inset-0 z-[1400] cursor-default bg-transparent" onClick={() => setOpen(false)}/>
      <div ref={menuRef} className="fixed z-[1401] flex flex-col overflow-hidden rounded-xl border border-[#e6e8ec] bg-white shadow-2xl shadow-[#2f2b54]/20" style={menuPosition}>
        <p className="shrink-0 px-3 py-2.5 text-[9px] font-bold uppercase tracking-wider text-[#98a2b3]">Creator inbox</p>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-1.5 pb-1.5">
          <button type="button" onClick={() => { onSelect(""); setOpen(false) }} className={`flex min-h-11 w-full items-center gap-2 rounded-lg px-2.5 text-left transition hover:bg-[#f8f9fb] ${!selectedId ? "bg-[#f7f4ff]" : ""}`}>
            <span className="grid min-w-8 shrink-0 place-items-center">{unreadTotal > 0 && <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-[#f0edff] px-1.5 text-[8px] font-bold leading-4 text-[#67569a]">{unreadTotal > 99 ? "99+" : unreadTotal}</span>}</span>
            <span className="min-w-0 flex-1 truncate text-[11px] font-semibold text-[#2f2b54]">All inboxes</span>{!selectedId && <span className="px-1 text-xs font-bold text-[#5e51a8]">✓</span>}
          </button>
          {options.map((option) => <button key={option.id} type="button" onClick={() => { onSelect(option.id); setOpen(false) }} className={`flex min-h-11 w-full items-center gap-2 rounded-lg px-2.5 text-left transition hover:bg-[#f8f9fb] ${selectedId === option.id ? "bg-[#f7f4ff]" : ""}`}>
            <span className="grid min-w-8 shrink-0 place-items-center">{(unreadByCreator[option.id] || 0) > 0 && <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-[#f0edff] px-1.5 text-[8px] font-bold leading-4 text-[#67569a]">{(unreadByCreator[option.id] || 0) > 99 ? "99+" : unreadByCreator[option.id]}</span>}</span>
            <span className="min-w-0 flex-1 truncate text-[11px] font-semibold text-[#2f2b54]">{option.name}</span>{selectedId === option.id && <span className="px-1 text-xs font-bold text-[#5e51a8]">✓</span>}
          </button>)}
        </div>
      </div>
    </Portal>}
  </div>
}

function TalentCategoryPicker({ categories, currentCategoryId, onSelect, onCreate }: {
  categories: NonNullable<TalentManagerInboxResponse["categories"]>
  currentCategoryId: string | null
  onSelect: (categoryId: string | null) => void
  onCreate: () => void
}) {
  const [open, setOpen] = useState(false)
  const [menuPosition, setMenuPosition] = useState<React.CSSProperties>({})
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const current = categories.find((category) => category.id === currentCategoryId)

  useEffect(() => {
    if (!open) return
    const close = () => setOpen(false)
    const onScroll = (event: Event) => { if (!menuRef.current?.contains(event.target as Node)) close() }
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

  function toggleMenu() {
    if (open) { setOpen(false); return }
    const rect = triggerRef.current?.getBoundingClientRect()
    if (!rect) return
    const margin = 8
    const width = Math.min(248, window.innerWidth - margin * 2)
    const height = Math.min(320, window.innerHeight - margin * 2)
    const left = Math.max(margin, Math.min(rect.right - width, window.innerWidth - width - margin))
    const below = window.innerHeight - rect.bottom >= rect.top
    const top = below
      ? Math.min(rect.bottom + 6, window.innerHeight - height - margin)
      : Math.max(margin, rect.top - height - 6)
    setMenuPosition({ left, top, width, maxHeight: height })
    setOpen(true)
  }

  return <div className="shrink-0" onClick={(event) => event.stopPropagation()}>
    <button ref={triggerRef} type="button" onClick={toggleMenu} aria-label={current ? `Category: ${current.name}` : "Assign category"} aria-expanded={open} title={current ? `Category: ${current.name}` : "Assign category"}
      className={`flex h-8 w-8 items-center justify-center rounded-lg transition ${current ? "" : "text-[#98a2b3] hover:bg-white hover:text-[#5e51a8]"}`}
      style={current ? { color: current.color, backgroundColor: `${current.color}12` } : undefined}>
      <TalentCategoryGlyph icon={current?.icon} color={current?.color} size={14}/>
    </button>
    {open && <Portal>
      <button type="button" aria-label="Close category picker" className="fixed inset-0 z-[1400] cursor-default bg-transparent" onClick={() => setOpen(false)}/>
      <div ref={menuRef} className="fixed z-[1401] flex flex-col overflow-hidden rounded-xl border border-[#e6e8ec] bg-white shadow-2xl shadow-[#2f2b54]/20" style={menuPosition} onClick={(event) => event.stopPropagation()}>
        <p className="shrink-0 px-3 py-2 text-[9px] font-bold uppercase tracking-wider text-[#98a2b3]">Move to category</p>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {currentCategoryId && <button type="button" onClick={() => { onSelect(null); setOpen(false) }} className="flex min-h-9 w-full items-center gap-2 px-3 text-left text-xs text-[#64748b] hover:bg-[#f8f9fb]"><Folder size={13}/>Remove category</button>}
          {categories.map((category) => <button key={category.id} type="button" onClick={() => { onSelect(category.id); setOpen(false) }} className={`flex min-h-9 w-full items-center gap-2 px-3 text-left text-xs hover:bg-[#f8f9fb] ${currentCategoryId === category.id ? "font-semibold text-[#2f2b54]" : "text-[#475467]"}`}><TalentCategoryGlyph icon={category.icon} color={category.color} size={13}/><span className="min-w-0 flex-1 truncate">{category.name}</span>{currentCategoryId === category.id && <span className="text-[#5e51a8]">✓</span>}</button>)}
          {!categories.length && <p className="px-3 py-3 text-xs text-[#98a2b3]">No categories created yet.</p>}
        </div>
        <div className="mt-1 shrink-0 border-t border-[#f0f2f6] pt-1"><button type="button" onClick={() => { setOpen(false); onCreate() }} className="flex min-h-9 w-full items-center gap-2 px-3 text-left text-xs font-semibold text-[#5e51a8] hover:bg-[#f8f9fb]"><Plus size={13}/>Create category</button></div>
      </div>
    </Portal>}
  </div>
}

export default function TalentInboxPage() {
  const { workspace } = useOutletContext<{ workspace: TalentWorkspaceOverview }>()
  const [searchParams, setSearchParams] = useSearchParams()
  const creators = workspace.manager?.creators || []
  const [creatorId, setCreatorId] = useState(() => searchParams.get("creatorId") || "")
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false)
  const [query, setQuery] = useState("")
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [direction, setDirection] = useState<"" | "inbound" | "outbound">("")
  const [categoryId, setCategoryId] = useState("")
  const [categoryModalOpen, setCategoryModalOpen] = useState(false)
  const [categoryEditId, setCategoryEditId] = useState<string | null>(null)
  const [categoryNameDraft, setCategoryNameDraft] = useState("")
  const [categoryColorDraft, setCategoryColorDraft] = useState(TALENT_CATEGORY_COLORS[0])
  const [categoryIconDraft, setCategoryIconDraft] = useState("tag")
  const [categoryTargetCreatorId, setCategoryTargetCreatorId] = useState("")
  const [categoryError, setCategoryError] = useState("")
  const [categoryBusy, setCategoryBusy] = useState(false)
  const [categoryDeleteTarget, setCategoryDeleteTarget] = useState<{ id: string; name: string } | null>(null)
  const [categoryTargetConversationId, setCategoryTargetConversationId] = useState<string | null>(null)
  const [data, setData] = useState<TalentManagerInboxResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<TalentManagerInboxResponse["conversations"][number] | null>(null)
  const [thread, setThread] = useState<any>(null)
  const [threadLoading, setThreadLoading] = useState(false)
  const [reply, setReply] = useState("")
  const [replyHtml, setReplyHtml] = useState("<p></p>")
  const [replyRichMode, setReplyRichMode] = useState(false)
  const [replyAttachments, setReplyAttachments] = useState<Array<{ name: string; size: number; type: string; content: string }>>([])
  const replyFileInputRef = useRef<HTMLInputElement | null>(null)
  const [replySending, setReplySending] = useState(false)
  const [replyError, setReplyError] = useState("")
  const [attachmentDownloadError, setAttachmentDownloadError] = useState("")
  const [composeOpen, setComposeOpen] = useState(false)
  const [sendAsCreatorId, setSendAsCreatorId] = useState("")
  const [recipients, setRecipients] = useState("")
  const [subject, setSubject] = useState("")
  const [body, setBody] = useState("")
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState("")
  const [notice, setNotice] = useState("")
  const openedDeepLinkRef = useRef("")

  const creatorName = useMemo(() => new Map(creators.map((row) => [row.creator.id, row.creator.name])), [creators])
  const unreadByCreator = data?.unreadThreadsByCreator || {}

  async function handleReplyFilesSelected(event: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files || [])
    event.target.value = ""
    const maxFiles = 5
    const maxTotalBytes = 25 * 1024 * 1024
    const existingBytes = replyAttachments.reduce((total, attachment) => total + attachment.size, 0)
    const remainingSlots = maxFiles - replyAttachments.length
    if (remainingSlots <= 0) {
      setReplyError(`Max ${maxFiles} files per message.`)
      return
    }
    let totalBytes = existingBytes
    const next: typeof replyAttachments = []
    for (const file of files.slice(0, remainingSlots)) {
      if (totalBytes + file.size > maxTotalBytes) {
        setReplyError("Attachments exceed 25 MB total.")
        break
      }
      totalBytes += file.size
      try {
        next.push({ name: file.name, size: file.size, type: file.type || "application/octet-stream", content: await fileToBase64(file) })
      } catch {
        setReplyError(`Could not read ${file.name}. Please choose the file again.`)
      }
    }
    if (next.length) setReplyAttachments((current) => [...current, ...next])
  }

  async function refresh(silent = false) {
    if (!silent) setLoading(true)
    setError("")
    try {
      const fresh = await getTalentManagerInbox({ creatorId: creatorId || undefined, q: query, unread: unreadOnly, direction: direction || undefined, categoryId: categoryId || undefined, page, limit: 50 })
      setData(fresh)
      if (selected && !fresh.conversations.some((row) => row.id === selected.id && row.creatorId === selected.creatorId)) {
        setSelected(null)
        setThread(null)
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message.replaceAll("_", " ") : "Could not load inbox") }
    finally { if (!silent) setLoading(false) }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => { void refresh() }, query ? 220 : 0)
    return () => window.clearTimeout(timer)
  }, [creatorId, query, unreadOnly, direction, categoryId, page])

  // Inbound mail lands through the provider webhook while this page can stay
  // open for hours. Refresh quietly on focus and periodically so new threads
  // and unread badges appear without a manual reload.
  useEffect(() => {
    const refreshIfVisible = () => {
      if (document.visibilityState === "visible") void refresh(true)
    }
    const interval = window.setInterval(refreshIfVisible, 30_000)
    window.addEventListener("focus", refreshIfVisible)
    document.addEventListener("visibilitychange", refreshIfVisible)
    return () => {
      window.clearInterval(interval)
      window.removeEventListener("focus", refreshIfVisible)
      document.removeEventListener("visibilitychange", refreshIfVisible)
    }
  }, [creatorId, query, unreadOnly, direction, categoryId, page])

  async function assignCategory(conversationId: string, nextCategoryId: string | null) {
    const previous = data?.conversations.find((row) => row.id === conversationId)?.category || null
    setData((current) => current ? { ...current, conversations: current.conversations.map((row) => row.id === conversationId ? { ...row, category: nextCategoryId ? current.categories.find((category) => category.id === nextCategoryId) || null : null } : row) } : current)
    try { await setTalentInboxCategory(conversationId, nextCategoryId) }
    catch (cause) {
      setData((current) => current ? { ...current, conversations: current.conversations.map((row) => row.id === conversationId ? { ...row, category: previous } : row) } : current)
      setError(cause instanceof Error ? cause.message.replaceAll("_", " ") : "Could not update category")
    }
  }

  function openCategoryModal(category?: NonNullable<TalentManagerInboxResponse["categories"]>[number], conversationId: string | null = null) {
    setCategoryTargetConversationId(conversationId)
    const conversationCreatorId = conversationId ? data?.conversations.find((row) => row.id === conversationId)?.creatorId || "" : ""
    setCategoryTargetCreatorId(category?.creatorId || creatorId || conversationCreatorId)
    setCategoryEditId(category?.id || null)
    setCategoryNameDraft(category?.name || "")
    setCategoryColorDraft(category?.color || TALENT_CATEGORY_COLORS[0])
    setCategoryIconDraft(category?.icon || "tag")
    setCategoryError("")
    setCategoryModalOpen(true)
  }

  async function saveCategory(event: FormEvent) {
    event.preventDefault()
    if (!categoryNameDraft.trim() || categoryBusy) return
    setCategoryBusy(true)
    setCategoryError("")
    try {
      const payload = { name: categoryNameDraft.trim(), color: categoryColorDraft, icon: categoryIconDraft }
      const category = categoryEditId
        ? (await updateTalentInboxCategory(categoryEditId, payload)).category
        : (await createTalentInboxCategory({ ...payload, creatorId: categoryTargetCreatorId })).category
      setData((current) => current ? { ...current, categories: categoryEditId ? current.categories.map((row) => row.id === category.id ? { ...row, ...category, creatorName: category.creatorName ?? row.creatorName } : row) : [...current.categories, category] } : current)
      if (!categoryEditId && categoryTargetConversationId) void assignCategory(categoryTargetConversationId, category.id)
      setCategoryModalOpen(false)
      setPage(1)
    } catch (cause) { setCategoryError(cause instanceof Error && cause.message.includes("category_already_exists") ? "A category with this name already exists." : cause instanceof Error ? cause.message.replaceAll("_", " ") : "Could not save category") }
    finally { setCategoryBusy(false) }
  }

  async function confirmDeleteCategory() {
    if (!categoryDeleteTarget || categoryBusy) return
    setCategoryBusy(true)
    try {
      await deleteTalentInboxCategory(categoryDeleteTarget.id)
      setData((current) => current ? { ...current, categories: current.categories.filter((row) => row.id !== categoryDeleteTarget.id), conversations: current.conversations.map((row) => row.category?.id === categoryDeleteTarget.id ? { ...row, category: null } : row) } : current)
      if (categoryId === categoryDeleteTarget.id) setCategoryId("")
      setCategoryDeleteTarget(null)
    } catch (cause) { setError(cause instanceof Error ? cause.message.replaceAll("_", " ") : "Could not delete category") }
    finally { setCategoryBusy(false) }
  }

  useEffect(() => {
    const conversationId = searchParams.get("conversationId") || ""
    const targetCreatorId = searchParams.get("creatorId") || creatorId
    if (!conversationId || loading || !data || openedDeepLinkRef.current === conversationId) return
    openedDeepLinkRef.current = conversationId
    const clearDeepLink = () => setSearchParams((current) => {
      const next = new URLSearchParams(current)
      next.delete("creatorId")
      next.delete("conversationId")
      return next
    }, { replace: true })
    const row = data.conversations.find((item) => item.id === conversationId && item.creatorId === targetCreatorId)
    if (row) {
      void openConversation(row).finally(clearDeepLink)
      return
    }
    setThreadLoading(true)
    getTalentCreatorConversation(targetCreatorId, conversationId).then((result) => {
      const creator = creators.find((item) => item.creator.id === targetCreatorId)?.creator || null
      const latest = result.conversation.messages[result.conversation.messages.length - 1]
      setSelected({
        id: result.conversation.id, creatorId: targetCreatorId, creator,
        recipient: result.conversation.recipient, subject: result.conversation.subject,
        status: result.conversation.status, unreadCount: 0,
        lastMessageAt: latest?.createdAt || new Date().toISOString(), createdAt: latest?.createdAt || new Date().toISOString(),
        category: null, latest: latest ? { direction: latest.direction, text: latest.text, createdAt: latest.createdAt, status: latest.status } : null,
      })
      setThread(result.conversation)
    }).catch((cause) => setError(cause instanceof Error ? cause.message.replaceAll("_", " ") : "Could not open this email"))
      .finally(() => { setThreadLoading(false); clearDeepLink() })
  }, [searchParams, creatorId, loading, data, creators, setSearchParams])

  async function openConversation(row: TalentManagerInboxResponse["conversations"][number]) {
    setSelected(row)
    setThread(null)
    setReply("")
    setReplyError("")
    setThreadLoading(true)
    try {
      const result = await getTalentCreatorConversation(row.creatorId, row.id)
      setThread(result.conversation)
      if (row.unreadCount > 0) {
        setData((current) => current ? { ...current, unreadThreads: Math.max(0, current.unreadThreads - 1), unreadThreadsByCreator: { ...current.unreadThreadsByCreator, [row.creatorId]: Math.max(0, (current.unreadThreadsByCreator[row.creatorId] || 0) - 1) }, conversations: current.conversations.map((item) => item.id === row.id && item.creatorId === row.creatorId ? { ...item, unreadCount: 0 } : item) } : current)
      }
    } catch (cause) { setReplyError(cause instanceof Error ? cause.message.replaceAll("_", " ") : "Could not open conversation") }
    finally { setThreadLoading(false) }
  }

  async function submitReply(event: FormEvent) {
    event.preventDefault()
    const text = replyRichMode ? htmlToPlainText(replyHtml) : reply.trim()
    if (!selected || !text) return
    setReplySending(true)
    setReplyError("")
    try {
      await replyToTalentCreatorConversation(selected.creatorId, selected.id, {
        html: replyRichMode ? replyHtml : `<p>${escapeHtml(reply.trim())}</p>`,
        text,
        ...(replyAttachments.length ? { attachments: replyAttachments.map((attachment) => ({ filename: attachment.name, content: attachment.content, contentType: attachment.type })) } : {}),
      })
      setReply("")
      setReplyHtml("<p></p>")
      setReplyAttachments([])
      await openConversation(selected)
      await refresh()
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : ""
      setReplyError(message === "reply_rate_limited"
        ? "This thread has had 10 replies in the last 10 minutes without a new message from the recipient. Please pause briefly or continue when they reply."
        : message.replaceAll("_", " ") || "Could not send reply")
    }
    finally { setReplySending(false) }
  }

  async function downloadMessageAttachment(messageId: string, attachment: { idx: number; filename: string; downloadable: boolean }) {
    if (!selected || !attachment.downloadable) return
    setAttachmentDownloadError("")
    try {
      const blob = await downloadTalentCreatorAttachment(selected.creatorId, messageId, attachment.idx)
      const url = URL.createObjectURL(blob)
      const link = document.createElement("a")
      link.href = url
      link.download = attachment.filename || "attachment"
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (cause) {
      setAttachmentDownloadError(cause instanceof Error ? cause.message.replaceAll("_", " ") : "Could not download attachment")
    }
  }

  async function submitCompose(event: FormEvent) {
    event.preventDefault()
    const toEmails = recipients.split(/[\s,;]+/).map((value) => value.trim()).filter(Boolean)
    if (!sendAsCreatorId || !toEmails.length || !subject.trim() || !body.trim()) return
    setSending(true)
    setSendError("")
    setNotice("")
    try {
      await sendTalentCreatorEmail(sendAsCreatorId, { toEmails, subject: subject.trim(), text: body.trim(), html: escapeHtml(body.trim()) })
      setNotice(`Email sent as ${creatorName.get(sendAsCreatorId) || "the selected creator"}.`)
      setComposeOpen(false)
      setRecipients("")
      setSubject("")
      setBody("")
      await refresh()
    } catch (cause) { setSendError(cause instanceof Error ? cause.message.replaceAll("_", " ") : "Could not send email") }
    finally { setSending(false) }
  }

  function renderConversationRow(row: TalentManagerInboxResponse["conversations"][number]) {
    const unread = row.unreadCount > 0
    const creator = row.creator?.name || creatorName.get(row.creatorId) || "Creator"
    const openSignal = !!row.lastOutboundOpenSignalAt
    const openLabel = row.lastOutboundOpenedAt ? "Open signal" : row.lastOutboundOpenClassification === "suspected_automated" ? "Possible automated signal" : "Unverified signal"
    const openTone = row.lastOutboundOpenedAt ? "text-emerald-600" : row.lastOutboundOpenClassification === "suspected_automated" ? "text-amber-600" : "text-[#64748b]"
    return <div key={`${row.creatorId}:${row.id}`} className={`flex items-center gap-1.5 border-b border-[#e6e8ec] pr-3 transition hover:bg-[#f8f9fb] sm:pr-4 ${selected?.id === row.id && selected.creatorId === row.creatorId ? "bg-[#f0edff]" : "bg-white"}`}>
      <button type="button" onClick={() => void openConversation(row)} className="flex min-w-0 flex-1 items-start gap-2.5 px-3 py-3 text-left sm:px-4">
        <span className="relative mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#e4a94e] to-[#bf3d9c] text-[11px] font-bold text-white">{row.recipient.slice(0, 1).toUpperCase()}{unread && <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-gradient-to-br from-[#f3bf3f] to-[#ce3d9d] ring-2 ring-white"/>}</span>
        <span className="min-w-0 flex-1"><span className="block truncate text-[11px] font-bold text-[#2f2b54]">{row.recipient}</span><span className={`mt-0.5 block truncate text-[11px] ${unread ? "font-bold text-[#2f2b54]" : "font-semibold text-[#514a68]"}`}>{row.subject || "(no subject)"}</span><span className="mt-0.5 block truncate text-[10px] leading-4 text-[#64748b]">{row.latest?.direction === "outbound" ? "You: " : ""}{messagePreview(row.latest?.text) || row.recipient}</span>{!creatorId && <span className="mt-1 block truncate text-[9px] font-medium text-[#8f83b4]">{creator}</span>}</span>
      </button>
      <div className="flex w-[76px] shrink-0 flex-col items-end gap-1 text-[9px] font-semibold sm:w-[100px]">
        <span className={`text-right tabular-nums ${unread ? "font-bold text-[#bf2d99]" : "text-[#98a2b3]"}`}>{formatInboxRelative(row.lastMessageAt)}</span>
        <div className="flex max-w-full flex-col items-end gap-0.5">
          {row.lastDirection === "inbound" && <span title="Last message received from the brand" className="inline-flex items-center gap-1 text-[#bf2d99]"><Inbox size={10}/><span className="truncate">Received</span></span>}
          {row.lastDirection === "outbound" && <span title="Last message sent from this creator account" className="inline-flex items-center gap-1 text-[#5e51a8]"><Send size={10}/><span className="truncate">Sent</span></span>}
          {openSignal && <span title={`${openLabel}${row.lastOutboundOpenCount ? ` · ${row.lastOutboundOpenCount} signal${row.lastOutboundOpenCount === 1 ? "" : "s"}` : ""}. Pixel activity does not confirm a human read.`} className={`inline-flex items-center gap-1 ${openTone}`}><Eye size={10}/><span className="truncate">{openLabel}</span></span>}
          {row.hasAttachments && <span title="This thread has attachments" className="inline-flex items-center gap-1 text-[#6f6aa1]"><Paperclip size={10}/><span>Files</span></span>}
        </div>
      </div>
      <div className="ml-1 flex shrink-0 items-center">
        <TalentCategoryPicker categories={(data?.categories || []).filter((category) => category.creatorId === row.creatorId)} currentCategoryId={row.category?.id || null} onSelect={(nextCategoryId) => void assignCategory(row.id, nextCategoryId)} onCreate={() => openCategoryModal(undefined, row.id)}/>
      </div>
    </div>
  }

  function renderMailboxSidebar(mobile = false) {
    const closeMobile = () => setMobileSidebarOpen(false)
    const mailboxClass = (active: boolean) => `flex h-8 w-full items-center gap-2 rounded-lg px-2 text-left text-[11px] font-semibold transition ${active ? "bg-[#f0edff] text-[#4b3d91]" : "text-[#64748b] hover:bg-[#f8f9fb] hover:text-[#2f2b54]"}`
    return <aside className={`${mobile ? "flex w-[min(290px,86vw)] shadow-2xl" : `${selected ? "hidden" : "hidden md:flex md:w-[176px] xl:w-[190px]"}`} min-h-0 shrink-0 flex-col overflow-y-auto border-r border-[#e6e8ec] bg-white px-2 pt-3 pb-5`}>
      {mobile && <div className="mb-3 flex items-center justify-between px-2"><h2 className="text-sm font-bold text-[#2f2b54]">Mailboxes</h2><button type="button" onClick={closeMobile} aria-label="Close mailboxes" className="grid h-8 w-8 place-items-center rounded-full text-[#64748b] hover:bg-[#f0f2f6]"><X size={16}/></button></div>}
      <div className="flex min-h-0 flex-col gap-4">
        <div>
          <label className="mb-1.5 block px-2 text-[9px] font-bold uppercase tracking-wider text-[#98a2b3]">Creator inbox</label>
          <TalentInboxAccountPicker options={creators.map((row) => ({ id: row.creator.id, name: row.creator.name }))} selectedId={creatorId} unreadByCreator={unreadByCreator} onSelect={(nextId) => { setCreatorId(nextId); setCategoryId(""); setPage(1); closeMobile() }}/>
        </div>
        <div>
          <p className="mb-1.5 px-2 text-[9px] font-bold uppercase tracking-wider text-[#98a2b3]">Mailboxes</p>
          <div className="flex flex-col gap-1">
            <button type="button" onClick={() => { setDirection(""); setCategoryId(""); closeMobile() }} className={mailboxClass(!direction && !categoryId)}><Inbox size={15}/><span className="flex-1">All inboxes</span>{!direction && !categoryId && <span className="text-[9px] tabular-nums text-[#98a2b3]">{data?.total ?? "—"}</span>}</button>
            <button type="button" onClick={() => { setDirection("inbound"); setCategoryId(""); closeMobile() }} className={mailboxClass(direction === "inbound" && !categoryId)}><Eye size={15}/><span className="flex-1">Received</span>{direction === "inbound" && <span className="text-[9px] tabular-nums text-[#98a2b3]">{data?.total ?? "—"}</span>}</button>
            <button type="button" onClick={() => { setDirection("outbound"); setCategoryId(""); closeMobile() }} className={mailboxClass(direction === "outbound" && !categoryId)}><Send size={15}/><span className="flex-1">Sent</span>{direction === "outbound" && <span className="text-[9px] tabular-nums text-[#98a2b3]">{data?.total ?? "—"}</span>}</button>
          </div>
        </div>
        {creatorId && <div className="border-t border-[#f0f2f6] pt-3">
          <div className="mb-1.5 flex items-center justify-between px-2"><p className="text-[9px] font-bold uppercase tracking-wider text-[#98a2b3]">Categories</p><button type="button" onClick={() => { openCategoryModal(); closeMobile() }} aria-label="Create category" title="Create category" className="grid h-6 w-6 place-items-center rounded text-[#98a2b3] hover:bg-[#f0edff] hover:text-[#5e51a8]"><Plus size={14}/></button></div>
          <div className="flex flex-col gap-1">
            <button type="button" onClick={() => { setDirection(""); setCategoryId("uncategorized"); closeMobile() }} className={mailboxClass(categoryId === "uncategorized")}><Tag size={14} className="text-[#98a2b3]"/><span className="truncate">Uncategorized</span></button>
            {(data?.categories || []).map((category) => <div key={category.id} className="group flex items-center gap-0.5">
              <button type="button" onClick={() => { setDirection(""); setCategoryId(category.id); closeMobile() }} className={`${mailboxClass(categoryId === category.id)} min-w-0 flex-1`}><TalentCategoryGlyph icon={category.icon} color={category.color} size={14} className="shrink-0"/><span className="truncate">{category.name}{!creatorId && category.creatorId ? ` · ${category.creatorName || creatorName.get(category.creatorId) || "Creator"}` : ""}</span></button>
              <button type="button" onClick={() => { openCategoryModal(category); closeMobile() }} aria-label={`Edit ${category.name}`} title="Edit category" className={`grid h-7 w-5 shrink-0 place-items-center rounded text-[#b7bec9] transition hover:bg-[#f0edff] hover:text-[#5e51a8] ${mobile ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus:opacity-100"}`}><Pencil size={11}/></button>
              <button type="button" onClick={() => { setCategoryDeleteTarget({ id: category.id, name: category.name }); closeMobile() }} aria-label={`Delete ${category.name}`} title="Delete category" className={`grid h-7 w-5 shrink-0 place-items-center rounded text-[#b7bec9] transition hover:bg-red-50 hover:text-red-500 ${mobile ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus:opacity-100"}`}><X size={12}/></button>
            </div>)}
            {!data?.categories.length && <p className="px-2 py-1 text-[10px] text-[#98a2b3]">No categories yet</p>}
          </div>
        </div>}
        <div className="border-t border-[#f0f2f6] pt-3">
          <button type="button" onClick={() => setUnreadOnly((value) => !value)} className={`${mailboxClass(unreadOnly)} mt-2`}><Inbox size={14}/><span className="flex-1">Unread only</span>{unreadOnly && <span className="text-[9px] tabular-nums">{data?.unreadThreads || 0}</span>}</button>
        </div>
      </div>
    </aside>
  }
  return <main className="flex h-full min-h-0 flex-col overflow-hidden bg-white text-[#201c35]">
    <header className={`${selected ? "hidden md:flex" : "flex"} shrink-0 items-center justify-between gap-3 border-b border-[#e6e8ec] bg-white px-4 py-3 sm:px-6`}>
      <div className="flex min-w-0 items-center gap-2"><button type="button" onClick={() => setMobileSidebarOpen(true)} aria-label="Open inbox mailboxes and categories" className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[#64748b] hover:bg-[#f0f2f6] md:hidden"><Inbox size={16}/></button><Inbox size={18} className="hidden shrink-0 text-[#5e51a8] sm:block" /><div className="min-w-0"><h2 className="truncate text-sm font-bold text-[#2f2b54]">Talent inbox</h2><p className="hidden text-[10px] text-[#64748b] sm:block">{data?.total.toLocaleString() || 0} conversations · {data?.unreadThreads || 0} unread</p></div></div>
      <div className="flex shrink-0 items-center gap-2"><span className="rounded-full bg-[#f4f0fa] px-2.5 py-1.5 text-[9px] font-bold text-[#68558f] sm:hidden">{data?.unreadThreads || 0} unread</span><button type="button" onClick={() => void refresh()} disabled={loading} aria-label="Refresh inbox" title="Refresh inbox" className="grid h-9 w-9 place-items-center rounded-xl border border-[#e6e8ec] text-[#64748b] hover:bg-[#f8f9fb] disabled:opacity-50"><RefreshCw size={14} className={loading ? "animate-spin" : ""} /></button><button type="button" onClick={() => { setSendAsCreatorId(creatorId); setSendError(""); setNotice(""); setComposeOpen(true) }} disabled={!creators.length} className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#5e51a8] to-[#bd389a] px-3.5 text-[11px] font-bold text-white disabled:opacity-50"><Mail size={13} />New email</button></div>
    </header>
    {notice && <div role="status" className="shrink-0 border-b border-emerald-100 bg-emerald-50 px-4 py-2 text-[10px] font-semibold text-emerald-800 sm:px-6">{notice}</div>}
    {error && <div role="alert" className="shrink-0 border-b border-rose-100 bg-rose-50 px-4 py-2 text-[10px] text-rose-700 sm:px-6">{error}</div>}
    <div className={`${selected ? "flex" : "grid md:grid-cols-[176px_minmax(0,1fr)]"} min-h-0 flex-1 overflow-hidden`}>
      {renderMailboxSidebar()}
      <div className={`${selected ? "hidden" : "flex"} min-h-0 min-w-0 flex-1 flex-col border-r border-[#e6e8ec] bg-white`}>
        <div className="shrink-0 border-b border-[#e6e8ec] px-3 py-2.5 sm:px-4">
          <div className="mb-2 flex items-center justify-between gap-2 text-[9px] font-semibold text-[#98a2b3]"><span>{creatorId ? creatorName.get(creatorId) || "Creator inbox" : "All inboxes"}{direction === "inbound" ? " · Received" : direction === "outbound" ? " · Sent" : categoryId && categoryId !== "uncategorized" ? ` · ${data?.categories.find((item) => item.id === categoryId)?.name || "Category"}` : ""}</span><span>{data?.total || 0}</span></div>
          <label className="relative block"><Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#9891a5]"/><input value={query} onChange={(event) => { setQuery(event.target.value); setPage(1) }} placeholder="Search sender or subject" className="h-9 w-full rounded-full border border-[#e6e8ec] bg-[#f8f9fb] pl-9 pr-3 text-[11px] outline-none focus:border-[#9985ca] focus:bg-white"/></label>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {loading && !data ? <div className="space-y-2 p-4">{[0, 1, 2, 3].map((item) => <div key={item} className="animate-pulse border-b border-[#f0edf4] py-3"><div className="h-3 w-2/5 rounded bg-[#f0edf4]"/><div className="mt-2 h-3 w-4/5 rounded bg-[#f5f2f8]"/><div className="mt-2 h-2 w-3/5 rounded bg-[#f5f2f8]"/></div>)}</div> : data?.conversations.length ? data.conversations.map(renderConversationRow) : !loading ? <div className="flex min-h-64 flex-col items-center justify-center px-5 text-center"><Inbox size={25} className="text-[#98a2b3]"/><p className="mt-2 text-xs font-semibold text-[#64748b]">No conversations found</p><p className="mt-1 max-w-xs text-[10px] leading-4 text-[#9a94a7]">Try another search or choose a different creator inbox.</p></div> : null}
        </div>
        {data && data.totalPages > 1 && <div className="flex shrink-0 items-center justify-between border-t border-[#e6e8ec] px-3 py-2 text-[9px] text-[#64748b]"><span>Page {data.page} of {data.totalPages} · {data.total}</span><span className="flex gap-1"><button type="button" disabled={page <= 1 || loading} onClick={() => setPage((value) => value - 1)} className="rounded-lg px-2 py-1 font-semibold text-[#5e51a8] hover:bg-[#f0edff] disabled:opacity-40">Previous</button><button type="button" disabled={page >= data.totalPages || loading} onClick={() => setPage((value) => value + 1)} className="rounded-lg px-2 py-1 font-semibold text-[#5e51a8] hover:bg-[#f0edff] disabled:opacity-40">Next</button></span></div>}
      </div>
      <div className={`${selected ? "flex" : "hidden"} min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-white`}>
        {selected ? <>
          <header className="flex shrink-0 items-center justify-between gap-3 border-b border-[#e6e8ec] bg-white px-3 py-2.5 sm:px-5"><div className="flex min-w-0 items-center gap-2.5"><button type="button" onClick={() => { setSelected(null); setThread(null) }} aria-label="Back to inbox" className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[#64748b] hover:bg-[#f0f2f6]"><ArrowLeft size={16}/></button><div className="min-w-0"><div className="truncate text-[12px] font-bold text-[#2f2b54]">{selected.recipient}</div><div className="truncate text-[10px] text-[#64748b]">{selected.creator?.name || creatorName.get(selected.creatorId)} · sent from this creator’s inbox</div></div></div><button type="button" onClick={() => void openConversation(selected)} disabled={threadLoading} aria-label="Reload conversation" className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[#64748b] hover:bg-[#f0f2f6] disabled:opacity-50"><RefreshCw size={14} className={threadLoading ? "animate-spin" : ""}/></button></header>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            <div className="flex flex-col gap-3 px-4 py-4 sm:px-6 sm:py-5">
              <h3 className="px-1 text-lg font-bold leading-tight text-[#2f2b54]">{thread?.subject || selected.subject || "(no subject)"}</h3>
              {threadLoading && <p className="text-xs text-[#898398]">Loading email…</p>}
              {replyError && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">{replyError}</div>}
              {attachmentDownloadError && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">{attachmentDownloadError}</div>}
              {(thread?.messages || []).map((message: any) => <article key={message.id} className="overflow-hidden rounded-2xl border border-[#e6e8ec] bg-white">
                <div className="flex flex-wrap items-center gap-2.5 border-b border-[#f0f2f6] px-4 py-2.5 text-[10px]">
                  <span className={`font-bold uppercase tracking-wider ${message.direction === "outbound" ? "text-[#5e51a8]" : "text-[#bf2d99]"}`}>{message.direction === "outbound" ? "Sent" : "Received"}</span>
                  <span className="text-[#98a2b3]">·</span>
                  <span className="min-w-0 truncate font-semibold text-[#475467]">{message.direction === "outbound" ? (message.sentByManager ? `Sent by ${message.senderName || "manager"}` : selected.creator?.name || creatorName.get(selected.creatorId)) : message.fromName || message.fromAddress || selected.recipient}</span>
                  <time className="ml-auto text-[#64748b]">{new Date(message.createdAt).toLocaleString()}</time>
                  {message.direction === "outbound" && message.status === "delivered" && <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">✓ Delivered</span>}
                  {message.isFollowup && <span className="inline-flex items-center gap-1 font-semibold text-amber-600">· Follow-up #{message.followupIndex || 1}</span>}
                  {message.direction === "outbound" && Number(message.openCount) > 0 && <span
                    className={`inline-flex items-center gap-1 font-semibold ${message.openSignalClassification === "suspected_automated" && !message.firstActionableOpenAt ? "text-amber-600" : message.firstActionableOpenAt ? "text-emerald-600" : "text-[#64748b]"}`}
                    title={message.firstActionableOpenAt
                      ? `An actionable open signal was recorded at ${new Date(message.firstActionableOpenAt).toLocaleString()}. This does not prove a person read the email.`
                      : message.openSignalClassification === "suspected_automated"
                        ? "An open signal matched an automation heuristic and was not treated as a confirmed human open."
                        : "An unverified tracking signal was recorded; this does not confirm a person read the email."}
                  ><Eye size={11}/>{message.openSignalClassification === "suspected_automated" && !message.firstActionableOpenAt ? "Possible automated open" : message.firstActionableOpenAt ? "Open signal" : "Unverified open"}</span>}
                </div>
                <div className="px-4 py-4">{message.html ? <TalentEmailBody message={message}/> : <TalentEmailBody message={{ text: messageBody(message) }}/>}</div>
                {!!message.attachments?.length && <div className="border-t border-[#f0f2f6] px-4 py-3"><div className="mb-2 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#98a2b3]"><Paperclip size={11}/>{message.attachments.length} {message.attachments.length === 1 ? "attachment" : "attachments"}</div><div className="flex flex-wrap gap-2">{message.attachments.map((attachment: { idx: number; filename: string; size: number; contentType: string; downloadable: boolean }) => <button key={`${message.id}:${attachment.idx}`} type="button" disabled={!attachment.downloadable} onClick={() => void downloadMessageAttachment(message.id, attachment)} title={attachment.downloadable ? `Download ${attachment.filename}` : "This older attachment is not available for download"} className="inline-flex max-w-full items-center gap-2 rounded-xl border border-[#e6e8ec] bg-white px-3 py-2 text-[11px] font-semibold text-[#5e51a8] hover:bg-[#f7f3ff] disabled:cursor-not-allowed disabled:opacity-50"><FileText size={13} className="shrink-0"/><span className="max-w-52 truncate">{attachment.filename}</span><span className="shrink-0 text-[10px] text-[#98a2b3]">{formatFileSize(attachment.size || 0)}</span>{attachment.downloadable && <Download size={12} className="shrink-0"/>}</button>)}</div></div>}
                {message.direction === "outbound" && (message.status === "bounced" || message.status === "failed") && <div className="border-t border-rose-100 bg-rose-50 px-4 py-2.5 text-xs text-rose-700"><strong>{message.status === "bounced" ? "Bounced" : "Failed"}</strong>{message.error && <span className="ml-1.5 opacity-80">· {String(message.error).slice(0, 160)}</span>}</div>}
              </article>)}
              {thread && <section className="mt-1">
                <div className="mb-2 flex items-center gap-2 px-1"><Send size={14} className="text-[#5e51a8]"/><h4 className="text-sm font-bold text-[#2f2b54]">Reply to {selected.recipient}</h4></div>
                <form onSubmit={(event) => void submitReply(event)} className="rounded-2xl border border-[#e6e8ec] bg-white p-4 sm:p-5">
                  {replyAttachments.length > 0 && <div className="mb-3 flex flex-wrap gap-2">{replyAttachments.map((attachment, index) => <div key={`${attachment.name}-${index}`} className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-[#e6e8ec] bg-[#f8f7fc] py-1 pl-2.5 pr-1 text-xs"><FileText size={12} className="shrink-0 text-[#6f6aa1]"/><span className="max-w-[180px] truncate font-semibold text-[#2f2b54]">{attachment.name}</span><span className="shrink-0 text-[#98a2b3]">{formatFileSize(attachment.size)}</span><button type="button" onClick={() => setReplyAttachments((current) => current.filter((_, itemIndex) => itemIndex !== index))} aria-label={`Remove ${attachment.name}`} className="grid h-5 w-5 shrink-0 place-items-center rounded-full text-[#64748b] hover:bg-white"><X size={11}/></button></div>)}</div>}
                  {replyRichMode ? <SimpleEmailEditor value={replyHtml} subject={thread?.subject ? (/^re:/i.test(thread.subject) ? thread.subject : `Re: ${thread.subject}`) : undefined} onChange={setReplyHtml}/> : <textarea value={reply} onChange={(event) => setReply(event.target.value)} rows={5} placeholder={`Type your reply as ${selected.creator?.name || "creator"}…`} disabled={threadLoading || replySending} className="w-full resize-y rounded-xl border border-[#e6e8ec] bg-white px-4 py-3 text-sm leading-6 text-[#2f2b54] outline-none focus:border-[#9985ca] disabled:opacity-60"/>}
                  <div className="mt-3 flex flex-wrap items-center gap-1.5">
                    <button type="button" onClick={() => { if (!replyRichMode && reply.trim()) setReplyHtml(`<p>${escapeHtml(reply.trim())}</p>`); else if (replyRichMode) setReply(htmlToPlainText(replyHtml)); setReplyRichMode((current) => !current) }} className={`inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-bold transition ${replyRichMode ? "bg-[#2f2b54] text-white" : "text-[#64748b] hover:bg-[#f0f2f6]"}`} title={replyRichMode ? "Switch to plain text" : "Switch to rich editor"}><Type size={13}/><span className="hidden sm:inline">Format</span></button>
                    <button type="button" onClick={() => replyFileInputRef.current?.click()} disabled={replyAttachments.length >= 5 || replySending} className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-bold text-[#64748b] hover:bg-[#f0f2f6] disabled:cursor-not-allowed disabled:opacity-50" title="Attach files (max 5 · 25 MB total)"><Paperclip size={13}/><span className="hidden sm:inline">Attach</span></button>
                    <input ref={replyFileInputRef} type="file" multiple className="hidden" onChange={(event) => void handleReplyFilesSelected(event)}/>
                    <span className="mr-auto text-[10px] text-[#98a2b3]">Reply sends from this creator’s inbox identity.</span>
                    <button type="submit" disabled={!(replyRichMode ? htmlToPlainText(replyHtml) : reply.trim()) || replySending || threadLoading} className="inline-flex h-9 shrink-0 items-center gap-2 rounded-full bg-gradient-to-r from-[#5e51a8] to-[#bd389a] px-4 text-xs font-bold text-white disabled:opacity-40">{replySending ? <LoaderCircle size={13} className="animate-spin"/> : <Send size={13}/>}Send</button>
                  </div>
                  {replyError && <p role="alert" className="mt-2 text-xs font-medium text-rose-600">{replyError.replaceAll("_", " ")}</p>}
                </form>
              </section>}
            </div>
          </div>
        </> : <div className="m-auto max-w-xs px-6 text-center"><Inbox size={28} className="mx-auto text-[#a6a0b2]"/><p className="mt-3 text-xs font-semibold text-[#64748b]">Select an email</p><p className="mt-1 text-[10px] leading-5 text-[#9a94a7]">Choose a conversation from the list to read and reply.</p></div>}
      </div>
    </div>
    {mobileSidebarOpen && <div className="fixed inset-0 z-[1200] bg-[#2f2b54]/45 backdrop-blur-[2px] md:hidden" onMouseDown={(event) => { if (event.target === event.currentTarget) setMobileSidebarOpen(false) }}>{renderMailboxSidebar(true)}</div>}
    {categoryModalOpen && <div className="fixed inset-0 z-[1400] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm" onMouseDown={(event) => { if (event.target === event.currentTarget && !categoryBusy) setCategoryModalOpen(false) }}><form onSubmit={(event) => void saveCategory(event)} role="dialog" aria-modal="true" aria-labelledby="talent-category-title" className="w-full max-w-sm rounded-2xl border border-[#e6e8ec] bg-white p-5 shadow-2xl">
      <div className="mb-4 flex items-start gap-3"><div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#f0edff]"><TalentCategoryGlyph icon={categoryIconDraft} color={categoryColorDraft} size={18}/></div><div className="min-w-0 flex-1"><h2 id="talent-category-title" className="text-sm font-bold text-[#2f2b54]">{categoryEditId ? "Edit category" : "Create a category"}</h2><p className="mt-1 text-xs text-[#64748b]">{categoryEditId ? "Change the name, color, or icon for this category." : "Categories stay with the selected creator inbox."}</p></div><button type="button" onClick={() => setCategoryModalOpen(false)} disabled={categoryBusy} aria-label="Close" className="grid h-8 w-8 place-items-center rounded-full text-[#98a2b3] hover:bg-[#f0f2f6]"><X size={16}/></button></div>
      {!categoryEditId && <label className="mb-3 block text-xs font-semibold text-[#475467]">Creator inbox<select required value={categoryTargetCreatorId} onChange={(event) => setCategoryTargetCreatorId(event.target.value)} className="mt-1.5 h-10 w-full rounded-xl border border-[#e6e8ec] bg-white px-3 text-xs text-[#2f2b54] outline-none focus:border-[#9985ca]"><option value="">Choose creator</option>{creators.map((row) => <option key={row.creator.id} value={row.creator.id}>{row.creator.name}</option>)}</select></label>}
      <label className="block text-xs font-semibold text-[#475467]">Category name<input autoFocus maxLength={40} value={categoryNameDraft} onChange={(event) => setCategoryNameDraft(event.target.value)} placeholder="e.g. Events, Gifted partnerships" className="mt-1.5 h-11 w-full rounded-xl border border-[#e6e8ec] bg-white px-3 text-sm text-[#2f2b54] placeholder:text-[#98a2b3] focus:border-[#5e51a8]/50 focus:outline-none"/></label>
      <fieldset className="mt-4"><legend className="text-xs font-semibold text-[#475467]">Category icon</legend><div className="mt-2 grid grid-cols-6 gap-2">{TALENT_CATEGORY_ICONS.map((option) => { const Icon = option.component; return <button key={option.id} type="button" onClick={() => setCategoryIconDraft(option.id)} aria-label={`Choose ${option.label} icon`} aria-pressed={categoryIconDraft === option.id} title={option.label} className={`flex h-9 items-center justify-center rounded-lg border transition ${categoryIconDraft === option.id ? "border-[#5e51a8] bg-[#f0edff]" : "border-[#e6e8ec] text-[#64748b] hover:bg-[#f8f9fb]"}`}><Icon size={16} style={categoryIconDraft === option.id ? { color: categoryColorDraft } : undefined}/></button>})}</div></fieldset>
      <fieldset className="mt-4"><legend className="text-xs font-semibold text-[#475467]">Category color</legend><div className="mt-2 flex flex-wrap gap-2.5">{TALENT_CATEGORY_COLORS.map((color) => <button key={color} type="button" onClick={() => setCategoryColorDraft(color)} aria-label={`Choose ${color} category color`} aria-pressed={categoryColorDraft === color} className={`flex h-8 w-8 items-center justify-center rounded-full transition ${categoryColorDraft === color ? "ring-2 ring-offset-2 ring-[#2f2b54]" : "hover:scale-110"}`} style={{ backgroundColor: color }}>{categoryColorDraft === color && <span className="text-sm font-bold text-white">✓</span>}</button>)}</div></fieldset>
      {categoryError && <p role="alert" className="mt-2 text-xs font-medium text-red-600">{categoryError}</p>}
      <div className="mt-5 flex justify-end gap-2"><button type="button" onClick={() => setCategoryModalOpen(false)} disabled={categoryBusy} className="h-9 rounded-lg px-3 text-xs font-semibold text-[#64748b] hover:bg-[#f8f9fb]">Cancel</button><button type="submit" disabled={!categoryNameDraft.trim() || categoryBusy} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#5e51a8] px-4 text-xs font-bold text-white hover:bg-[#4b3d91] disabled:opacity-40">{categoryBusy ? "Saving…" : categoryEditId ? "Save changes" : <><Plus size={13}/>Create category</>}</button></div>
    </form></div>}
    {categoryDeleteTarget && <div className="fixed inset-0 z-[1401] flex items-center justify-center bg-[#2f2b54]/45 p-4 backdrop-blur-sm" onMouseDown={(event) => { if (event.target === event.currentTarget && !categoryBusy) setCategoryDeleteTarget(null) }}><div role="alertdialog" aria-modal="true" className="w-full max-w-md rounded-3xl border border-[#e6e8ec] bg-white p-6 shadow-2xl"><div className="flex items-start gap-3"><div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-red-50 text-red-600"><Trash2 size={20}/></div><div className="min-w-0 flex-1"><h2 className="text-sm font-bold text-[#2f2b54]">Delete this category?</h2><p className="mt-1 text-xs leading-5 text-[#64748b]">Conversations in <strong>{categoryDeleteTarget.name}</strong> will stay in the inbox and become uncategorized.</p></div><button type="button" onClick={() => setCategoryDeleteTarget(null)} aria-label="Close" className="grid h-8 w-8 place-items-center rounded-full text-[#98a2b3] hover:bg-[#f0f2f6]"><X size={16}/></button></div><footer className="mt-5 flex justify-end gap-2"><button type="button" onClick={() => setCategoryDeleteTarget(null)} className="h-9 rounded-lg px-3 text-xs font-semibold text-[#64748b]">Keep category</button><button type="button" onClick={() => void confirmDeleteCategory()} disabled={categoryBusy} className="inline-flex h-9 items-center gap-2 rounded-lg bg-red-600 px-4 text-xs font-bold text-white disabled:opacity-50"><Trash2 size={13}/>{categoryBusy ? "Deleting…" : "Delete category"}</button></footer></div></div>}
    {composeOpen && <div className="fixed inset-0 z-[1500] flex items-center justify-center bg-[#201b3c]/50 p-3 backdrop-blur-sm" onMouseDown={(event) => { if (event.target === event.currentTarget && !sending) setComposeOpen(false) }}><form onSubmit={(event) => void submitCompose(event)} className="max-h-[94dvh] w-full max-w-lg overflow-y-auto rounded-3xl bg-white p-5 shadow-2xl sm:p-6"><header className="flex items-start justify-between gap-3"><div><h3 className="text-sm font-extrabold text-[#302b43]">Compose email</h3><p className="mt-1 text-[10px] text-[#898398]">Choose which creator identity will send it.</p></div><button type="button" onClick={() => setComposeOpen(false)} aria-label="Close" className="text-[#898398]">×</button></header>{sendError && <p role="alert" className="mt-3 text-xs text-rose-600">{sendError}</p>}<div className="mt-4 space-y-3"><label className="block text-[10px] font-bold text-[#655d77]">Send from<select required value={sendAsCreatorId} onChange={(event) => setSendAsCreatorId(event.target.value)} className="mt-1 h-10 w-full rounded-xl border border-[#e8e4ee] bg-white px-3 text-xs outline-none"><option value="">Choose creator account</option>{creators.map((row) => <option key={row.creator.id} value={row.creator.id}>{row.creator.name}</option>)}</select></label><label className="block text-[10px] font-bold text-[#655d77]">To<input required value={recipients} onChange={(event) => setRecipients(event.target.value)} placeholder="brand@example.com" className="mt-1 h-10 w-full rounded-xl border border-[#e8e4ee] px-3 text-xs outline-none" /></label><TalentTemplatePicker onApply={(template) => { setSubject(template?.subject || ""); setBody(template?.body || "") }} disabled={sending} /><label className="block text-[10px] font-bold text-[#655d77]">Subject<input required value={subject} onChange={(event) => setSubject(event.target.value)} className="mt-1 h-10 w-full rounded-xl border border-[#e8e4ee] px-3 text-xs outline-none" /></label><label className="block text-[10px] font-bold text-[#655d77]">Message<textarea required rows={6} value={body} onChange={(event) => setBody(event.target.value)} className="mt-1 w-full rounded-xl border border-[#e8e4ee] px-3 py-2 text-xs leading-5 outline-none" /></label></div><footer className="mt-4 flex justify-end gap-2"><button type="button" onClick={() => setComposeOpen(false)} className="h-9 rounded-xl px-3 text-xs font-semibold text-[#817b90]">Cancel</button><button type="submit" disabled={sending} className="inline-flex h-9 items-center gap-2 rounded-xl bg-gradient-to-r from-[#5e51a8] to-[#bd389a] px-4 text-xs font-bold text-white disabled:opacity-50">{sending ? <LoaderCircle size={13} className="animate-spin" /> : <Send size={13} />}Send</button></footer></form></div>}
  </main>
}
