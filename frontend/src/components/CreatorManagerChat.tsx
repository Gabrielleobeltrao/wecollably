import { useEffect, useMemo, useRef, useState, type FormEvent } from "react"
import { createPortal } from "react-dom"
import {
  ArrowLeft, ArrowUp, Bot, Check, ChevronDown, Clock3, MessageCircle,
  MessageSquarePlus, MoreHorizontal, Pencil, Search, Sparkles, Trash2, X,
} from "lucide-react"

type Message = {
  id: string
  role: "manager" | "user"
  content: string
  brands?: Array<{ name: string; reason: string; score: string }>
  note?: string
}

type Conversation = {
  id: string
  title: string
  updated: string
  messages: Message[]
}

type ManagerToast = { id: string; conversationId: string; conversationTitle: string; count: number }

const SAMPLE_CONVERSATIONS: Conversation[] = [
  {
    id: "brand-search",
    title: "Find makeup brands",
    updated: "Now",
    messages: [
      { id: "brand-q", role: "user", content: "Find makeup brands that fit my profile." },
      {
        id: "brand-a", role: "manager", content: "I found three example matches. Here’s why they could fit:",
        brands: [
          { name: "Rare Beauty", reason: "Beauty · creator-friendly product range", score: "Strong fit" },
          { name: "Tower 28", reason: "Skincare · matches your selected niches", score: "Good fit" },
          { name: "Eadem", reason: "Beauty · relevant audience and content style", score: "Good fit" },
        ],
        note: "Choose brands and I can prepare a pitch draft for each. You’ll review them before anything is sent.",
      },
    ],
  },
  {
    id: "inbox-help",
    title: "Help with my inbox",
    updated: "Yesterday",
    messages: [
      { id: "inbox-q", role: "user", content: "What should I do with a new reply from a brand?" },
      { id: "inbox-a", role: "manager", content: "I can summarize the message and help prepare a reply draft. You stay in control: the draft is reviewed by you before anything is sent.", note: "This conversation can be linked to a specific inbox thread when the Manager is connected." },
    ],
  },
  {
    id: "profile-bio",
    title: "Improve my creator bio",
    updated: "Dec 4",
    messages: [
      { id: "bio-q", role: "user", content: "Can you help me make my creator profile bio stronger?" },
      { id: "bio-a", role: "manager", content: "Sure. Share the bio you use now and tell me what kind of brands or collaborations you want to attract. I can suggest an edit for you to review." },
    ],
  },
]

const STARTER_PROMPTS = ["Find brands for my profile", "Help with an email", "Draft a pitch"]

/** Interactive UI preview only. Conversations and messages stay in local component state. */
export default function CreatorManagerChat() {
  const [open, setOpen] = useState(false)
  const [mounted, setMounted] = useState(false)
  const [conversations, setConversations] = useState(SAMPLE_CONVERSATIONS)
  const [selectedId, setSelectedId] = useState(SAMPLE_CONVERSATIONS[0].id)
  const [mobileView, setMobileView] = useState<"list" | "conversation">("list")
  const [search, setSearch] = useState("")
  const [draft, setDraft] = useState("")
  const [openActionsId, setOpenActionsId] = useState<string | null>(null)
  const [editingConversationId, setEditingConversationId] = useState<string | null>(null)
  const [editingTitle, setEditingTitle] = useState("")
  const [unreadByConversation, setUnreadByConversation] = useState<Record<string, number>>({ "inbox-help": 1 })
  const [typingByConversation, setTypingByConversation] = useState<Record<string, boolean>>({})
  const [managerToast, setManagerToast] = useState<ManagerToast | null>(null)
  const responseTimers = useRef(new Map<string, number>())
  const panelRef = useRef<HTMLElement | null>(null)
  const currentView = useRef({ open, selectedId, mobileView })
  currentView.current = { open, selectedId, mobileView }

  useEffect(() => setMounted(true), [])
  useEffect(() => () => { responseTimers.current.forEach((timer) => window.clearTimeout(timer)) }, [])
  useEffect(() => {
    if (!open) return
    const minimizeOnOutsidePointer = (event: PointerEvent) => {
      const target = event.target
      if (!(target instanceof Node) || panelRef.current?.contains(target)) return
      if (target instanceof Element && target.closest(".manager-chat-toast-stack")) return
      setOpen(false)
    }
    document.addEventListener("pointerdown", minimizeOnOutsidePointer)
    return () => document.removeEventListener("pointerdown", minimizeOnOutsidePointer)
  }, [open])
  useEffect(() => {
    if (!managerToast) return
    const toastId = managerToast.id
    const timer = window.setTimeout(() => setManagerToast((current) => current?.id === toastId ? null : current), 7_000)
    return () => window.clearTimeout(timer)
  }, [managerToast?.id])

  const selectedConversation = conversations.find((conversation) => conversation.id === selectedId) || null
  const totalUnread = Object.values(unreadByConversation).reduce((total, count) => total + count, 0)
  const filteredConversations = useMemo(() => conversations.filter((conversation) => {
    const term = search.trim().toLowerCase()
    const lastMessage = conversation.messages[conversation.messages.length - 1]?.content || ""
    return !term || `${conversation.title} ${lastMessage}`.toLowerCase().includes(term)
  }), [conversations, search])

  if (!mounted) return null

  function startNewConversation() {
    const conversation = makeEmptyConversation()
    setConversations((items) => [conversation, ...items])
    setSelectedId(conversation.id)
    setDraft("")
    setSearch("")
    setMobileView("conversation")
    setOpenActionsId(null)
    setEditingConversationId(null)
  }

  function beginRename(conversation: Conversation) {
    setEditingConversationId(conversation.id)
    setEditingTitle(conversation.title)
    setOpenActionsId(null)
  }

  function saveRename(event: FormEvent<HTMLFormElement>, conversationId: string) {
    event.preventDefault()
    const title = editingTitle.trim()
    if (!title) return
    setConversations((items) => items.map((conversation) => conversation.id === conversationId ? { ...conversation, title } : conversation))
    setEditingConversationId(null)
    setEditingTitle("")
  }

  function deleteConversation(conversationId: string) {
    const pendingTimer = responseTimers.current.get(conversationId)
    if (pendingTimer) window.clearTimeout(pendingTimer)
    responseTimers.current.delete(conversationId)
    setTypingByConversation((items) => { const next = { ...items }; delete next[conversationId]; return next })
    setUnreadByConversation((items) => { const next = { ...items }; delete next[conversationId]; return next })
    setManagerToast((current) => current?.conversationId === conversationId ? null : current)
    const remaining = conversations.filter((conversation) => conversation.id !== conversationId)
    if (!remaining.length) {
      const emptyConversation = makeEmptyConversation()
      setConversations([emptyConversation])
      setSelectedId(emptyConversation.id)
    } else {
      setConversations(remaining)
      if (selectedId === conversationId) setSelectedId(remaining[0].id)
    }
    setOpenActionsId(null)
    if (editingConversationId === conversationId) setEditingConversationId(null)
  }

  function selectConversation(id: string) {
    setSelectedId(id)
    setDraft("")
    setOpenActionsId(null)
    setUnreadByConversation((items) => { const next = { ...items }; delete next[id]; return next })
    setMobileView("conversation")
  }

  function sendPreviewMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const content = draft.trim()
    if (!content || !selectedConversation) return

    const message: Message = { id: `message-${Date.now()}`, role: "user", content }
    const conversationId = selectedConversation.id
    const conversationTitle = selectedConversation.title === "New conversation" ? makeTitle(content) : selectedConversation.title
    setConversations((items) => items.map((conversation) => {
      if (conversation.id !== selectedConversation.id) return conversation
      const title = conversation.title === "New conversation" ? makeTitle(content) : conversation.title
      return { ...conversation, title, updated: "Now", messages: [...conversation.messages, message] }
    }).sort((a, b) => a.id === selectedConversation.id ? -1 : b.id === selectedConversation.id ? 1 : 0))
    setDraft("")
    const previousTimer = responseTimers.current.get(conversationId)
    if (previousTimer) window.clearTimeout(previousTimer)
    setTypingByConversation((items) => ({ ...items, [conversationId]: true }))
    const timer = window.setTimeout(() => {
      responseTimers.current.delete(conversationId)
      setTypingByConversation((items) => { const next = { ...items }; delete next[conversationId]; return next })
      const reply: Message = {
        id: `manager-preview-${Date.now()}`,
        role: "manager",
        content: "Thanks — I’ve got your request. In the connected experience, I’ll check the relevant account context and bring back a clear next step here.",
        note: "This is a simulated preview reply. The Manager AI is not connected yet.",
      }
      setConversations((items) => items.map((conversation) => conversation.id === conversationId
        ? { ...conversation, title: conversation.title === "New conversation" ? conversationTitle : conversation.title, updated: "Now", messages: [...conversation.messages, reply] }
        : conversation))

      const view = currentView.current
      const threadVisible = view.open && view.selectedId === conversationId && (window.matchMedia("(min-width: 768px)").matches || view.mobileView === "conversation")
      if (!threadVisible) {
        setUnreadByConversation((items) => ({ ...items, [conversationId]: (items[conversationId] || 0) + 1 }))
        setManagerToast((current) => ({ id: `toast-${Date.now()}`, conversationId, conversationTitle, count: (current?.count || 0) + 1 }))
      }
    }, 3_000)
    responseTimers.current.set(conversationId, timer)
  }

  return createPortal(<div className="font-sans">
    {open ? <section ref={panelRef} aria-label="Manager conversation preview" className="manager-chat-panel">
      <header className="flex shrink-0 items-center gap-3 gradient-brand px-4 py-3 text-white sm:px-5">
        <span className="relative grid h-10 w-10 shrink-0 place-items-center rounded-2xl border border-white/20 bg-white/15"><Bot size={20} /><span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-white bg-[#81dfb2]" /></span>
        <div className="min-w-0 flex-1"><div className="flex items-center gap-2"><h2 className="text-sm font-extrabold">Manager</h2><span className="rounded-full border border-white/20 bg-white/10 px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-wide text-white/80">Preview</span></div><p className="mt-0.5 truncate text-[10px] text-white/75">One assistant · separate conversations</p></div>
        <button type="button" onClick={() => setOpen(false)} aria-label="Minimize Manager chat" title="Minimize" className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-white/80 transition hover:bg-white/15 hover:text-white"><ChevronDown size={18} /></button>
        <button type="button" onClick={() => setOpen(false)} aria-label="Close Manager chat preview" title="Close preview" className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-white/70 transition hover:bg-white/15 hover:text-white"><X size={15} /></button>
      </header>

      <div className="flex min-h-0 flex-1">
        <aside aria-label="Conversation history" className={`${mobileView === "list" ? "flex" : "hidden md:flex"} w-full shrink-0 flex-col border-r border-[#eeeaf4] bg-[#fbfafd] md:w-[260px]`}>
          <div className="flex items-center justify-between gap-2 px-3.5 pb-2 pt-4 sm:px-4">
            <div><h3 className="text-[11px] font-extrabold text-[#413a55]">Conversations</h3><p className="mt-0.5 text-[8px] text-[#9690a4]">Your Manager chat history</p></div>
            <span className="rounded-full bg-white px-2 py-1 text-[8px] font-bold text-[#8b8498]">{conversations.length}</span>
          </div>
          <button type="button" onClick={startNewConversation} className="mx-3.5 mt-2 inline-flex h-9 items-center justify-center gap-2 rounded-xl bg-[#66558f] px-3 text-[9px] font-bold text-white shadow-sm transition hover:bg-[#58467f] sm:mx-4"><MessageSquarePlus size={13} /> New conversation</button>
          <label className="relative mx-3.5 mt-3 sm:mx-4"><Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#a39bae]" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search conversations" className="h-8 w-full rounded-lg border border-[#e9e5ef] bg-white pl-8 pr-2 text-[9px] text-[#514a66] outline-none placeholder:text-[#aaa4b3] focus:border-[#b7a8d1]" /></label>
          <nav className="mt-2 min-h-0 flex-1 space-y-1 overflow-y-auto px-2.5 pb-3 pt-1 sm:px-3">
            {filteredConversations.map((conversation) => editingConversationId === conversation.id ? <form key={conversation.id} onSubmit={(event) => saveRename(event, conversation.id)} className="flex items-center gap-1 rounded-xl border border-[#dcd2e9] bg-white p-1.5">
              <input autoFocus aria-label="Conversation title" value={editingTitle} onChange={(event) => setEditingTitle(event.target.value)} onKeyDown={(event) => { if (event.key === "Escape") { setEditingConversationId(null); setEditingTitle("") } }} className="h-8 min-w-0 flex-1 rounded-lg bg-[#fbfafd] px-2 text-[9px] font-semibold text-[#514a66] outline-none" />
              <button type="submit" disabled={!editingTitle.trim()} aria-label="Save conversation title" title="Save" className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[#4b8b70] hover:bg-emerald-50 disabled:opacity-40"><Check size={13} /></button>
              <button type="button" onClick={() => { setEditingConversationId(null); setEditingTitle("") }} aria-label="Cancel rename" title="Cancel" className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[#89839a] hover:bg-[#f3f0f6]"><X size={13} /></button>
            </form> : <div key={conversation.id} className={`relative rounded-xl px-1.5 py-1.5 transition ${conversation.id === selectedId ? "bg-[#eee9f6]" : "hover:bg-white"}`}>
              {(unreadByConversation[conversation.id] || 0) > 0 && <span aria-label={`${unreadByConversation[conversation.id]} unread messages`} className="pointer-events-none absolute -left-1 -top-0.5 z-10 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-gradient-to-r from-[#bf2d99] to-[#8b68aa] px-0.5 text-[7px] font-extrabold text-white shadow-md ring-2 ring-[#fbfafd]">{unreadByConversation[conversation.id]}</span>}
              <div className="group flex min-w-0 items-center gap-1">
                <button type="button" onClick={() => selectConversation(conversation.id)} aria-current={conversation.id === selectedId ? "true" : undefined} className="min-w-0 flex-1 rounded-lg py-1 pl-3 pr-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-[#b7a8d1]">
                  <span className="flex items-center gap-1.5"><span className="min-w-0 flex-1 truncate text-[9px] font-bold text-[#514a66]">{conversation.title}</span><span className="ml-auto shrink-0 text-[7px] text-[#a39bae]">{conversation.updated}</span></span>
                  <span className="mt-1 block truncate text-[8px] leading-4 text-[#89839a]">{conversation.messages[conversation.messages.length - 1]?.content || "Start a new conversation"}</span>
                </button>
                <button type="button" onClick={() => setOpenActionsId((current) => current === conversation.id ? null : conversation.id)} aria-label={`Actions for ${conversation.title}`} aria-expanded={openActionsId === conversation.id} title="Conversation options" className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-[#8c849a] transition hover:bg-white hover:text-[#514a66] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b7a8d1] md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100"><MoreHorizontal size={15} /></button>
              </div>
              {openActionsId === conversation.id && <div className="mt-1 flex justify-end gap-1 rounded-lg border-t border-[#f0edf4] pt-1">
                <button type="button" onClick={() => beginRename(conversation)} className="flex h-7 items-center gap-1.5 rounded-lg px-2 text-[8px] font-semibold text-[#514a66] hover:bg-white"><Pencil size={11} /> Rename</button>
                <button type="button" onClick={() => deleteConversation(conversation.id)} className="flex h-7 items-center gap-1.5 rounded-lg px-2 text-[8px] font-semibold text-[#b4475d] hover:bg-rose-50"><Trash2 size={11} /> Delete</button>
              </div>}
            </div>)}
            {!filteredConversations.length && <p className="px-2.5 py-5 text-center text-[9px] text-[#9690a4]">No conversations found.</p>}
          </nav>
          <div className="border-t border-[#eeeaf4] px-3.5 py-2.5 text-[8px] leading-4 text-[#9a94a8] sm:px-4">Each conversation keeps its own context.</div>
        </aside>

        <main className={`${mobileView === "conversation" ? "flex" : "hidden md:flex"} min-w-0 flex-1 flex-col bg-white`}>
          <div className="flex shrink-0 items-center gap-2.5 border-b border-[#eeeaf4] px-3.5 py-3 sm:px-4">
            <button type="button" onClick={() => setMobileView("list")} aria-label="Back to conversations" className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[#766f86] hover:bg-[#f5f2f8] md:hidden"><ArrowLeft size={16} /></button>
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-[#f0ebf8] text-[#66558f]"><Bot size={15} /></span>
            <div className="min-w-0 flex-1"><h3 className="truncate text-[10px] font-extrabold text-[#413a55]">{selectedConversation?.title || "New conversation"}</h3><p className="mt-0.5 text-[8px] text-[#9690a4]">Manager · private conversation</p></div>
            <button type="button" onClick={startNewConversation} aria-label="Start a new conversation" title="New conversation" className="hidden h-8 w-8 shrink-0 place-items-center rounded-full text-[#766f86] hover:bg-[#f5f2f8] sm:grid"><MessageSquarePlus size={14} /></button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto bg-[#fbfafd] px-3.5 py-4 sm:px-5">
            {!selectedConversation?.messages.length ? <div className="mx-auto flex min-h-full max-w-md flex-col items-center justify-center py-6 text-center">
              <span className="grid h-12 w-12 place-items-center rounded-2xl bg-[#f0ebf8] text-[#66558f]"><Sparkles size={21} /></span>
              <h4 className="mt-3 text-[13px] font-extrabold text-[#413a55]">What can I help with?</h4>
              <p className="mt-1.5 text-[9px] leading-4 text-[#89839a]">Start a separate conversation for a task or question. The Manager can coordinate the right workflow behind the scenes.</p>
              <div className="mt-4 flex flex-wrap justify-center gap-1.5">{STARTER_PROMPTS.map((prompt) => <button key={prompt} type="button" onClick={() => setDraft(prompt)} className="rounded-full border border-[#e7e2ef] bg-white px-2.5 py-1.5 text-[8px] font-semibold text-[#716a83] transition hover:border-[#cfc2e0] hover:text-[#51417a]">{prompt}</button>)}</div>
            </div> : <>
              <div className="mb-4 text-center"><span className="rounded-full border border-[#ece8f2] bg-white px-2.5 py-1 text-[8px] font-semibold text-[#9891a5]">Conversation preview</span></div>
              {selectedConversation.messages.map((message) => <ChatMessage key={message.id} message={message} />)}
              {typingByConversation[selectedConversation.id] && <TypingIndicator />}
              {selectedConversation.messages.some((message) => message.role === "user") && <p className="mt-5 text-center text-[8px] text-[#a39bae]">This thread will keep its own messages and task context.</p>}
            </>}
          </div>

          <footer className="shrink-0 border-t border-[#eeeaf4] bg-white p-3 sm:px-4">
            <form onSubmit={sendPreviewMessage} className="flex items-end gap-2 rounded-2xl border border-[#e8e3ef] bg-[#fcfbfd] px-3 py-2">
              <textarea aria-label="Message Manager preview" value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); event.currentTarget.form?.requestSubmit() } }} rows={1} placeholder="Message the Manager…" className="max-h-24 min-h-8 min-w-0 flex-1 resize-y bg-transparent py-2 text-[10px] leading-4 text-[#514a66] outline-none placeholder:text-[#aaa4b3]" />
              <button type="submit" disabled={!draft.trim()} aria-label="Add preview message" className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-gradient-to-r from-[#66558f] to-[#8b68aa] text-white shadow-sm transition hover:brightness-105 disabled:cursor-not-allowed disabled:from-[#d8d2e1] disabled:to-[#d8d2e1]"><ArrowUp size={15} /></button>
            </form>
            <p className="mt-2 flex items-center justify-center gap-1 text-center text-[7px] font-medium text-[#aaa4b3]"><Clock3 size={9} /> Preview only · messages stay in this view; no AI or product action runs</p>
          </footer>
        </main>
      </div>
    </section> : <button type="button" onClick={() => { setOpen(true); setMobileView("list") }} aria-label={`Open WeCollably conversations${totalUnread ? `, ${totalUnread} new messages` : ""}`} title="WeCollably conversations" className="fixed bottom-[82px] right-4 z-[400] grid h-14 w-14 place-items-center rounded-full gradient-brand text-white shadow-[0_10px_30px_rgba(58,42,94,0.30)] ring-2 ring-white transition hover:-translate-y-0.5 hover:shadow-[0_14px_36px_rgba(58,42,94,0.38)] sm:bottom-6 sm:right-6">
      <MessageCircle size={25} strokeWidth={2.1} />
      {totalUnread > 0 ? <span aria-label={`${totalUnread} new messages`} className="absolute -right-1 -top-1 grid h-6 min-w-6 place-items-center rounded-full border-2 border-white bg-[#bf2d99] px-1 text-[9px] font-extrabold leading-none text-white shadow-md">{totalUnread > 9 ? "9+" : totalUnread}</span> : <span className="absolute right-0.5 top-0.5 h-3 w-3 rounded-full border-2 border-white bg-[#81dfb2]" />}
    </button>}
    {managerToast && <div role="region" aria-label="New Manager message" className="manager-chat-toast-stack pointer-events-none">
      <article role="status" aria-live="polite" className="wecollably-in-app-toast pointer-events-auto overflow-hidden rounded-[20px] border border-white/70 bg-white/95 shadow-[0_18px_55px_rgba(37,31,66,0.20)] ring-1 ring-[#342c5c]/[0.06] backdrop-blur-xl">
        <div className="flex items-start gap-3 p-3.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[14px] gradient-brand text-white shadow-sm"><MessageCircle size={18} strokeWidth={2.2} /></div>
          <button type="button" onClick={() => { setOpen(true); selectConversation(managerToast.conversationId); setManagerToast(null) }} className="min-w-0 flex-1 text-left">
            <span className="flex min-w-0 items-center gap-2"><span className="truncate text-[13px] font-bold text-[#2f2b54]">New Manager message</span><span className="shrink-0 text-[9px] font-medium uppercase tracking-[.08em] text-[#aaa5b8]">Now</span></span>
            <span className="mt-1 block truncate text-[11px] leading-[1.45] text-[#6c687a]">{managerToast.conversationTitle}</span>
            <span className="mt-2 inline-flex items-center gap-1 text-[10px] font-bold text-[#6554ad]">Open conversation <ArrowLeft size={12} className="rotate-180" /></span>
          </button>
          <span aria-label={`${managerToast.count} new messages`} className="grid h-6 min-w-6 shrink-0 place-items-center rounded-full bg-[#bf2d99] px-1 text-[9px] font-extrabold text-white">{managerToast.count > 9 ? "9+" : managerToast.count}</span>
          <button type="button" onClick={() => setManagerToast(null)} aria-label="Dismiss Manager notification" className="-mr-1 -mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#918ba0] transition hover:bg-[#f3f1f7] hover:text-[#40395c]"><X size={14} /></button>
        </div>
        <div className="wecollably-in-app-toast-progress h-[2px] origin-left bg-gradient-to-r from-[#f3bf3f] via-[#bf2d99] to-[#5e51a8]" style={{ animation: "wecollably-in-app-toast-progress 7s linear both" }} />
      </article>
    </div>}
  </div>, document.body)
}

function makeEmptyConversation(): Conversation {
  return { id: `conversation-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, title: "New conversation", updated: "Now", messages: [] }
}

function ChatMessage({ message }: { message: Message }) {
  if (message.role === "user") return <div className="mb-3 flex justify-end"><div className="max-w-[88%] rounded-2xl rounded-br-md bg-[#67558f] px-3 py-2.5 text-white shadow-sm"><p className="whitespace-pre-wrap text-[10px] leading-4">{message.content}</p></div></div>

  return <div className="mb-3 flex min-w-0 items-end gap-2">
    <span className="grid h-7 w-7 shrink-0 place-items-center rounded-xl bg-[#f0ebf8] text-[#66558f]"><Bot size={14} /></span>
    <div className="min-w-0 max-w-[94%] rounded-2xl rounded-bl-md border border-[#eeeaf4] bg-white p-3 shadow-[0_2px_8px_rgba(35,28,64,0.035)]">
      <p className="text-[10px] leading-4 text-[#514a66]">{message.content}</p>
      {message.brands && <div className="mt-2.5 space-y-2">{message.brands.map((brand) => <BrandMatch key={brand.name} {...brand} />)}</div>}
      {message.note && <div className="mt-3 rounded-xl bg-[#f8f6fb] p-2.5"><p className="flex items-center gap-1.5 text-[9px] font-bold text-[#514a66]"><Sparkles size={11} className="text-[#7665aa]" /> Suggested next step</p><p className="mt-1 text-[9px] leading-4 text-[#817b90]">{message.note}</p></div>}
    </div>
  </div>
}

function TypingIndicator() {
  return <div role="status" aria-live="polite" aria-label="Manager is thinking" className="mb-3 flex items-end gap-2">
    <span className="grid h-7 w-7 shrink-0 place-items-center rounded-xl bg-[#f0ebf8] text-[#66558f]"><Bot size={14} /></span>
    <div className="flex items-center gap-2 rounded-2xl rounded-bl-md border border-[#eeeaf4] bg-white px-3 py-2.5 shadow-[0_2px_8px_rgba(35,28,64,0.035)]">
      <span className="flex items-center gap-1" aria-hidden="true"><i className="manager-chat-typing-dot" /><i className="manager-chat-typing-dot" style={{ animationDelay: "160ms" }} /><i className="manager-chat-typing-dot" style={{ animationDelay: "320ms" }} /></span>
      <span className="text-[9px] font-medium text-[#89839a]">Thinking</span>
    </div>
  </div>
}

function makeTitle(text: string) {
  const normalized = text.replace(/\s+/g, " ").trim()
  return normalized.length > 38 ? `${normalized.slice(0, 38).trimEnd()}…` : normalized
}

function BrandMatch({ name, reason, score }: { name: string; reason: string; score: string }) {
  return <div className="flex min-w-0 items-center gap-2 rounded-xl border border-[#f0edf4] px-2.5 py-2"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-[#eee8f8] to-[#fceafa] text-[9px] font-extrabold text-[#66558f]">{name.slice(0, 1)}</span><span className="min-w-0 flex-1"><span className="block truncate text-[9px] font-bold text-[#514a66]">{name}</span><span className="mt-0.5 block truncate text-[8px] text-[#938ca0]">{reason}</span></span><span className="shrink-0 rounded-full bg-[#f3effa] px-1.5 py-1 text-[7px] font-bold text-[#66558f]">{score}</span></div>
}
