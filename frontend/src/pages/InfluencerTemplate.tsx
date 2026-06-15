import { useEffect, useMemo, useRef, useState } from "react"
import { Trash2, X, FileText, Paperclip, AlertTriangle, Crown, Sparkles, Loader2, ChevronDown, Lock } from "lucide-react"
import SimpleEmailEditor from "../components/SimpleEmailEditor"
import Portal from "../components/Portal"
import { deleteTemplate, saveTemplate, aiGenerateTemplate, planLabel, hasFollowups, hasOpenedNoReply, type PlanName } from "../lib/api"
import type { AiTone, AiLength, AiGoal, AiLanguage, AiFormat, AiEmoji, AiCreditsStatus } from "../lib/api"
import UpgradePlan from "../components/UpgradePlan"
import Toast from "../components/Toast"

type TemplateAttachment = { filename: string; contentType?: string; content: string; size?: number }

type TemplateType = "initial" | "followup" | "opened_noreply"

type Template = {
  id: string
  name: string
  title: string
  body: string
  type?: TemplateType
  attachments?: TemplateAttachment[]
  updatedAt?: string
  createdAt?: string
}

const LS_AI_KEY = "wecollably.aiGeneratorDefaults"

const EMPTY_TEMPLATE: Template = {
  id: "",
  name: "",
  title: "",
  body: "<p>Email text</p>",
  type: "initial",
  attachments: [],
}

function htmlPreview(html: string, maxLen = 140): string {
  const text = (html || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()
  return text.length > maxLen ? text.slice(0, maxLen) + "…" : text
}

function formatRelative(iso?: string): string {
  if (!iso) return ""
  const m = Math.floor((Date.now() - new Date(iso).getTime()) / 60000)
  if (m < 1)  return "just now"
  if (m < 60) return `${m}m ago`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h ago`
  const d = Math.floor(h / 24)
  if (d < 30) return `${d}d ago`
  return new Date(iso).toLocaleDateString()
}

export default function InfluencerTemplate() {
  const [editing, setEditing] = useState<Template | null>(null)
  const [allTemplates, setAllTemplates] = useState<Template[]>([])
  const [refreshKey, setRefreshKey] = useState(0)
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const [showUpgrade, setShowUpgrade] = useState(false)
  const [toast, setToast] = useState<{ type: "success" | "error" | "info"; message: string } | null>(null)

  // Fluxo de criação: card "+" tem 2 metades (Blank / AI). AI abre prompt modal → editor
  const [aiType, setAiType] = useState<TemplateType | null>(null)
  const [aiPrompt, setAiPrompt] = useState("")
  const [aiGenerating, setAiGenerating] = useState(false)
  const [aiCredits, setAiCredits] = useState<AiCreditsStatus | null>(null)
  // Defaults persistentes: backend (user.aiGeneratorDefaults) > localStorage > "".
  // Lemos só uma vez no mount; depois o estado é canônico — sincroniza pro
  // localStorage a cada mudança e pro backend a cada Generate bem-sucedido.
  const initialAi = useMemo(() => {
    try {
      const userData = JSON.parse(localStorage.getItem("user") || "null") || {}
      const ls = JSON.parse(localStorage.getItem(LS_AI_KEY) || "null") || {}
      const src = userData.aiGeneratorDefaults || ls || {}
      return {
        tone:     String(src.tone     ?? ""),
        length:   String(src.length   ?? ""),
        goal:     String(src.goal     ?? ""),
        language: String(src.language ?? ""),
        format:   String(src.format   ?? ""),
        emoji:    String(src.emoji    ?? ""),
      }
    } catch {
      return { tone: "", length: "", goal: "", language: "", format: "", emoji: "" }
    }
  }, [])
  const [aiTone,     setAiTone]     = useState<AiTone     | "">(initialAi.tone     as AiTone     | "")
  const [aiLength,   setAiLength]   = useState<AiLength   | "">(initialAi.length   as AiLength   | "")
  const [aiGoal,     setAiGoal]     = useState<AiGoal     | "">(initialAi.goal     as AiGoal     | "")
  const [aiLanguage, setAiLanguage] = useState<AiLanguage | "">(initialAi.language as AiLanguage | "")
  const [aiFormat,   setAiFormat]   = useState<AiFormat   | "">(initialAi.format   as AiFormat   | "")
  const [aiEmoji,    setAiEmoji]    = useState<AiEmoji    | "">(initialAi.emoji    as AiEmoji    | "")

  // Sync pra localStorage em toda mudança — sobrevive reload sem precisar do backend.
  useEffect(() => {
    try {
      localStorage.setItem(LS_AI_KEY, JSON.stringify({
        tone: aiTone, length: aiLength, goal: aiGoal,
        language: aiLanguage, format: aiFormat, emoji: aiEmoji,
      }))
    } catch {}
  }, [aiTone, aiLength, aiGoal, aiLanguage, aiFormat, aiEmoji])
  const [user, setUser] = useState<{
    plan: PlanName
    monthEmailsSent?: number
    emailsPerMonthLimit?: number
  } | null>(null)

  const [plan, setPlan] = useState<PlanName>("free")
  const [templateLimit, setTemplateLimit] = useState<number>(3)

  useEffect(() => {
    const userData = localStorage.getItem("user")
    if (userData) {
      const parsed = JSON.parse(userData)
      if (Array.isArray(parsed.templates)) setAllTemplates(parsed.templates)
      if (parsed.plan) setPlan(parsed.plan)
      if (typeof parsed.templateLimit === "number") setTemplateLimit(parsed.templateLimit)
      if (parsed.aiCredits) setAiCredits(parsed.aiCredits as AiCreditsStatus)
      setUser({
        plan: parsed?.plan === "pro" ? "pro" : "free",
        monthEmailsSent: parsed?.monthEmailsSent ?? 0,
        emailsPerMonthLimit: parsed?.emailsPerMonthLimit ?? 0,
      })
    }
  }, [refreshKey])

  const initialTemplates  = useMemo(() => allTemplates.filter((t) => (t.type || "initial") === "initial"), [allTemplates])
  const followupTemplates = useMemo(() => allTemplates.filter((t) => t.type === "followup"), [allTemplates])
  const openedNoreplyTemplates = useMemo(() => allTemplates.filter((t) => t.type === "opened_noreply"), [allTemplates])

  const used = allTemplates.length
  const remaining = useMemo(() => Math.max(templateLimit - used, 0), [templateLimit, used])
  const canCreate = remaining > 0

  function openNew(type: TemplateType = "initial") {
    if (!canCreate) {
      setShowUpgrade(true)
      return
    }
    setEditing({ ...EMPTY_TEMPLATE, type })
    setConfirmDelete(false)
  }

  function openAiPrompt(type: TemplateType) {
    if (!canCreate) { setShowUpgrade(true); return }
    // Sem gate de plano — Free também pode usar AI (com créditos reduzidos).
    // O backend bloqueia via 402 ai_credits_exhausted quando esgotou.
    setAiType(type)
    setAiPrompt("")
  }

  function closeAiPrompt() {
    if (aiGenerating) return
    setAiType(null)
    setAiPrompt("")
  }

  // Listeners pro Templates tour. Steps que dependem de editor/modal abertos
  // dispatcham window events. Se o user maxou o limite (canCreate=false),
  // usamos openEdit(firstTemplate) pra mostrar o editor com conteúdo existente.
  useEffect(() => {
    function openDemoEditor() {
      const first = initialTemplates[0]
      if (canCreate) {
        setEditing({ ...EMPTY_TEMPLATE, type: "initial" })
      } else if (first) {
        setEditing({ ...first })
      }
    }
    function openDemoAi() {
      // Fecha editor se aberto e abre AI modal. AI não tem gate de canCreate
      // pro tour — só pro envio real (setAiType direto, sem gate).
      setEditing(null)
      setAiType("initial")
      setAiPrompt("")
    }
    function endTour() {
      setEditing(null)
      setAiType(null)
      setAiPrompt("")
    }
    window.addEventListener("product-tour:templates:open-editor", openDemoEditor as any)
    window.addEventListener("product-tour:templates:open-ai", openDemoAi as any)
    window.addEventListener("product-tour:templates:end", endTour as any)
    return () => {
      window.removeEventListener("product-tour:templates:open-editor", openDemoEditor as any)
      window.removeEventListener("product-tour:templates:open-ai", openDemoAi as any)
      window.removeEventListener("product-tour:templates:end", endTour as any)
    }
  }, [initialTemplates, canCreate])

  async function runAiGenerate() {
    if (!aiType) return
    const prompt = aiPrompt.trim()
    if (prompt.length < 5) {
      setToast({ type: "error", message: "Tell me a bit more about what you want." })
      return
    }
    setAiGenerating(true)
    try {
      const { template: out, credits, user: freshUser } = await aiGenerateTemplate(prompt, aiType, {
        ...(aiTone     ? { tone:     aiTone     } : {}),
        ...(aiLength   ? { length:   aiLength   } : {}),
        ...(aiGoal     ? { goal:     aiGoal     } : {}),
        ...(aiLanguage ? { language: aiLanguage } : {}),
        ...(aiFormat   ? { format:   aiFormat   } : {}),
        ...(aiEmoji    ? { emoji:    aiEmoji    } : {}),
      })
      // Sincroniza UI com a fonte de verdade do backend (aiGeneratorDefaults).
      // localStorage já foi atualizado dentro do api wrapper.
      const srv = freshUser?.aiGeneratorDefaults
      if (srv) {
        setAiTone(   String(srv.tone     ?? "") as AiTone     | "")
        setAiLength( String(srv.length   ?? "") as AiLength   | "")
        setAiGoal(   String(srv.goal     ?? "") as AiGoal     | "")
        setAiLanguage(String(srv.language?? "") as AiLanguage | "")
        setAiFormat( String(srv.format   ?? "") as AiFormat   | "")
        setAiEmoji(  String(srv.emoji    ?? "") as AiEmoji    | "")
      }
      if (credits) setAiCredits(credits)
      setAiType(null)
      setAiPrompt("")

      // Auto-save: persiste imediatamente pra não perder o template (e os créditos
      // gastos) se o user fechar o modal sem clicar em Save. Depois abre o editor
      // com a template já salva (tem id), pra ele revisar/refinar e re-salvar
      // (vai atualizar a mesma entry, não duplicar).
      try {
        const userAfter = await saveTemplate({
          name:  out.name,
          title: out.subject,
          body:  out.body,
          type:  out.type,
          attachments: [],
        })
        const savedTemplates: Template[] = Array.isArray(userAfter?.templates) ? userAfter.templates : []
        // Acha a template recém-criada: última do array com mesmo nome+tipo (backend faz push no fim)
        const saved = [...savedTemplates].reverse().find(
          (t) => t.name === out.name && (t.type || "initial") === out.type,
        ) || savedTemplates[savedTemplates.length - 1] || null
        setRefreshKey((k) => k + 1)
        setEditing(saved
          ? { ...saved, attachments: saved.attachments || [] }
          : { ...EMPTY_TEMPLATE, name: out.name, title: out.subject, body: out.body, type: out.type },
        )
        setToast({
          type: "success",
          message: credits?.cost
            ? `Template generated & saved (${credits.cost} credit${credits.cost > 1 ? "s" : ""} used) — refine if needed.`
            : "Template generated & saved — refine if needed.",
        })
      } catch (saveErr: any) {
        // Falhou ao auto-salvar (ex: template_limit_reached entre o openAiPrompt e o generate).
        // Cai pro fluxo antigo: abre o editor com o gerado mas sem persistir, e avisa.
        setEditing({
          ...EMPTY_TEMPLATE,
          name:  out.name,
          title: out.subject,
          body:  out.body,
          type:  out.type,
        })
        setToast({
          type: "error",
          message: saveErr?.message || "Generated, but couldn't auto-save — please click Save manually.",
        })
      }
    } catch (e: any) {
      if (e?.code === "ai_credits_exhausted") {
        if (e.credits) setAiCredits(e.credits as AiCreditsStatus)
        setAiType(null)
        // Free → leva pro Upgrade; Pro → toast informativo (sem upgrade pra mostrar)
        if (plan === "free") setShowUpgrade(true)
        else setToast({ type: "error", message: e.message || "AI credits exhausted." })
      } else {
        setToast({ type: "error", message: e?.message || "Failed to generate template." })
      }
    } finally {
      setAiGenerating(false)
    }
  }

  function openEdit(t: Template) {
    setEditing({ ...t })
    setConfirmDelete(false)
  }

  function closeModal() {
    if (saving || deleting) return
    setEditing(null)
    setConfirmDelete(false)
  }

  const fileInputRef = useRef<HTMLInputElement | null>(null)
  function pickFiles() { fileInputRef.current?.click() }
  function removeAttachment(idx: number) {
    setEditing(prev => prev ? ({ ...prev, attachments: (prev.attachments || []).filter((_, i) => i !== idx) }) : prev)
  }
  async function handleFilesSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || [])
    e.target.value = ""
    if (!editing) return
    const MAX_TOTAL = 10 * 1024 * 1024
    const MAX_FILES = 5
    const current = editing.attachments || []
    const currentBytes = current.reduce((s, a) => s + (a.size || 0), 0)
    const remaining = MAX_FILES - current.length
    if (remaining <= 0) { setToast({ type: "info", message: `Max ${MAX_FILES} files per template.` }); return }
    const toAdd: TemplateAttachment[] = []
    let running = currentBytes
    for (const f of files.slice(0, remaining)) {
      if (running + f.size > MAX_TOTAL) {
        setToast({ type: "info", message: "Attachments exceed 10MB total." }); break
      }
      running += f.size
      const content = await fileToBase64(f)
      toAdd.push({ filename: f.name, contentType: f.type || "application/octet-stream", content, size: f.size })
    }
    if (toAdd.length > 0) {
      setEditing(prev => prev ? ({ ...prev, attachments: [...(prev.attachments || []), ...toAdd] }) : prev)
    }
  }

  async function handleSave() {
    if (!editing) return
    const isCreating = !editing.id
    if (isCreating && !canCreate) {
      setShowUpgrade(true)
      return
    }
    if (!editing.name.trim()) {
      setToast({ type: "info", message: "Give your template a name." })
      return
    }
    try {
      setSaving(true)
      await saveTemplate({
        id: editing.id,
        name: editing.name,
        title: editing.title,
        body: editing.body,
        type: editing.type || "initial",
        attachments: editing.attachments || [],
      })
      setEditing(null)
      setRefreshKey(k => k + 1)
      setToast({ type: "success", message: "Template saved." })
    } catch (e: any) {
      setToast({ type: "error", message: e?.message || "Error saving template." })
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete() {
    if (!editing?.id) {
      setEditing(null)
      return
    }
    try {
      setDeleting(true)
      await deleteTemplate(editing.id)
      setEditing(null)
      setRefreshKey(k => k + 1)
      setToast({ type: "success", message: "Template deleted." })
    } catch (e: any) {
      setToast({ type: "error", message: e?.message || "Error deleting template." })
    } finally {
      setDeleting(false)
      setConfirmDelete(false)
    }
  }

  return (
    <main className="flex flex-col w-full h-full overflow-y-auto px-4 lg:px-10 pb-10">
      {/* Header */}
      <div className="mt-10 flex items-start justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-lg font-bold text-[#2f2b54]">Templates</h1>
          <span className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${
            canCreate ? "bg-[#f0f2f6] text-[#2f2b54]" : "bg-amber-100 text-amber-700"
          }`}>
            {used}/{templateLimit}
          </span>
        </div>
      </div>

      {/* ===== Limit reached warning ===== */}
      {!canCreate && (() => {
        // Próximo tier que dá mais slots — null = já tá no topo (Max).
        const nextTier: { name: string; perks: string } | null =
          plan === "free" ? { name: "Plus", perks: "10 templates + automatic follow-ups" }
          : plan === "pro" ? { name: "Plus", perks: "10 templates + automatic follow-ups" }
          : plan === "plus" ? { name: "Max", perks: "25 templates + campaigns" }
          : null
        return (
          <div className="mt-5 rounded-2xl border border-amber-200 bg-gradient-to-r from-amber-50 to-orange-50 p-4 flex items-start gap-3">
            <div className="w-9 h-9 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
              <AlertTriangle size={16} />
            </div>
            <div className="flex-1 min-w-0">
              <h3 className="text-sm font-bold text-[#2f2b54]">
                You hit your {planLabel(plan)} plan template limit ({used}/{templateLimit})
              </h3>
              <p className="text-xs text-[#64748b] mt-0.5">
                {nextTier
                  ? `Upgrade to ${nextTier.name} for ${nextTier.perks}.`
                  : "You're on the highest tier. Delete an existing template to free up a slot."}
              </p>
            </div>
            {nextTier && (
              <button
                type="button"
                onClick={() => setShowUpgrade(true)}
                className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-gradient-to-r from-amber-400 to-pink-500 text-white text-xs font-bold hover:opacity-90 shadow-sm shrink-0"
              >
                <Crown size={12} /> Upgrade
              </button>
            )}
          </div>
        )
      })()}

      {/* ===== Initial outreach templates ===== */}
      <TemplateSection
        title="Initial outreach"
        subtitle="Sent as the first email to brand contacts. Subject required."
        templates={initialTemplates}
        canCreate={canCreate}
        onCreateBlank={() => openNew("initial")}
        onCreateAi={() => openAiPrompt("initial")}
        onEdit={openEdit}
        emptyHint="Create your first outreach template to speed up sending."
        gridDataTour="templates-section"
      />

      {/* ===== Follow-up templates ===== */}
      <TemplateSection
        title="Follow-ups"
        subtitle="Sent on the same thread as the initial email — no subject."
        templates={followupTemplates}
        canCreate={canCreate}
        onCreateBlank={() => openNew("followup")}
        onCreateAi={() => openAiPrompt("followup")}
        onEdit={openEdit}
        emptyHint="Follow-up templates ping the brand again on the same thread. Plus and Max auto-send them based on a cadence you choose per send."
        accent="pink"
        lockedReason={!hasFollowups(plan) ? "Follow-up templates ping the brand again on the same thread. Plus and Max auto-send them based on a cadence you choose per send." : undefined}
        onUpgrade={() => setShowUpgrade(true)}
      />

      {/* ===== Opened but no reply (condicional, requer open tracking) ===== */}
      <TemplateSection
        title="Opened but no reply"
        subtitle={
          <>
            Targeted follow-up for contacts who OPENED your email but didn't reply — different
            angle since they showed interest.
            <br />
            <span className="text-[#bf2d99] font-semibold">
              ⓘ Other follow-ups cancelled once an open is detected
            </span>
          </>
        }
        templates={openedNoreplyTemplates}
        canCreate={canCreate}
        onCreateBlank={() => openNew("opened_noreply")}
        onCreateAi={() => openAiPrompt("opened_noreply")}
        onEdit={openEdit}
        emptyHint="Sent only if the recipient opened a previous email but never replied. Acknowledges the open and tries a different hook."
        accent="pink"
        lockedReason={!hasOpenedNoReply(plan) ? "Sent only if the recipient opened a previous email but never replied. Acknowledges the open and tries a different hook." : undefined}
        onUpgrade={() => setShowUpgrade(true)}
      />

      {/* ===================== EDIT MODAL ===================== */}
      {editing && (
        <Portal>
          <div
            className="fixed inset-0 z-[1000] bg-black/50 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4"
            onClick={closeModal}
          >
            <div
              onClick={e => e.stopPropagation()}
              className="relative flex flex-col w-full max-w-3xl max-h-[calc(100svh-1rem)] sm:max-h-[92vh] bg-white rounded-[24px] overflow-hidden shadow-2xl"
            >
              {/* Header */}
              <div className="flex items-center justify-between px-5 py-4 border-b border-[#e6e8ec] shrink-0">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-bold text-[#2f2b54] truncate">
                      {editing.id
                        ? `Edit "${editing.name || "untitled"}"`
                        : `New ${editing.type === "opened_noreply" ? "opened-no-reply" : editing.type === "followup" ? "follow-up" : "initial"} template`}
                    </h2>
                    <span className={`text-[10px] font-bold rounded-full px-2 py-0.5 uppercase tracking-wider shrink-0 ${
                      editing.type === "initial"
                        ? "bg-[#f0eaff] text-[#5e51a8] border border-[#e9e3ff]"
                        : "bg-pink-100 text-pink-700 border border-pink-200"
                    }`}>
                      {editing.type === "opened_noreply" ? "Opened but no reply"
                        : editing.type === "followup" ? "Follow-up"
                        : "Initial"}
                    </span>
                  </div>
                  <p className="text-xs text-[#64748b] mt-0.5">
                    {editing.type === "followup"
                      ? "Sent on the same thread as your initial email — no new subject."
                      : editing.type === "opened_noreply"
                      ? "Fires only if the recipient opened a previous email but hasn't replied. Same thread, no subject."
                      : "Click "}
                    {editing.type === "initial" && (
                      <>
                        <span className="font-bold text-[#5e51a8]">✨ Insert variable</span> in the editor toolbar to personalize with brand &amp; creator data.
                      </>
                    )}
                  </p>
                </div>
                <button
                  onClick={closeModal}
                  aria-label="Close"
                  className="w-9 h-9 rounded-full hover:bg-[#f0f2f6] flex items-center justify-center text-[#64748b] shrink-0"
                >
                  <X size={18} />
                </button>
              </div>

              {/* Form body */}
              <div className="flex-1 min-h-0 overflow-y-auto px-5 py-5 flex flex-col gap-5">
                <div data-tour="template-name">
                  <label className="text-xs font-bold text-[#2f2b54] mb-2 block uppercase tracking-wide">
                    Template name
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. First outreach"
                    value={editing.name}
                    onChange={(e) => setEditing(prev => prev && { ...prev, name: e.target.value })}
                    className="w-full h-11 px-4 rounded-2xl border border-[#e6e8ec] bg-white text-sm text-[#2f2b54] placeholder:text-[#98a2b3] focus:outline-none focus:border-[#2f2b54]/40 focus:ring-2 focus:ring-[#2f2b54]/10 transition"
                  />
                </div>

                {/* Subject só faz sentido pra initial; follow-up e opened_noreply vão na mesma thread */}
                {editing.type === "initial" && (
                  <div data-tour="template-subject">
                    <label className="text-xs font-bold text-[#2f2b54] mb-2 block uppercase tracking-wide">
                      Email subject
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Quick intro — {{firstName}}"
                      value={editing.title}
                      onChange={(e) => setEditing(prev => prev && { ...prev, title: e.target.value })}
                      className="w-full h-11 px-4 rounded-2xl border border-[#e6e8ec] bg-white text-sm text-[#2f2b54] placeholder:text-[#98a2b3] focus:outline-none focus:border-[#2f2b54]/40 focus:ring-2 focus:ring-[#2f2b54]/10 transition"
                    />
                  </div>
                )}

                <div data-tour="template-editor-body">
                  <label className="text-xs font-bold text-[#2f2b54] mb-2 block uppercase tracking-wide">
                    Body
                  </label>
                  <SimpleEmailEditor
                    value={editing.body}
                    onChange={(html) => setEditing(prev => prev && { ...prev, body: html })}
                  />
                </div>

                {/* Attachments */}
                <div data-tour="template-attachments">
                  <div className="flex items-center justify-between mb-2">
                    <label className="text-xs font-bold text-[#2f2b54] uppercase tracking-wide">
                      Attachments
                      <span className="ml-2 normal-case text-[10px] font-semibold text-[#98a2b3]">
                        max 5 · 10MB total · saved with the template
                      </span>
                    </label>
                    <button
                      type="button"
                      onClick={pickFiles}
                      disabled={(editing.attachments || []).length >= 5}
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
                  {(editing.attachments || []).length === 0 ? (
                    <div className="border-2 border-dashed border-[#e6e8ec] rounded-2xl p-4 text-center text-xs text-[#98a2b3]">
                      No attachments yet — they go out with every email sent using this template.
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {(editing.attachments || []).map((a, i) => (
                        <div key={i} className="inline-flex items-center gap-1.5 bg-[#f0f2f6] border border-[#e6e8ec] rounded-full pl-2.5 pr-1 py-1 text-xs">
                          <FileText size={11} className="text-[#6f6aa1]" />
                          <span className="font-semibold text-[#2f2b54] max-w-[200px] truncate">{a.filename}</span>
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
              </div>

              {/* Footer */}
              <div className="shrink-0 border-t border-[#e6e8ec] px-5 py-4 flex items-center justify-between gap-3">
                {/* Delete (só pra existentes) */}
                {editing.id ? (
                  confirmDelete ? (
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-[#64748b]">Confirm?</span>
                      <button
                        onClick={handleDelete}
                        disabled={deleting}
                        className="px-3 h-9 rounded-full bg-red-500 text-white text-xs font-bold hover:bg-red-600 transition disabled:opacity-50"
                      >
                        {deleting ? "Deleting…" : "Yes, delete"}
                      </button>
                      <button
                        onClick={() => setConfirmDelete(false)}
                        className="px-3 h-9 text-xs font-semibold text-[#64748b] hover:text-[#2f2b54]"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => setConfirmDelete(true)}
                      className="flex items-center gap-1.5 h-9 px-3 rounded-full text-xs font-bold text-red-500 hover:bg-red-50 transition"
                    >
                      <Trash2 size={14} />
                      Delete
                    </button>
                  )
                ) : (
                  <div />
                )}

                <div className="flex items-center gap-2">
                  <button
                    onClick={closeModal}
                    disabled={saving || deleting}
                    className="px-4 h-10 rounded-full text-sm font-semibold text-[#64748b] hover:bg-[#f0f2f6] transition disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleSave}
                    disabled={saving || deleting}
                    data-tour="template-save"
                    className="flex items-center gap-2 h-10 px-5 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white text-sm font-bold hover:opacity-90 transition disabled:opacity-50"
                  >
                    {saving ? "Saving…" : editing.id ? "Save changes" : "Create template"}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </Portal>
      )}

      {/* ===================== AI PROMPT MODAL ===================== */}
      {aiType && (
        <Portal>
          <div
            className="fixed inset-0 z-[1001] bg-black/50 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4"
            onClick={closeAiPrompt}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="relative w-full max-w-lg lg:max-w-3xl bg-white rounded-[24px] overflow-hidden shadow-2xl"
            >
              <div className="flex items-center justify-between px-5 py-4 border-b border-[#e6e8ec] gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <Sparkles size={16} className="text-[#5e51a8] shrink-0" />
                  <h2 className="text-base font-bold text-[#2f2b54] truncate">
                    Generate {aiType === "followup" ? "follow-up" : "initial"} template
                  </h2>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {aiCredits && (
                    <span
                      title={`${aiCredits.remaining}/${aiCredits.limit} AI credits left this month (resets on the 1st)`}
                      className={`hidden sm:inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider rounded-full px-2 py-1 ${
                        aiCredits.remaining === 0
                          ? "bg-red-50 text-red-700 border border-red-200"
                          : aiCredits.remaining < 10
                            ? "bg-amber-50 text-amber-700 border border-amber-200"
                            : "bg-[#f0eaff] text-[#5e51a8] border border-[#e9e3ff]"
                      }`}
                    >
                      <Sparkles size={10} />
                      {aiCredits.remaining}/{aiCredits.limit}
                    </span>
                  )}
                  <button
                    onClick={closeAiPrompt}
                    disabled={aiGenerating}
                    aria-label="Close"
                    className="w-9 h-9 rounded-full hover:bg-[#f0f2f6] flex items-center justify-center text-[#64748b] disabled:opacity-50"
                  >
                    <X size={18} />
                  </button>
                </div>
              </div>
              <div className="p-5 flex flex-col gap-4 max-h-[calc(100svh-12rem)] sm:max-h-[70vh] overflow-y-auto">
                <div data-tour="template-ai-controls" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  <AiSelect
                    label="Tone"
                    value={aiTone}
                    disabled={aiGenerating}
                    options={[
                      { value: "",             label: "Auto",         hint: "Let the AI choose" },
                      { value: "friendly",     label: "Friendly",     hint: "Warm and conversational" },
                      { value: "professional", label: "Professional", hint: "Polished and respectful" },
                      { value: "playful",      label: "Playful",      hint: "Light and witty" },
                      { value: "formal",       label: "Formal",       hint: "Reserved, for legacy brands" },
                      { value: "bold",         label: "Bold",         hint: "Confident and direct" },
                      { value: "casual",       label: "Casual",       hint: "Like a friendly DM" },
                      { value: "enthusiastic", label: "Enthusiastic", hint: "High-energy and excited" },
                      { value: "storytelling", label: "Storytelling", hint: "Leads with a hook" },
                    ]}
                    onChange={(v) => setAiTone(v as AiTone | "")}
                  />
                  <AiSelect
                    label="Length"
                    value={aiLength}
                    disabled={aiGenerating}
                    options={[
                      { value: "",       label: "Auto",   hint: "Let the AI choose" },
                      { value: "tiny",   label: "Tiny",   hint: "1 paragraph (~30–60 words)" },
                      { value: "short",  label: "Short",  hint: "60–100 words" },
                      { value: "medium", label: "Medium", hint: "120–200 words" },
                      { value: "long",   label: "Long",   hint: "220–300 words" },
                    ]}
                    onChange={(v) => setAiLength(v as AiLength | "")}
                  />
                  <AiSelect
                    label="Goal"
                    value={aiGoal}
                    disabled={aiGenerating}
                    options={[
                      { value: "",               label: "Auto",           hint: "Let the AI choose" },
                      { value: "free_product",   label: "Free product",   hint: "PR seeding in exchange for content" },
                      { value: "paid_collab",    label: "Paid collab",    hint: "Open the rates conversation" },
                      { value: "intro_call",     label: "Intro call",     hint: "Quick chat to explore fit" },
                      { value: "just_say_hi",    label: "Just say hi",    hint: "Stay top-of-mind, no hard ask" },
                      { value: "event_invite",   label: "Event invite",   hint: "Invite brand to an event" },
                      { value: "affiliate",      label: "Affiliate",      hint: "Apply to ambassador program" },
                      { value: "ugc_pitch",      label: "UGC pitch",      hint: "Offer brand-owned content" },
                      { value: "reintroduction", label: "Reintroduction", hint: "Re-engage after a long gap" },
                    ]}
                    onChange={(v) => setAiGoal(v as AiGoal | "")}
                  />
                  <AiSelect
                    label="Language"
                    value={aiLanguage}
                    disabled={aiGenerating}
                    options={[
                      { value: "",   label: "Auto",      hint: "Match the prompt" },
                      { value: "en", label: "English",   hint: "Whole email in English" },
                      { value: "pt", label: "Português", hint: "Inteiro em português (BR)" },
                      { value: "es", label: "Español",   hint: "Todo en español neutro" },
                    ]}
                    onChange={(v) => setAiLanguage(v as AiLanguage | "")}
                  />
                  <AiSelect
                    label="Format"
                    value={aiFormat}
                    disabled={aiGenerating}
                    options={[
                      { value: "",        label: "Auto",    hint: "Let the AI choose" },
                      { value: "prose",   label: "Prose",   hint: "Paragraphs only" },
                      { value: "bullets", label: "Bullets", hint: "Scannable bullet list" },
                      { value: "mixed",   label: "Mixed",   hint: "Intro + one short list + close" },
                    ]}
                    onChange={(v) => setAiFormat(v as AiFormat | "")}
                  />
                  <AiSelect
                    label="Emoji"
                    value={aiEmoji}
                    disabled={aiGenerating}
                    options={[
                      { value: "",      label: "Auto",  hint: "Let the AI choose" },
                      { value: "none",  label: "None",  hint: "No emoji at all" },
                      { value: "light", label: "Light", hint: "At most one, in the subject" },
                      { value: "heavy", label: "Heavy", hint: "Where they add personality" },
                    ]}
                    onChange={(v) => setAiEmoji(v as AiEmoji | "")}
                  />
                </div>

                <div data-tour="template-ai-prompt">
                  <label className="text-xs font-bold text-[#2f2b54] uppercase tracking-wide mb-2 block">
                    Describe your template
                  </label>
                  <textarea
                    value={aiPrompt}
                    onChange={(e) => setAiPrompt(e.target.value.slice(0, 800))}
                    disabled={aiGenerating}
                    placeholder={
                      aiType === "followup"
                        ? "e.g. Polite bump 7 days later asking if they had a chance to review"
                        : "e.g. First outreach to beauty brands — mention my 32k IG audience and offer to send a media kit"
                    }
                    rows={4}
                    className="w-full rounded-2xl border border-[#e6e8ec] bg-white px-4 py-3 text-sm text-[#2f2b54] placeholder:text-[#98a2b3] focus:outline-none focus:border-[#2f2b54]/40 focus:ring-2 focus:ring-[#2f2b54]/10 transition disabled:opacity-60"
                  />
                  <div className="mt-1 flex items-center justify-between text-[10px] text-[#98a2b3]">
                    <span>The result fills the editor — you can refine it before saving.</span>
                    <span>{aiPrompt.length}/800</span>
                  </div>
                </div>
              </div>
              <div className="px-5 py-4 border-t border-[#e6e8ec] flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={closeAiPrompt}
                  disabled={aiGenerating}
                  className="h-10 px-4 rounded-full text-sm font-bold text-[#64748b] hover:bg-[#f0f2f6] disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={runAiGenerate}
                  disabled={aiGenerating || aiPrompt.trim().length < 5}
                  data-tour="template-ai-generate"
                  className="h-10 px-5 rounded-full gradient-brand text-white text-sm font-bold inline-flex items-center gap-2 hover:opacity-90 transition shadow-sm shadow-fuchsia-500/20 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {aiGenerating ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                  {aiGenerating ? "Generating…" : "Generate"}
                </button>
              </div>
            </div>
          </div>
        </Portal>
      )}

      <UpgradePlan
        open={showUpgrade}
        onClose={() => setShowUpgrade(false)}
        user={{
          plan: user?.plan,
          monthEmailsSent: user?.monthEmailsSent,
          emailsPerMonthLimit: user?.emailsPerMonthLimit,
        }}
        reason={`You've reached your ${plan} plan template limit. Pick a higher tier to get more.`}
      />
      <Toast
        open={!!toast}
        type={toast?.type}
        message={toast?.message || ""}
        onClose={() => setToast(null)}
      />
    </main>
  )
}

// Select customizado pros controles do gerador AI — label em cima, trigger
// estilo botão, dropdown popover com hint por opção.
type AiSelectOption = { value: string; label: string; hint?: string }
function AiSelect({
  label, value, options, onChange, disabled,
}: {
  label: string
  value: string
  options: AiSelectOption[]
  onChange: (v: string) => void
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    function onDoc(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener("mousedown", onDoc)
    return () => document.removeEventListener("mousedown", onDoc)
  }, [open])

  const selected = options.find((o) => o.value === value) || options[0]

  return (
    <div className="min-w-0">
      <div className="text-[10px] font-bold text-[#98a2b3] uppercase tracking-wider mb-1.5">
        {label}
      </div>
      <div ref={wrapRef} className="relative">
        <button
          type="button"
          disabled={disabled}
          onClick={() => setOpen((o) => !o)}
          aria-haspopup="listbox"
          aria-expanded={open}
          className={`w-full h-10 flex items-center justify-between gap-2 px-3 rounded-2xl border bg-white text-sm transition disabled:opacity-50 disabled:cursor-not-allowed ${
            open
              ? "border-[#2f2b54] ring-2 ring-[#2f2b54]/10"
              : "border-[#e6e8ec] hover:border-[#2f2b54]/40"
          }`}
        >
          <span className="font-semibold text-[#2f2b54] truncate">{selected.label}</span>
          <ChevronDown size={14} className={`text-[#64748b] shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
        </button>
        {open && (
          <div
            role="listbox"
            className="absolute left-0 right-0 top-[calc(100%+4px)] z-30 bg-white border border-[#e6e8ec] rounded-2xl shadow-xl overflow-hidden max-h-[260px] overflow-y-auto"
          >
            {options.map((opt) => {
              const active = opt.value === value
              return (
                <button
                  key={opt.value || "__auto"}
                  type="button"
                  role="option"
                  aria-selected={active}
                  onClick={() => { onChange(opt.value); setOpen(false) }}
                  className={`w-full px-3 py-2 text-left transition hover:bg-[#f8f9fb] ${active ? "bg-[#f7f3ff]" : ""}`}
                >
                  <div className={`text-sm font-semibold truncate ${active ? "text-[#5e51a8]" : "text-[#2f2b54]"}`}>
                    {opt.label}
                  </div>
                  {opt.hint && (
                    <div className="text-[11px] text-[#64748b] truncate">{opt.hint}</div>
                  )}
                </button>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => {
      const s = String(r.result || "")
      const i = s.indexOf("base64,")
      resolve(i >= 0 ? s.slice(i + 7) : s)
    }
    r.onerror = () => reject(r.error)
    r.readAsDataURL(file)
  })
}

function fmtSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

// ===== Template section — header + grid (com "New" card no fim) =====
type TemplateSectionProps = {
  // Opcional: aplicado no grid das cards. Usado pelo ProductTour pra ter
  // anchor numa área uniforme (sem incluir título/subtítulo de tamanhos variáveis).
  gridDataTour?: string
  title: string
  subtitle: React.ReactNode
  templates: Template[]
  canCreate: boolean
  onCreateBlank: () => void
  onCreateAi: () => void
  onEdit: (t: Template) => void
  emptyHint: string
  accent?: "default" | "pink"
  // Quando setado, a seção mostra um bloco de "feature locked" no lugar
  // do grid de criar + cards. Usado quando o plano atual não destrava
  // follow-ups ou opened-no-reply. Texto descreve o que a feature faz.
  lockedReason?: string
  onUpgrade?: () => void
}

function TemplateSection({
  title, subtitle, templates, canCreate, onCreateBlank, onCreateAi, onEdit, emptyHint, accent = "default",
  lockedReason, onUpgrade, gridDataTour,
}: TemplateSectionProps) {
  const pillCls = accent === "pink"
    ? "bg-pink-100 text-pink-700 border border-pink-200"
    : "bg-[#f0eaff] text-[#5e51a8] border border-[#e9e3ff]"

  return (
    <section className="mt-8">
      {/* Header da seção (apenas título + count — o "New" virou card na grid) */}
      <div className="mb-4">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-bold text-[#2f2b54]">{title}</h2>
          {!lockedReason && (
            <span className={`text-[10px] font-bold rounded-full px-2 py-0.5 tabular-nums ${pillCls}`}>
              {templates.length}
            </span>
          )}
          {lockedReason && (
            <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-gradient-to-r from-amber-400 to-pink-500 text-white inline-flex items-center gap-1">
              <Lock size={9} /> Plus
            </span>
          )}
        </div>
        <p className="text-xs text-[#64748b] mt-0.5">{subtitle}</p>
      </div>

      {lockedReason ? (
        <div className="rounded-2xl border-2 border-dashed border-amber-200 bg-gradient-to-br from-amber-50 to-orange-50 px-6 py-8 flex flex-col items-center text-center gap-3">
          <div className="w-10 h-10 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
            <Lock size={18} />
          </div>
          <p className="text-sm text-[#2f2b54] max-w-md leading-relaxed">{lockedReason}</p>
          {onUpgrade && (
            <button
              type="button"
              onClick={onUpgrade}
              className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-gradient-to-r from-amber-400 to-pink-500 text-white text-xs font-bold hover:opacity-90 shadow-sm"
            >
              <Crown size={12} /> Upgrade to unlock
            </button>
          )}
        </div>
      ) : templates.length === 0 && !canCreate ? (
        <div className="rounded-2xl border-2 border-dashed border-[#e6e8ec] bg-[#fafbfc] px-5 py-8 text-center">
          <p className="text-xs text-[#64748b] max-w-md mx-auto">{emptyHint}</p>
        </div>
      ) : (
        <div data-tour={gridDataTour} className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
          {templates.map((t) => {
            const bodyPreview = htmlPreview(t.body, 160)
            return (
              <button
                key={t.id}
                onClick={() => onEdit(t)}
                className="group min-w-0 text-left flex flex-col gap-2 p-5 rounded-2xl border border-[#e6e8ec] bg-white hover:border-[#2f2b54]/40 hover:shadow-md transition min-h-[200px] overflow-hidden"
              >
                <h3 className="text-sm font-bold text-[#2f2b54] truncate w-full">
                  {t.name || "(no name)"}
                </h3>
                {t.title && (
                  <p className="text-xs text-[#64748b] truncate w-full">
                    <span className="font-semibold">Subject:</span> {t.title}
                  </p>
                )}
                <p
                  className="text-xs text-[#64748b] leading-relaxed break-words w-full"
                  style={{ display: "-webkit-box", WebkitLineClamp: 4, WebkitBoxOrient: "vertical", overflow: "hidden" }}
                >
                  {bodyPreview || "(empty)"}
                </p>
                <div className="mt-auto pt-3 w-full flex items-center justify-between gap-3 min-w-0">
                  <span className="text-[11px] text-[#98a2b3] truncate min-w-0">
                    {t.updatedAt ? `Updated ${formatRelative(t.updatedAt)}` : "—"}
                  </span>
                  <span className="text-[11px] font-bold text-[#5e51a8] inline-flex items-center gap-0.5 shrink-0 transition-all group-hover:gap-1.5">
                    Edit <span aria-hidden>→</span>
                  </span>
                </div>
              </button>
            )
          })}
          {/* Card "New" — dividido em 2: blank (esquerda) + AI (direita) */}
          {canCreate && (
            <div data-tour="template-new" className="rounded-2xl border-2 border-dashed border-[#cbd5e1] min-h-[200px] grid grid-cols-2 overflow-hidden hover:border-[#2f2b54] transition">
              <button
                type="button"
                onClick={onCreateBlank}
                data-tour="template-blank"
                className="flex flex-col items-center justify-center gap-1 text-[#98a2b3] font-bold hover:text-[#2f2b54] hover:bg-[#f8f9fb] transition border-r-2 border-dashed border-[#cbd5e1]"
              >
                <span className="text-3xl leading-none">+</span>
                <span className="text-xs">Blank</span>
              </button>
              <button
                type="button"
                onClick={onCreateAi}
                data-tour="template-ai"
                className="flex flex-col items-center justify-center gap-1 text-[#5e51a8] font-bold hover:text-[#bf2d99] hover:bg-gradient-to-br hover:from-[#f7f3ff] hover:to-[#fff1f8] transition relative"
              >
                <Sparkles size={22} strokeWidth={2.5} />
                <span className="text-xs">AI</span>
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
