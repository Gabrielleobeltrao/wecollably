import { type FormEvent, useEffect, useMemo, useRef, useState } from "react"
import { useOutletContext } from "react-router-dom"
import { ArrowLeft, ChevronDown, Inbox, LoaderCircle, Mail, RefreshCw, Search, Send, UserRound } from "lucide-react"
import {
  getTalentCreatorConversation, getTalentManagerInbox, replyToTalentCreatorConversation,
  sendTalentCreatorEmail, type TalentManagerInboxResponse, type TalentWorkspaceOverview,
} from "../lib/api"

function escapeHtml(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replace(/\n/g, "<br/>")
}

export default function TalentInboxPage() {
  const { workspace } = useOutletContext<{ workspace: TalentWorkspaceOverview }>()
  const creators = workspace.manager?.creators || []
  const [creatorId, setCreatorId] = useState("")
  const [creatorPickerOpen, setCreatorPickerOpen] = useState(false)
  const creatorPickerRef = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState("")
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [data, setData] = useState<TalentManagerInboxResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<TalentManagerInboxResponse["conversations"][number] | null>(null)
  const [thread, setThread] = useState<any>(null)
  const [threadLoading, setThreadLoading] = useState(false)
  const [reply, setReply] = useState("")
  const [replySending, setReplySending] = useState(false)
  const [replyError, setReplyError] = useState("")
  const [composeOpen, setComposeOpen] = useState(false)
  const [sendAsCreatorId, setSendAsCreatorId] = useState("")
  const [recipients, setRecipients] = useState("")
  const [subject, setSubject] = useState("")
  const [body, setBody] = useState("")
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState("")
  const [notice, setNotice] = useState("")

  const creatorName = useMemo(() => new Map(creators.map((row) => [row.creator.id, row.creator.name])), [creators])
  const unreadByCreator = data?.unreadThreadsByCreator || {}
  const allCreatorUnreadThreads = creators.reduce((total, row) => total + (unreadByCreator[row.creator.id] || 0), 0)
  const selectedUnreadThreads = creatorId ? unreadByCreator[creatorId] || 0 : allCreatorUnreadThreads

  useEffect(() => {
    if (!creatorPickerOpen) return
    const closeOnOutsidePress = (event: PointerEvent) => {
      if (!creatorPickerRef.current?.contains(event.target as Node)) setCreatorPickerOpen(false)
    }
    document.addEventListener("pointerdown", closeOnOutsidePress)
    return () => document.removeEventListener("pointerdown", closeOnOutsidePress)
  }, [creatorPickerOpen])

  async function refresh() {
    setLoading(true)
    setError("")
    try {
      const fresh = await getTalentManagerInbox({ creatorId: creatorId || undefined, q: query, unread: unreadOnly, page, limit: 50 })
      setData(fresh)
      if (selected && !fresh.conversations.some((row) => row.id === selected.id && row.creatorId === selected.creatorId)) {
        setSelected(null)
        setThread(null)
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message.replaceAll("_", " ") : "Could not load inbox") }
    finally { setLoading(false) }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => { void refresh() }, query ? 220 : 0)
    return () => window.clearTimeout(timer)
  }, [creatorId, query, unreadOnly, page])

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
    if (!selected || !reply.trim()) return
    setReplySending(true)
    setReplyError("")
    try {
      await replyToTalentCreatorConversation(selected.creatorId, selected.id, { html: escapeHtml(reply.trim()), text: reply.trim() })
      setReply("")
      await openConversation(selected)
      await refresh()
    } catch (cause) { setReplyError(cause instanceof Error ? cause.message.replaceAll("_", " ") : "Could not send reply") }
    finally { setReplySending(false) }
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

  return <main className="flex h-full min-h-0 flex-col overflow-hidden bg-white text-[#201c35]">
    <header className={`${selected ? "hidden lg:flex" : "flex"} shrink-0 items-center justify-between gap-3 border-b border-[#e6e8ec] bg-white px-4 py-3 sm:px-6`}>
      <div className="flex min-w-0 items-center gap-2"><Inbox size={18} className="shrink-0 text-[#5e51a8]" /><div className="min-w-0"><h2 className="truncate text-sm font-bold text-[#2f2b54]">Creator inboxes</h2><p className="hidden text-[10px] text-[#64748b] sm:block">{data?.total.toLocaleString() || 0} conversations · {data?.unreadThreads || 0} unread</p></div></div>
      <div className="flex shrink-0 items-center gap-2"><span className="rounded-full bg-[#f4f0fa] px-2.5 py-1.5 text-[9px] font-bold text-[#68558f] sm:hidden">{data?.unreadThreads || 0} unread</span><button type="button" onClick={() => void refresh()} disabled={loading} aria-label="Refresh inbox" title="Refresh inbox" className="grid h-9 w-9 place-items-center rounded-xl border border-[#e6e8ec] text-[#64748b] hover:bg-[#f8f9fb] disabled:opacity-50"><RefreshCw size={14} className={loading ? "animate-spin" : ""} /></button><button type="button" onClick={() => { setSendAsCreatorId(creatorId); setSendError(""); setNotice(""); setComposeOpen(true) }} disabled={!creators.length} className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#5e51a8] to-[#bd389a] px-3.5 text-[11px] font-bold text-white disabled:opacity-50"><Mail size={13} />New email</button></div>
    </header>
    {notice && <div role="status" className="shrink-0 border-b border-emerald-100 bg-emerald-50 px-4 py-2 text-[10px] font-semibold text-emerald-800 sm:px-6">{notice}</div>}
    <div className={`${selected ? "hidden lg:flex" : "flex"} shrink-0 flex-wrap items-center gap-2 border-b border-[#e6e8ec] bg-white px-3 py-2 sm:px-5`}>
      <label className="relative min-w-[150px] flex-1"><Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#9891a5]" /><input value={query} onChange={(event) => { setQuery(event.target.value); setPage(1) }} placeholder="Search sender or subject" className="h-9 w-full rounded-xl border border-[#e8e4ee] bg-[#fcfbfe] pl-9 pr-3 text-[11px] outline-none focus:border-[#9985ca]" /></label>
      <div ref={creatorPickerRef} className="relative z-30 min-w-0 max-w-[230px] flex-1 sm:flex-none">
        <button type="button" aria-haspopup="listbox" aria-expanded={creatorPickerOpen} onClick={() => setCreatorPickerOpen((open) => !open)} className="flex h-9 w-full min-w-[155px] items-center gap-2 rounded-xl border border-[#e8e4ee] bg-white px-2.5 text-left text-[10px] font-semibold text-[#514a68] outline-none hover:bg-[#fbfaff]">
          <UserRound size={13} className="shrink-0 text-[#8272aa]"/><span className="min-w-0 flex-1 truncate">{creatorId ? creatorName.get(creatorId) || "Creator inbox" : "All creator inboxes"}</span>
          {selectedUnreadThreads > 0 && <span className="grid h-[18px] min-w-[18px] shrink-0 place-items-center rounded-full bg-gradient-to-r from-[#df4ca4] to-[#7451c7] px-1 text-[9px] font-extrabold leading-none text-white">{selectedUnreadThreads > 99 ? "99+" : selectedUnreadThreads}</span>}
          <ChevronDown size={13} className={`shrink-0 text-[#8d869a] transition-transform ${creatorPickerOpen ? "rotate-180" : ""}`}/>
        </button>
        {creatorPickerOpen && <div role="listbox" aria-label="Choose creator inbox" className="absolute right-0 top-full mt-1.5 max-h-72 w-[min(86vw,280px)] overflow-y-auto rounded-2xl border border-[#e8e4ee] bg-white p-1.5 shadow-xl">
          <button type="button" role="option" aria-selected={!creatorId} onClick={() => { setCreatorId(""); setPage(1); setCreatorPickerOpen(false) }} className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2.5 text-left ${!creatorId ? "bg-[#f4f0fa]" : "hover:bg-[#faf9fc]"}`}><span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-[#f0edf7] text-[#71658f]"><Inbox size={14}/></span><span className="min-w-0 flex-1 truncate text-[11px] font-bold text-[#433d58]">All creator inboxes</span>{allCreatorUnreadThreads > 0 && <span className="shrink-0 rounded-full bg-gradient-to-r from-[#df4ca4] to-[#7451c7] px-2 py-1 text-[9px] font-extrabold text-white">{allCreatorUnreadThreads} unread</span>}</button>
          {creators.map((row) => {
            const unread = unreadByCreator[row.creator.id] || 0
            const isSelected = creatorId === row.creator.id
            return <button key={row.creator.id} type="button" role="option" aria-selected={isSelected} onClick={() => { setCreatorId(row.creator.id); setPage(1); setCreatorPickerOpen(false) }} className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2.5 text-left ${isSelected ? "bg-[#f4f0fa]" : "hover:bg-[#faf9fc]"}`}><span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#e8e0fb] to-[#f8e3f1] text-[9px] font-extrabold text-[#6553a3]">{row.creator.name.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()}</span><span className="min-w-0 flex-1 truncate text-[11px] font-bold text-[#433d58]">{row.creator.name}</span>{unread > 0 && <span className="shrink-0 rounded-full bg-gradient-to-r from-[#df4ca4] to-[#7451c7] px-2 py-1 text-[9px] font-extrabold text-white">{unread} unread</span>}</button>
          })}
        </div>}
      </div>
      <button type="button" onClick={() => { setUnreadOnly((value) => !value); setPage(1) }} className={`h-9 rounded-xl border px-3 text-[10px] font-bold ${unreadOnly ? "border-[#7763af] bg-[#f3effa] text-[#65538f]" : "border-[#e8e4ee] bg-white text-[#817b90] hover:bg-[#f8f9fb]"}`}>Unread only</button>
    </div>
    {error && <div role="alert" className="shrink-0 border-b border-rose-100 bg-rose-50 px-4 py-2 text-[10px] text-rose-700 sm:px-6">{error}</div>}
    <div className="grid min-h-0 flex-1 overflow-hidden lg:grid-cols-[minmax(300px,.9fr)_minmax(0,1.5fr)]">
      <section className={`${selected ? "hidden lg:flex" : "flex"} min-h-0 min-w-0 flex-col border-r border-[#e6e8ec] bg-white`}>
        <div className="flex h-8 shrink-0 items-center border-b border-[#e6e8ec] px-4 text-[9px] font-semibold text-[#98a2b3]"><span>{creatorId ? creatorName.get(creatorId) || "Creator inbox" : "All mail"}</span><span className="ml-auto">{data?.total || 0} conversations</span></div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {loading && !data ? <div className="space-y-2 p-4">{[0, 1, 2, 3].map((item) => <div key={item} className="animate-pulse border-b border-[#f0edf4] py-3"><div className="h-3 w-2/5 rounded bg-[#f0edf4]"/><div className="mt-2 h-3 w-4/5 rounded bg-[#f5f2f8]"/><div className="mt-2 h-2 w-3/5 rounded bg-[#f5f2f8]"/></div>)}</div> : data?.conversations.length ? data.conversations.map((row) => { const unread = row.unreadCount > 0; const creator = row.creator?.name || creatorName.get(row.creatorId) || "Creator"; return <button key={`${row.creatorId}:${row.id}`} type="button" onClick={() => void openConversation(row)} className={`flex w-full items-start gap-2.5 border-b border-[#e6e8ec] px-3 py-3 text-left transition hover:bg-[#f8f9fb] sm:px-4 ${selected?.id === row.id && selected.creatorId === row.creatorId ? "bg-[#f0edff]" : "bg-white"}`}>
            <span className="relative mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#e4a94e] to-[#bf3d9c] text-[11px] font-bold text-white">{row.recipient.slice(0, 1).toUpperCase()}{unread && <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-gradient-to-br from-[#f3bf3f] to-[#ce3d9d] ring-2 ring-white"/>}</span>
            <span className="min-w-0 flex-1"><span className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate text-[11px] font-bold text-[#2f2b54]">{row.recipient}</span><span className={`shrink-0 text-[9px] tabular-nums ${unread ? "font-bold text-[#bf2d99]" : "text-[#98a2b3]"}`}>{row.lastMessageAt ? new Date(row.lastMessageAt).toLocaleDateString() : ""}</span></span><span className={`mt-0.5 block truncate text-[11px] ${unread ? "font-bold text-[#2f2b54]" : "font-semibold text-[#514a68]"}`}>{row.subject || "(no subject)"}</span><span className="mt-0.5 block line-clamp-2 text-[10px] leading-4 text-[#64748b]">{row.latest?.direction === "outbound" ? "You: " : ""}{row.latest?.text || row.recipient}</span><span className="mt-1 block truncate text-[9px] font-medium text-[#8f83b4]">{creator} · sent as this creator</span></span>
          </button>}) : !loading ? <div className="flex min-h-64 flex-col items-center justify-center px-5 text-center"><Inbox size={25} className="text-[#98a2b3]"/><p className="mt-2 text-xs font-semibold text-[#64748b]">No conversations found</p><p className="mt-1 max-w-xs text-[10px] leading-4 text-[#9a94a7]">Try another search or choose a different creator inbox.</p></div> : null}
        </div>
        {data && data.totalPages > 1 && <div className="flex shrink-0 items-center justify-between border-t border-[#e6e8ec] px-3 py-2 text-[9px] text-[#64748b]"><span>Page {data.page} of {data.totalPages} · {data.total}</span><span className="flex gap-1"><button type="button" disabled={page <= 1 || loading} onClick={() => setPage((value) => value - 1)} className="rounded-lg px-2 py-1 font-semibold text-[#5e51a8] hover:bg-[#f0edff] disabled:opacity-40">Previous</button><button type="button" disabled={page >= data.totalPages || loading} onClick={() => setPage((value) => value + 1)} className="rounded-lg px-2 py-1 font-semibold text-[#5e51a8] hover:bg-[#f0edff] disabled:opacity-40">Next</button></span></div>}
      </section>
      <section className={`${selected ? "flex" : "hidden lg:flex"} min-h-0 min-w-0 flex-col overflow-hidden bg-[#f8f9fb]`}>
        {selected ? <>
          <header className="flex shrink-0 items-center justify-between gap-3 border-b border-[#e6e8ec] bg-white px-3 py-2.5 sm:px-5"><div className="flex min-w-0 items-center gap-2.5"><button type="button" onClick={() => { setSelected(null); setThread(null) }} aria-label="Back to inbox" className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[#64748b] hover:bg-[#f0f2f6] lg:hidden"><ArrowLeft size={16}/></button><span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#e4a94e] to-[#bf3d9c] text-[11px] font-bold text-white">{selected.recipient.slice(0, 1).toUpperCase()}</span><div className="min-w-0"><div className="truncate text-[12px] font-bold text-[#2f2b54]">{selected.recipient}</div><div className="truncate text-[9px] text-[#8f83b4]">{selected.creator?.name || creatorName.get(selected.creatorId)} · sent as this creator</div></div></div><button type="button" onClick={() => void openConversation(selected)} disabled={threadLoading} aria-label="Reload conversation" className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[#64748b] hover:bg-[#f0f2f6] disabled:opacity-50"><RefreshCw size={14} className={threadLoading ? "animate-spin" : ""}/></button></header>
          <div className="shrink-0 border-b border-[#e6e8ec] bg-white px-4 py-3 sm:px-6"><h3 className="text-sm font-bold text-[#2f2b54]">{thread?.subject || selected.subject || "(no subject)"}</h3></div>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 sm:p-6">
            {threadLoading && <p className="text-xs text-[#898398]">Loading email…</p>}
            {replyError && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">{replyError}</div>}
            {(thread?.messages || []).map((message: any) => <article key={message.id} className={`max-w-[92%] rounded-2xl border p-3 sm:p-4 ${message.direction === "outbound" ? "ml-auto border-[#ded8ef] bg-[#f2eff9]" : "mr-auto border-[#e6e8ec] bg-white"}`}><div className="flex items-center justify-between gap-2 text-[9px] font-bold text-[#817b90]"><span>{message.direction === "outbound" ? (message.sentByManager ? "Sent by manager" : "Creator") : message.fromName || message.fromAddress || selected.recipient}</span><span>{new Date(message.createdAt).toLocaleString()}</span></div><div className="mt-2 whitespace-pre-wrap break-words text-xs leading-5 text-[#514a68]">{message.text || "(No plain-text content)"}</div></article>)}
          </div>
          <form onSubmit={(event) => void submitReply(event)} className="shrink-0 border-t border-[#e6e8ec] bg-white p-3 sm:p-4"><textarea value={reply} onChange={(event) => setReply(event.target.value)} rows={3} placeholder={`Reply as ${selected.creator?.name || "creator"}…`} disabled={threadLoading || replySending} className="w-full resize-y rounded-xl border border-[#e8e4ee] bg-[#fcfbfe] p-3 text-xs leading-5 outline-none focus:border-[#9985ca] disabled:opacity-60"/><div className="mt-2 flex items-center justify-between gap-2"><span className="text-[9px] text-[#9992a6]">Reply sends from this creator’s inbox identity.</span><button type="submit" disabled={!reply.trim() || replySending || threadLoading} className="inline-flex h-9 items-center gap-2 rounded-xl bg-gradient-to-r from-[#5e51a8] to-[#bd389a] px-3 text-[10px] font-bold text-white disabled:opacity-40">{replySending ? <LoaderCircle size={13} className="animate-spin"/> : <Send size={13}/>}Send reply</button></div></form>
        </> : <div className="m-auto max-w-xs px-6 text-center"><Inbox size={28} className="mx-auto text-[#a6a0b2]"/><p className="mt-3 text-xs font-semibold text-[#64748b]">Select an email</p><p className="mt-1 text-[10px] leading-5 text-[#9a94a7]">Choose a conversation from the list to read and reply.</p></div>}
      </section>
    </div>
    {composeOpen && <div className="fixed inset-0 z-[1500] flex items-center justify-center bg-[#201b3c]/50 p-3 backdrop-blur-sm" onMouseDown={(event) => { if (event.target === event.currentTarget && !sending) setComposeOpen(false) }}><form onSubmit={(event) => void submitCompose(event)} className="w-full max-w-lg rounded-3xl bg-white p-5 shadow-2xl sm:p-6"><header className="flex items-start justify-between gap-3"><div><h3 className="text-sm font-extrabold text-[#302b43]">Compose email</h3><p className="mt-1 text-[10px] text-[#898398]">Choose which creator identity will send it.</p></div><button type="button" onClick={() => setComposeOpen(false)} aria-label="Close" className="text-[#898398]">×</button></header>{sendError && <p role="alert" className="mt-3 text-xs text-rose-600">{sendError}</p>}<div className="mt-4 space-y-3"><label className="block text-[10px] font-bold text-[#655d77]">Send from<select required value={sendAsCreatorId} onChange={(event) => setSendAsCreatorId(event.target.value)} className="mt-1 h-10 w-full rounded-xl border border-[#e8e4ee] bg-white px-3 text-xs outline-none"><option value="">Choose creator account</option>{creators.map((row) => <option key={row.creator.id} value={row.creator.id}>{row.creator.name}</option>)}</select></label><label className="block text-[10px] font-bold text-[#655d77]">To<input required value={recipients} onChange={(event) => setRecipients(event.target.value)} placeholder="brand@example.com" className="mt-1 h-10 w-full rounded-xl border border-[#e8e4ee] px-3 text-xs outline-none" /></label><label className="block text-[10px] font-bold text-[#655d77]">Subject<input required value={subject} onChange={(event) => setSubject(event.target.value)} className="mt-1 h-10 w-full rounded-xl border border-[#e8e4ee] px-3 text-xs outline-none" /></label><label className="block text-[10px] font-bold text-[#655d77]">Message<textarea required rows={6} value={body} onChange={(event) => setBody(event.target.value)} className="mt-1 w-full rounded-xl border border-[#e8e4ee] px-3 py-2 text-xs leading-5 outline-none" /></label></div><footer className="mt-4 flex justify-end gap-2"><button type="button" onClick={() => setComposeOpen(false)} className="h-9 rounded-xl px-3 text-xs font-semibold text-[#817b90]">Cancel</button><button type="submit" disabled={sending} className="inline-flex h-9 items-center gap-2 rounded-xl bg-gradient-to-r from-[#5e51a8] to-[#bd389a] px-4 text-xs font-bold text-white disabled:opacity-50">{sending ? <LoaderCircle size={13} className="animate-spin" /> : <Send size={13} />}Send</button></footer></form></div>}
  </main>
}
