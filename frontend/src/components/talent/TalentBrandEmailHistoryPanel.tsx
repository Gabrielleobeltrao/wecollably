import { useEffect, useMemo, useState } from "react"
import { Link } from "react-router-dom"
import { ChevronDown, ChevronRight, Inbox, LoaderCircle, Mail, Search } from "lucide-react"
import { getTalentBrandContactHistory, type TalentBrandHistoryContact } from "../../lib/api"

function when(value: string) { return new Date(value).toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) }

export default function TalentBrandEmailHistoryPanel({ brandId, selectedEmails, collapsed, onToggleCollapsed }: { brandId: string; selectedEmails: string[]; collapsed: boolean; onToggleCollapsed: () => void }) {
  const [email, setEmail] = useState("")
  const [query, setQuery] = useState("")
  const [contacts, setContacts] = useState<TalentBrandHistoryContact[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [expandedCreator, setExpandedCreator] = useState("")
  const selectedEmail = selectedEmails.includes(email) ? email : selectedEmails[0] || ""

  useEffect(() => { if (selectedEmail !== email) setEmail(selectedEmail) }, [selectedEmail, email])
  useEffect(() => {
    if (!selectedEmail) { setContacts([]); setExpandedCreator(""); return }
    let live = true
    setLoading(true); setError("")
    getTalentBrandContactHistory(brandId, 1, 100, { email: selectedEmail }).then((result) => {
      if (!live) return
      setContacts(result.contacts); setExpandedCreator("")
    }).catch((cause) => { if (live) setError(cause instanceof Error ? cause.message.replaceAll("_", " ") : "Could not load send history") }).finally(() => { if (live) setLoading(false) })
    return () => { live = false }
  }, [brandId, selectedEmail])

  const groups = useMemo(() => {
    const map = new Map<string, { id: string; name: string; contacts: TalentBrandHistoryContact[] }>()
    contacts.forEach((contact) => {
      const row = map.get(contact.creatorId) || { id: contact.creatorId, name: contact.creatorName, contacts: [] }
      row.contacts.push(contact); map.set(contact.creatorId, row)
    })
    return [...map.values()].filter((row) => row.name.toLowerCase().includes(query.trim().toLowerCase()))
  }, [contacts, query])

  return <aside className={`flex min-h-0 flex-col overflow-hidden rounded-2xl border border-[#eae7f0] bg-white ${collapsed ? "h-full items-center p-1" : "h-full"}`}>
    {collapsed ? <button type="button" aria-label="Expand recent sends" title="Expand recent sends" onClick={onToggleCollapsed} className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[#807894] hover:bg-[#f4f1f8]"><ChevronRight size={15}/></button> : <>
    <header className="shrink-0 border-b border-[#f0edf4] px-3.5 py-3"><div className="flex items-center gap-2"><span className="grid h-7 w-7 place-items-center rounded-lg bg-[#f0ebfa] text-[#7059ac]"><Mail size={13}/></span><div className="min-w-0 flex-1"><h3 className="text-[11px] font-extrabold text-[#342f49]">Sent to this contact</h3><p className="truncate text-[9px] text-[#918ba0]">{selectedEmail || "Select a brand email to see its history"}</p></div><button type="button" aria-expanded={!collapsed} onClick={onToggleCollapsed} title="Collapse recent sends" className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-[#807894] hover:bg-[#f4f1f8]"><ChevronRight size={14} className="rotate-180"/></button></div>
      {!collapsed && selectedEmails.length > 1 && <select value={selectedEmail} onChange={(event) => setEmail(event.target.value)} className="mt-2 h-8 w-full rounded-lg border border-[#e8e4ee] bg-white px-2 text-[9px] text-[#514a68]">{selectedEmails.map((address) => <option key={address} value={address}>{address}</option>)}</select>}
      {!collapsed && selectedEmail && <label className="relative mt-2 block"><Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#9891a5]"/><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find creator" className="h-8 w-full rounded-lg border border-[#e8e4ee] bg-[#fcfbfe] pl-8 pr-2 text-[9px] outline-none focus:border-[#9985ca]"/></label>}
    </header>
    <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-2.5">
      {!selectedEmail ? <p className="py-8 text-center text-[10px] leading-5 text-[#918ba0]">Select a recipient on the left to see which managed creators have contacted that exact address.</p> : loading ? <div className="flex items-center justify-center gap-2 py-8 text-[10px] text-[#898398]"><LoaderCircle size={13} className="animate-spin"/>Loading history…</div> : error ? <p role="alert" className="rounded-lg bg-rose-50 p-2.5 text-[9px] text-rose-700">{error}</p> : !groups.length ? <div className="px-2 py-8 text-center"><Inbox size={19} className="mx-auto text-[#b2aabf]"/><p className="mt-2 text-[10px] font-bold text-[#686178]">No sends to this address yet</p><p className="mt-1 text-[9px] leading-4 text-[#9a94a7]">History is scoped to the selected brand email.</p></div> : groups.map((group) => {
        const expanded = expandedCreator === group.id
        return <section key={group.id} className={`overflow-hidden rounded-xl border ${expanded ? "border-[#dcd4ec] bg-[#fcfbfe]" : "border-[#eeeaf3] bg-white"}`}>
          <button type="button" aria-expanded={expanded} onClick={() => setExpandedCreator(expanded ? "" : group.id)} className="flex w-full items-center gap-2 p-2.5 text-left"><span className="min-w-0 flex-1"><span className="block truncate text-[10px] font-extrabold text-[#433d58]">{group.name}</span><span className="mt-0.5 block text-[8px] text-[#8f899d]">Last sent · {when(group.contacts[0].contactedAt)} · {group.contacts.length} message{group.contacts.length === 1 ? "" : "s"}</span></span><ChevronDown size={13} className={`shrink-0 text-[#8d869b] transition-transform ${expanded ? "rotate-180" : ""}`}/></button>
          {expanded && <div className="space-y-1.5 border-t border-[#eeeaf3] p-2">{group.contacts.map((contact) => <article key={contact.id} className="rounded-lg border border-[#efecf3] bg-white p-2"><div className="flex items-start justify-between gap-1.5"><span className="min-w-0 truncate text-[9px] font-bold text-[#514a68]">{contact.subject}</span><span className="shrink-0 text-[8px] text-[#928ba0]">{when(contact.contactedAt)}</span></div><Link to={`/talent/inbox?creatorId=${encodeURIComponent(contact.creatorId)}&conversationId=${encodeURIComponent(contact.conversationId)}`} className="mt-1.5 inline-flex items-center gap-1 text-[8px] font-bold text-[#68559a] hover:underline"><Inbox size={10}/>View email</Link></article>)}</div>}
        </section>
      })}
    </div></>}
  </aside>
}
