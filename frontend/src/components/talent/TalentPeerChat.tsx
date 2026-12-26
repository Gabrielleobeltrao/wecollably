import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react"
import { useLocation, useNavigate } from "react-router-dom"
import { ArrowLeft, ArrowUp, LoaderCircle, MessageCircle, Search, X } from "lucide-react"
import { getTalentPeerChat, listTalentPeerChats, sendTalentPeerChatMessage, type TalentPeerChatConversation, type TalentPeerChatListItem, type TalentWorkspaceOverview } from "../../lib/api"

type TalentPeerChatProps = { workspace?: TalentWorkspaceOverview | null }
type PeerRow = { key: string; partnerId: string; targetCreatorId?: string; name: string; username?: string; kind: "Creator" | "Talent Manager" }

export function TalentPeerChatButton({ creatorId, className = "", label = "Message your Talent partner" }: { creatorId?: string; className?: string; label?: string }) {
  return <button type="button" onClick={() => window.dispatchEvent(new CustomEvent("wecollably:open-talent-peer-chat", { detail: { creatorId } }))} className={className}>
    <MessageCircle size={14} />{label}
  </button>
}

export default function TalentPeerChat({ workspace }: TalentPeerChatProps) {
  const location = useLocation()
  const navigate = useNavigate()
  const isTalentRoute = location.pathname.startsWith("/talent")
  const [open, setOpen] = useState(false)
  const [mobileView, setMobileView] = useState<"list" | "conversation">("list")
  const [conversation, setConversation] = useState<TalentPeerChatConversation | null>(null)
  const [peerChats, setPeerChats] = useState<TalentPeerChatListItem[]>([])
  const [conversationSearch, setConversationSearch] = useState("")
  const [creatorId, setCreatorId] = useState<string | undefined>()
  const [draft, setDraft] = useState("")
  const [loading, setLoading] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState("")
  const panelRef = useRef<HTMLElement | null>(null)
  const messagesRef = useRef<HTMLDivElement | null>(null)

  const contacts = useMemo<PeerRow[]>(() => {
    const managedCreators = workspace?.manager?.creators || []
    if (managedCreators.length) return managedCreators.map(({ creator }) => ({
      key: `creator:${creator.id}`, partnerId: creator.id, targetCreatorId: creator.id,
      name: creator.name, username: creator.username, kind: "Creator",
    }))
    return (workspace?.creatorViews || []).flatMap((relationship) => {
      if (relationship.status !== "active" || relationship.managerStatus !== "active" || !relationship.manager) return []
      return [{ key: `manager:${relationship.manager.id}`, partnerId: relationship.manager.id, name: relationship.manager.name, username: relationship.manager.username, kind: "Talent Manager" as const }]
    })
  }, [workspace])

  const refreshPeerChats = useCallback(async () => {
    try {
      const chats = await listTalentPeerChats()
      setPeerChats(chats)
      return chats
    } catch (cause) {
      setError(cause instanceof Error ? cause.message.replaceAll("_", " ") : "Could not load Talent conversations")
      return []
    }
  }, [])

  useEffect(() => {
    if (isTalentRoute && workspace) void refreshPeerChats()
  }, [isTalentRoute, refreshPeerChats, workspace])

  const refresh = useCallback(async (targetCreatorId?: string) => {
    try {
      const fresh = await getTalentPeerChat(targetCreatorId)
      setConversation(fresh)
      setError("")
      if (isTalentRoute) void refreshPeerChats()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message.replaceAll("_", " ") : "Could not load Talent chat")
    }
  }, [isTalentRoute, refreshPeerChats])

  const openChat = useCallback(async (requestedCreatorId?: string) => {
    const targetCreatorId = requestedCreatorId ?? creatorId ?? contacts[0]?.targetCreatorId
    setCreatorId(targetCreatorId)
    setMobileView("conversation")
    setOpen(true)
    setLoading(true)
    setError("")
    try { setConversation(await getTalentPeerChat(targetCreatorId)) }
    catch (cause) { setError(cause instanceof Error ? cause.message.replaceAll("_", " ") : "Could not load Talent chat") }
    finally { setLoading(false) }
  }, [contacts, creatorId])

  const openConversationPanel = useCallback(async () => {
    setOpen(true)
    setLoading(false)
    setError("")
    const chats = await refreshPeerChats()
    if (!chats.length) {
      const firstContact = contacts[0]
      if (firstContact) {
        await openChat(firstContact.targetCreatorId)
      } else {
        setConversation(null)
        setMobileView("list")
      }
      return
    }
    const mostRecent = chats[0]
    const targetCreatorId = workspace?.manager?.creators.length ? mostRecent.creatorId : undefined
    await openChat(targetCreatorId)
  }, [contacts, openChat, refreshPeerChats, workspace?.manager?.creators.length])

  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ creatorId?: string }>).detail
      void openChat(detail?.creatorId)
    }
    window.addEventListener("wecollably:open-talent-peer-chat", handler)
    return () => window.removeEventListener("wecollably:open-talent-peer-chat", handler)
  }, [openChat])

  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ creatorId?: string }>).detail
      const nextCreatorId = detail?.creatorId || undefined
      setCreatorId(nextCreatorId)
      if (open && nextCreatorId) void openChat(nextCreatorId)
    }
    window.addEventListener("wecollably:talent-selected-creator", handler)
    return () => window.removeEventListener("wecollably:talent-selected-creator", handler)
  }, [open, openChat])

  useEffect(() => {
    if (!location.pathname.startsWith("/talent") || new URLSearchParams(location.search).get("openTalentChat") !== "1") return
    void openConversationPanel()
    navigate({ pathname: location.pathname, search: "" }, { replace: true })
  }, [location.pathname, location.search, navigate, openConversationPanel])

  useEffect(() => {
    if (!open || !conversation?.id) return
    const interval = window.setInterval(() => { void refresh(creatorId) }, 8_000)
    return () => window.clearInterval(interval)
  }, [conversation?.id, creatorId, open, refresh])

  useEffect(() => {
    if (!open) return
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (panelRef.current && !panelRef.current.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener("pointerdown", closeOnOutsidePointer)
    return () => document.removeEventListener("pointerdown", closeOnOutsidePointer)
  }, [open])

  useEffect(() => {
    const node = messagesRef.current
    if (node) node.scrollTop = node.scrollHeight
  }, [conversation?.messages.length, open])

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const content = draft.trim()
    if (!content || !conversation || sending) return
    setSending(true)
    setError("")
    try {
      const fresh = await sendTalentPeerChatMessage(conversation.id, content)
      setConversation(fresh)
      setDraft("")
      if (isTalentRoute) void refreshPeerChats()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message.replaceAll("_", " ") : "Could not send message")
    } finally { setSending(false) }
  }

  if (!open) {
    if (!isTalentRoute || !workspace || !contacts.length) return null
    return <button type="button" onClick={() => void openConversationPanel()} aria-label="Open Talent conversations" title="Talent conversations" className="fixed bottom-[124px] right-4 z-[400] grid h-14 w-14 place-items-center rounded-full border-[3px] border-transparent bg-white text-[#5e51a8] shadow-[0_10px_30px_rgba(58,42,94,0.22)] transition hover:-translate-y-0.5 hover:shadow-[0_14px_36px_rgba(58,42,94,0.30)] sm:bottom-16 sm:right-6" style={{ background: "linear-gradient(#fff,#fff) padding-box, linear-gradient(45deg,#5e51a8,#bd389a) border-box" }}><MessageCircle size={24} strokeWidth={2.3} /></button>
  }

  const showConversationList = contacts.length > 0
  const visiblePeerChats = peerChats.filter((chat) => `${chat.partner.name} ${chat.partner.username || ""}`.toLowerCase().includes(conversationSearch.trim().toLowerCase()))
  const selectedPeer = contacts.find((row) => row.partnerId === conversation?.partner.id)
    || contacts.find((row) => row.targetCreatorId === creatorId)
  const isManager = Boolean(workspace?.manager?.creators.length)

  return <div className="pointer-events-none fixed inset-0 z-[600] flex items-end justify-end sm:p-6">
    <section ref={panelRef} aria-label="Talent conversations" className="pointer-events-auto flex h-[100dvh] w-full overflow-hidden border border-[#e8e3ef] bg-white shadow-2xl sm:h-[min(700px,calc(100dvh-48px))] sm:w-[min(900px,calc(100vw-48px))] sm:rounded-[24px] sm:shadow-[0_22px_80px_rgba(35,28,64,0.24)]">
      {showConversationList && <aside aria-label="Talent conversation list" className={`${mobileView === "list" ? "flex" : "hidden md:flex"} w-full shrink-0 flex-col border-r border-[#eeeaf4] bg-[#faf8fd] md:w-[260px]`}>
        <div className="px-4 pb-2 pt-4">
          <div className="flex items-start gap-2"><div className="min-w-0 flex-1"><div className="flex items-center gap-2"><h2 className="text-sm font-extrabold text-[#51417a]">Conversations</h2><span className="rounded-full bg-[#f0ebf8] px-2 py-0.5 text-[9px] font-bold text-[#66558f]">{peerChats.length}</span></div><label className="relative mt-2 block"><Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#a39bae]" /><input value={conversationSearch} onChange={(event) => setConversationSearch(event.target.value)} placeholder="Search creators" aria-label="Search Talent conversations" className="h-8 w-full rounded-lg border border-[#e9e5ef] bg-white pl-8 pr-2 text-[11px] text-[#514a66] outline-none placeholder:text-[#aaa4b3] focus:border-[#b7a8d1]" /></label></div><button type="button" onClick={() => setOpen(false)} aria-label="Close Talent conversations" title="Close conversations" className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-[#e8e2ef] bg-white text-[#766f86] transition hover:bg-[#f4eff9] md:hidden"><X size={15} /></button></div>
        </div>
        <nav className="mt-2 min-h-0 flex-1 space-y-1 overflow-y-auto px-2.5 pb-3">
          {visiblePeerChats.map((row) => {
            const active = row.partner.id === conversation?.partner.id
            return <button key={row.id} type="button" onClick={() => void openChat(isManager ? row.creatorId : undefined)} className={`flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left transition ${active ? "bg-[#eee9f6]" : "hover:bg-white"}`}>
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#e8e0fb] to-[#f8e3f1] text-[10px] font-extrabold text-[#6553a3]">{row.partner.name.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()}</span>
              <span className="min-w-0 flex-1"><span className="block truncate text-[11px] font-bold text-[#514a66]">{row.partner.name.split(/\s+/).slice(0, 2).join(" ")}</span><span className="mt-0.5 block truncate text-[10px] text-[#9690a4]">{isManager ? "Creator" : "Talent Manager"}</span></span>
              {row.unreadCount > 0 ? <span className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-gradient-to-r from-[#f3bf3f] via-[#e87428] to-[#bf2d99] px-1 text-[8px] font-extrabold text-white">{row.unreadCount > 9 ? "9+" : row.unreadCount}</span> : <MessageCircle size={13} className="shrink-0 text-[#8a78b8]" />}
            </button>
          })}
          {!peerChats.length && <p className="px-2 py-5 text-center text-[11px] leading-5 text-[#9690a4]">No conversations yet. Messages will appear here after you start chatting.</p>}
          {peerChats.length > 0 && !visiblePeerChats.length && <p className="px-2 py-5 text-center text-[11px] leading-5 text-[#9690a4]">No creators match that search.</p>}
        </nav>
        <div className="border-t border-[#eeeaf4] px-4 py-2.5 text-[10px] leading-4 text-[#9a94a8]">Private conversations between each manager and creator.</div>
      </aside>}

      <main className={`${showConversationList && mobileView === "list" ? "hidden md:flex" : "flex"} relative min-w-0 flex-1 flex-col bg-white`}>
        <header className="flex shrink-0 items-center gap-2.5 border-b border-[#eeeaf4] bg-[linear-gradient(90deg,rgba(243,191,63,.055),rgba(191,45,153,.055),rgba(94,81,168,.07))] px-3.5 py-3 sm:px-4">
          {showConversationList && <button type="button" onClick={() => setMobileView("list")} aria-label="Back to conversations" className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[#766f86] hover:bg-[#f5f2f8] md:hidden"><ArrowLeft size={16} /></button>}
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white text-[#66558f] shadow-sm"><MessageCircle size={17} /></span>
          <div className="min-w-0 flex-1"><h3 className="truncate text-sm font-extrabold text-[#413a55]">{conversation?.partner.name || selectedPeer?.name || "Talent conversation"}</h3><p className="mt-0.5 truncate text-[10px] text-[#89839a]">{selectedPeer?.kind || "Private Talent conversation"}</p></div>
          <button type="button" onClick={() => setOpen(false)} aria-label="Close Talent chat" title="Close chat" className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-[#e8e2ef] bg-white text-[#766f86] transition hover:bg-[#f4eff9]"><X size={15} /></button>
        </header>
        {loading && <div role="status" aria-label="Loading conversation" className="pointer-events-none absolute left-1/2 top-[58px] z-30 grid h-8 w-8 -translate-x-1/2 place-items-center rounded-full border border-[#e9e5ef] bg-white/95 text-[#817991] shadow-[0_3px_12px_rgba(45,35,72,.12)]"><LoaderCircle size={15} className="animate-spin" /></div>}
        <div ref={messagesRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-[#fcfaff] px-4 py-5 sm:px-6">
          {!loading && !conversation && !error && <div className="mx-auto flex h-full max-w-sm flex-col items-center justify-center text-center"><span className="grid h-12 w-12 place-items-center rounded-2xl bg-[#f0ebf8] text-[#66558f]"><MessageCircle size={21} /></span><h3 className="mt-3 text-sm font-extrabold text-[#3c3652]">{peerChats.length ? "Choose a conversation" : "No conversations yet"}</h3><p className="mt-1 text-xs leading-5 text-[#89839a]">{peerChats.length ? "Select a creator or manager from the list to continue." : "Start a message from the creator overview. Your conversation will appear here after the first message is sent."}</p></div>}
          {!loading && conversation?.messages.length === 0 && <div className="mx-auto flex h-full max-w-sm flex-col items-center justify-center text-center"><span className="grid h-12 w-12 place-items-center rounded-2xl bg-[#f0ebf8] text-[#66558f]"><MessageCircle size={21} /></span><h3 className="mt-3 text-sm font-extrabold text-[#3c3652]">A direct line between you</h3><p className="mt-1 text-xs leading-5 text-[#89839a]">This is one shared conversation for this Talent relationship. Messages stay here for both of you.</p></div>}
          {(conversation?.messages || []).map((message) => <article key={message.id} className={`max-w-[88%] rounded-2xl px-4 py-3 ${message.role === "user" ? "ml-auto rounded-br-md bg-[#67558f] text-white" : "mr-auto rounded-bl-md border border-[#e9e5ef] bg-white text-[#454057]"}`}><div className={`text-[9px] font-bold ${message.role === "user" ? "text-white/70" : "text-[#928ba0]"}`}>{message.senderName} · {new Date(message.createdAt).toLocaleString()}</div><p className="mt-1 whitespace-pre-wrap break-words text-xs leading-5">{message.content}</p></article>)}
          {error && <p role="alert" className="mx-auto max-w-sm rounded-xl border border-rose-200 bg-rose-50 p-3 text-center text-xs font-semibold text-rose-700">{error}</p>}
        </div>
        <form onSubmit={(event) => void send(event)} className="flex shrink-0 items-end gap-2 border-t border-[#eeeaf3] bg-white p-3 sm:p-4"><textarea value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={4000} rows={2} placeholder="Write a message…" disabled={loading || sending || !conversation} className="max-h-32 min-h-11 flex-1 resize-y rounded-2xl border border-[#e5e1eb] bg-[#fbfaff] px-3.5 py-3 text-xs leading-5 text-[#373249] outline-none focus:border-[#9985ca] disabled:opacity-60" /><button type="submit" disabled={loading || sending || !draft.trim() || !conversation} aria-label="Send Talent message" className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-r from-[#5e51a8] to-[#bd389a] text-white disabled:opacity-40">{sending ? <LoaderCircle size={16} className="animate-spin" /> : <ArrowUp size={17} />}</button></form>
      </main>
    </section>
  </div>
}
