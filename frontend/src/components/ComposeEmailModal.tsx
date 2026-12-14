import { useEffect, useRef, useState } from "react"
import { X, Send, Paperclip, RefreshCw, FileText } from "lucide-react"
import Portal from "./Portal"
import SimpleEmailEditor from "./SimpleEmailEditor"
import { sendCustomEmail, saveEmailDraft, deleteEmailDraft, type TemplateAttachment, type EmailDraft } from "../lib/api"

/**
 * Compose manual no Inbox — destinatário arbitrário (sem preset de brand),
 * sem cooldown, sem follow-ups, sem templates. Conta na quota mensal.
 *
 * Mesmo padrão dos outros modais full-screen (Portal + scrim + flex-col card
 * com header / body scrollable / footer sticky).
 */
const EMAIL_RX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export default function ComposeEmailModal({
  open, onClose, onSent, onDraftSaved, draft,
}: {
  open: boolean
  onClose: () => void
  // Chamado quando o user envia. conversationIds = uma conv por destinatário.
  onSent?: (conversationIds: string[], draftId?: string) => void
  onDraftSaved?: (draft: EmailDraft) => void
  draft?: EmailDraft | null
}) {
  const [recipients, setRecipients] = useState<string[]>([])
  const [toInput, setToInput] = useState("")
  const [subject, setSubject] = useState("")
  const [body, setBody] = useState("")
  const [attachments, setAttachments] = useState<TemplateAttachment[]>([])
  const [sending, setSending] = useState(false)
  const [savingDraft, setSavingDraft] = useState(false)
  const [draftSaved, setDraftSaved] = useState(false)
  const [savedDraftId, setSavedDraftId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  // Reset quando o modal abre — evita carry-over de attempt anterior
  useEffect(() => {
    if (open) {
      setError(null)
      setSending(false)
      setRecipients(draft?.recipients || [])
      setToInput(draft?.recipientText || "")
      setSubject(draft?.subject || "")
      setBody(draft?.html || "")
      setAttachments(draft?.attachments || [])
      setSavedDraftId(draft?.id || null)
      setDraftSaved(false)
    }
  }, [open, draft])

  // Adiciona o que tá digitado como pill. Suporta múltiplos emails separados
  // por vírgula/espaço/newline (paste). Ignora duplicados e formatos inválidos.
  function commitInput() {
    const raw = toInput.trim()
    if (!raw) return
    const candidates = raw
      .split(/[\s,;]+/)
      .map(s => s.trim().toLowerCase())
      .filter(Boolean)
    const valid: string[] = []
    const invalid: string[] = []
    for (const c of candidates) {
      if (recipients.includes(c)) continue // dedup
      if (EMAIL_RX.test(c)) valid.push(c)
      else invalid.push(c)
    }
    if (valid.length > 0) setRecipients(r => [...r, ...valid])
    setToInput(invalid.length > 0 ? invalid.join(", ") : "")
    if (invalid.length > 0) setError(`Invalid email${invalid.length === 1 ? "" : "s"}: ${invalid.join(", ")}`)
    else if (valid.length > 0) setError(null)
  }

  function onToKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter" || e.key === "," || e.key === " " || e.key === "Tab") {
      // Tab só se houve algo digitado — senão deixa o tab natural
      if (e.key === "Tab" && !toInput.trim()) return
      e.preventDefault()
      commitInput()
    } else if (e.key === "Backspace" && toInput === "" && recipients.length > 0) {
      // Remove o último pill quando o input está vazio e bate backspace
      e.preventDefault()
      setRecipients(r => r.slice(0, -1))
    }
  }

  function removeRecipient(idx: number) {
    setDraftSaved(false)
    setRecipients(r => r.filter((_, i) => i !== idx))
  }

  const canSend = recipients.length > 0 && subject.trim().length > 0 && body.trim().length > 0 && !sending
  const canSaveDraft = !sending && !savingDraft && Boolean(recipients.length > 0 || toInput.trim() || subject.trim() || body.trim() || attachments.length > 0)

  async function pickFiles() { fileInputRef.current?.click() }

  function fmtSize(b: number) {
    if (b < 1024) return `${b}B`
    if (b < 1024 * 1024) return `${(b / 1024).toFixed(0)}KB`
    return `${(b / 1024 / 1024).toFixed(1)}MB`
  }

  async function fileToBase64(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const r = new FileReader()
      r.onload = () => {
        const result = String(r.result || "")
        const idx = result.indexOf(",")
        resolve(idx >= 0 ? result.slice(idx + 1) : result)
      }
      r.onerror = reject
      r.readAsDataURL(file)
    })
  }

  async function handleFilesSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || [])
    e.target.value = ""
    if (files.length === 0) return
    const MAX = 5
    const MAX_TOTAL = 10 * 1024 * 1024
    const current = attachments.reduce((s, a) => s + (a.size || 0), 0)
    const next: TemplateAttachment[] = []
    let totalAdded = 0
    for (const f of files) {
      if (attachments.length + next.length >= MAX) break
      if (current + totalAdded + f.size > MAX_TOTAL) {
        setError("Attachments exceed 10MB total.")
        break
      }
      const content = await fileToBase64(f)
      next.push({ filename: f.name, contentType: f.type || undefined, content, size: f.size })
      totalAdded += f.size
    }
    if (next.length > 0) {
      setDraftSaved(false)
      setError(null)
      setAttachments([...attachments, ...next])
    }
  }

  function removeAttachment(idx: number) {
    setDraftSaved(false)
    setAttachments(attachments.filter((_, i) => i !== idx))
  }

  async function handleSaveDraft() {
    if (!canSaveDraft) return
    setSavingDraft(true)
    setDraftSaved(false)
    setError(null)
    try {
      const result = await saveEmailDraft({
        ...(savedDraftId ? { id: savedDraftId } : {}),
        recipients,
        recipientText: toInput,
        subject,
        html: body,
        attachments,
      })
      setSavedDraftId(result.draft.id)
      setDraftSaved(true)
      onDraftSaved?.(result.draft)
    } catch (e: any) {
      setError(e?.message === "draft_too_large" ? "This draft is too large to save." : "Could not save the draft. Try again.")
    } finally {
      setSavingDraft(false)
    }
  }

  async function handleSend() {
    // Commit qualquer texto pendente no input antes de enviar — flush automático
    if (toInput.trim()) commitInput()
    // Re-checa após o commit possivelmente ter adicionado emails
    const finalRecipients = recipients.length > 0
      ? recipients
      : (EMAIL_RX.test(toInput.trim().toLowerCase()) ? [toInput.trim().toLowerCase()] : [])
    if (finalRecipients.length === 0) {
      setError("Add at least one recipient.")
      return
    }
    if (!subject.trim() || !body.trim()) return
    setSending(true)
    setError(null)
    try {
      const r = await sendCustomEmail({
        toEmails: finalRecipients,
        subject: subject.trim(),
        html: body,
        attachments: attachments.length > 0 ? attachments : undefined,
      })
      const draftId = savedDraftId
      if (draftId) await deleteEmailDraft(draftId).catch(() => {})
      // Reset state pro próximo abre
      setRecipients([])
      setToInput("")
      setSubject("")
      setBody("")
      setAttachments([])
      onClose()
      onSent?.(r.conversationIds, draftId || undefined)
    } catch (e: any) {
      const code = e?.message || "send_failed"
      const msg = code === "invalid_recipient_email"
        ? "One or more email addresses look invalid."
        : code === "email_month_quota_exceeded"
          ? "Your monthly plan allowance and add-on balance are used up. Add more emails or wait for your plan to renew."
          : "Failed to send. Try again in a moment."
      setError(msg)
      setSending(false)
    }
  }

  if (!open) return null

  return (
    <Portal>
      <div
        className="fixed inset-0 z-[1000] bg-black/40 sm:backdrop-blur-sm flex items-center justify-center p-0 sm:p-4"
        onClick={(e) => { if (e.target === e.currentTarget && !sending) onClose() }}
      >
        <div className="w-full h-full sm:h-auto max-w-2xl sm:max-h-[90vh] flex flex-col rounded-none sm:rounded-3xl bg-white shadow-2xl overflow-hidden">
          {/* Header */}
          <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-[#e6e8ec]">
            <h2 className="text-base font-bold text-[#2f2b54]">{draft ? "Edit draft" : "New email"}</h2>
            <button
              type="button"
              onClick={onClose}
              disabled={sending}
              aria-label="Close"
              className="w-9 h-9 rounded-full hover:bg-[#f0f2f6] flex items-center justify-center text-[#64748b] disabled:opacity-50"
            >
              <X size={18} />
            </button>
          </div>

          {/* Body scrollable */}
          <div className="flex-1 min-h-0 overflow-y-auto px-5 py-5 flex flex-col gap-4">
            <div>
              <label className="text-xs font-bold text-[#2f2b54] mb-2 block uppercase tracking-wide">
                To
                <span className="ml-2 normal-case text-[10px] font-semibold text-[#98a2b3]">
                  Enter / comma / paste to add — Backspace removes last
                </span>
              </label>
              {/* Pill input — wrapper que parece um input mas contém pills + input */}
              <div className={`min-h-11 px-3 py-2 rounded-2xl border bg-white flex flex-wrap items-center gap-1.5 transition focus-within:ring-2 focus-within:ring-[#2f2b54]/10 ${
                sending ? "border-[#e6e8ec] opacity-60" : "border-[#e6e8ec] focus-within:border-[#2f2b54]/40"
              }`}>
                {recipients.map((r, i) => (
                  <span
                    key={`${r}-${i}`}
                    className="inline-flex items-center gap-1 bg-[#f0eaff] text-[#5e51a8] border border-[#e9e3ff] rounded-full pl-2.5 pr-1 py-0.5 text-xs font-semibold"
                  >
                    {r}
                    <button
                      type="button"
                      onClick={() => removeRecipient(i)}
                      disabled={sending}
                      aria-label={`Remove ${r}`}
                      className="w-4 h-4 rounded-full hover:bg-white flex items-center justify-center text-[#5e51a8] disabled:opacity-50"
                    >
                      <X size={10} />
                    </button>
                  </span>
                ))}
                <input
                  type="text"
                  value={toInput}
                  onChange={(e) => { setDraftSaved(false); setToInput(e.target.value) }}
                  onKeyDown={onToKeyDown}
                  onBlur={commitInput}
                  placeholder={recipients.length === 0 ? "recipient@example.com" : ""}
                  autoFocus
                  disabled={sending}
                  className="flex-1 min-w-[140px] h-7 text-sm text-[#2f2b54] placeholder:text-[#98a2b3] focus:outline-none disabled:opacity-60 bg-transparent"
                />
              </div>
              {recipients.length > 0 && (
                <p className="mt-1 text-[11px] text-[#98a2b3]">
                  {recipients.length} recipient{recipients.length === 1 ? "" : "s"} — each gets its own thread.
                </p>
              )}
            </div>

            <div>
              <label className="text-xs font-bold text-[#2f2b54] mb-2 block uppercase tracking-wide">
                Subject
              </label>
              <input
                type="text"
                value={subject}
                onChange={(e) => { setDraftSaved(false); setSubject(e.target.value) }}
                placeholder="Hello there"
                disabled={sending}
                className="w-full h-11 px-4 rounded-2xl border border-[#e6e8ec] bg-white text-sm text-[#2f2b54] placeholder:text-[#98a2b3] focus:outline-none focus:border-[#2f2b54]/40 focus:ring-2 focus:ring-[#2f2b54]/10 transition disabled:opacity-60"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-[#2f2b54] mb-2 block uppercase tracking-wide">
                Body
              </label>
              <SimpleEmailEditor value={body} subject={subject} onChange={value => { setDraftSaved(false); setBody(value) }} />
            </div>

            {/* Attachments */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-xs font-bold text-[#2f2b54] uppercase tracking-wide">
                  Attachments
                  <span className="ml-2 normal-case text-[10px] font-semibold text-[#98a2b3]">
                    max 5 · 10MB total
                  </span>
                </label>
                <button
                  type="button"
                  onClick={pickFiles}
                  disabled={sending || attachments.length >= 5}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-[#6f6aa1] hover:text-[#2f2b54] disabled:opacity-50"
                >
                  <Paperclip size={12} /> Add file
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={handleFilesSelected}
                />
              </div>
              {attachments.length === 0 ? (
                <div className="border-2 border-dashed border-[#e6e8ec] rounded-2xl p-3 text-center text-xs text-[#98a2b3]">
                  No attachments
                </div>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {attachments.map((a, i) => (
                    <div key={i} className="inline-flex items-center gap-1.5 bg-[#f0f2f6] border border-[#e6e8ec] rounded-full pl-2.5 pr-1 py-1 text-xs">
                      <FileText size={11} className="text-[#6f6aa1]" />
                      <span className="font-semibold text-[#2f2b54] max-w-[180px] truncate">{a.filename}</span>
                      {a.size != null && <span className="text-[#98a2b3] tabular-nums">{fmtSize(a.size)}</span>}
                      <button
                        type="button"
                        onClick={() => removeAttachment(i)}
                        aria-label="Remove attachment"
                        className="w-5 h-5 rounded-full hover:bg-white flex items-center justify-center text-[#64748b]"
                      >
                        <X size={11} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {error && (
              <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-2xl px-3 py-2">
                {error}
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="shrink-0 border-t border-[#e6e8ec] px-5 py-3 flex items-center gap-2 bg-[#fafbfc]">
            <button
              type="button"
              onClick={onClose}
              disabled={sending}
              className="px-4 h-10 rounded-full text-sm font-semibold text-[#64748b] hover:bg-[#f0f2f6] transition disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleSaveDraft()}
              disabled={!canSaveDraft}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-full border border-[#e6e8ec] px-3 sm:px-4 text-xs font-bold text-[#5e51a8] hover:bg-[#f0edff] transition disabled:opacity-50"
            >
              {savingDraft ? <><RefreshCw size={13} className="animate-spin" /> Saving…</> : draftSaved ? <><FileText size={13} /> Saved</> : <><FileText size={13} /> Save draft</>}
            </button>
            <button
              type="button"
              onClick={handleSend}
              disabled={!canSend}
              className="flex-1 inline-flex items-center justify-center gap-2 h-10 px-5 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white text-sm font-bold hover:opacity-90 transition disabled:opacity-50"
            >
              {sending ? <><RefreshCw size={14} className="animate-spin" /> Sending…</> : <><Send size={14} /> Send</>}
            </button>
          </div>
        </div>
      </div>
    </Portal>
  )
}
