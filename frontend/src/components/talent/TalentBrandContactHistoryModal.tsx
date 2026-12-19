import { useEffect, useState } from "react"
import { useNavigate } from "react-router-dom"
import { Inbox, LoaderCircle, Mail, Search, X } from "lucide-react"
import { listTalentBrandContactHistory, listTalentBrandContactHistoryContacts, type TalentBrandHistorySummary, type TalentWorkspaceAccount, type TalentBrandHistoryContact } from "../../lib/api"

function dateTime(value: string) { return new Date(value).toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) }

export default function TalentBrandContactHistoryModal({ creators, onClose }: { creators: TalentWorkspaceAccount[]; onClose: () => void }) {
  const navigate = useNavigate()
  const [creatorId, setCreatorId] = useState("")
  const [brandId, setBrandId] = useState("")
  const [query, setQuery] = useState("")
  const [brands, setBrands] = useState<TalentBrandHistorySummary[]>([])
  const [contacts, setContacts] = useState<TalentBrandHistoryContact[]>([])
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")

  useEffect(() => { listTalentBrandContactHistory().then(setBrands).catch(() => {}) }, [])
  useEffect(() => {
    let live = true
    setLoading(true); setError("")
    listTalentBrandContactHistoryContacts({ creatorId: creatorId || undefined, brandId: brandId || undefined, q: query, page, limit: 50 }).then((result) => {
      if (!live) return
      setContacts(result.contacts); setTotal(result.total)
    }).catch((cause) => { if (live) setError(cause instanceof Error ? cause.message.replaceAll("_", " ") : "Could not load send history") }).finally(() => { if (live) setLoading(false) })
    return () => { live = false }
  }, [creatorId, brandId, query, page])

  function openContact(contact: TalentBrandHistoryContact) {
    onClose()
    navigate(`/talent/inbox?creatorId=${encodeURIComponent(contact.creatorId)}&conversationId=${encodeURIComponent(contact.conversationId)}`)
  }

  return <div className="fixed inset-0 z-[1700] flex items-center justify-center bg-[#201c35]/50 p-3 backdrop-blur-sm sm:p-6" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}><section role="dialog" aria-modal="true" aria-labelledby="talent-history-title" className="flex max-h-[92dvh] w-full max-w-5xl flex-col overflow-hidden rounded-[26px] bg-white shadow-2xl">
    <header className="flex items-start justify-between gap-3 border-b border-[#eeeaf3] px-5 py-4 sm:px-6"><div><div className="flex items-center gap-2 text-[9px] font-extrabold uppercase tracking-[.15em] text-[#806bb8]"><Mail size={12}/>Talent manager</div><h2 id="talent-history-title" className="mt-1 text-lg font-extrabold text-[#302b43]">Brand send history</h2><p className="mt-1 text-[10px] text-[#898398]">Every email sent from a managed creator account, newest first.</p></div><button type="button" onClick={onClose} aria-label="Close" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#f4f2f7] text-[#69627b]"><X size={16}/></button></header>
    <div className="grid gap-2 border-b border-[#f0edf4] bg-[#fcfbfe] p-4 sm:grid-cols-[1fr_1fr_1.3fr] sm:px-5"><label className="text-[9px] font-bold text-[#716a82]">Creator<select value={creatorId} onChange={(event) => { setCreatorId(event.target.value); setPage(1) }} className="mt-1 h-9 w-full rounded-lg border border-[#e8e4ee] bg-white px-2.5 text-[10px]"><option value="">All managed creators</option>{creators.map((creator) => <option key={creator.id} value={creator.id}>{creator.name}</option>)}</select></label><label className="text-[9px] font-bold text-[#716a82]">Brand<select value={brandId} onChange={(event) => { setBrandId(event.target.value); setPage(1) }} className="mt-1 h-9 w-full rounded-lg border border-[#e8e4ee] bg-white px-2.5 text-[10px]"><option value="">All brands</option>{brands.map((brand) => <option key={brand.brandId} value={brand.brandId}>{brand.brandName}</option>)}</select></label><label className="text-[9px] font-bold text-[#716a82]">Search<label className="relative mt-1 block"><Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#9891a5]"/><input value={query} onChange={(event) => { setQuery(event.target.value); setPage(1) }} placeholder="Brand, creator, email or subject" className="h-9 w-full rounded-lg border border-[#e8e4ee] bg-white pl-8 pr-2.5 text-[10px] outline-none focus:border-[#9985ca]"/></label></label></div>
    <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-5">{error && <p role="alert" className="mb-3 rounded-xl bg-rose-50 p-3 text-xs text-rose-700">{error}</p>}{loading ? <div className="flex items-center justify-center gap-2 py-12 text-xs text-[#898398]"><LoaderCircle size={15} className="animate-spin"/>Loading send history…</div> : contacts.length ? <div className="space-y-2">{contacts.map((contact) => <article key={contact.id} className="grid gap-2 rounded-xl border border-[#efecf3] bg-white p-3 sm:grid-cols-[minmax(0,1.1fr)_minmax(0,1.2fr)_minmax(0,1.4fr)_auto] sm:items-center"><div className="min-w-0"><div className="truncate text-[10px] font-extrabold text-[#433d58]">{contact.brandName}</div><div className="mt-0.5 truncate text-[9px] text-[#8f899d]">{contact.recipient}</div></div><div className="truncate text-[10px] font-bold text-[#514a68]">{contact.creatorName}</div><div className="min-w-0"><div className="truncate text-[10px] font-semibold text-[#746d83]">{contact.subject}</div><div className="mt-0.5 text-[8px] text-[#928ba0]">{dateTime(contact.contactedAt)}</div></div><button type="button" onClick={() => void openContact(contact)} className="inline-flex h-8 items-center justify-center gap-1 rounded-lg bg-[#f3eff9] px-2.5 text-[9px] font-bold text-[#68559a] hover:bg-[#ece5f6]"><Inbox size={11}/>View email</button></article>)}</div> : <div className="py-12 text-center"><Inbox size={22} className="mx-auto text-[#b2aabf]"/><p className="mt-2 text-xs font-bold text-[#686178]">No sends match these filters</p></div>}</div>
    <footer className="flex shrink-0 items-center justify-between border-t border-[#eeeaf3] px-4 py-3 sm:px-5"><span className="text-[9px] text-[#918ba0]">{total} email{total === 1 ? "" : "s"} · page {page} of {Math.max(1, Math.ceil(total / 50))}</span><div className="flex gap-2"><button type="button" disabled={page <= 1 || loading} onClick={() => setPage((value) => value - 1)} className="h-8 rounded-lg border border-[#e8e4ee] px-3 text-[9px] font-bold text-[#716a82] disabled:opacity-40">Previous</button><button type="button" disabled={page >= Math.ceil(total / 50) || loading} onClick={() => setPage((value) => value + 1)} className="h-8 rounded-lg border border-[#e8e4ee] px-3 text-[9px] font-bold text-[#716a82] disabled:opacity-40">Next</button></div></footer>
  </section></div>
}
