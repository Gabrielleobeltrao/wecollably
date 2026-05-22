import { useEffect, useMemo, useState } from "react"
import IconButton from "./IconButton"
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

  return (
    <Portal>
    <section className="fixed inset-0 z-[1000] bg-black bg-opacity-30 w-full h-full">
      <div onClick={onDismissAll} className="flex flex-col lg:flex-row justify-end gap-4 w-full h-full p-[30px]">

        {/* COLUNA DETALHES */}
        {detailsOpen && (
          <div
            onClick={e => e.stopPropagation()}
            className="relative flex h-full lg:h-100dvh w-full lg:w-2/4 flex-col bg-white rounded-[30px] overflow-hidden"
          >
            {/* Botão de fechar sobreposto */}
            <IconButton
              onClick={onCloseDetails}
              icon={
                <svg className="rotate-45" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
                  <path fill="currentColor" d="M18 10h-4V6a2 2 0 0 0-4 0l.071 4H6a2 2 0 0 0 0 4l4.071-.071L10 18a2 2 0 0 0 4 0v-4.071L18 14a2 2 0 0 0 0-4"/>
                </svg>
              }
              className="absolute top-4 right-4 bg-red-400 rounded-full p-1"
            />

            {/* Imagem */}
            <div className="w-full h-[250px] bg-gray-600 rounded-t-[30px] shrink-0 overflow-hidden">
              {brand.imageUrl ? (
                <img
                  src={toPublicUrl(
                    brand.imageUrl
                      ? `${brand.imageUrl}?t=${Date.now()}`
                      : ""
                  )}
                  alt={brand.name}
                  className="w-full h-full object-cover"
                />
              ) : null}
            </div>

            {/* Conteúdo com padding, ocupando o resto da altura */}
            <div className="flex flex-1 min-h-0 flex-col gap-4 px-8 pt-4 pb-10">
              <h2 className="text-lg text-[#2f2b54] font-bold">{brand.name}</h2>

              {/* Descrição: cresce, tem scroll e empurra o resto para baixo */}
              <h3 className="flex-1 min-h-0 overflow-y-auto pr-2 text-sm text-[#64748b]">
                {brand.description}
              </h3>

              {/* Rodapé (fica no final porque a descrição ocupa o espaço acima) */}
              <div className="mt-2">
                <h4 className="text-sm font-bold text-[#2f2b54] mb-2">Tags:</h4>
                <div className="flex gap-1 flex-wrap">
                  {(brand.tags ?? [])
                    .filter(t => t && t.trim() !== "")
                    .map(t => (
                      <span
                        key={t}
                        className="text-xs rounded-full border border-[#e6e8ec] bg-[#f0f2f6] text-[#2f2b54] px-3 py-[4px]"
                      >
                        {t}
                      </span>
                    ))}
                </div>

                <IconButton
                  onClick={onOpenContact}
                  icon={
                    <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
                      <path fill="currentColor" d="M19 4H5a3 3 0 0 0-3 3v10a3 3 0 0 0 3 3h14a3 3 0 0 0 3-3V7a3 3 0 0 0-3-3m-.67 2L12 10.75L5.67 6ZM19 18H5a1 1 0 0 1-1-1V7.25l7.4 5.55a1 1 0 0 0 .6.2a1 1 0 0 0 .6-.2L20 7.25V17a1 1 0 0 1-1 1"/>
                    </svg>
                  }
                  text="Contact"
                  className="bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] min-h-[51px] w-full rounded-full justify-center text-white text-sm font-bold px-5 gap-2 hover:bg-[#49476c] transition mt-4"
                />
              </div>
            </div>
          </div>
        )}

        {/* COLUNA CONTATO */}
        {contactOpen && (
          <div
            onClick={e => e.stopPropagation()}
            className={`flex flex-col h-full w-full  gap-4 pb-10 bg-white rounded-[30px] overflow-y-auto`}
          >
            <div className="flex w-full flex-row-reverse items-center justify-between pt-1">
              <IconButton
                onClick={onCloseContact}
                icon={
                  <svg className="rotate-45" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
                    <path fill="currentColor" d="M18 10h-4V6a2 2 0 0 0-4 0l.071 4H6a2 2 0 0 0 0 4l4.071-.071L10 18a2 2 0 0 0 4 0v-4.071L18 14a2 2 0 0 0 0-4"/>
                  </svg>
                }
                className="bg-red-400 rounded-full p-1 mr-4"
              />

              <h3 className="font-bold text-base text-[#2f2b54] pt-9 px-8">Contact</h3>
            </div>

            <div className="flex flex-wrap gap-2 px-8">
              {options.length > 0 ? (
                options.map(opt => (
                  <button
                    key={opt.email}
                    onClick={() => toggleSelectionGuarded(opt.email, opt.pro)}
                    className={`flex w-fit px-3 py-2 items-center justify-center rounded-lg border-2 font-semibold transition
                      ${selectedEmails.includes(opt.email)
                        ? "bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white border-[#2f2b54]"
                        : "bg-white text-[#2f2b54] border-[#e6e8ec]"}`}
                  >
                    {opt.pro && (
                      <h4 className="font-bold rounded-lg text-white gradient-brand px-2 mr-2"
                      >
                        Pro
                      </h4>
                    )}
                    {maskEmail(opt.email)}
                  </button>
                ))
              ) : (
                <p className="text-sm text-gray-500">No email available for this brand.</p>
              )}
            </div>

            <div className="flex flex-col gap-2 mt-4 px-8">
              <h2 className="text-sm font-bold text-[#2f2b54] mb-2">Email</h2>

              <select
                value={selectedId}
                onChange={handleSelectChange}
                className="w-full h-[40px] bg-gray-200 rounded-full px-5 my-2 text-sm font-bold text-gray-900 focus:outline-none"
              >
                <option value="">No template</option>
                {allTemplates.map(t => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>

              <InputText
                placeholder="Email title"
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

            <div className="px-8">
              <button
                className="bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] min-h-[51px] w-full rounded-full px-6 py-2 mt-4 text-white text-sm font-bold hover:bg-opacity-80 transition disabled:opacity-50"
                disabled={selectedEmails.length === 0 || sending}
                onClick={handleSend}
              >
                {selectedEmails.length === 0
                  ? "Select a contact"
                  : (sending
                      ? "Sending..."
                      : `Send ${selectedEmails.length} ${selectedEmails.length === 1 ? "email" : "emails"}`)}
              </button>
            </div>
          </div>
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
