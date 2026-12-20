import { useEffect, useMemo, useState } from "react"
import { Link } from "react-router-dom"
import { ChevronDown, ChevronRight, Inbox, LoaderCircle, Mail } from "lucide-react"
import { getTalentBrandContactHistory, type TalentBrandHistoryContact } from "../../lib/api"

function when(value: string) { return new Date(value).toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) }

export default function TalentBrandEmailHistoryPanel({ brandId, collapsed, onToggleCollapsed }: { brandId: string; collapsed: boolean; onToggleCollapsed: () => void }) {
  const [creatorFilter, setCreatorFilter] = useState("")
  const [emailFilter, setEmailFilter] = useState("")
  const [contacts, setContacts] = useState<TalentBrandHistoryContact[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [expandedCreator, setExpandedCreator] = useState("")

  useEffect(() => {
    let live = true
    setLoading(true); setError("")
    void (async () => {
      try {
        const firstPage = await getTalentBrandContactHistory(brandId, 1, 100)
        const remainingPages = await Promise.all(Array.from({ length: Math.max(0, firstPage.totalPages - 1) }, (_, index) => getTalentBrandContactHistory(brandId, index + 2, 100)))
        if (live) {
          setContacts([...firstPage.contacts, ...remainingPages.flatMap((page) => page.contacts)])
          setExpandedCreator("")
        }
      } catch (cause) {
        if (live) setError(cause instanceof Error ? cause.message.replaceAll("_", " ") : "Could not load send history")
      } finally { if (live) setLoading(false) }
    })()
    return () => { live = false }
  }, [brandId])

  const creators = useMemo(() => [...new Map(contacts.map((contact) => [contact.creatorId, { id: contact.creatorId, name: contact.creatorName }])).values()].sort((a, b) => a.name.localeCompare(b.name)), [contacts])
  const emails = useMemo(() => [...new Set(contacts.map((contact) => contact.recipient).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [contacts])
  const groups = useMemo(() => {
    const map = new Map<string, { id: string; name: string; contacts: TalentBrandHistoryContact[] }>()
    contacts.filter((contact) => (!creatorFilter || contact.creatorId === creatorFilter) && (!emailFilter || contact.recipient.toLowerCase() === emailFilter.toLowerCase())).forEach((contact) => {
      const row = map.get(contact.creatorId) || { id: contact.creatorId, name: contact.creatorName, contacts: [] }
      row.contacts.push(contact); map.set(contact.creatorId, row)
    })
    return [...map.values()]
  }, [contacts, creatorFilter, emailFilter])

  return <aside className={`flex min-h-0 flex-col overflow-hidden rounded-2xl border border-[#eae7f0] bg-white ${collapsed ? "h-full items-center p-1" : "h-full"}`}>
    {collapsed ? <button type="button" aria-label="Expand recent sends" title="Expand recent sends" onClick={onToggleCollapsed} className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[#807894] hover:bg-[#f4f1f8]"><ChevronRight size={15}/></button> : <>
    <header className="shrink-0 border-b border-[#f0edf4] px-3.5 py-3"><div className="flex items-center gap-2"><span className="grid h-7 w-7 place-items-center rounded-lg bg-[#f0ebfa] text-[#7059ac]"><Mail size={13}/></span><div className="min-w-0 flex-1"><h3 className="text-[11px] font-extrabold text-[#342f49]">Brand send history</h3><p className="truncate text-[9px] text-[#918ba0]">All creators and contacts · {contacts.length} sends</p></div><button type="button" aria-expanded={!collapsed} onClick={onToggleCollapsed} title="Collapse recent sends" className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-[#807894] hover:bg-[#f4f1f8]"><ChevronRight size={14} className="rotate-180"/></button></div>
      <div className="mt-2 grid grid-cols-2 gap-2"><label className="min-w-0 text-[8px] font-bold text-[#817990]">Creator<select value={creatorFilter} onChange={(event) => setCreatorFilter(event.target.value)} className="mt-1 h-8 w-full rounded-lg border border-[#e8e4ee] bg-white px-2 text-[9px] font-medium text-[#514a68]"><option value="">All creators</option>{creators.map((creator) => <option key={creator.id} value={creator.id}>{creator.name}</option>)}</select></label><label className="min-w-0 text-[8px] font-bold text-[#817990]">Contact<select value={emailFilter} onChange={(event) => setEmailFilter(event.target.value)} className="mt-1 h-8 w-full rounded-lg border border-[#e8e4ee] bg-white px-2 text-[9px] font-medium text-[#514a68]"><option value="">All contacts</option>{emails.map((email) => <option key={email} value={email}>{email}</option>)}</select></label></div>
    </header>
    <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-2.5">
      {loading ? <div className="flex items-center justify-center gap-2 py-8 text-[10px] text-[#898398]"><LoaderCircle size={13} className="animate-spin"/>Loading history…</div> : error ? <p role="alert" className="rounded-lg bg-rose-50 p-2.5 text-[9px] text-rose-700">{error}</p> : !groups.length ? <div className="px-2 py-8 text-center"><Inbox size={19} className="mx-auto text-[#b2aabf]"/><p className="mt-2 text-[10px] font-bold text-[#686178]">No sends for this brand yet</p><p className="mt-1 text-[9px] leading-4 text-[#9a94a7]">Try another creator or contact filter.</p></div> : groups.map((group) => {
        const expanded = expandedCreator === group.id
        return <section key={group.id} className={`overflow-hidden rounded-xl border ${expanded ? "border-[#dcd4ec] bg-[#fcfbfe]" : "border-[#eeeaf3] bg-white"}`}>
          <button type="button" aria-expanded={expanded} onClick={() => setExpandedCreator(expanded ? "" : group.id)} className="flex w-full items-center gap-2 p-2.5 text-left"><span className="min-w-0 flex-1"><span className="block truncate text-[10px] font-extrabold text-[#433d58]">{group.name}</span><span className="mt-0.5 block text-[8px] text-[#8f899d]">Last sent · {when(group.contacts[0].contactedAt)} · {group.contacts.length} message{group.contacts.length === 1 ? "" : "s"}</span></span><ChevronDown size={13} className={`shrink-0 text-[#8d869b] transition-transform ${expanded ? "rotate-180" : ""}`}/></button>
          {expanded && <div className="space-y-1.5 border-t border-[#eeeaf3] p-2">{group.contacts.map((contact) => <article key={contact.id} className="rounded-lg border border-[#efecf3] bg-white p-2"><div className="flex items-start justify-between gap-1.5"><span className="min-w-0 truncate text-[9px] font-bold text-[#514a68]">{contact.subject}</span><span className="shrink-0 text-[8px] text-[#928ba0]">{when(contact.contactedAt)}</span></div><p className="mt-1 truncate text-[8px] text-[#918ba0]">To: {contact.recipient}</p><Link to={`/talent/inbox?creatorId=${encodeURIComponent(contact.creatorId)}&conversationId=${encodeURIComponent(contact.conversationId)}`} className="mt-1.5 inline-flex items-center gap-1 text-[8px] font-bold text-[#68559a] hover:underline"><Inbox size={10}/>View email</Link></article>)}</div>}
        </section>
      })}
    </div></>}
  </aside>
}
