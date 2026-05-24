import { useEffect, useMemo, useState } from "react"
import { X, ArrowLeft, Mail, Send } from "lucide-react"
import InputText from "./InputText"
import SimpleEmailEditor from "./SimpleEmailEditor"
import { sendBrandEmails, toPublicUrl } from "../lib/api"
import UpgradePlan from "../components/UpgradePlan"
import Portal from "./Portal"
import Toast from "./Toast"

type Template = {
  id: string
  name: string
  title: string
  body: string
}

export type BrandEmail = {
  email: string
  firstname?: string // opcional
  pro?: boolean 
}

export type Brand = {
  _id: string
  name: string
  description: string
  tags: string[]
  emailList: BrandEmail[] | string[] // tolera legado
  imageUrl?: string
}

type Props = {
  brand: Brand | null
  detailsOpen: boolean
  contactOpen: boolean
  onCloseDetails: () => void
  onCloseContact: () => void
  onOpenContact: () => void
  onDismissAll: () => void
}

export default function BrandPopup({
  brand,
  detailsOpen,
  contactOpen,
  onCloseDetails,
  onCloseContact,
  onOpenContact,
  onDismissAll,
}: Props) {
  // se não há brand ou nenhum painel aberto, não renderiza
  if (!brand || (!detailsOpen && !contactOpen)) return null

  // normalize emailList para BrandEmail[] e mostrar apenas o email
  const options = useMemo<BrandEmail[]>(() => {
    const raw = Array.isArray(brand.emailList) ? brand.emailList : []
    return raw
      .map((x: any) => (typeof x === "string" ? { email: x } : x))
      .filter((x: BrandEmail) => x?.email && x.email.trim() !== "")
  }, [brand])

  const [selectedEmails, setSelectedEmails] = useState<string[]>([])
  const [allTemplates, setAllTemplates] = useState<Template[]>([])
  const [selectedId, setSelectedId] = useState("")
  const [selectedTemplate, setSelectedTemplate] = useState<Template | null>(null)
  const [sending, setSending] = useState(false)
  const [draftTitle, setDraftTitle] = useState("")
  const [draftBody, setDraftBody] = useState("<p>Email text</p>")

  const [showUpgrade, setShowUpgrade] = useState(false)
  const [user, setUser] = useState<{ plan: "free" | "pro"; monthEmailsSent?: number; emailsPerMonthLimit?: number } | null>(null)
  const [toast, setToast] = useState<{ type: "success" | "error" | "info"; message: string } | null>(null)

  useEffect(() => {
    const raw = localStorage.getItem("user")
    if (raw) {
      try {
        const parsed = JSON.parse(raw)
        setUser({
          plan: parsed?.plan === "pro" ? "pro" : "free",
          monthEmailsSent: parsed?.monthEmailsSent ?? 0,
          emailsPerMonthLimit: parsed?.emailsPerMonthLimit ?? 0,
        })
      } catch {}
    }
  }, [])

  // carrega templates do localStorage
  useEffect(() => {
    const userData = localStorage.getItem("user")
    if (userData) {
      const parsed = JSON.parse(userData)
      if (parsed?.templates) setAllTemplates(parsed.templates)
    }
  }, [])

  // quando trocar de brand, limpa seleção e template
  useEffect(() => {
    setSelectedEmails([])
    setSelectedId("")
    setSelectedTemplate(null)
    setDraftTitle("")
    setDraftBody("<p>Email text</p>")
  }, [brand?._id])

  function toggleSelectionGuarded(email: string, isPro?: boolean) {
    if (isPro && user?.plan !== "pro") {
      setShowUpgrade(true)
      return
    }
  
    setSelectedEmails(prev =>
      prev.includes(email) ? prev.filter(x => x !== email) : [...prev, email]
    )
  }

  function handleSelectChange(e: React.ChangeEvent<HTMLSelectElement>) {
    const id = e.target.value
    setSelectedId(id)
    const found = allTemplates.find(t => t.id === id) || null
    setSelectedTemplate(found)
    if (found) {
      setDraftTitle(found.title || "")
      setDraftBody(found.body || "<p>Email text</p>")
    }
  }

  // 👇 novo: envio chamando a API do backend
  async function handleSend() {
    if (!brand) return
    if (sending) return // evita clique duplo
    if (user?.plan !== "pro" && selectedEmails.some(e => options.find(o => o.email === e && o.pro))) {
      setShowUpgrade(true)
      return
    }    
  
    // de-dupe e sanity
    const unique = Array.from(new Set(selectedEmails.map(e => String(e || "").trim()).filter(Boolean)))
    if (unique.length === 0) {
      setToast({ type: "info", message: "Select at least one email address." })
      return
    }
  
    // Fallbacks simples se não houver template escolhido
    const title = (selectedTemplate?.title || draftTitle || "Hello {{firstName}} from {{companyName}}").trim()
    const body =
      (selectedTemplate?.body || draftBody || "<p>Hi {{firstName}},<br/>This is a message from {{companyName}}.</p>").trim()
  
    try {
      setSending(true)
  
      const resp = await sendBrandEmails({
        brandId: brand._id,
        emails: unique,
        template: { title, body },
      })
  
      if (resp.failed.length === 0) {
        setToast({
          type: "success",
          message: `${resp.sent} ${resp.sent === 1 ? "email sent" : "emails sent"} successfully.`,
        })
      } else {
        const lines = resp.failed.slice(0, 3).map((f) => `${f.email}: ${f.error}`)
        const tail = resp.failed.length > 3 ? " ..." : ""
        setToast({
          type: "error",
          message: `Sent: ${resp.sent}. Failures: ${resp.failed.length}. ${lines.join(" | ")}${tail}`,
        })
      }
    } catch (e: any) {
      // quando o api.ts detecta google_reauth_required ele:
      // 1) busca a URL de reconnect
      // 2) redireciona para o Google
      // 3) lança "GOOGLE_REAUTH_REDIRECT" para interromper a UI
      if (String(e?.message) === "GOOGLE_REAUTH_REDIRECT") return
      setToast({
        type: "error",
        message: `Failed to send: ${e?.message || e}`,
      })
    } finally {
      setSending(false)
    }
  }

  function maskEmail(email: string) {
    const [user, domain] = email.split("@")
    return user.slice(0, 3) + "***@" + domain
  }  

  const tags = (brand.tags ?? []).filter(t => t && t.trim() !== "")
  // contactOpen tem precedência (substitui details mesmo se detailsOpen=true)
  const view: "contact" | "details" | null = contactOpen ? "contact" : detailsOpen ? "details" : null

  return (
    <Portal>
    <section
      className="fixed inset-0 z-[1000] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4 lg:p-8"
      onClick={onDismissAll}
    >
      <div
        onClick={e => e.stopPropagation()}
        className="relative flex flex-col w-full max-w-2xl max-h-[90vh] bg-white rounded-[24px] overflow-hidden shadow-2xl"
      >

        {/* ===================== DETAILS VIEW ===================== */}
        {view === "details" && (
          <>
            {/* HERO image — full-width, same vibe do card */}
            <div className="relative h-[260px] shrink-0 overflow-hidden bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1]">
              {brand.imageUrl ? (
                <img
                  src={toPublicUrl(brand.imageUrl)}
                  alt={brand.name}
                  className="absolute inset-0 w-full h-full min-w-full min-h-full object-cover object-center"
                />
              ) : (
                <div className="absolute inset-0 flex items-center justify-center">
                  <span className="text-white/40 text-7xl font-bold tracking-tight">{brand.name.charAt(0)}</span>
                </div>
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent pointer-events-none" />

              {/* Close X discreto */}
              <button
                onClick={onCloseDetails}
                aria-label="Close"
                className="absolute top-4 right-4 w-9 h-9 rounded-full bg-black/30 hover:bg-black/50 backdrop-blur-md flex items-center justify-center text-white transition"
              >
                <X size={18} strokeWidth={2.5} />
              </button>

              {/* Brand identity sobreposto */}
              <div className="absolute bottom-0 left-0 right-0 p-6 text-white">
                <h2 className="text-2xl font-bold tracking-tight drop-shadow-sm">{brand.name}</h2>
                {tags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mt-2.5">
                    {tags.map(t => (
                      <span
                        key={t}
                        className="text-[11px] font-medium px-2.5 py-1 rounded-full bg-white/15 backdrop-blur-sm border border-white/20"
                      >
                        {t}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* DESCRIPTION scrollable */}
            <div className="flex-1 min-h-0 overflow-y-auto px-6 py-5 text-sm text-[#475569] leading-relaxed whitespace-pre-wrap">
              {brand.description}
            </div>

            {/* CTA sticky bottom */}
            <div className="shrink-0 border-t border-[#e6e8ec] px-6 py-4">
              <button
                onClick={onOpenContact}
                className="flex w-full items-center justify-center gap-2 bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white rounded-full h-[44px] text-sm font-bold hover:opacity-90 transition"
              >
                <Mail size={16} />
                Contact this brand
              </button>
            </div>
          </>
        )}

        {/* ===================== CONTACT VIEW ===================== */}
        {view === "contact" && (
          <>
            {/* Header compacto: back + brand info + close */}
            <div className="flex items-center gap-3 px-5 py-4 border-b border-[#e6e8ec] shrink-0">
              {detailsOpen && (
                <button
                  onClick={onCloseContact}
                  aria-label="Back to details"
                  className="w-9 h-9 rounded-full hover:bg-[#f0f2f6] flex items-center justify-center text-[#64748b] transition shrink-0"
                >
                  <ArrowLeft size={18} />
                </button>
              )}
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] flex items-center justify-center shrink-0 overflow-hidden">
                  {brand.imageUrl ? (
                    <img src={toPublicUrl(brand.imageUrl)} alt={brand.name} className="w-full h-full object-cover" />
                  ) : (
                    <span className="text-white text-base font-bold">{brand.name.charAt(0)}</span>
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-base font-bold text-[#2f2b54] truncate">{brand.name}</div>
                  <div className="text-xs text-[#64748b]">New outreach</div>
                </div>
              </div>
              <button
                onClick={onCloseContact}
                aria-label="Close"
                className="w-9 h-9 rounded-full hover:bg-[#f0f2f6] flex items-center justify-center text-[#64748b] transition shrink-0"
              >
                <X size={18} />
              </button>
            </div>

            {/* FORM body — scrollable */}
            <div className="flex-1 min-h-0 overflow-y-auto px-5 py-5 flex flex-col gap-5">
              {/* Recipients */}
              <div>
                <label className="text-xs font-bold text-[#2f2b54] mb-2 block uppercase tracking-wide">Recipients</label>
                {options.length === 0 ? (
                  <p className="text-sm text-[#64748b]">No email available for this brand.</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {options.map(opt => {
                      const active = selectedEmails.includes(opt.email)
                      return (
                        <button
                          key={opt.email}
                          onClick={() => toggleSelectionGuarded(opt.email, opt.pro)}
                          className={`flex items-center gap-2 px-3 py-1.5 rounded-full text-sm font-semibold border-2 transition
                            ${active
                              ? "bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white border-[#2f2b54]"
                              : "bg-white text-[#2f2b54] border-[#e6e8ec] hover:border-[#2f2b54]/40"}`}
                        >
                          {opt.pro && (
                            <span className={`text-[10px] font-bold rounded px-1.5 py-0.5 ${active ? "bg-white/25" : "gradient-brand text-white"}`}>
                              PRO
                            </span>
                          )}
                          {maskEmail(opt.email)}
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>

              {/* Template */}
              <div>
                <label className="text-xs font-bold text-[#2f2b54] mb-2 block uppercase tracking-wide">Template</label>
                <select
                  value={selectedId}
                  onChange={handleSelectChange}
                  className="w-full h-[40px] bg-[#f0f2f6] rounded-full px-4 text-sm font-semibold text-[#2f2b54] focus:outline-none focus:ring-2 focus:ring-[#2f2b54]/20"
                >
                  <option value="">No template (write from scratch)</option>
                  {allTemplates.map(t => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
              </div>

              {/* Subject + body */}
              <div className="flex flex-col gap-3">
                <InputText
                  text="Subject"
                  placeholder="Email subject"
                  className="w-full font-normal"
                  value={selectedTemplate?.title ?? draftTitle}
                  onChange={(e) => {
                    if (selectedTemplate) {
                      setSelectedTemplate((prev) => (prev ? { ...prev, title: e.target.value } : prev))
                    } else {
                      setDraftTitle(e.target.value)
                    }
                  }}
                />
                <div>
                  <label className="text-xs font-bold text-[#2f2b54] mb-2 block uppercase tracking-wide">Message</label>
                  <SimpleEmailEditor
                    value={selectedTemplate?.body ?? draftBody}
                    onChange={(newBody) => {
                      if (selectedTemplate) {
                        setSelectedTemplate((prev) => (prev ? { ...prev, body: newBody } : prev))
                      } else {
                        setDraftBody(newBody)
                      }
                    }}
                  />
                </div>
              </div>
            </div>

            {/* Send sticky bottom */}
            <div className="shrink-0 border-t border-[#e6e8ec] px-5 py-4">
              <button
                disabled={selectedEmails.length === 0 || sending}
                onClick={handleSend}
                className="flex w-full items-center justify-center gap-2 bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white rounded-full h-[44px] text-sm font-bold hover:opacity-90 transition disabled:opacity-50"
              >
                <Send size={16} />
                {selectedEmails.length === 0
                  ? "Select a recipient"
                  : sending
                    ? "Sending…"
                    : `Send to ${selectedEmails.length} ${selectedEmails.length === 1 ? "recipient" : "recipients"}`}
              </button>
            </div>
          </>
        )}
      </div>

      <UpgradePlan
        open={showUpgrade}
        onClose={() => setShowUpgrade(false)}
        user={{
          plan: user?.plan,
          monthEmailsSent: user?.monthEmailsSent,
          emailsPerMonthLimit: user?.emailsPerMonthLimit,
        }}
        reason="This contact is only available on the Pro plan. Upgrade to unlock access and send emails to Pro contacts."
        ctaLabel="Upgrade to Pro"
      />
    </section>
    <Toast
      open={!!toast}
      type={toast?.type}
      message={toast?.message || ""}
      onClose={() => setToast(null)}
    />
    </Portal>
  )
}
