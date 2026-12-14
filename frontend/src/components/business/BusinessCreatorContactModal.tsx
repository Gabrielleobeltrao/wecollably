import { useEffect, useMemo, useState, type FormEvent } from "react"
import { LoaderCircle, Mail, Send, X } from "lucide-react"
import Portal from "../Portal"
import SimpleEmailEditor from "../SimpleEmailEditor"
import { sendBusinessEmail, type BusinessAccessPermissions, type PublicCreatorProfile } from "../../lib/api"

type Mailbox = {
  id: string
  address: string
  displayName: string
  isPrimary: boolean
  isActive: boolean
}

function makeIdempotencyKey() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID().replaceAll("-", "")
    : `${Date.now()}_${Math.random().toString(36).slice(2, 18)}`
}

function toPlainText(html: string) {
  if (typeof DOMParser === "undefined") return html.replace(/<[^>]*>/g, " ").trim()
  return new DOMParser().parseFromString(html, "text/html").body.textContent?.trim() || ""
}

function canSendFromMailbox(mailbox: Mailbox, permissions: BusinessAccessPermissions, role: string) {
  if (role === "owner" || role === "admin") return true
  if (permissions.mailboxPermissions) {
    return permissions.mailboxPermissions.find((item) => item.mailboxId === mailbox.id)?.canSendEmail === true
  }
  const inScope = permissions.mailboxIds === null || permissions.mailboxIds.includes(mailbox.id)
  return permissions.canReadInbox && permissions.canSendEmail && inScope
}

export default function BusinessCreatorContactModal({
  creator,
  mailboxes,
  permissions,
  role,
  onClose,
  onSent,
}: {
  creator: Pick<PublicCreatorProfile, "name" | "platformEmail"> & {
    campaignApplicationId?: string
    existingConversationId?: string | null
    existingMailboxId?: string | null
  }
  mailboxes: Mailbox[]
  permissions: BusinessAccessPermissions
  role: string
  onClose: () => void
  onSent: (result?: { conversationId: string; mailboxId: string }) => void
}) {
  const senders = useMemo(() => {
    const allowed = mailboxes.filter((mailbox) => mailbox.isActive && canSendFromMailbox(mailbox, permissions, role))
    if (import.meta.env.DEV && allowed.length === 0) {
      return [{ id: "preview-business-sender", address: "demo@preview.wecollably.test", displayName: "Demo Business", isPrimary: true, isActive: true }]
    }
    return allowed
  }, [mailboxes, permissions, role])
  const [mailboxId, setMailboxId] = useState(senders[0]?.id || "")
  const [to, setTo] = useState(creator.platformEmail || "")
  const [name, setName] = useState(creator.name)
  const [subject, setSubject] = useState("Collaboration opportunity")
  const [html, setHtml] = useState(() => import.meta.env.DEV
    ? "<p>Hi there,</p><p>I’m reaching out from Demo Business to explore a potential collaboration. Your content feels like a great fit for an upcoming campaign, and I’d love to share a few details.</p><p>Would you be open to discussing a partnership?</p><p>Best,<br />Demo Business Team</p>"
    : "")
  const [sending, setSending] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !sending) onClose()
    }
    document.addEventListener("keydown", closeOnEscape)
    return () => document.removeEventListener("keydown", closeOnEscape)
  }, [onClose, sending])

  async function submit(event: FormEvent) {
    event.preventDefault()
    const text = toPlainText(html)
    if (sending || !mailboxId || !to.trim() || !subject.trim() || !text) return
    setSending(true)
    setError("")
    try {
      if (import.meta.env.DEV) {
        // Local development preview only: never send real mail from this flow.
        await new Promise((resolve) => window.setTimeout(resolve, 450))
        if (creator.existingConversationId && creator.existingMailboxId === mailboxId) {
          onSent({ conversationId: creator.existingConversationId, mailboxId: creator.existingMailboxId })
        } else {
          onSent()
        }
        onClose()
        return
      }
      const result = await sendBusinessEmail({
        mailboxId,
        to: to.trim(),
        contactName: name.trim(),
        subject: subject.trim(),
        text,
        html,
        idempotencyKey: makeIdempotencyKey(),
        campaignApplicationId: creator.campaignApplicationId,
      })
      onSent({ conversationId: result.conversationId, mailboxId })
      onClose()
    } catch (cause: any) {
      setError(cause?.detail || cause?.message || "Could not send this email.")
    } finally {
      setSending(false)
    }
  }

  return <Portal>
    <div className="fixed inset-0 z-[1400] flex items-center justify-center bg-black/50 p-0 backdrop-blur-sm sm:p-4" onMouseDown={(event) => { if (event.target === event.currentTarget && !sending) onClose() }}>
      <form onSubmit={(event) => void submit(event)} role="dialog" aria-modal="true" aria-labelledby="business-creator-contact-title" className="flex h-[100dvh] w-full max-w-3xl flex-col overflow-hidden bg-white shadow-2xl sm:h-auto sm:max-h-[92vh] sm:rounded-3xl">
        <header className="flex shrink-0 items-start justify-between gap-4 border-b border-[#e6e8ec] px-5 py-4 sm:px-6">
          <div className="flex min-w-0 items-start gap-3">
            <span className="mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#f3effb] text-[#6e5fa3]"><Mail size={18} /></span>
            <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h2 id="business-creator-contact-title" className="text-base font-bold text-[#2f2b54]">Contact {creator.name}</h2>{import.meta.env.DEV && <span className="rounded-full bg-amber-50 px-2 py-1 text-[8px] font-extrabold uppercase tracking-wide text-amber-800">Development preview</span>}</div><p className="mt-1 text-[11px] leading-4 text-[#8d869a]">Your message will be sent from a Business team inbox. Replies will appear in that mailbox.</p></div>
          </div>
          <button type="button" onClick={onClose} disabled={sending} aria-label="Close" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#64748b] transition hover:bg-[#f0f2f6] disabled:opacity-50"><X size={18} /></button>
        </header>

        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-5 sm:px-6">
          {senders.length > 1 ? <label className="grid grid-cols-[90px_minmax(0,1fr)] items-center gap-2"><span className="text-[10px] font-bold text-[#8d869a]">From</span><select value={mailboxId} onChange={(event) => setMailboxId(event.target.value)} required className="h-10 min-w-0 rounded-xl border border-[#eeeaf2] bg-[#fdfcff] px-3 text-xs outline-none focus:border-[#8e80bf]">{senders.map((mailbox) => <option key={mailbox.id} value={mailbox.id}>{mailbox.displayName ? `${mailbox.displayName} · ` : ""}{mailbox.address}</option>)}</select></label>
            : senders.length === 1 ? <div className="grid grid-cols-[90px_minmax(0,1fr)] items-center gap-2"><span className="text-[10px] font-bold text-[#8d869a]">From</span><div className="truncate rounded-xl border border-[#eeeaf2] bg-[#fdfcff] px-3 py-2.5 text-xs text-[#514a68]">{senders[0].address}</div></div>
              : <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs leading-5 text-amber-800">No active mailbox has Send permission for your account. Ask your workspace owner to grant access.</div>}

          <label className="grid grid-cols-[90px_minmax(0,1fr)] items-center gap-2"><span className="text-[10px] font-bold text-[#8d869a]">To</span><input type="email" value={to} onChange={(event) => setTo(event.target.value)} required className="h-10 min-w-0 rounded-xl border border-[#eeeaf2] bg-[#fdfcff] px-3 text-xs outline-none focus:border-[#8e80bf]" /></label>
          <label className="grid grid-cols-[90px_minmax(0,1fr)] items-center gap-2"><span className="text-[10px] font-bold text-[#8d869a]">Name</span><input value={name} onChange={(event) => setName(event.target.value)} className="h-10 min-w-0 rounded-xl border border-[#eeeaf2] bg-[#fdfcff] px-3 text-xs outline-none focus:border-[#8e80bf]" /></label>
          <label className="grid grid-cols-[90px_minmax(0,1fr)] items-center gap-2"><span className="text-[10px] font-bold text-[#8d869a]">Subject</span><input value={subject} onChange={(event) => setSubject(event.target.value)} required className="h-10 min-w-0 rounded-xl border border-[#eeeaf2] bg-[#fdfcff] px-3 text-xs outline-none focus:border-[#8e80bf]" /></label>
          <div className="min-w-0"><div className="mb-2 text-[10px] font-bold text-[#8d869a]">Message</div><SimpleEmailEditor value={html} onChange={setHtml} subject={subject} /></div>
          {error && <p role="alert" className="rounded-xl border border-red-100 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
        </div>

        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-[#ece8f1] bg-white px-4 py-3 sm:px-6">
          <span className="text-[10px] text-[#9a94a7]">{import.meta.env.DEV ? "Development preview · Send will not deliver an email." : "This email will be saved in the selected Business inbox."}</span>
          <div className="flex items-center gap-2"><button type="button" onClick={onClose} disabled={sending} className="h-10 rounded-full px-4 text-xs font-semibold text-[#64748b] hover:bg-[#f0f2f6] disabled:opacity-50">Cancel</button><button type="submit" disabled={sending || senders.length === 0 || !to.trim() || !subject.trim() || !toPlainText(html)} className="inline-flex h-10 items-center gap-2 rounded-full gradient-brand px-5 text-xs font-bold text-white disabled:opacity-50">{sending ? <><LoaderCircle size={14} className="animate-spin" /> Sending…</> : <><Send size={13} /> Send email</>}</button></div>
        </footer>
      </form>
    </div>
  </Portal>
}
