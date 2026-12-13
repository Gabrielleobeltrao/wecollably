import { useEffect, useMemo, useRef, useState } from "react"
import { Trash2, X, FileText, Paperclip, AlertTriangle, Crown, Sparkles, Loader2, Lock, Copy, Check, Mail, Repeat, Eye, AtSign } from "lucide-react"
import SimpleEmailEditor from "../components/SimpleEmailEditor"
import Portal from "../components/Portal"
import { deleteTemplate, saveTemplate, aiGenerateTemplate, planLabel, hasFollowups, hasOpenedNoReply, hasAiWriting, type PlanName, type PlanFeatures } from "../lib/api"
import type { AiTone, AiLength, AiGoal, AiLanguage, AiFormat, AiEmoji, AiCreditsStatus } from "../lib/api"
import UpgradePlan from "../components/UpgradePlan"
import Toast from "../components/Toast"
import AiSelect from "../components/AiSelect"
import {
  AI_TONE_OPTIONS, AI_LENGTH_OPTIONS, AI_GOAL_OPTIONS,
  AI_LANGUAGE_OPTIONS, AI_FORMAT_OPTIONS, AI_EMOJI_OPTIONS,
} from "../lib/aiGeneratorOptions"

type TemplateAttachment = { filename: string; contentType?: string; content: string; size?: number }

type TemplateType = "initial" | "followup" | "opened_noreply" | "signature"

type Template = {
  id: string
  name: string
  title: string
  body: string
  type?: TemplateType
  signatureKey?: string
  attachments?: TemplateAttachment[]
  updatedAt?: string
  createdAt?: string
}

function planHasSignatureAccess(planName: string | null | undefined): boolean {
  return ["pro", "plus", "max"].includes(String(planName || "").trim().toLowerCase())
}

function planHasAiWriting(planName: string | null | undefined): boolean {
  return ["pro", "plus", "max"].includes(String(planName || "").trim().toLowerCase())
}

const LS_AI_KEY = "wecollably.aiGeneratorDefaults"

const EMPTY_TEMPLATE: Template = {
  id: "",
  name: "",
  title: "",
  body: "",
  type: "initial",
  attachments: [],
}

function htmlPreview(html: string, maxLen = 140): string {
  const text = (html || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()
  return text.length > maxLen ? text.slice(0, maxLen) + "…" : text
}

function hasTemplateBody(html: string): boolean {
  return Boolean(htmlPreview(html, 1) || /<img\b[^>]*\bsrc\s*=\s*["'][^"']+["']/i.test(html || ""))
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
  const [copiedSignatureVariable, setCopiedSignatureVariable] = useState(false)
  const [activeTemplateType, setActiveTemplateType] = useState<TemplateType>("initial")

  const [showUpgrade, setShowUpgrade] = useState(false)
  const [upgradeDefaultPlan, setUpgradeDefaultPlan] = useState<"pro" | "plus" | "max">("pro")
  const [upgradeReason, setUpgradeReason] = useState("You've reached your plan's template limit. Pick a higher tier to get more.")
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
    planFeatures?: PlanFeatures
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
        plan: ((parsed?.plan as PlanName) || "free"),
        planFeatures: parsed?.planFeatures,
        monthEmailsSent: parsed?.monthEmailsSent ?? 0,
        emailsPerMonthLimit: parsed?.emailsPerMonthLimit ?? 0,
      })
    }
  }, [refreshKey])

  useEffect(() => {
    const refreshTemplatesFromManager = () => setRefreshKey((key) => key + 1)
    window.addEventListener("wecollably:creator-templates-updated", refreshTemplatesFromManager)
    return () => window.removeEventListener("wecollably:creator-templates-updated", refreshTemplatesFromManager)
  }, [])

  const initialTemplates  = useMemo(() => allTemplates.filter((t) => (t.type || "initial") === "initial"), [allTemplates])
  const followupTemplates = useMemo(() => allTemplates.filter((t) => t.type === "followup"), [allTemplates])
  const openedNoreplyTemplates = useMemo(() => allTemplates.filter((t) => t.type === "opened_noreply"), [allTemplates])
  const signatureTemplates = useMemo(() => allTemplates.filter((t) => t.type === "signature"), [allTemplates])

  const templateCategories: Array<{
    type: TemplateType
    title: string
    description: string
    templates: Template[]
    icon: React.ReactNode
    color: string
    accent: "default" | "pink"
    locked?: boolean
    plan?: string
  }> = [
    { type: "initial" as const, title: "Initial outreach", description: "First email to a brand", templates: initialTemplates, icon: <Mail size={15} />, color: "bg-[#f0eaff] text-[#5e51a8]", accent: "default" as const },
    { type: "followup" as const, title: "Follow-ups", description: "Continue the same conversation", templates: followupTemplates, icon: <Repeat size={15} />, color: "bg-pink-50 text-[#bf2d99]", accent: "pink" as const, locked: !hasFollowups(user?.planFeatures), plan: "Plus" },
    { type: "opened_noreply" as const, title: "Opened · no reply", description: "A follow-up after an open", templates: openedNoreplyTemplates, icon: <Eye size={15} />, color: "bg-cyan-50 text-cyan-700", accent: "pink" as const, locked: !hasOpenedNoReply(user?.planFeatures), plan: "Plus" },
    { type: "signature" as const, title: "Signatures", description: "Reusable email footers", templates: signatureTemplates, icon: <AtSign size={15} />, color: "bg-emerald-50 text-emerald-700", accent: "default" as const, locked: !planHasSignatureAccess(plan), plan: "Pro" },
  ]
  const activeTemplateCategory = templateCategories.find((category) => category.type === activeTemplateType) || templateCategories[0]

  const used = allTemplates.length
  const remaining = useMemo(() => Math.max(templateLimit - used, 0), [templateLimit, used])
  const canCreate = remaining > 0

  function openNew(type: TemplateType = "initial") {
    if (type === "signature" && !planHasSignatureAccess(plan)) {
      setUpgradeDefaultPlan("pro")
      setUpgradeReason("Custom email signatures are available on Pro and above.")
      setShowUpgrade(true)
      return
    }
    if (!canCreate) {
      setUpgradeReason("You've reached your plan's template limit. Pick a higher tier to get more.")
      setShowUpgrade(true)
      return
    }
    setEditing({ ...EMPTY_TEMPLATE, type })
    setConfirmDelete(false)
  }

  function openAiPrompt(type: TemplateType) {
    if (type === "signature" && !planHasSignatureAccess(plan)) {
      setUpgradeDefaultPlan("pro")
      setUpgradeReason("Custom email signatures are available on Pro and above.")
      setShowUpgrade(true)
      return
    }
    if (!canCreate) { setUpgradeReason("You've reached your plan's template limit. Pick a higher tier to get more."); setShowUpgrade(true); return }
    if (!(type === "signature" ? planHasAiWriting(plan) : hasAiWriting(user?.planFeatures))) {
      setUpgradeDefaultPlan("plus")
      setUpgradeReason("AI template writing is available on Plus and Max.")
      setShowUpgrade(true)
      return
    }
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
      if (!hasAiWriting(user?.planFeatures)) {
        setUpgradeDefaultPlan("plus")
        setShowUpgrade(true)
        return
      }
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
  }, [initialTemplates, canCreate, user?.planFeatures])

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
        ...(aiType !== "signature" && aiTone     ? { tone:     aiTone     } : {}),
        ...(aiType !== "signature" && aiLength   ? { length:   aiLength   } : {}),
        ...(aiType !== "signature" && aiGoal     ? { goal:     aiGoal     } : {}),
        ...(aiLanguage ? { language: aiLanguage } : {}),
        ...(aiType !== "signature" && aiFormat   ? { format:   aiFormat   } : {}),
        ...(aiType !== "signature" && aiEmoji    ? { emoji:    aiEmoji    } : {}),
      })
      // Sincroniza UI com a fonte de verdade do backend (aiGeneratorDefaults).
      // localStorage já foi atualizado dentro do api wrapper.
      const srv = aiType === "signature" ? null : freshUser?.aiGeneratorDefaults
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
            ? `${aiType === "signature" ? "Signature" : "Template"} generated & saved (${credits.cost} credit${credits.cost > 1 ? "s" : ""} used) — refine if needed.`
            : `${aiType === "signature" ? "Signature" : "Template"} generated & saved — refine if needed.`,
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
      if (e?.code === "ai_plan_required") {
        setAiType(null)
        setUpgradeDefaultPlan("plus")
        setUpgradeReason("AI template writing is available on Plus and Max.")
        setShowUpgrade(true)
      } else if (e?.code === "ai_credits_exhausted") {
        if (e.credits) setAiCredits(e.credits as AiCreditsStatus)
        setAiType(null)
        if (plan === "plus") {
          setUpgradeDefaultPlan("max")
          setShowUpgrade(true)
        }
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
      setUpgradeReason("You've reached your plan's template limit. Pick a higher tier to get more.")
      setShowUpgrade(true)
      return
    }
    if (!editing.name.trim()) {
      setToast({ type: "info", message: "Give your template a name." })
      return
    }
    if (!hasTemplateBody(editing.body)) {
      setToast({ type: "info", message: editing.type === "signature" ? "Add signature content before saving." : "Add email body content before saving." })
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
        signatureKey: editing.signatureKey,
        attachments: editing.type === "signature" ? [] : editing.attachments || [],
      })
      setEditing(null)
      setRefreshKey(k => k + 1)
      setToast({ type: "success", message: editing.type === "signature" ? "Signature saved." : "Template saved." })
    } catch (e: any) {
      setToast({ type: "error", message: e?.message || "Error saving template." })
    } finally {
      setSaving(false)
    }
  }

  async function copySignatureVariable() {
    if (!editing?.signatureKey) return
    const token = `{{signature_${editing.signatureKey}}}`
    try {
      await navigator.clipboard.writeText(token)
      setCopiedSignatureVariable(true)
      window.setTimeout(() => setCopiedSignatureVariable(false), 1800)
    } catch {
      setToast({ type: "error", message: "Could not copy the signature variable." })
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
      <div className="mt-10 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-black tracking-tight text-[#2f2b54]">Templates</h1>
          <p className="mt-1 text-sm text-[#77718f]">Create reusable email templates, follow-ups, and signatures.</p>
        </div>
        <div className={`w-full shrink-0 rounded-2xl border p-3 sm:w-[245px] ${canCreate ? "border-[#e6e8ec] bg-white" : "border-amber-200 bg-amber-50/70"}`} aria-label={`${used} of ${templateLimit} templates used`}>
          <div className="flex items-center gap-2.5">
            <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${canCreate ? "bg-[#f0eaff] text-[#5e51a8]" : "bg-amber-100 text-amber-700"}`}>
              <FileText size={16} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-[#2f2b54]">{used} of {templateLimit} templates used</p>
              <p className={`mt-0.5 text-[10px] ${canCreate ? "text-[#77718f]" : "font-semibold text-amber-800"}`}>
                {canCreate ? `${remaining} ${remaining === 1 ? "slot" : "slots"} remaining` : "Template limit reached"}
              </p>
            </div>
          </div>
          <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-[#f0f2f6]" aria-hidden="true">
            <div className={`h-full rounded-full transition-all ${canCreate ? "bg-gradient-to-r from-[#5e51a8] to-[#bf2d99]" : "bg-amber-500"}`} style={{ width: `${templateLimit > 0 ? Math.min(100, (used / templateLimit) * 100) : 0}%` }} />
          </div>
        </div>
      </div>

      {/* ===== Limit reached warning ===== */}
      {!canCreate && (() => {
        // Próximo tier que dá mais slots — null = já tá no topo (Max).
        const nextTier: { name: string; perks: string } | null =
          plan === "free" ? { name: "Pro", perks: "5 templates + PRO contacts" }
          : plan === "pro" ? { name: "Plus", perks: "10 templates + AI writing and automated follow-ups" }
          : plan === "plus" ? { name: "Max", perks: "25 templates + the highest AI allowance" }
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

      <section className="mt-6" aria-labelledby="template-categories-title">
        <div className="mb-3 flex items-end justify-between gap-3">
          <div>
            <h2 id="template-categories-title" className="text-sm font-bold text-[#2f2b54]">Template types</h2>
            <p className="mt-0.5 text-xs text-[#64748b]">Choose a category to see its templates.</p>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          {templateCategories.map((category) => {
            const active = activeTemplateType === category.type
            return <button
              key={category.type}
              type="button"
              aria-pressed={active}
              onClick={() => setActiveTemplateType(category.type)}
              className={`min-w-0 rounded-2xl border p-3.5 text-left transition sm:p-4 ${active ? "border-[#8b7bd0] bg-[#faf8ff] ring-1 ring-[#8b7bd0]/20" : "border-[#e6e8ec] bg-white hover:border-[#cfc5f4] hover:bg-[#fcfbff]"}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-xl ${category.color}`}>{category.icon}</span>
                <span className={`inline-flex min-w-6 h-6 items-center justify-center rounded-full px-1.5 text-[10px] font-bold tabular-nums ${active ? "bg-[#2f2b54] text-white" : "bg-[#f0f2f6] text-[#64748b]"}`}>{category.templates.length}</span>
              </div>
              <div className="mt-3 flex min-w-0 items-center gap-1.5">
                <span className="truncate text-xs font-bold text-[#2f2b54]">{category.title}</span>
                {category.locked && <span className="shrink-0 rounded-full bg-amber-50 px-1.5 py-0.5 text-[8px] font-bold uppercase text-amber-700">{category.plan}</span>}
              </div>
              <p className="mt-1 line-clamp-1 text-[10px] text-[#77718f]">{category.description}</p>
            </button>
          })}
        </div>
      </section>

      <TemplateSection
        title={activeTemplateCategory.title}
        subtitle={activeTemplateType === "initial"
          ? "Sent as the first email to brand contacts. Subject required."
          : activeTemplateType === "followup"
            ? "Sent on the same thread as the initial email — no subject."
            : activeTemplateType === "opened_noreply"
              ? <>For contacts who opened your email but did not reply. <span className="font-semibold text-[#bf2d99]">Other follow-ups stop when an open is detected.</span></>
              : "Create reusable email footers with a named variable for use in a message."}
        templates={activeTemplateCategory.templates}
        canCreate={activeTemplateType === "signature" ? canCreate && planHasSignatureAccess(plan) : canCreate}
        createLocked={activeTemplateType === "signature" && !planHasSignatureAccess(plan)}
        alwaysShowActions={activeTemplateType === "signature"}
        onCreateBlank={() => openNew(activeTemplateType)}
        onCreateAi={() => openAiPrompt(activeTemplateType)}
        aiLocked={activeTemplateType === "signature" ? !planHasAiWriting(plan) : !hasAiWriting(user?.planFeatures)}
        onUpgrade={() => {
          const isSignature = activeTemplateType === "signature"
          setUpgradeDefaultPlan(isSignature ? "pro" : "plus")
          setUpgradeReason(isSignature ? "Custom email signatures are available on Pro and above." : "Automated follow-ups are available on Plus and Max.")
          setShowUpgrade(true)
        }}
        onUpgradeAi={() => { setUpgradeDefaultPlan("plus"); setUpgradeReason("AI template writing is available on Plus and Max."); setShowUpgrade(true) }}
        onEdit={openEdit}
        emptyHint={activeTemplateType === "initial"
          ? "Create your first outreach template to speed up sending."
          : activeTemplateType === "followup"
            ? "Follow-up templates keep the brand conversation going in the same thread."
            : activeTemplateType === "opened_noreply"
              ? "Create a separate follow-up for contacts who opened but did not reply."
              : "Create a named signature with your contact details, social links, or a profile image."}
        accent={activeTemplateCategory.accent}
        lockedReason={activeTemplateType === "followup" && !hasFollowups(user?.planFeatures)
          ? "Follow-up templates and automated follow-ups are available on Plus and Max."
          : activeTemplateType === "opened_noreply" && !hasOpenedNoReply(user?.planFeatures)
            ? "Opened-no-reply follow-ups are available on Plus and Max."
            : undefined}
        gridDataTour="templates-section"
      />

      {/* ===================== EDIT MODAL ===================== */}
      {editing && (
        <Portal>
          <div
            className="fixed inset-0 z-[1000] bg-black/50 sm:backdrop-blur-sm flex items-center justify-center p-0 sm:p-4"
            onClick={closeModal}
          >
            <div
              onClick={e => e.stopPropagation()}
              className="relative flex flex-col w-full h-full sm:h-auto max-w-3xl sm:max-h-[92vh] bg-white rounded-none sm:rounded-[24px] overflow-hidden shadow-2xl"
            >
              {/* Header */}
              <div className="flex items-center justify-between px-5 py-4 border-b border-[#e6e8ec] shrink-0">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-bold text-[#2f2b54] truncate">
                      {editing.id
                        ? `Edit "${editing.name || "untitled"}"`
                        : editing.type === "signature"
                          ? "New email signature"
                          : `New ${editing.type === "opened_noreply" ? "opened-no-reply" : editing.type === "followup" ? "follow-up" : "initial"} template`}
                    </h2>
                    <span className={`text-[10px] font-bold rounded-full px-2 py-0.5 uppercase tracking-wider shrink-0 ${
                      editing.type === "signature"
                        ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                        : editing.type === "initial"
                        ? "bg-[#f0eaff] text-[#5e51a8] border border-[#e9e3ff]"
                        : "bg-pink-100 text-pink-700 border border-pink-200"
                    }`}>
                      {editing.type === "signature" ? "Email signature"
                        : editing.type === "opened_noreply" ? "Opened but no reply"
                        : editing.type === "followup" ? "Follow-up"
                        : "Initial"}
                    </span>
                  </div>
                  <p className="text-xs text-[#64748b] mt-0.5">
                    {editing.type === "signature"
                      ? "A reusable footer for your email identity. Save it to create a variable you can use in a message later."
                      : editing.type === "followup"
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

                {editing.type === "signature" && (
                  <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 px-4 py-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-emerald-900">Reusable signature variable</p>
                        {editing.signatureKey ? (
                          <code className="mt-1 inline-block break-all text-xs text-emerald-800">{`{{signature_${editing.signatureKey}}}`}</code>
                        ) : (
                          <p className="mt-1 text-xs text-emerald-800">Save this signature to generate its unique variable.</p>
                        )}
                      </div>
                      {editing.signatureKey && (
                        <button type="button" onClick={copySignatureVariable} className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-emerald-200 bg-white px-3 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100">
                          {copiedSignatureVariable ? <Check size={12} /> : <Copy size={12} />}
                          {copiedSignatureVariable ? "Copied" : "Copy variable"}
                        </button>
                      )}
                    </div>
                    <p className="mt-2 text-[11px] leading-relaxed text-emerald-800/80">This stores the signature and its reference. Automatic insertion into sent emails will be connected separately.</p>
                  </div>
                )}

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

                {editing.type === "signature" && (
                  <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 px-4 py-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-emerald-900">Reusable signature variable</p>
                        {editing.signatureKey ? (
                          <code className="mt-1 inline-block text-xs text-emerald-800 break-all">{`{{signature_${editing.signatureKey}}}`}</code>
                        ) : (
                          <p className="mt-1 text-xs text-emerald-800">Save this signature to generate its unique variable.</p>
                        )}
                      </div>
                      {editing.signatureKey && (
                        <button type="button" onClick={copySignatureVariable} className="inline-flex h-8 items-center gap-1.5 rounded-full border border-emerald-200 bg-white px-3 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100 shrink-0">
                          {copiedSignatureVariable ? <Check size={12} /> : <Copy size={12} />}
                          {copiedSignatureVariable ? "Copied" : "Copy variable"}
                        </button>
                      )}
                    </div>
                    <p className="mt-2 text-[11px] leading-relaxed text-emerald-800/90">
                      In any email editor, choose <strong>Insert variable → Email signatures</strong> to add this footer. The signature is expanded automatically when the email is sent.
                    </p>
                  </div>
                )}

                <div data-tour="template-editor-body">
                  <label className="text-xs font-bold text-[#2f2b54] mb-2 block uppercase tracking-wide">
                    {editing.type === "signature" ? "Signature body" : "Body"}
                  </label>
                  <SimpleEmailEditor
                    value={editing.body}
                    subject={editing.type === "initial" ? editing.title : undefined}
                    onChange={(html) => setEditing(prev => prev && { ...prev, body: html })}
                  />
                </div>

                {/* Attachments */}
                {editing.type !== "signature" && <div data-tour="template-attachments">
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
                </div>}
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
                    {saving ? "Saving…" : editing.id ? "Save changes" : editing.type === "signature" ? "Create signature" : "Create template"}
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
            className="fixed inset-0 z-[1001] bg-black/50 sm:backdrop-blur-sm flex items-center justify-center p-0 sm:p-4"
            onClick={closeAiPrompt}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="relative w-full h-full sm:h-auto max-w-lg lg:max-w-3xl bg-white rounded-none sm:rounded-[24px] overflow-hidden shadow-2xl flex flex-col"
            >
              <div className="flex items-center justify-between px-5 py-4 border-b border-[#e6e8ec] gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <Sparkles size={16} className="text-[#5e51a8] shrink-0" />
                  <h2 className="text-base font-bold text-[#2f2b54] truncate">
                    Generate {aiType === "signature" ? "email signature" : aiType === "followup" ? "follow-up" : "initial"} template
                  </h2>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {aiCredits && (
                    <span
                      title={aiCredits.unlimited ? `${aiCredits.used} AI usage credits tracked this month. Unlimited on Max; none are deducted.` : `${aiCredits.remaining}/${aiCredits.limit} AI credits left this month (resets on the 1st)`}
                      className={`hidden sm:inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider rounded-full px-2 py-1 ${aiCredits.unlimited ? "bg-[#f0eaff] text-[#5e51a8] border border-[#e9e3ff]" : aiCredits.remaining === 0 ? "bg-red-50 text-red-700 border border-red-200" : (aiCredits.remaining ?? 0) < 10 ? "bg-amber-50 text-amber-700 border border-amber-200" : "bg-[#f0eaff] text-[#5e51a8] border border-[#e9e3ff]"}`}
                    >
                      <Sparkles size={10} />
                      {aiCredits.unlimited ? `${aiCredits.used} · ∞` : `${aiCredits.remaining}/${aiCredits.limit}`}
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
              <div className="p-5 flex flex-col gap-4 max-h-[calc(100svh_-_12rem)] sm:max-h-[70vh] overflow-y-auto">
                <div data-tour="template-ai-controls" className={`grid grid-cols-1 sm:grid-cols-2 ${aiType === "signature" ? "lg:grid-cols-2" : "lg:grid-cols-3"} gap-3`}>
                  {aiType !== "signature" && <AiSelect label="Tone"     value={aiTone}     disabled={aiGenerating} options={AI_TONE_OPTIONS}     onChange={(v) => setAiTone(v as AiTone | "")} />}
                  {aiType !== "signature" && <AiSelect label="Length"   value={aiLength}   disabled={aiGenerating} options={AI_LENGTH_OPTIONS}   onChange={(v) => setAiLength(v as AiLength | "")} />}
                  {aiType !== "signature" && <AiSelect label="Goal"     value={aiGoal}     disabled={aiGenerating} options={AI_GOAL_OPTIONS}     onChange={(v) => setAiGoal(v as AiGoal | "")} />}
                  <AiSelect label="Language" value={aiLanguage} disabled={aiGenerating} options={AI_LANGUAGE_OPTIONS} onChange={(v) => setAiLanguage(v as AiLanguage | "")} />
                  {aiType !== "signature" && <AiSelect label="Format"   value={aiFormat}   disabled={aiGenerating} options={AI_FORMAT_OPTIONS}   onChange={(v) => setAiFormat(v as AiFormat | "")} />}
                  {aiType !== "signature" && <AiSelect label="Emoji"    value={aiEmoji}    disabled={aiGenerating} options={AI_EMOJI_OPTIONS}    onChange={(v) => setAiEmoji(v as AiEmoji | "")} />}
                </div>

                <div data-tour="template-ai-prompt">
                  <label className="text-xs font-bold text-[#2f2b54] uppercase tracking-wide mb-2 block">
                    {aiType === "signature" ? "Describe your signature" : "Describe your template"}
                  </label>
                  <textarea
                    value={aiPrompt}
                    onChange={(e) => setAiPrompt(e.target.value.slice(0, 800))}
                    disabled={aiGenerating}
                    placeholder={
                      aiType === "signature"
                        ? "e.g. A clean, compact signature with my name, WeCollab email, Instagram handle, and profile photo if available"
                        : aiType === "followup"
                        ? "e.g. Polite bump 7 days later asking if they had a chance to review"
                        : "e.g. First outreach to beauty brands — mention my 32k IG audience and offer to send a media kit"
                    }
                    rows={4}
                    className="w-full rounded-2xl border border-[#e6e8ec] bg-white px-4 py-3 text-sm text-[#2f2b54] placeholder:text-[#98a2b3] focus:outline-none focus:border-[#2f2b54]/40 focus:ring-2 focus:ring-[#2f2b54]/10 transition disabled:opacity-60"
                  />
                  <div className="mt-1 flex items-center justify-between text-[10px] text-[#98a2b3]">
                    <span>{aiCredits?.unlimited
                      ? "Unlimited AI usage is included with Max. Usage is tracked for transparency, not deducted. The result opens in the editor for review."
                      : aiType === "signature"
                        ? "Uses this account’s AI credits. Creator details and your public profile photo may be used."
                        : "Uses this account’s AI credits. The result is saved and opened in the editor for refinement."}</span>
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
        reason={upgradeReason}
        defaultPlan={upgradeDefaultPlan}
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
  aiLocked?: boolean
  onEdit: (t: Template) => void
  emptyHint: string
  accent?: "default" | "pink"
  // Quando setado, a seção mostra um bloco de "feature locked" no lugar
  // do grid de criar + cards. Usado quando o plano atual não destrava
  // follow-ups ou opened-no-reply. Texto descreve o que a feature faz.
  lockedReason?: string
  onUpgrade?: () => void
  createLocked?: boolean
  onUpgradeAi?: () => void
  alwaysShowActions?: boolean
}

function TemplateSection({
  title, subtitle, templates, canCreate, onCreateBlank, onCreateAi, onEdit, emptyHint, accent = "default",
  lockedReason, onUpgrade, gridDataTour, aiLocked = false, createLocked = false, onUpgradeAi, alwaysShowActions = false,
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
          {(lockedReason || createLocked) && (
            <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-gradient-to-r from-amber-400 to-pink-500 text-white inline-flex items-center gap-1">
              <Lock size={9} /> {createLocked ? "Pro" : "Plus"}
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
      ) : templates.length === 0 && !canCreate && !createLocked && !alwaysShowActions ? (
        <div className="rounded-2xl border-2 border-dashed border-[#e6e8ec] bg-[#fafbfc] px-5 py-8 text-center">
          <p className="text-xs text-[#64748b] max-w-md mx-auto">{emptyHint}</p>
        </div>
      ) : (
        <div data-tour={gridDataTour} className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
          {templates.map((t) => {
            const bodyPreview = htmlPreview(t.body, 160)
            const imageOnlySignature = t.type === "signature" && !bodyPreview && /<img\b/i.test(t.body || "")
            return (
              <button
                key={t.id}
                onClick={() => onEdit(t)}
                className="group min-w-0 text-left flex flex-col gap-2 p-5 rounded-2xl border border-[#e6e8ec] bg-white hover:border-[#2f2b54]/40 hover:shadow-md transition min-h-[200px] overflow-hidden"
              >
                <h3 className="text-sm font-bold text-[#2f2b54] truncate w-full">
                  {t.name || "(no name)"}
                </h3>
                {t.signatureKey && (
                  <code className="text-[10px] text-emerald-700 bg-emerald-50 rounded-md px-2 py-1 break-all">
                    {`{{signature_${t.signatureKey}}}`}
                  </code>
                )}
                {t.title && (
                  <p className="text-xs text-[#64748b] truncate w-full">
                    <span className="font-semibold">Subject:</span> {t.title}
                  </p>
                )}
                <p
                  className="text-xs text-[#64748b] leading-relaxed break-words w-full"
                  style={{ display: "-webkit-box", WebkitLineClamp: 4, WebkitBoxOrient: "vertical", overflow: "hidden" }}
                >
                  {bodyPreview || (imageOnlySignature ? "Image-based signature" : "(empty)")}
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
          {createLocked ? (
            <div className="min-h-[200px] rounded-2xl border-2 border-dashed border-amber-200 bg-gradient-to-br from-amber-50 to-orange-50 p-5 flex flex-col items-center justify-center text-center gap-3">
              <div className="w-10 h-10 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center"><Lock size={18} /></div>
              <div>
                <p className="text-sm font-bold text-[#2f2b54]">Signatures are available on Pro</p>
                <p className="mt-1 text-xs leading-relaxed text-[#64748b]">Upgrade to create reusable email footers. They count toward your template limit.</p>
              </div>
              {onUpgrade && <button type="button" onClick={onUpgrade} className="inline-flex h-9 items-center gap-1.5 rounded-full bg-gradient-to-r from-amber-400 to-pink-500 px-4 text-xs font-bold text-white hover:opacity-90"><Crown size={12} /> Upgrade to Pro</button>}
            </div>
          ) : (canCreate || alwaysShowActions) && (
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
                onClick={aiLocked ? (onUpgradeAi || onUpgrade) : onCreateAi}
                data-tour="template-ai"
                aria-label={aiLocked ? "Generate with AI is locked. Upgrade to Plus" : title === "Signatures" ? "Generate an email signature with AI" : "Create a template with AI"}
                title={aiLocked ? "AI writing is available on Plus and Max" : title === "Signatures" ? "Generate an email signature with AI" : "Create a template with AI"}
                className={`flex flex-col items-center justify-center gap-1 font-bold transition relative ${aiLocked ? "text-[#8b83a8] hover:bg-[#f8f6fc]" : "text-[#5e51a8] hover:text-[#bf2d99] hover:bg-gradient-to-br hover:from-[#f7f3ff] hover:to-[#fff1f8]"}`}
              >
                {aiLocked ? <Lock size={20} /> : <Sparkles size={22} strokeWidth={2.5} />}
                <span className="px-1 text-center text-[11px] leading-tight">Generate with AI</span>
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
