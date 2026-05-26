import { useEffect, useMemo, useRef, useState } from "react"
import { useSearchParams } from "react-router-dom"
import { Archive, RotateCcw, Send, Eye, AlertCircle, Clock, Repeat, ArrowLeft } from "lucide-react"
import {
  listConversations,
  getConversation,
  markConversationRead,
  archiveConversation,
  replyToConversation,
  toPublicUrl,
  type ConversationListItem,
  type ConversationDetail,
  type ThreadMessage,
} from "../lib/api"

type Tab = "open" | "archived"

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

export default function Inbox() {
  const [searchParams, setSearchParams] = useSearchParams()
  const initialConv = searchParams.get("conv")

  const [tab, setTab] = useState<Tab>("open")
  const [items, setItems] = useState<ConversationListItem[]>([])
  const [loadingList, setLoadingList] = useState(false)
  const [listErr, setListErr] = useState<string | null>(null)

  // Pré-seleciona a conversa via ?conv=... (vindo da home)
  const [activeId, setActiveId] = useState<string | null>(initialConv)
  const [detail, setDetail] = useState<ConversationDetail | null>(null)
  const [messages, setMessages] = useState<ThreadMessage[]>([])
  const [loadingDetail, setLoadingDetail] = useState(false)
  const [detailErr, setDetailErr] = useState<string | null>(null)

  const [replyText, setReplyText] = useState("")
  const [sending, setSending] = useState(false)
  const [sendErr, setSendErr] = useState<string | null>(null)
  const threadEndRef = useRef<HTMLDivElement | null>(null)

  // Fetch list
  useEffect(() => {
    let alive = true
    ;(async () => {
      setLoadingList(true)
      setListErr(null)
      try {
        const data = await listConversations({
          status: tab === "archived" ? "archived" : undefined,
          limit: 100,
        })
        if (!alive) return
        const filtered = tab === "open"
          ? data.items.filter(c => c.status !== "archived")
          : data.items
        setItems(filtered)
      } catch (e: any) {
        if (alive) setListErr(e?.message || "Failed to load")
      } finally {
        if (alive) setLoadingList(false)
      }
    })()
    return () => { alive = false }
  }, [tab])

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

  const totalUnread = useMemo(
    () => items.reduce((acc, it) => acc + (it.unreadCount || 0), 0),
    [items],
  )

  async function handleSend() {
    if (!activeId || !replyText.trim() || sending) return
    setSending(true)
    setSendErr(null)
    try {
      const html = `<p>${replyText.replace(/\n/g, "<br/>")}</p>`
      await replyToConversation(activeId, { html, text: replyText })
      setReplyText("")
      // refetch the thread
      const data = await getConversation(activeId)
      setDetail(data.conversation)
      setMessages(data.messages)
      // mover essa conversa pra topo da lista
      setItems(prev => {
        const updated = prev.map(it =>
          it.id === activeId
            ? { ...it, lastMessageAt: new Date().toISOString(), lastDirection: "outbound" as const, lastPreview: replyText.slice(0, 140) }
            : it,
        )
        updated.sort((a, b) => +new Date(b.lastMessageAt) - +new Date(a.lastMessageAt))
        return updated
      })
    } catch (e: any) {
      setSendErr(e?.message || "Failed to send")
    } finally {
      setSending(false)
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
    <main className="flex w-full h-full overflow-hidden pl-4 lg:pl-10 pt-4 lg:pt-10">
      {/* LIST — mobile: visível só quando não tem activeId; desktop: sempre visível */}
      <section className={`${activeId ? "hidden md:flex" : "flex"} flex-col w-full md:w-[360px] border-r border-[#e6e8ec] h-full`}>
        <div className="flex items-center justify-between pr-5 pb-4 border-b border-[#e6e8ec]">
          <h1 className="text-lg font-bold text-[#2f2b54]">Inbox</h1>
          {totalUnread > 0 && (
            <span className="text-xs bg-[#2f2b54] text-white rounded-full px-2 py-0.5">
              {totalUnread}
            </span>
          )}
        </div>

        {/* Tabs */}
        <div className="flex border-b border-[#e6e8ec]">
          {(["open", "archived"] as const).map(t => (
            <button
              key={t}
              onClick={() => { setTab(t); setActiveId(null) }}
              className={`flex-1 py-2 text-sm font-semibold transition ${
                tab === t
                  ? "text-[#2f2b54] border-b-2 border-[#2f2b54]"
                  : "text-[#64748b] hover:text-[#2f2b54]"
              }`}
            >
              {t === "open" ? "Active" : "Archived"}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto">
          {loadingList && <p className="text-sm text-[#64748b] p-4">Loading…</p>}
          {listErr && <p className="text-sm text-red-600 p-4">{listErr}</p>}
          {!loadingList && !listErr && items.length === 0 && (
            <p className="text-sm text-[#64748b] p-4">
              {tab === "archived" ? "No archived conversations." : "No conversations yet."}
            </p>
          )}

          {items.map(it => {
            const active = it.id === activeId
            return (
              <button
                key={it.id}
                onClick={() => setActiveId(it.id)}
                className={`w-full text-left px-4 py-3 border-b border-[#e6e8ec] hover:bg-[#f0f2f6] transition ${
                  active ? "bg-[#f0f2f6]" : ""
                }`}
              >
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-full bg-gray-300 overflow-hidden shrink-0">
                    {it.brandImageUrl && (
                      <img
                        src={toPublicUrl(it.brandImageUrl)}
                        alt={it.brandName}
                        className="w-full h-full object-cover"
                      />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className={`text-sm truncate ${it.unreadCount > 0 ? "font-bold text-[#2f2b54]" : "font-semibold text-[#2f2b54]"}`}>
                        {it.brandName}
                      </span>
                      <span className="text-xs text-[#64748b] shrink-0">
                        {formatRelative(it.lastMessageAt)}
                      </span>
                    </div>
                    <div className="text-xs text-[#64748b] truncate mt-0.5">
                      {it.lastDirection === "outbound" ? "You: " : ""}
                      {it.lastPreview || it.subject}
                    </div>
                  </div>
                  {it.unreadCount > 0 && (
                    <span className="w-2 h-2 rounded-full bg-[#2f2b54] shrink-0" />
                  )}
                </div>
              </button>
            )
          })}
        </div>
      </section>

      {/* DETAIL — mobile: visível quando activeId setado; desktop: sempre */}
      <section className={`${activeId ? "flex" : "hidden md:flex"} flex-col flex-1 h-full`}>
        {!activeId ? (
          <div className="flex-1 flex items-center justify-center text-[#64748b] text-base">
            Select a conversation to read it
          </div>
        ) : (
          <>
            {/* Header */}
            <div className="flex items-center justify-between px-4 md:px-6 py-4 border-b border-[#e6e8ec]">
              <div className="flex items-center gap-2 md:gap-3 min-w-0">
                {/* Back arrow mobile-only — volta pra lista */}
                <button
                  onClick={() => setActiveId(null)}
                  aria-label="Back to list"
                  className="md:hidden w-9 h-9 rounded-full hover:bg-[#f0f2f6] flex items-center justify-center text-[#64748b] shrink-0"
                >
                  <ArrowLeft size={18} />
                </button>
                <div className="w-10 h-10 rounded-full bg-gray-300 overflow-hidden shrink-0">
                  {detail?.brandImageUrl && (
                    <img
                      src={toPublicUrl(detail.brandImageUrl)}
                      alt={detail.brandName}
                      className="w-full h-full object-cover"
                    />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-base font-bold text-[#2f2b54] truncate">
                    {detail?.brandName || "…"}
                  </div>
                  <div className="text-xs text-[#64748b] truncate">{detail?.subject}</div>
                  {/* Follow-up indicator */}
                  {detail && detail.followupMax > 0 && (
                    <div className="text-xs text-[#64748b] mt-1 flex items-center gap-1.5">
                      <Clock size={12} />
                      {detail.nextFollowupAt ? (
                        <span>
                          Next follow-up {formatRelativeFuture(detail.nextFollowupAt)}
                          {" · "}
                          <span className="text-[#98a2b3]">
                            #{detail.followupIndex + 1} of {detail.followupMax}
                          </span>
                        </span>
                      ) : detail.status === "replied" ? (
                        <span className="text-[#98a2b3]">Follow-ups stopped (replied)</span>
                      ) : detail.followupIndex >= detail.followupMax ? (
                        <span className="text-[#98a2b3]">
                          Follow-up sequence complete ({detail.followupIndex}/{detail.followupMax})
                        </span>
                      ) : null}
                    </div>
                  )}
                </div>
              </div>
              <button
                onClick={() => handleArchive(detail?.status !== "archived")}
                className="text-sm text-[#64748b] hover:text-[#2f2b54] flex items-center gap-1.5 px-3 py-1.5 rounded-lg hover:bg-[#f0f2f6] transition"
                title={detail?.status === "archived" ? "Unarchive" : "Archive"}
              >
                {detail?.status === "archived" ? <RotateCcw size={16} /> : <Archive size={16} />}
                {detail?.status === "archived" ? "Unarchive" : "Archive"}
              </button>
            </div>

            {/* Thread */}
            <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
              {loadingDetail && <p className="text-sm text-[#64748b]">Loading…</p>}
              {detailErr && <p className="text-sm text-red-600">{detailErr}</p>}
              {messages.map(m => {
                const isOut = m.direction === "outbound"
                return (
                  <div key={m.id} className={`flex flex-col ${isOut ? "items-end" : "items-start"}`}>
                    <div
                      className={`max-w-[80%] rounded-2xl px-4 py-3 ${
                        isOut
                          ? "bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white"
                          : "bg-[#f0f2f6] text-[#2f2b54]"
                      }`}
                    >
                      <div className="text-xs opacity-80 mb-1 flex items-center flex-wrap gap-2">
                        <span>
                          {isOut ? "You" : m.fromName || "Brand"} ·{" "}
                          {formatRelative(m.createdAt)}
                        </span>
                        {/* Follow-up label */}
                        {m.isFollowup && (
                          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            isOut ? "bg-white/20 text-white" : "bg-[#2f2b54]/10 text-[#2f2b54]"
                          }`}>
                            <Repeat size={10} />
                            Follow-up #{m.followupIndex}
                          </span>
                        )}
                      </div>

                      {m.html ? (
                        <div
                          className={`prose prose-sm max-w-none ${isOut ? "prose-invert" : ""}`}
                          dangerouslySetInnerHTML={{ __html: m.html }}
                        />
                      ) : (
                        <div className="text-sm whitespace-pre-wrap">{m.text}</div>
                      )}
                    </div>

                    {/* Status footer (outbound only) */}
                    {isOut && (
                      <div className="text-xs text-[#98a2b3] mt-1 mr-1 flex items-center gap-2">
                        {(m.status === "bounced" || m.status === "failed") && (
                          <span className="flex items-center gap-1 text-red-500">
                            <AlertCircle size={12} />
                            {m.status === "bounced" ? "Bounced" : "Failed"}
                            {m.error ? `: ${m.error.slice(0, 60)}` : ""}
                          </span>
                        )}
                        {m.openCount > 0 && (
                          <span className="flex items-center gap-1" title={m.firstOpenAt ? `First opened ${new Date(m.firstOpenAt).toLocaleString()}` : ""}>
                            <Eye size={12} />
                            Opened
                            {m.openCount > 1 && ` ${m.openCount}x`}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
              <div ref={threadEndRef} />
            </div>

            {/* Composer */}
            <div className="border-t border-[#e6e8ec] px-6 py-4">
              {sendErr && <p className="text-sm text-red-600 mb-2">{sendErr}</p>}
              <div className="flex items-end gap-2">
                <textarea
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  rows={2}
                  placeholder="Reply…"
                  className="flex-1 resize-none rounded-2xl border border-[#e6e8ec] bg-white px-4 py-2 text-sm focus:outline-none"
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                      e.preventDefault()
                      handleSend()
                    }
                  }}
                />
                <button
                  onClick={handleSend}
                  disabled={!replyText.trim() || sending}
                  className="bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white rounded-full h-10 px-5 text-sm font-bold flex items-center gap-2 disabled:opacity-50 transition hover:opacity-90"
                >
                  <Send size={16} />
                  {sending ? "Sending…" : "Send"}
                </button>
              </div>
              <div className="text-xs text-[#98a2b3] mt-1.5">⌘/Ctrl+Enter to send</div>
            </div>
          </>
        )}
      </section>
    </main>
  )
}
