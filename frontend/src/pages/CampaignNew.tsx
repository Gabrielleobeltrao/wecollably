import { useEffect, useMemo, useRef, useState } from "react"
import { useNavigate, Link } from "react-router-dom"
import {
  Megaphone, Mail, FileText, Repeat, Calendar, Sparkles, Settings, Play, Trash2,
  Search as SearchIcon, X, Check, AlertCircle, Filter as FilterIcon,
  Building2, Info, Shield, Clock, ChevronDown, CornerDownRight, Flame, Globe,
} from "lucide-react"
import Toast from "../components/Toast"
import ConfirmDialog from "../components/ConfirmDialog"
import AiSelect from "../components/AiSelect"
import {
  AI_TONE_OPTIONS, AI_LENGTH_OPTIONS, AI_GOAL_OPTIONS,
  AI_LANGUAGE_OPTIONS, AI_FORMAT_OPTIONS, AI_EMOJI_OPTIONS,
} from "../lib/aiGeneratorOptions"
import {
  listBrands, listBrandTags, createCampaign, launchCampaign, toPublicUrl, getBrand,
  listCampaigns, deleteCampaign, getCampaign, updateCampaign, fetchCurrentUser,
  type Brand, type BrandEmail, type BrandTagCount,
  type CampaignFollowupConfig, type CampaignTemplateRule,
  type CampaignSummary, type CampaignAiConfig,
  type AiTone, type AiLength, type AiGoal, type AiLanguage, type AiFormat, type AiEmoji,
} from "../lib/api"
import Portal from "../components/Portal"
import { gradientFromString, initialOf } from "../lib/brandAvatar"
import {
  buildCampaignSchedule, effectiveStartDate,
} from "../lib/campaignSchedule"
import CampaignCalendar from "../components/CampaignCalendar"

type Template = {
  _id?: string
  id?: string
  name: string
  title: string
  body: string
  type?: "initial" | "followup" | "opened_noreply"
  updatedAt?: string
}

const FU_MIN_DELAY = 3
const FU_MAX_DELAY = 30
const FU_MAX_COUNT = 3
const DAYS_LABEL = ["S", "M", "T", "W", "T", "F", "S"] // Sunday-first

// ===== Anti-spam pacing =====
// Cap de envios por hora. Cold outreach realista é ~1 a cada 30min (2/h) —
// suficiente pra ter volume sem disparar filtros de bulk. Combinado com o
// gap mínimo de 3min, mantém pegada "humana".
const EMAILS_PER_HOUR = 2
// Limite duro independente da janela — proteção contra config absurda
// (ex: janela 24h não vira 48 emails/dia).
const HARD_DAILY_CAP = 15
// Cap absoluto do campo "emails por semana" — proteção mesmo com janelas
// e dias maximizados.
const ABSOLUTE_WEEKLY_CAP = 100

// ===== Padrão comercial =====
// Seg–Sex, 9h–18h. É o default de campanha nova (e o alvo do "Reset to
// business hours"). Espelha os defaults do schedule em models/campaign.ts —
// mudou lá, muda aqui.
const BUSINESS_DAYS = [1, 2, 3, 4, 5]
const BUSINESS_HOUR_START = 9
const BUSINESS_HOUR_END = 18

// Resumo dos dias de envio pro rótulo recolhido do Schedule.
// [1,2,3,4,5] → "Mon–Fri" · [1,3,5] → "Mon, Wed, Fri"
const DAY_ABBR = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
function formatSendDaysShort(days: number[]): string {
  const sorted = [...(days || [])].sort((a, b) => a - b)
  if (sorted.length === 0) return "No days"
  if (sorted.length === 7) return "Every day"
  const isRun = sorted.every((d, i) => i === 0 || d === sorted[i - 1] + 1)
  if (isRun && sorted.length > 2) {
    return `${DAY_ABBR[sorted[0]]}–${DAY_ABBR[sorted[sorted.length - 1]]}`
  }
  return sorted.map((d) => DAY_ABBR[d]).join(", ")
}

function todayISO(): string {
  return new Date().toISOString().slice(0, 10)
}

function formatHour12(h: number): string {
  const suffix = h < 12 ? "AM" : "PM"
  const hr = h % 12 === 0 ? 12 : h % 12
  return `${hr} ${suffix}`
}

// Schedule engine + helpers vivem em lib/campaignSchedule (compartilhado com
// o dashboard de Campaigns que mostra o mesmo calendar).

function useDebounced<T>(value: T, delay = 300): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const id = setTimeout(() => setV(value), delay)
    return () => clearTimeout(id)
  }, [value, delay])
  return v
}

function templateId(t: Template): string {
  return String(t._id || t.id || "")
}

// Mascara emails na UI pra evitar vazar contatos (mostra primeiras 2 letras +
// *** + domínio). Ex: john.doe@gmail.com → jo***@gmail.com
function maskEmail(email: string): string {
  if (typeof email !== "string" || !email.includes("@")) return "***"
  const [local, domain] = email.split("@")
  if (!local || !domain) return "***"
  const visible = local.length > 2 ? local.slice(0, 2) : local.slice(0, 1)
  return `${visible}***@${domain}`
}

export default function CampaignNew() {
  const navigate = useNavigate()

  // ===== Templates (do user.templates no localStorage) =====
  const allTemplates: Template[] = useMemo(() => {
    try {
      const u = JSON.parse(localStorage.getItem("user") || "null") || {}
      return Array.isArray(u.templates) ? u.templates : []
    } catch { return [] }
  }, [])
  const initialTemplates       = useMemo(() => allTemplates.filter((t) => (t.type || "initial") === "initial"), [allTemplates])
  const followupTemplates      = useMemo(() => allTemplates.filter((t) => t.type === "followup"), [allTemplates])
  const openedNoreplyTemplates = useMemo(() => allTemplates.filter((t) => t.type === "opened_noreply"), [allTemplates])

  // ===== Form state =====
  // Nome não é mais editável (uma campanha por conta). Fica no state só pra
  // preservar o nome de campanhas já existentes ao salvar edições — criações
  // novas mandam vazio e o backend gera um por data.
  const [name, setName] = useState("")
  // Quota desta campanha sobre o limite mensal da conta (em %). Max 80% —
  // sempre reservamos pelo menos 20% pra outras campanhas + envios manuais.
  // Valor em decimal (0.0 a 0.8).
  const [campaignQuotaPct, setCampaignQuotaPct] = useState(0.8)
  const CAMPAIGN_QUOTA_MAX = 0.8
  const [initialTemplateId, setInitialTemplateId] = useState<string>(() => {
    return initialTemplates[0] ? templateId(initialTemplates[0]) : ""
  })

  // Brand picker — state granular: brandId → array de emails escolhidos.
  // Brand "selected" = está nas keys deste objeto (default = todos os emails marcados).
  // Brand sem emails (Set vazio) é tratado como desselecionado.
  const [brands, setBrands] = useState<Brand[]>([])
  const [brandsLoading, setBrandsLoading] = useState(true)
  const [brandsLoadingMore, setBrandsLoadingMore] = useState(false)
  const [brandsPage, setBrandsPage] = useState(1)
  const [brandsHasMore, setBrandsHasMore] = useState(true)
  // Total absoluto de brands disponíveis pro user (vem do API). brands.length
  // só reflete a página carregada — esse aqui é o número correto pra UI.
  const [brandsTotal, setBrandsTotal] = useState(0)
  const [popularThreshold, setPopularThreshold] = useState<number | undefined>(undefined)
  const [brandSearch, setBrandSearch] = useState("")
  const debouncedBrandSearch = useDebounced(brandSearch, 300)
  // Filtros (modal/popover dentro do brand picker)
  const [filterTags, setFilterTags] = useState<Set<string>>(new Set())
  // Debounced + estável por conteúdo (não por referência) — evita refetch piscando
  // quando user clica vários tags rapidamente no popover de filtros.
  const filterTagsKey = useMemo(() => [...filterTags].sort().join("|"), [filterTags])
  const debouncedFilterTagsKey = useDebounced(filterTagsKey, 300)
  const debouncedFilterTags = useMemo(
    () => debouncedFilterTagsKey ? new Set(debouncedFilterTagsKey.split("|")) : new Set<string>(),
    [debouncedFilterTagsKey],
  )
  const [availableTags, setAvailableTags] = useState<BrandTagCount[]>([])
  const [brandEmailSelections, setBrandEmailSelections] = useState<Record<string, string[]>>({})
  // Cache de Brand info de brands que já foram selecionadas, populado em toggleBrand.
  // Necessário pra mostrar selected brands que não estão na página atual (ex: scrolou
  // fora e clicou "Selected only").
  const [pickedBrandsCache, setPickedBrandsCache] = useState<Record<string, Brand>>({})
  // Toggle "show only selected" — filtra grid pra mostrar só brands marcadas
  const [viewSelectedOnly, setViewSelectedOnly] = useState(false)
  // Qual card tem o popover de email aberto (1 por vez)
  const [emailPopoverBrandId, setEmailPopoverBrandId] = useState<string | null>(null)
  // Modal de seleção de brands aberto/fechado
  const [brandModalOpen, setBrandModalOpen] = useState(false)
  const BRANDS_PER_PAGE = 30

  // Follow-up config
  const [followup, setFollowup] = useState<CampaignFollowupConfig>({
    enabled: false,
    delayDays: 7,
    templateIds: [],
  })

  // Opened-no-reply: follow-up condicional pra quem ABRIU mas não respondeu.
  // Single template (não tem sequência) + delay opcional após o open detectado.
  const [openedNoreply, setOpenedNoreply] = useState<{
    enabled: boolean
    templateId: string
    delayDays: number
  }>({
    enabled: false,
    templateId: "",
    delayDays: 2,
  })

  // Template rules (conditional overrides por mês) — feature opt-in via toggle.
  // Quando off, regras ficam em state mas não vão pro backend (reativar restaura).
  const [templateRules, setTemplateRules] = useState<CampaignTemplateRule[]>([])
  const [monthRulesEnabled, setMonthRulesEnabled] = useState(false)
  // Geração por IA — modo PADRÃO em campanhas novas. Escreve o inicial e os
  // follow-ups. O template escolhido continua obrigatório: é o fallback se o
  // usuário trocar pro modo template.
  // (O default do model no backend segue false — campanhas antigas, sem o
  // campo, não podem virar IA sozinhas e começar a gastar créditos.)
  const [aiGeneration, setAiGeneration] = useState<CampaignAiConfig>({ enabled: true, prompt: "" })

  // Loop / re-attempt config — SEMPRE ATIVO. Quando a brand não responde
  // após initial + follow-ups, espera o cooldown e dispara um novo ciclo.
  // Loop INFINITO até receber reply (ou pause/delete). Só o cooldown é
  // configurável; toggle de on/off foi removido a pedido.
  const [loopCooldownDays, setLoopCooldownDays] = useState(30)
  const LOOP_MIN_COOLDOWN = 30
  const LOOP_MAX_COOLDOWN = 180


  // Schedule
  const [contactsPerWeek, setContactsPerWeek] = useState<number>(5)
  // Enquanto o usuário não mexer no campo (que agora vive no Advanced), o
  // ritmo acompanha o máximo permitido pelos dias × janela. Assim quem não
  // abre o Advanced roda no teto, e quem ajusta tem a escolha respeitada.
  const [weeklyTouched, setWeeklyTouched] = useState(false)
  const [startDate, setStartDate] = useState<string>(todayISO())
  const [sendDays, setSendDays] = useState<number[]>(BUSINESS_DAYS)
  // Janela de envio (horário do dia) — anti-spam: nada de 3am
  const [sendHourStart, setSendHourStart] = useState<number>(BUSINESS_HOUR_START)
  const [sendHourEnd,   setSendHourEnd]   = useState<number>(BUSINESS_HOUR_END)

  // UI state
  const [toast, setToast] = useState<{ type: "success" | "error" | "info"; message: string } | null>(null)
  const [saving, setSaving] = useState(false)

  // Campanha existente — quando carregada, página vira modo EDIÇÃO:
  // pre-fill do form + botão "Save changes" + delete da current.
  const [existingCampaign, setExistingCampaign] = useState<CampaignSummary | null>(null)
  const [editLoading, setEditLoading] = useState(false)
  const [deletingExisting, setDeletingExisting] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const isEditMode = !!existingCampaign

  useEffect(() => {
    let alive = true
    setEditLoading(true)
    listCampaigns()
      .then(async (items) => {
        if (!alive) return
        // Prioridade: active > paused > draft > completed > archived (mesma do
        // dashboard de Campaigns — pega a "primária").
        const order: Record<string, number> = {
          active: 0, paused: 1, draft: 2, completed: 3, archived: 4,
        }
        const sorted = [...items].sort((a, b) =>
          (order[a.status] ?? 99) - (order[b.status] ?? 99),
        )
        const top = sorted[0] || null
        setExistingCampaign(top)
        if (!top) return
        // Pre-fill: busca o detail completo e popula o form
        try {
          const c = await getCampaign(top._id)
          if (!alive) return
          setName(c.name)
          setInitialTemplateId(c.initialTemplateId)
          // Reconstrói brandEmailSelections a partir do queue persistido
          const sel: Record<string, string[]> = {}
          for (const q of c.queue || []) {
            sel[String(q.brandId)] = Array.isArray(q.emails) ? q.emails : []
          }
          setBrandEmailSelections(sel)
          // CRÍTICO: brands selecionadas que NÃO estão na 1ª página do listBrands
          // (ex: brand adicionada via swap depois) precisam estar no
          // pickedBrandsCache — senão BrandsSummary não acha o nome/imagem.
          // O cache sobrevive a re-fetches do listBrands (search/page changes).
          const selectedIds = Object.keys(sel)
          if (selectedIds.length > 0) {
            const fetched = await Promise.all(
              selectedIds.map((id) => getBrand(id).catch(() => null)),
            )
            if (!alive) return
            setPickedBrandsCache((prev) => {
              const next = { ...prev }
              for (const b of fetched) {
                if (b) next[b._id] = b
              }
              return next
            })
          }
          setFollowup({
            enabled: !!c.followup?.enabled,
            delayDays: c.followup?.delayDays ?? 7,
            templateIds: Array.isArray(c.followup?.templateIds) ? c.followup.templateIds : [],
          })
          setOpenedNoreply({
            enabled: !!c.openedNoreply?.enabled,
            templateId: c.openedNoreply?.templateId || "",
            delayDays: c.openedNoreply?.delayDays ?? 2,
          })
          const rules = Array.isArray(c.templateRules) ? c.templateRules : []
          setTemplateRules(rules)
          setMonthRulesEnabled(rules.length > 0)
          setAiGeneration({
            enabled:  !!c.aiGeneration?.enabled,
            prompt:   c.aiGeneration?.prompt   || "",
            tone:     c.aiGeneration?.tone     || "",
            length:   c.aiGeneration?.length   || "",
            goal:     c.aiGeneration?.goal     || "",
            language: c.aiGeneration?.language || "",
            format:   c.aiGeneration?.format   || "",
            emoji:    c.aiGeneration?.emoji    || "",
          })
          // Campanha existente já tem um ritmo escolhido — respeita em vez de
          // reescrever pro teto.
          setContactsPerWeek(c.schedule?.contactsPerWeek ?? 5)
          setWeeklyTouched(true)
          setStartDate(
            c.schedule?.startDate
              ? new Date(c.schedule.startDate).toISOString().slice(0, 10)
              : todayISO(),
          )
          setSendDays(Array.isArray(c.schedule?.sendDays) ? c.schedule.sendDays : [1, 2, 3, 4, 5])
          setSendHourStart(c.schedule?.sendHourStart ?? 9)
          setSendHourEnd(c.schedule?.sendHourEnd ?? 18)
          setLoopCooldownDays(c.schedule?.loopCooldownDays ?? 30)
        } catch { /* mantém defaults */ }
      })
      .catch(() => { /* silencioso */ })
      .finally(() => alive && setEditLoading(false))
    return () => { alive = false }
  }, [])

  async function handleSaveChanges() {
    if (!existingCampaign) return
    if (errors.length > 0) {
      setToast({ type: "error", message: errors[0] })
      return
    }
    setSaving(true)
    try {
      const fu: CampaignFollowupConfig = followup.enabled
        ? { ...followup, templateIds: followup.templateIds.filter(Boolean) }
        : { enabled: false, delayDays: 7, templateIds: [] }
      const onr = openedNoreply.enabled && openedNoreply.templateId
        ? { enabled: true, templateId: openedNoreply.templateId, delayDays: openedNoreply.delayDays }
        : { enabled: false, templateId: "", delayDays: 2 }
      await updateCampaign(existingCampaign._id, {
        name: name.trim(),
        brandIds: Object.keys(brandEmailSelections),
        brandEmails: brandEmailSelections,
        initialTemplateId,
        followup: fu,
        openedNoreply: onr,
        templateRules: monthRulesEnabled ? templateRules.filter((r) => r.templateId) : [],
        aiGeneration,
        schedule: { contactsPerWeek, startDate, sendDays, sendHourStart, sendHourEnd, loopCooldownDays },
      })
      setToast({ type: "success", message: "Changes saved" })
      setTimeout(() => navigate(`/campaigns`), 600)
    } catch (e: any) {
      setToast({ type: "error", message: e?.message || "Failed to save changes" })
    } finally {
      setSaving(false)
    }
  }

  async function handleDeleteExisting() {
    if (!existingCampaign) return
    // Confirmação passa pelo ConfirmDialog (disparo real vem do onConfirm)
    if (!confirmDelete) { setConfirmDelete(true); return }
    setDeletingExisting(true)
    try {
      await deleteCampaign(existingCampaign._id)
      setExistingCampaign(null)
      setToast({ type: "success", message: "Campaign deleted" })
    } catch (e: any) {
      setToast({ type: "error", message: e?.message || "Failed to delete" })
    } finally {
      setDeletingExisting(false)
    }
  }

  // Load brands — page 1 (refetcha quando search ou tags mudam).
  // NÃO esvaziamos `brands` antes do fetch — substituímos só quando a resposta
  // chega. Isso evita o piscar que acontece quando o user clica vários filtros
  // rápido (cada click esvaziava a grid).
  useEffect(() => {
    let alive = true
    setBrandsLoading(true)
    listBrands({
      q: debouncedBrandSearch || undefined,
      tags: debouncedFilterTags.size > 0 ? [...debouncedFilterTags] : undefined,
      tagsMode: "any",
      page: 1,
      limit: BRANDS_PER_PAGE,
    })
      .then((r) => {
        if (!alive) return
        setBrands(r.data)        // substituição atômica (não esvazia antes)
        setBrandsPage(1)
        setBrandsHasMore(r.page < r.totalPages)
        setBrandsTotal(r.total)  // total absoluto pro contador da UI
        setPopularThreshold(r.popularThreshold)
      })
      .catch(() => alive && setToast({ type: "error", message: "Failed to load brands" }))
      .finally(() => alive && setBrandsLoading(false))
    return () => { alive = false }
  }, [debouncedBrandSearch, debouncedFilterTags])

  // Load tags (1x) pro filtro. Drop entries vazias/null que vêm de brands com
  // tag em branco no DB (aggregation backend não filtra atualmente).
  useEffect(() => {
    listBrandTags({ top: 100 })
      .then((tags) => setAvailableTags(tags.filter((t) => t.id && t.id.trim())))
      .catch(() => { /* ignore — filtro fica sem opções */ })
  }, [])

  // Fetch next page
  async function loadMoreBrands() {
    if (brandsLoadingMore || !brandsHasMore) return
    setBrandsLoadingMore(true)
    try {
      const nextPage = brandsPage + 1
      const r = await listBrands({
        q: debouncedBrandSearch || undefined,
        tags: debouncedFilterTags.size > 0 ? [...debouncedFilterTags] : undefined,
        tagsMode: "any",
        page: nextPage,
        limit: BRANDS_PER_PAGE,
      })
      setBrands((prev) => [...prev, ...r.data])
      setBrandsPage(nextPage)
      setBrandsHasMore(r.page < r.totalPages)
    } catch {
      /* silencioso — user tenta scrollar de novo */
    } finally {
      setBrandsLoadingMore(false)
    }
  }

  // Backend já filtra por search + tags — frontend só renderiza
  const filteredBrands = brands

  // Extrai todos os emails (string) da emailList de uma brand
  function allBrandEmails(b: Brand): string[] {
    if (!Array.isArray(b.emailList)) return []
    return b.emailList
      .map((e: any) => typeof e === "string" ? e : (e?.email || ""))
      .map((s: string) => s.trim())
      .filter(Boolean)
  }

  // Helper: bloqueia adição que ultrapassa o cap sustentável. Remoção sempre
  // é permitida. Retorna true se a operação está OK, false se foi bloqueada
  // (e dispara toast explicativo nesse caso).
  function canAdd(deltaEmails: number): boolean {
    if (maxSustainableEmails === null || deltaEmails <= 0) return true
    if (totalInitials + deltaEmails <= maxSustainableEmails) return true
    const room = Math.max(0, maxSustainableEmails - totalInitials)
    setToast({
      type: "error",
      message: room > 0
        ? `Only ${room} more email${room === 1 ? "" : "s"} fit the sustainable cap of ${maxSustainableEmails}. Raise weekly cap, cooldown, or sending window to pick more.`
        : `You're at the sustainable cap of ${maxSustainableEmails}. Raise weekly cap, cooldown, or sending window to pick more.`,
    })
    return false
  }

  function toggleBrand(id: string, b?: Brand) {
    // Deselecionar (remover) — sempre OK
    if (id in brandEmailSelections) {
      setBrandEmailSelections((prev) => {
        const next = { ...prev }
        delete next[id]
        return next
      })
      if (emailPopoverBrandId === id) setEmailPopoverBrandId(null)
      return
    }
    // Adicionar — checa cap antes
    const brand = b || brands.find((x) => x._id === id)
    const newEmails = brand ? allBrandEmails(brand) : []
    if (!canAdd(newEmails.length)) return
    setBrandEmailSelections((prev) => ({ ...prev, [id]: newEmails }))
    if (brand) setPickedBrandsCache((c) => ({ ...c, [id]: brand }))
  }

  function setBrandEmails(brandId: string, emails: string[]) {
    const currentCount = (brandEmailSelections[brandId] || []).length
    const delta = emails.length - currentCount
    // Crescendo? Checa cap antes
    if (delta > 0 && !canAdd(delta)) return
    setBrandEmailSelections((prev) => {
      const next = { ...prev }
      if (emails.length === 0) {
        delete next[brandId]
        if (emailPopoverBrandId === brandId) setEmailPopoverBrandId(null)
      } else {
        next[brandId] = emails
      }
      return next
    })
  }

  function clearSelection() {
    setBrandEmailSelections({})
    setEmailPopoverBrandId(null)
    setViewSelectedOnly(false)
  }

  function toggleSendDay(d: number) {
    setSendDays((prev) => {
      const has = prev.includes(d)
      const next = has ? prev.filter((x) => x !== d) : [...prev, d].sort()
      return next.length === 0 ? prev : next  // não deixa zerar (sem dias = sem envios)
    })
  }

  // Já está no padrão comercial? Usado pra só oferecer o reset quando ele
  // muda alguma coisa.
  const isBusinessDefault =
    sendHourStart === BUSINESS_HOUR_START &&
    sendHourEnd === BUSINESS_HOUR_END &&
    sendDays.length === BUSINESS_DAYS.length &&
    BUSINESS_DAYS.every((d) => sendDays.includes(d))

  function resetToBusinessHours() {
    setSendDays([...BUSINESS_DAYS])
    setSendHourStart(BUSINESS_HOUR_START)
    setSendHourEnd(BUSINESS_HOUR_END)
    // Volta o ritmo a acompanhar o teto: a janela mudou, o cap mudou junto.
    setWeeklyTouched(false)
  }

  // ===== Anti-spam math (derivado de sendDays + janela horária) =====
  // hoursWindow: horas úteis no dia (end - start). Ex: 9-18 = 9h.
  // maxPerDay: quantos emails cabem em hoursWindow no pace seguro, com cap duro.
  // maxPerWeek: maxPerDay × dias de envio, ainda limitado pelo cap absoluto.
  // Tudo isso garante que o user não consegue configurar volume que vire spam.
  const hoursWindow = Math.max(1, sendHourEnd - sendHourStart)
  const maxPerDay = Math.min(HARD_DAILY_CAP, hoursWindow * EMAILS_PER_HOUR)
  const sendDaysCount = Math.max(1, sendDays.length)
  const maxPerWeek = Math.min(ABSOLUTE_WEEKLY_CAP, sendDaysCount * maxPerDay)

  // Sem ajuste manual, o ritmo fica colado no teto (default = max). Depois que
  // o user edita, só clampa pra baixo quando o teto encolhe (menos dias ou
  // janela mais apertada), pra nunca deixar um valor inválido salvo.
  useEffect(() => {
    if (!weeklyTouched) setContactsPerWeek(maxPerWeek)
    else if (contactsPerWeek > maxPerWeek) setContactsPerWeek(maxPerWeek)
  }, [maxPerWeek, weeklyTouched]) // eslint-disable-line react-hooks/exhaustive-deps

  // Volume da campanha (input do engine):
  //  - totalBrands = quantas brands na lista (UI counter)
  //  - totalInitials = 1 envio inicial por EMAIL selecionado, no ciclo 1.
  //    Cada email único = 1 contato novo. Loop infinito re-dispara o ciclo
  //    pra cada contato até receber reply (ou pause/delete).
  //  - followupSteps = quantos follow-ups por ciclo
  const totalBrands = Object.keys(brandEmailSelections).length
  const totalInitials = Object.values(brandEmailSelections).reduce((sum, emails) => sum + emails.length, 0)
  const followupSteps = followup.enabled ? followup.templateIds.filter(Boolean).length : 0

  // ===== Capacidade sustentável =====
  // Cap = TOTAL de contatos na rotação (cada contato tocado 1× por ciclo).
  // Em meses longos de cooldown, o cap aumenta proporcionalmente porque cada
  // contato consome MENOS budget por mês.
  //
  // 3 restrições competem; a real é o MENOR dos três:
  //   A) Budget semanal: N × sendsPerCycle × 7 / cycleLen ≤ weekly
  //      → N ≤ weekly × cycleLen / 7 / sendsPerCycle
  //   B) Cap diário (anti-spam): N × sendsPerCycle / cycleSendDays ≤ maxPerDay
  //      → N ≤ maxPerDay × cycleLen × sendDays / 7 / sendsPerCycle
  //   C) Conta: N × sendsPerCycle × planningDays / cycleLen ≤ budget mensal
  //      → N ≤ budget × cycleLen / planningDays / sendsPerCycle
  //
  // cycleLength = loopCooldownDays (cooldown initial → próximo initial).
  const cycleLengthDays = loopCooldownDays
  const sendsPerCycleTotal = 1 + followupSteps
  const planningDays = 30  // janela de 1 mês — usada só pra cap da conta

  // Limite da conta = TOTAL de emails/mês (initials + follow-ups juntos).
  // Vem do localStorage user (carregado no login). null = unlimited.
  // O quota% reserva o resto pra envios manuais/outras campanhas.
  const accountMonthlyEmailLimit = useMemo<number | null>(() => {
    try {
      const u = JSON.parse(localStorage.getItem("user") || "null") || {}
      return typeof u.emailsPerMonthLimit === "number" && u.emailsPerMonthLimit > 0
        ? u.emailsPerMonthLimit
        : null
    } catch { return null }
  }, [])

  // Créditos de IA — usados pra dizer quantos e-mails a geração automática
  // ainda cobre. Cache do localStorage primeiro (UX imediata), confirmado
  // pelo /user/me logo em seguida.
  const [aiCreditsLeft, setAiCreditsLeft] = useState<number | null>(() => {
    try {
      const u = JSON.parse(localStorage.getItem("user") || "null") || {}
      const r = u?.aiCredits?.remaining
      return typeof r === "number" ? r : null
    } catch { return null }
  })
  useEffect(() => {
    fetchCurrentUser()
      .then((u) => {
        const r = u?.aiCredits?.remaining
        if (typeof r === "number") setAiCreditsLeft(r)
      })
      .catch(() => { /* mantém o cache */ })
  }, [])
  const campaignMonthlyEmailBudget = accountMonthlyEmailLimit !== null
    ? Math.floor(accountMonthlyEmailLimit * campaignQuotaPct)
    : null

  // Cap por weekly/daily agora usa cycleLengthDays (escala com cooldown).
  // Antes usava planningDays fixo, o que travava o cap em ~weekly/2 indep
  // do cooldown e deixava budget sem uso quando cooldown > 30d.
  const maxByWeekly = sendsPerCycleTotal > 0
    ? Math.floor(contactsPerWeek * cycleLengthDays / 7 / sendsPerCycleTotal)
    : null
  const maxByDaily = sendsPerCycleTotal > 0
    ? Math.floor(maxPerDay * cycleLengthDays * sendDays.length / 7 / sendsPerCycleTotal)
    : null
  // Cap por conta: N × envios mensais ≤ budget. Mensal por contato = sendsPerCycle / cycleMonths.
  // → N ≤ budget × cycleLen / planningDays / sendsPerCycle.
  const maxByAccount = campaignMonthlyEmailBudget !== null && cycleLengthDays > 0 && sendsPerCycleTotal > 0
    ? Math.floor(campaignMonthlyEmailBudget * cycleLengthDays / planningDays / sendsPerCycleTotal)
    : null

  // Cap final = menor das restrições que existem
  const capCandidates = [maxByWeekly, maxByDaily, maxByAccount].filter(
    (n): n is number => n !== null,
  )
  const maxSustainableEmails = capCandidates.length > 0 ? Math.min(...capCandidates) : null
  const overCapacity = maxSustainableEmails !== null && totalInitials > maxSustainableEmails
  // Helper pra UI saber qual restrição mordeu primeiro (mostra label diferente)
  const capLimitedBy: "account" | "weekly" | "daily" | null = maxSustainableEmails === null
    ? null
    : maxByAccount === maxSustainableEmails ? "account"
    : maxByDaily === maxSustainableEmails ? "daily"
    : "weekly"

  // Roda o engine de scheduling: gera mapa real de envios por dia, dado as
  // restrições (sendDays, maxPerDay, weekly budget, follow-up delays, loops,
  // hard cap mensal — opção B do anti-drift).
  const today = useMemo(() => {
    const d = new Date()
    return new Date(d.getFullYear(), d.getMonth(), d.getDate())
  }, [])
  const schedulePreview = useMemo(() => buildCampaignSchedule({
    totalInitials,
    followupEnabled: followup.enabled,
    followupSteps,
    followupDelayDays: followup.delayDays,
    loopCooldownDays,
    sendDays,
    maxPerDay,
    contactsPerWeek,
    monthlyEmailBudget: campaignMonthlyEmailBudget,
    // Pula hoje se rolaria perder a janela — sempre começa amanhã ou depois.
    startDate: effectiveStartDate(today, today),
  }), [
    totalInitials, followup.enabled, followupSteps, followup.delayDays,
    loopCooldownDays,
    sendDays, maxPerDay, contactsPerWeek, campaignMonthlyEmailBudget, today,
  ])


  // Projeção derivada do schedule real (não mais ceil(total/week)).
  // Daily cap derivado da distribuição real — quantos emails caem em cada dia
  // de envio dado o weekly. Limitado pelo maxPerDay (não o hardcap genérico).
  const derivedDailyCap = Math.min(maxPerDay, Math.max(1, Math.ceil(contactsPerWeek / sendDaysCount)))
  // Validation
  const errors: string[] = []
  // Template só é exigido no modo template — com IA não existe template.
  if (!aiGeneration.enabled && !initialTemplateId) errors.push("Pick an initial template")
  // Mesma regra do popup: sem um goal escolhido, a IA precisa de briefing.
  if (aiGeneration.enabled && !aiGeneration.goal && aiGeneration.prompt.trim().length < 5) {
    errors.push("Describe your pitch, or pick a Goal for the AI")
  }
  if (totalBrands === 0) errors.push("Select at least one brand")
  if (!aiGeneration.enabled && followup.enabled && followup.templateIds.filter(Boolean).length === 0) {
    errors.push("Add at least one follow-up template (or turn off follow-ups)")
  }
  // Bloqueia save quando passou do cap sustentável — força user a ajustar
  // (remover brands, aumentar weekly, ou estender janela horária) antes de
  // continuar. Cap calculado no bloco de capacidade sustentável acima.
  if (overCapacity && maxSustainableEmails !== null) {
    errors.push(
      `You've picked ${totalInitials} emails — above the cap of ${maxSustainableEmails} on rotation. Remove brands or loosen the schedule.`,
    )
  }
  const canSubmit = errors.length === 0 && !saving

  async function handleLaunch(asDraft = false) {
    if (!canSubmit && !asDraft) {
      if (errors.length > 0) setToast({ type: "error", message: errors[0] })
      return
    }
    setSaving(true)
    try {
      const fu: CampaignFollowupConfig = followup.enabled
        ? { ...followup, templateIds: followup.templateIds.filter(Boolean) }
        : { enabled: false, delayDays: 7, templateIds: [] }
      const onr = openedNoreply.enabled && openedNoreply.templateId
        ? { enabled: true, templateId: openedNoreply.templateId, delayDays: openedNoreply.delayDays }
        : { enabled: false, templateId: "", delayDays: 2 }
      const c = await createCampaign({
        name: name.trim(),
        brandIds: Object.keys(brandEmailSelections),
        brandEmails: brandEmailSelections,
        initialTemplateId,
        followup: fu,
        openedNoreply: onr,
        templateRules: monthRulesEnabled ? templateRules.filter((r) => r.templateId) : [],
        aiGeneration,
        schedule: { contactsPerWeek, startDate, sendDays, sendHourStart, sendHourEnd, loopCooldownDays },
      })
      // Quando NÃO é draft, já ativa direto (draft → active) pra evitar passo
      // intermediário. Falha de launch não deve perder a campanha — toast com
      // erro mas user ainda navega pra detalhe (status fica draft).
      if (!asDraft) {
        try { await launchCampaign(c._id) }
        catch (le: any) {
          console.warn("Auto-launch failed:", le)
        }
      }
      setToast({ type: "success", message: asDraft ? "Saved as draft" : "Campaign launched" })
      setTimeout(() => navigate(`/campaigns`), 600)
    } catch (e: any) {
      setToast({ type: "error", message: e?.message || "Failed to create campaign" })
    } finally {
      setSaving(false)
    }
  }

  return (
    <main className="flex flex-col w-full px-4 lg:px-10 pb-10">
      {/* Header */}
      <div className="mt-10 flex items-center gap-3 flex-wrap">
        <div className="w-9 h-9 rounded-full bg-[#f0eaff] text-[#5e51a8] flex items-center justify-center shrink-0">
          <Settings size={16} />
        </div>
        <div className="flex-1 min-w-0">
          <h1 className="text-lg font-bold text-[#2f2b54] flex items-center gap-2 truncate">
            <Megaphone size={18} className="text-[#5e51a8]" /> Configure campaign
          </h1>
          <p className="text-xs text-[#64748b] mt-1">
            {isEditMode ? "Changes apply on save." : "Brands, pace, schedule — set once."}
          </p>
        </div>
      </div>

      {/* ===== Layout em grid: form (esquerda) + calendar sticky (direita) ===== */}
      <div className="mt-1 lg:grid lg:grid-cols-[minmax(0,1fr)_300px] lg:gap-6">
        <div className="min-w-0">

      {/* Sem campo de nome: só existe uma campanha por conta, então nomeá-la
          não ajuda a distinguir nada. O backend gera um nome por data, que só
          aparece quando a campanha vira histórico. */}

      {/* ============== 1. BRANDS — quem receber ==============
          Vem primeiro pra bater com a ordem prometida no empty state
          ("Pick brands → Write templates → Set a pace → Launch"). */}
      <Section
        n={1}
        icon={<Building2 size={14} />}
        title="Brands"
        subtitle="Who you want to reach."
      >
        {/* Capacity hint — derivado das settings de schedule + loop. Mostra
            o teto sustentável e avisa se passou. */}
        {maxSustainableEmails !== null && (
          <div className={`mb-3 rounded-xl border p-3 flex items-start gap-2.5 text-xs ${
            overCapacity
              ? "border-amber-300 bg-amber-50"
              : "border-[#e9e3ff] bg-[#faf7ff]"
          }`}>
            <div className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
              overCapacity ? "bg-amber-100 text-amber-700" : "bg-[#f0eaff] text-[#5e51a8]"
            }`}>
              <Sparkles size={14} />
            </div>
            <div className="flex-1">
              <div className="font-bold text-[#2f2b54]">
                {overCapacity ? (
                  <><span className="text-amber-700">{totalInitials}</span> picked · cap <span className="text-amber-700">{maxSustainableEmails}</span></>
                ) : (
                  <>Cap: <span className="text-[#5e51a8]">~{maxSustainableEmails}</span> contacts on rotation</>
                )}
              </div>
              {overCapacity && (
                <div className="text-[#64748b] mt-0.5">
                  Excess queues past 24mo — {
                    capLimitedBy === "account"
                      ? "upgrade your plan or pick fewer."
                      : "raise the cap in Schedule, cut the cooldown, or pick fewer."
                  }
                </div>
              )}
            </div>
          </div>
        )}

        <BrandsSummary
          brands={brands}
          brandEmailSelections={brandEmailSelections}
          pickedBrandsCache={pickedBrandsCache}
          onOpenPicker={() => setBrandModalOpen(true)}
          loading={brandsLoading}
          brandsTotal={brandsTotal}
        />
      </Section>

      {/* ============== 2. FOLLOW-UPS — o que acontece depois ==============
          Os três blocos (follow-up regular, opened·no-reply e loop) respondem
          à MESMA pergunta: "e se a brand não responder?". Antes eram três
          cards soltos sem numeração; agora são um passo só. */}
      <Section
        n={2}
        icon={<Repeat size={14} />}
        title="Follow-ups"
        subtitle="What happens when a brand doesn't reply."
      >
        <CampaignFollowupBlock
          enabled={followup.enabled}
          onEnabledChange={(v) => setFollowup((f) => ({ ...f, enabled: v }))}
          delayDays={followup.delayDays}
          onDelayChange={(v) => setFollowup((f) => ({ ...f, delayDays: v }))}
          templateIds={followup.templateIds}
          onTemplateIdsChange={(ids) => setFollowup((f) => ({ ...f, templateIds: ids }))}
          followupTemplates={followupTemplates}
          maxCount={FU_MAX_COUNT}
          minDelay={FU_MIN_DELAY}
          maxDelay={FU_MAX_DELAY}
          aiMode={aiGeneration.enabled}
          steps={followup.steps ?? followup.templateIds.filter(Boolean).length}
          onStepsChange={(n) => setFollowup((f) => ({ ...f, steps: n }))}
        />

        <div className="my-5 border-t border-dashed border-[#e6e8ec]" />

        <OpenedNoreplyBlock
          enabled={openedNoreply.enabled}
          onEnabledChange={(v) => setOpenedNoreply((p) => ({ ...p, enabled: v }))}
          templateId={openedNoreply.templateId}
          onTemplateIdChange={(id) => setOpenedNoreply((p) => ({ ...p, templateId: id }))}
          delayDays={openedNoreply.delayDays}
          onDelayChange={(d) => setOpenedNoreply((p) => ({ ...p, delayDays: d }))}
          templates={openedNoreplyTemplates}
          aiMode={aiGeneration.enabled}
        />

        {/* Loop está sempre ligado e o default (30d) serve pra quase todo mundo
            — é ajuste fino, não decisão de setup. Fica recolhido, com o valor
            atual visível no rótulo. */}
        <Advanced
          label="Loop sequence if no reply"
          hint={`${loopCooldownDays}d cooldown`}
        >
          <LoopSequenceBlock
            cooldownDays={loopCooldownDays}
            onCooldownChange={setLoopCooldownDays}
            minCooldown={LOOP_MIN_COOLDOWN}
            maxCooldown={LOOP_MAX_COOLDOWN}
            followupSteps={followupSteps}
            showHeader={false}
          />
        </Advanced>
      </Section>

      {/* ============== 3. TEMPLATES — o que enviar ============== */}
      <Section
        n={3}
        icon={<FileText size={14} />}
        title="Templates"
        subtitle="How your emails get written."
      >
        <TemplatesSection
          initialTemplates={initialTemplates}
          initialTemplateId={initialTemplateId}
          onInitialTemplateChange={setInitialTemplateId}
          templateRules={templateRules}
          onTemplateRulesChange={setTemplateRules}
          monthRulesEnabled={monthRulesEnabled}
          onMonthRulesEnabledChange={setMonthRulesEnabled}
          aiGeneration={aiGeneration}
          onAiGenerationChange={setAiGeneration}
          aiCreditsLeft={aiCreditsLeft}
          contactsPerMonth={Math.round(contactsPerWeek * 30 / 7)}
        />
      </Section>

      {/* ============== SCHEDULE — avançado ==============
          Os defaults (Seg–Sex, 9h–18h, ritmo no teto) servem pra maioria, e
          errar aqui só deixa a campanha mais lenta — não quebra nada. Fica
          recolhido pra que criar uma campanha seja: brands → follow-ups →
          como escrever. */}
      <section className="mt-6 rounded-2xl border border-[#e6e8ec] bg-white px-5 lg:px-6 py-4">
        <Advanced
          bare
          label="Schedule and limits"
          hint={`${formatSendDaysShort(sendDays)} · ${formatHour12(sendHourStart)}–${formatHour12(sendHourEnd)} · ${contactsPerWeek}/wk`}
        >
        <div>
          <div className="flex items-center justify-between gap-2 mb-2 flex-wrap">
            <div className="text-[10px] font-bold text-[#98a2b3] uppercase tracking-wider">
              Send on these days only
            </div>
            {/* Volta pro padrão comercial. Sem isso, apertar a janela era um
                caminho só de ida — não havia como saber qual era o default. */}
            {!isBusinessDefault && (
              <button
                type="button"
                onClick={resetToBusinessHours}
                className="text-[10px] font-bold text-[#5e51a8] hover:text-[#bf2d99] transition-colors"
              >
                Reset to business hours
              </button>
            )}
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            {DAYS_LABEL.map((lbl, d) => {
              const active = sendDays.includes(d)
              return (
                <button
                  key={d}
                  type="button"
                  onClick={() => toggleSendDay(d)}
                  className={`w-9 h-9 rounded-full text-xs font-bold transition ${
                    active
                      ? "bg-[#5e51a8] text-white shadow-sm"
                      : "bg-[#f0f2f6] text-[#64748b] hover:bg-[#e6e8ec]"
                  }`}
                  title={["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"][d]}
                >
                  {lbl}
                </button>
              )
            })}
          </div>
        </div>

        {/* ===== Sending window (horário do dia) ===== */}
        <div>
          <div className="text-[10px] font-bold text-[#98a2b3] uppercase tracking-wider mb-2 flex items-center gap-1.5">
            <Clock size={12} /> Sending window (your local timezone)
          </div>
          <div className="grid grid-cols-2 gap-3 max-w-md">
            <Field label="Start hour">
              <PrettySelect
                value={String(sendHourStart)}
                options={Array.from({ length: 24 }, (_, h) => ({
                  value: String(h),
                  label: formatHour12(h),
                }))}
                leadingIcon={<Clock size={14} />}
                onChange={(v) => {
                  const n = Number(v)
                  setSendHourStart(n)
                  if (n >= sendHourEnd) setSendHourEnd(Math.min(23, n + 1))
                }}
              />
            </Field>
            <Field label="End hour">
              <PrettySelect
                value={String(sendHourEnd)}
                options={Array.from({ length: 24 }, (_, h) => ({
                  value: String(h),
                  label: formatHour12(h),
                  disabled: h <= sendHourStart,
                }))}
                leadingIcon={<Clock size={14} />}
                onChange={(v) => setSendHourEnd(Math.max(sendHourStart + 1, Number(v)))}
              />
            </Field>
          </div>
          <p className="text-[11px] text-[#98a2b3] mt-1.5">
            Only fires inside this window.
          </p>
        </div>

        {/* Detalhes de limite/quota/deliverability — corretos e úteis, mas não
            são decisão de setup. Ficam a um clique. */}
          {/* Ritmo semanal — por padrão fica no teto que os dias × janela
              permitem; quem quiser ir mais devagar ajusta aqui. */}
          <div>
          <Field label={`Emails per week (max ${maxPerWeek} with current settings)`}>
            <div className="flex items-center gap-3">
              <input
                type="number"
                min={1}
                max={maxPerWeek}
                value={contactsPerWeek}
                onChange={(e) => {
                  setWeeklyTouched(true)
                  setContactsPerWeek(Math.max(1, Math.min(maxPerWeek, Number(e.target.value) || 1)))
                }}
                className="flex-1 h-11 px-4 rounded-full border-2 border-[#e6e8ec] bg-white text-base font-bold text-[#2f2b54] focus:outline-none focus:border-[#5e51a8] focus:ring-2 focus:ring-[#5e51a8]/10 no-spinner"
              />
              <button
                type="button"
                onClick={() => { setWeeklyTouched(false); setContactsPerWeek(maxPerWeek) }}
                disabled={contactsPerWeek === maxPerWeek}
                className="h-11 px-4 rounded-full bg-[#f0eaff] text-[#5e51a8] text-xs font-bold hover:bg-[#e6dcff] disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
                title="Fill to the cap allowed by your send days and hours"
              >
                Use max
              </button>
            </div>
          </Field>

          <div className="mt-2 flex items-center gap-2 text-[11px] text-[#64748b] flex-wrap">
            <span>
              Max <strong className="text-[#5e51a8] tabular-nums">{derivedDailyCap}</strong>/day
              {contactsPerWeek < sendDaysCount && (
                <> — most days will have 0</>
              )}
            </span>
            {contactsPerWeek >= maxPerWeek && (
              <span className="text-amber-700 font-bold">
                ⚠ At cap. Add days or extend window for more.
              </span>
            )}
          </div>
          </div>

          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 flex items-start gap-3">
            <div className="w-7 h-7 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
              <Info size={14} />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-bold text-[#2f2b54]">
                Weekly total = initials + follow-ups
              </p>
              <p className="text-[11px] text-[#64748b] mt-0.5">
                Hard cap: <strong>1 every 30 min</strong> · <strong>{HARD_DAILY_CAP}/day</strong>.
              </p>
              <div className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-white/70 border border-amber-200 px-3 py-1 text-[11px] text-[#2f2b54]">
                <span className="tabular-nums">{sendDays.length}d</span>
                <span className="text-amber-700">×</span>
                <span className="tabular-nums">{maxPerDay}/day</span>
                <span className="text-amber-700">=</span>
                <strong className="text-[#5e51a8] tabular-nums">{maxPerWeek}/wk max</strong>
              </div>
            </div>
          </div>

          <div>
            <QuotaSlider
              valuePct={Math.round(campaignQuotaPct * 100)}
              maxPct={Math.round(CAMPAIGN_QUOTA_MAX * 100)}
              onChange={(p) => setCampaignQuotaPct(p / 100)}
              accountLimit={accountMonthlyEmailLimit}
              campaignBudget={campaignMonthlyEmailBudget}
            />
          </div>

          {/* Projeção do que o setup atual produz por mês */}
          {maxSustainableEmails !== null && (
            <p className="text-[11px] text-[#64748b] leading-relaxed">
              With {contactsPerWeek}/wk and a {loopCooldownDays}d cooldown
              {followupSteps > 0 && <> plus {followupSteps} follow-up{followupSteps === 1 ? "" : "s"}</>},
              one cycle takes ~<strong className="text-[#2f2b54]">{cycleLengthDays}d</strong> and
              produces ≈
              <strong className="text-[#5e51a8]"> {Math.round((maxSustainableEmails ?? 0) * planningDays / cycleLengthDays)} initials/mo</strong>
              {followupSteps > 0 && <> + <strong className="text-[#bf2d99]">{Math.round((maxSustainableEmails ?? 0) * followupSteps * planningDays / cycleLengthDays)} follow-ups/mo</strong></>}.
            </p>
          )}

          {/* ===== Deliverability protection panel (read-only) ===== */}
          <div className="rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50 to-teal-50 p-4">
            <div className="flex items-center gap-2 mb-3">
              <div className="w-7 h-7 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                <Shield size={14} />
              </div>
              <div>
                <div className="text-sm font-bold text-[#2f2b54]">Deliverability</div>
                <div className="text-[11px] text-[#64748b]">Anti-spam rules — always on.</div>
              </div>
            </div>
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-xs text-[#2f2b54]">
              <RuleRow><strong>Max {maxPerDay}/day</strong> in your {hoursWindow}h window</RuleRow>
              <RuleRow><strong>1 every 30 min</strong> — never faster</RuleRow>
              <RuleRow><strong>30-day cooldown</strong> per contact</RuleRow>
              <RuleRow><strong>Auto-pause</strong> on 3+ bounces / 24h</RuleRow>
              <RuleRow><strong>Skips</strong> replies & unsubscribes</RuleRow>
              <RuleRow><strong>Even spread</strong> across hours</RuleRow>
            </ul>
          </div>
        </Advanced>
      </section>


      {/* Modal de seleção de brands — vive no parent (state lá), só renderiza quando aberto */}
      {brandModalOpen && (
        <BrandPickerModal
          brands={brands}
          loading={brandsLoading}
          loadingMore={brandsLoadingMore}
          hasMore={brandsHasMore}
          onLoadMore={loadMoreBrands}
          brandSearch={brandSearch}
          onSearchChange={setBrandSearch}
          filteredBrands={filteredBrands}
          availableTags={availableTags}
          filterTags={filterTags}
          onFilterTagsChange={setFilterTags}
          brandEmailSelections={brandEmailSelections}
          pickedBrandsCache={pickedBrandsCache}
          viewSelectedOnly={viewSelectedOnly}
          onToggleViewSelected={() => setViewSelectedOnly((v) => !v)}
          emailPopoverBrandId={emailPopoverBrandId}
          onToggleBrand={(id, b) => toggleBrand(id, b)}
          onOpenEmailPicker={(id) => setEmailPopoverBrandId(id)}
          onClosePopover={() => setEmailPopoverBrandId(null)}
          onChangeBrandEmails={(id, emails) => setBrandEmails(id, emails)}
          onClearAll={clearSelection}
          onClose={() => { setEmailPopoverBrandId(null); setBrandModalOpen(false) }}
          totalInitials={totalInitials}
          maxSustainableEmails={maxSustainableEmails}
          popularThreshold={popularThreshold}
        />
      )}

      {/* ============== Errors ============== */}
      {errors.length > 0 && (
        <div className="mt-6 rounded-2xl border border-amber-200 bg-amber-50 p-4 flex items-start gap-3">
          <AlertCircle size={16} className="text-amber-700 shrink-0 mt-0.5" />
          <div className="flex-1">
            <p className="text-sm font-bold text-amber-900">Almost there — fix these to launch:</p>
            <ul className="mt-1 text-xs text-amber-800 list-disc pl-5">
              {errors.map((e, i) => <li key={i}>{e}</li>)}
            </ul>
          </div>
        </div>
      )}

      {/* ============== Footer ============== */}
      <div className="mt-8 flex items-center justify-between gap-3 flex-wrap">
        {/* Delete da campanha existente — só aparece em modo EDIÇÃO */}
        {isEditMode ? (
          <button
            type="button"
            onClick={handleDeleteExisting}
            disabled={deletingExisting || saving}
            className="h-11 px-4 rounded-full border border-red-200 text-sm font-bold text-red-600 hover:bg-red-50 hover:border-red-300 inline-flex items-center gap-2 disabled:opacity-50"
            title="Stop this campaign and free the slot for a new one"
          >
            <Trash2 size={14} /> {deletingExisting ? "Deleting…" : "Delete current campaign"}
          </button>
        ) : <span />}

        <div className="flex items-center gap-2 flex-wrap">
          <Link
            to="/campaigns"
            className="h-11 px-5 rounded-full text-sm font-bold text-[#64748b] hover:bg-[#f0f2f6] inline-flex items-center"
          >
            Cancel
          </Link>
          {isEditMode ? (
            /* MODO EDIÇÃO — só "Save changes". Launch/pause é feito do dashboard. */
            <button
              type="button"
              onClick={handleSaveChanges}
              disabled={!canSubmit || editLoading}
              className="h-11 px-6 rounded-full gradient-brand text-white text-sm font-bold inline-flex items-center gap-2 hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed shadow-sm shadow-fuchsia-500/20"
            >
              <Check size={14} /> {saving ? "Saving…" : "Save changes"}
            </button>
          ) : (
            /* MODO CRIAÇÃO — Save draft + Launch */
            <>
              <button
                type="button"
                onClick={() => handleLaunch(true)}
                disabled={saving || (!aiGeneration.enabled && !initialTemplateId) || totalBrands === 0 || overCapacity}
                className="h-11 px-5 rounded-full border border-[#e6e8ec] text-sm font-bold text-[#2f2b54] hover:bg-[#f0f2f6] disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Save as draft
              </button>
              <button
                type="button"
                onClick={() => handleLaunch(false)}
                disabled={!canSubmit}
                className="h-11 px-6 rounded-full gradient-brand text-white text-sm font-bold inline-flex items-center gap-2 hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed shadow-sm shadow-fuchsia-500/20"
              >
                <Play size={14} /> {saving ? "Launching…" : "Launch campaign"}
              </button>
            </>
          )}
        </div>
      </div>

        </div>

        {/* ===== Right column: calendar (sticky no scroll, full-height, oculto em mobile) ===== */}
        <aside className="hidden lg:block">
          <div
            className="sticky top-6 mt-6"
            style={{ height: "calc(100vh - 3rem)" }}
          >
            <CampaignCalendar
              sendDays={sendDays}
              sendHourStart={sendHourStart}
              sendHourEnd={sendHourEnd}
              totalBrands={totalBrands}
              maxPerDay={maxPerDay}
              schedulePreview={schedulePreview}
              today={today}
            />
          </div>
        </aside>
      </div>

      {existingCampaign && (
        <ConfirmDialog
          open={confirmDelete}
          title={existingCampaign.status === "draft"
            ? "Delete this draft?"
            : "Stop and archive this campaign?"}
          description={existingCampaign.status === "draft" ? (
            <>
              This draft was never launched, so it will be removed permanently.
            </>
          ) : (
            <>
              The campaign will stop sending and move to your archive. Threads already started
              stay in your inbox, and replies keep arriving normally.
            </>
          )}
          note="This frees the slot so you can set up a new campaign."
          confirmLabel={existingCampaign.status === "draft" ? "Delete draft" : "Stop and archive"}
          cancelLabel="Keep it"
          busy={deletingExisting}
          onCancel={() => setConfirmDelete(false)}
          onConfirm={async () => {
            await handleDeleteExisting()
            setConfirmDelete(false)
          }}
        />
      )}

      <Toast open={!!toast} type={toast?.type} message={toast?.message || ""} onClose={() => setToast(null)} />
    </main>
  )
}

// ===== Helpers =====

function Section({
  n, icon, title, subtitle, action, children,
}: {
  n: number
  icon: React.ReactNode
  title: string
  subtitle?: string
  action?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <section className="mt-6 rounded-2xl border border-[#e6e8ec] bg-white p-5 lg:p-6">
      <header className="flex items-start justify-between gap-3 mb-4 flex-wrap">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-8 h-8 rounded-full bg-[#f0eaff] text-[#5e51a8] flex items-center justify-center font-bold text-xs shrink-0">
            {n}
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-[#2f2b54] flex items-center gap-2">
              {icon} {title}
            </h2>
            {subtitle && <p className="text-xs text-[#64748b] mt-0.5">{subtitle}</p>}
          </div>
        </div>
        {action}
      </header>
      <div>{children}</div>
    </section>
  )
}

// ============================================================
// QuotaSlider — controle visual de % do limite mensal da conta dedicado à
// campanha. Display grande do valor + barra com presets + slider. Hard cap
// (80%) é representado visualmente como uma "zona reservada" no fim da barra.
// ============================================================
function QuotaSlider({
  valuePct, maxPct, onChange, accountLimit, campaignBudget,
}: {
  valuePct: number             // 1..maxPct
  maxPct: number               // teto duro (80)
  onChange: (p: number) => void
  accountLimit: number | null  // null = plano ilimitado
  campaignBudget: number | null
}) {
  const presets = [25, 50, maxPct]
  const reserved = 100 - maxPct  // % reservado pra manual sends (sempre 20)

  return (
    <div className="rounded-2xl border border-[#e9e3ff] bg-gradient-to-br from-[#faf7ff] to-white p-4 lg:p-5">
      {/* Header: label + display grande do valor */}
      <div className="flex items-start justify-between gap-3 mb-3">
        <div className="min-w-0">
          <div className="text-[10px] font-bold text-[#98a2b3] uppercase tracking-wider">
            Account budget for this campaign
          </div>
          <div className="text-[11px] text-[#64748b] mt-0.5">
            How much of your monthly initials quota goes to this campaign.
          </div>
        </div>
        <div className="flex items-baseline gap-0.5 shrink-0">
          <span className="text-3xl font-bold tabular-nums bg-gradient-to-br from-[#5e51a8] to-[#bf2d99] bg-clip-text text-transparent">
            {valuePct}
          </span>
          <span className="text-lg font-bold text-[#5e51a8]">%</span>
        </div>
      </div>

      {/* Barra visual: track de 100% — fill ocupa valuePct%, últimos 20% são
          zona reservada (listrada) onde slider não pode entrar. */}
      <div className="relative mt-1 mb-3">
        <div className="h-3 rounded-full bg-[#f0f2f6] overflow-hidden relative pointer-events-none">
          {/* Fill colorido até o valor atual */}
          <div
            className="absolute inset-y-0 left-0 bg-gradient-to-r from-[#5e51a8] to-[#bf2d99] transition-all duration-150"
            style={{ width: `${valuePct}%` }}
          />
          {/* Zona reservada (sempre 20% no fim) — listrada e cinza claro */}
          <div
            className="absolute inset-y-0 right-0"
            style={{
              width: `${reserved}%`,
              backgroundImage: "repeating-linear-gradient(45deg, transparent, transparent 4px, rgba(148,163,184,0.25) 4px, rgba(148,163,184,0.25) 8px)",
            }}
            title={`${reserved}% reserved for manual sends and other campaigns`}
          />
        </div>
        {/* Eixo com marcadores posicionados nas suas % reais (não uniforme).
            Cada label centralizado com translateX(-50%) — exceto os extremos
            que ficam alinhados às bordas pra não cortarem. */}
        <div className="relative h-4 mt-1 text-[9px] font-bold text-[#cbd5e1] tabular-nums pointer-events-none">
          {[
            { v: 0, align: "left" as const },
            { v: 25, align: "center" as const },
            { v: 50, align: "center" as const },
            { v: maxPct, align: "center" as const, highlight: true },
            { v: 100, align: "right" as const },
          ].map(({ v, align, highlight }) => {
            const style: React.CSSProperties =
              align === "left" ? { left: "0%" }
              : align === "right" ? { right: "0%" }
              : { left: `${v}%`, transform: "translateX(-50%)" }
            return (
              <span
                key={v}
                className={`absolute top-0 ${highlight ? "text-[#5e51a8]" : ""}`}
                style={style}
              >
                {v}
              </span>
            )
          })}
        </div>
        {/* Slider invisível sobreposto pra interação. Largura = maxPct% pra que
            a posição do thumb (0%..100% da input) bata exatamente com o fill
            visível (0%..maxPct% da barra). Sem isso, o thumb sit em 100% da
            container mas o fill termina em 80% — desalinhamento na hora do drag. */}
        <input
          type="range"
          min={1}
          max={maxPct}
          value={valuePct}
          onChange={(e) => onChange(Number(e.target.value))}
          aria-label="Account budget percentage"
          style={{ width: `${maxPct}%` }}
          className="absolute left-0 -top-1 h-5 opacity-0 cursor-pointer"
        />
      </div>

      {/* Preset chips */}
      <div className="flex items-center gap-1.5 flex-wrap">
        {presets.map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => onChange(p)}
            className={`h-7 px-3 rounded-full text-[11px] font-bold transition ${
              valuePct === p
                ? "bg-[#5e51a8] text-white shadow-sm"
                : "bg-white border border-[#e6e8ec] text-[#64748b] hover:border-[#5e51a8]/40 hover:text-[#5e51a8]"
            }`}
          >
            {p}%{p === maxPct ? " · max" : ""}
          </button>
        ))}
        <div className="flex-1" />
        {/* Input numérico discreto pra ajuste fino */}
        <div className="inline-flex items-center gap-1 rounded-full bg-white border border-[#e6e8ec] px-2 h-7">
          <input
            type="number"
            min={1}
            max={maxPct}
            value={valuePct}
            onChange={(e) => {
              const n = Number(e.target.value) || 1
              onChange(Math.max(1, Math.min(maxPct, n)))
            }}
            onBlur={(e) => {
              const n = Number(e.target.value) || 1
              onChange(Math.max(1, Math.min(maxPct, n)))
            }}
            className="w-10 bg-transparent text-[11px] font-bold text-[#2f2b54] text-right focus:outline-none no-spinner tabular-nums"
            aria-label="Account budget percentage (precise)"
          />
          <span className="text-[11px] font-bold text-[#98a2b3]">%</span>
        </div>
      </div>

      {/* Resultado em números reais */}
      <div className="mt-3 pt-3 border-t border-[#f0eaff] flex items-center justify-between gap-3 text-[11px]">
        {accountLimit !== null ? (
          <>
            <div className="text-[#64748b]">
              Up to{" "}
              <strong className="text-[#5e51a8] tabular-nums text-sm">{campaignBudget}</strong>{" "}
              of <strong className="tabular-nums">{accountLimit}</strong>/month
            </div>
            <div className="text-[10px] text-[#98a2b3]">
              {accountLimit - (campaignBudget ?? 0)} reserved for other uses
            </div>
          </>
        ) : (
          <div className="text-[#98a2b3] italic">
            Your plan has no monthly limit — slider has no effect.
          </div>
        )}
      </div>
    </div>
  )
}

// ============================================================
// InitialTemplatePicker — custom dropdown rico pro template inicial.
// Mesma estética do FuSlotRow mas em lavanda (não rosa, pra diferenciar
// initial vs follow-up visualmente).
// ============================================================
function InitialTemplatePicker({
  templates, value, onChange,
}: {
  templates: Template[]
  value: string
  onChange: (id: string) => void
}) {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  const selected = templates.find((t) => templateId(t) === value) || null

  useEffect(() => {
    if (!open) return
    function onDoc(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener("mousedown", onDoc)
    return () => document.removeEventListener("mousedown", onDoc)
  }, [open])

  return (
    <div ref={wrapRef} className="relative w-full">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={`w-full h-11 flex items-center justify-between gap-2 pl-3 pr-3 rounded-2xl border-2 text-sm font-semibold transition ${
          open
            ? "border-[#2f2b54] bg-white"
            : selected
              ? "border-[#e6e8ec] bg-white text-[#2f2b54] hover:border-[#2f2b54]/40"
              : "border-dashed border-[#cbd5e1] bg-white text-[#64748b] hover:border-[#2f2b54]/40"
        }`}
      >
        <span className="flex items-center gap-2 min-w-0 flex-1">
          <span className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
            selected ? "bg-gradient-to-br from-[#5e51a8] to-[#bf2d99] text-white" : "bg-[#f0f2f6] text-[#64748b]"
          }`}>
            {selected ? <FileText size={14} /> : <Sparkles size={14} />}
          </span>
          <span className="flex flex-col items-start min-w-0 flex-1">
            <span className="text-sm font-semibold truncate w-full text-left">
              {selected ? selected.name || "(untitled)" : "Choose an initial template…"}
            </span>
            {selected && (
              <span className="text-[11px] font-normal text-[#64748b] truncate w-full text-left">
                {htmlPreviewTpl(selected.body, 80)}
              </span>
            )}
          </span>
        </span>
        <ChevronDown size={16} className={`text-[#64748b] shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div
          role="listbox"
          className="absolute left-0 right-0 top-[calc(100%+6px)] z-30 bg-white border border-[#e6e8ec] rounded-2xl shadow-xl overflow-hidden max-h-[280px] overflow-y-auto"
        >
          {templates.length === 0 ? (
            <div className="px-3 py-4 text-center text-xs text-[#64748b]">
              No initial templates yet. Create one in /template.
            </div>
          ) : (
            templates.map((t) => {
              const tid = templateId(t)
              const active = tid === value
              return (
                <button
                  key={tid}
                  type="button"
                  role="option"
                  aria-selected={active}
                  onClick={() => { onChange(tid); setOpen(false) }}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 text-left text-sm transition hover:bg-[#f8f9fb] ${
                    active ? "bg-[#f8f9fb]" : ""
                  }`}
                >
                  <span className="w-7 h-7 rounded-full bg-gradient-to-br from-[#5e51a8] to-[#bf2d99] text-white flex items-center justify-center shrink-0">
                    <FileText size={14} />
                  </span>
                  <span className="flex-1 min-w-0">
                    <div className="font-semibold text-[#2f2b54] truncate">{t.name || "(untitled)"}</div>
                    <div className="text-[11px] text-[#64748b] truncate">{htmlPreviewTpl(t.body, 90)}</div>
                  </span>
                  {active && <Check size={14} className="text-[#2f2b54] shrink-0" />}
                </button>
              )
            })
          )}
        </div>
      )}
    </div>
  )
}

// ============================================================
// PrettySelect — dropdown genérico custom (substituto do native <select>).
// Para casos simples (sem avatar/preview): label só.
// ============================================================
function PrettySelect({
  value, options, onChange, placeholder, leadingIcon,
}: {
  value: string
  options: Array<{ value: string; label: string; disabled?: boolean }>
  onChange: (v: string) => void
  placeholder?: string
  leadingIcon?: React.ReactNode
}) {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  const selected = options.find((o) => o.value === value)

  useEffect(() => {
    if (!open) return
    function onDoc(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener("mousedown", onDoc)
    return () => document.removeEventListener("mousedown", onDoc)
  }, [open])

  return (
    <div ref={wrapRef} className="relative w-full">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={`w-full h-11 flex items-center justify-between gap-2 px-3 rounded-2xl border-2 text-sm font-semibold transition ${
          open
            ? "border-[#2f2b54] bg-white"
            : "border-[#e6e8ec] bg-white text-[#2f2b54] hover:border-[#2f2b54]/40"
        }`}
      >
        <span className="flex items-center gap-2 min-w-0">
          {leadingIcon && (
            <span className="text-[#6f6aa1] shrink-0">{leadingIcon}</span>
          )}
          <span className={`truncate ${selected ? "text-[#2f2b54]" : "text-[#98a2b3]"}`}>
            {selected ? selected.label : (placeholder || "Pick one…")}
          </span>
        </span>
        <ChevronDown size={16} className={`text-[#64748b] shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div
          role="listbox"
          className="absolute left-0 right-0 top-[calc(100%+6px)] z-30 bg-white border border-[#e6e8ec] rounded-2xl shadow-xl overflow-hidden max-h-[240px] overflow-y-auto"
        >
          {options.map((o) => {
            const active = o.value === value
            return (
              <button
                key={o.value}
                type="button"
                role="option"
                aria-selected={active}
                disabled={o.disabled}
                onClick={() => { if (!o.disabled) { onChange(o.value); setOpen(false) } }}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-sm transition ${
                  o.disabled
                    ? "text-[#cbd5e1] cursor-not-allowed bg-[#fafbfc]"
                    : active
                      ? "bg-[#f7f3ff] text-[#5e51a8] font-bold hover:bg-[#f0eaff]"
                      : "text-[#2f2b54] hover:bg-[#f8f9fb]"
                }`}
              >
                <span className="truncate">{o.label}</span>
                {active && <Check size={14} className="text-[#5e51a8] shrink-0" />}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

// ============================================================
// TemplatesSection — sub-blocos de Re-engagement (segunda onda) + Conditional
// rules (overrides do template inicial por mês). Ambos opcionais.
// ============================================================
const MONTHS_LABEL = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

// Estimativa de créditos por e-mail gerado — espelha AI_EMAIL_ESTIMATED_COST
// no backend (services/campaignAiEmail.ts). Mudou lá, muda aqui.
const AI_EMAIL_ESTIMATED_COST = 15

/**
 * WriteModeChoice — a decisão de origem do e-mail inicial: template fixo ou
 * escrito por IA. Duas cartas lado a lado em vez de um switch, porque não é
 * "ligar um extra": é escolher entre dois modos que se excluem.
 */
function WriteModeChoice({ aiEnabled, onChange }: {
  aiEnabled: boolean
  onChange: (useAi: boolean) => void
}) {
  const options = [
    {
      useAi: true,
      icon: <Sparkles size={16} />,
      title: "Let AI write it",
      desc: "A fresh email per brand — initial and follow-ups — written from what AI finds about them. Same engine as the Generate button on a brand.",
      cost: `~${AI_EMAIL_ESTIMATED_COST} AI credits per email`,
    },
    {
      useAi: false,
      icon: <FileText size={16} />,
      title: "Use my template",
      desc: "The same email goes to every brand, with merge tags filled in per contact.",
      cost: "No AI credits",
    },
  ]

  return (
    <div>
      <div className="text-[10px] font-bold text-[#98a2b3] uppercase tracking-wider mb-2">
        How should each email be written?
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {options.map((o) => {
          const active = o.useAi === aiEnabled
          return (
            <button
              key={o.title}
              type="button"
              onClick={() => onChange(o.useAi)}
              aria-pressed={active}
              className={`text-left rounded-2xl border-2 p-4 transition ${
                active
                  ? "border-[#5e51a8] bg-[#faf7ff]"
                  : "border-[#e6e8ec] bg-white hover:border-[#5e51a8]/30"
              }`}
            >
              <div className="flex items-center gap-2">
                <span className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                  active ? "bg-[#f0eaff] text-[#5e51a8]" : "bg-[#f0f2f6] text-[#98a2b3]"
                }`}>
                  {o.icon}
                </span>
                <span className={`text-sm font-bold ${active ? "text-[#2f2b54]" : "text-[#64748b]"}`}>
                  {o.title}
                </span>
                {active && <Check size={14} className="text-[#5e51a8] ml-auto shrink-0" />}
              </div>
              <p className="text-[11px] text-[#64748b] mt-2 leading-relaxed">{o.desc}</p>
              <div className={`mt-2 text-[10px] font-bold ${
                o.useAi ? "text-[#bf2d99]" : "text-[#98a2b3]"
              }`}>
                {o.cost}
              </div>
            </button>
          )
        })}
      </div>
    </div>
  )
}

/**
 * AiGenerationBlock — configuração do modo IA (só renderiza quando ele está
 * escolhido). O ponto sensível é expectativa: cada envio gasta créditos e,
 * quando acabam, a campanha PAUSA. Por isso o aviso de saldo fica aqui,
 * comparando o que os créditos cobrem com o ritmo da campanha.
 */
function AiGenerationBlock({ value, onChange, creditsLeft, contactsPerMonth }: {
  value: CampaignAiConfig
  onChange: (v: CampaignAiConfig) => void
  creditsLeft: number | null
  contactsPerMonth: number
}) {
  const emailsCovered = creditsLeft === null
    ? null
    : Math.floor(creditsLeft / AI_EMAIL_ESTIMATED_COST)
  const shortfall = emailsCovered !== null && contactsPerMonth > 0
    ? contactsPerMonth - emailsCovered
    : 0

  // Mesma regra do BrandPopup: com um goal escolhido, a IA já tem intenção
  // suficiente (o contexto da brand vem da pesquisa), então o prompt vira
  // opcional. Sem goal, exigimos um mínimo de briefing.
  const promptOptional = !!value.goal
  const set = (patch: Partial<CampaignAiConfig>) => onChange({ ...value, ...patch })

  return (
    <div className="flex flex-col gap-3">
          {/* Contexto: o que a IA usa pra escrever */}
          <div className="flex items-start gap-2 rounded-xl bg-[#faf7ff] border border-[#e9e3ff] px-3 py-2">
            <Globe size={13} className="text-[#5e51a8] shrink-0 mt-0.5" />
            <p className="text-[11px] text-[#615a8a] leading-snug">
              Each email lands with real context about the brand — products, recent launches and
              brand voice — researched per brand at send time.
            </p>
          </div>

          {/* Controles iguais aos do popup de contato */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            <AiSelect label="Tone"     value={value.tone     || ""} options={AI_TONE_OPTIONS}     onChange={(v) => set({ tone:     v as AiTone     | "" })} />
            <AiSelect label="Length"   value={value.length   || ""} options={AI_LENGTH_OPTIONS}   onChange={(v) => set({ length:   v as AiLength   | "" })} />
            <AiSelect label="Goal"     value={value.goal     || ""} options={AI_GOAL_OPTIONS}     onChange={(v) => set({ goal:     v as AiGoal     | "" })} />
            <AiSelect label="Language" value={value.language || ""} options={AI_LANGUAGE_OPTIONS} onChange={(v) => set({ language: v as AiLanguage | "" })} />
            <AiSelect label="Format"   value={value.format   || ""} options={AI_FORMAT_OPTIONS}   onChange={(v) => set({ format:   v as AiFormat   | "" })} />
            <AiSelect label="Emoji"    value={value.emoji    || ""} options={AI_EMOJI_OPTIONS}    onChange={(v) => set({ emoji:    v as AiEmoji    | "" })} />
          </div>

          <Field label={promptOptional ? "Extra details (optional)" : "Describe your pitch"}>
            <textarea
              value={value.prompt}
              onChange={(e) => set({ prompt: e.target.value.slice(0, 800) })}
              rows={3}
              placeholder={promptOptional
                ? "Optional: any extra angle or specifics you want mentioned in every email"
                : "e.g. Pitch a paid collab for their new launch — mention my 32k IG audience and ask for their media kit"}
              className="w-full px-4 py-3 rounded-2xl border border-[#e6e8ec] bg-white text-sm text-[#2f2b54] focus:outline-none focus:border-[#5e51a8] focus:ring-2 focus:ring-[#5e51a8]/10 resize-none"
            />
          </Field>
          {!promptOptional && (
            <p className="text-[11px] text-[#98a2b3] -mt-1">
              Pick a <strong className="text-[#64748b]">Goal</strong> above and this becomes optional.
            </p>
          )}

          {/* Aviso de crédito — o dado decisivo antes de ligar isso */}
          {emailsCovered !== null && (
            <div className={`rounded-xl border p-3 flex items-start gap-2.5 ${
              emailsCovered === 0
                ? "border-red-200 bg-red-50"
                : shortfall > 0
                  ? "border-amber-300 bg-amber-50"
                  : "border-emerald-200 bg-emerald-50"
            }`}>
              <AlertCircle size={14} className={`shrink-0 mt-0.5 ${
                emailsCovered === 0 ? "text-red-600"
                  : shortfall > 0 ? "text-amber-700" : "text-emerald-700"
              }`} />
              <div className="text-[11px] leading-relaxed">
                {emailsCovered === 0 ? (
                  <>
                    <strong className="text-red-700">You have no AI credits left.</strong> With this
                    on, the campaign won't send at all — it pauses on the first email. Upgrade your
                    plan or wait for your credits to renew.
                  </>
                ) : shortfall > 0 ? (
                  <>
                    <strong className="text-amber-900">
                      Your credits cover about {emailsCovered} email{emailsCovered === 1 ? "" : "s"}
                    </strong>{" "}
                    — this campaign sends around {contactsPerMonth}/month. The campaign will{" "}
                    <strong>pause automatically</strong> once credits run out (roughly {shortfall} email
                    {shortfall === 1 ? "" : "s"} short). You'll see a warning before that happens.
                  </>
                ) : (
                  <>
                    <strong className="text-emerald-800">
                      Your credits cover about {emailsCovered} emails
                    </strong>{" "}
                    — enough for this campaign's ~{contactsPerMonth}/month. If they ever run out,
                    the campaign pauses instead of sending the plain template.
                  </>
                )}
              </div>
            </div>
          )}
    </div>
  )
}

function TemplatesSection({
  initialTemplates, initialTemplateId, onInitialTemplateChange,
  templateRules, onTemplateRulesChange,
  monthRulesEnabled, onMonthRulesEnabledChange,
  aiGeneration, onAiGenerationChange, aiCreditsLeft, contactsPerMonth,
}: {
  initialTemplates: Template[]
  initialTemplateId: string
  onInitialTemplateChange: (id: string) => void
  templateRules: CampaignTemplateRule[]
  onTemplateRulesChange: (rules: CampaignTemplateRule[]) => void
  monthRulesEnabled: boolean
  onMonthRulesEnabledChange: (v: boolean) => void
  aiGeneration: CampaignAiConfig
  onAiGenerationChange: (v: CampaignAiConfig) => void
  aiCreditsLeft: number | null
  /** Envios estimados por mês — pra comparar com o que os créditos cobrem. */
  contactsPerMonth: number
}) {
  function addRule() {
    if (initialTemplates.length === 0) return
    onTemplateRulesChange([
      ...templateRules,
      { months: [], templateId: templateId(initialTemplates[0]), label: "" },
    ])
  }
  function updateRule(idx: number, patch: Partial<CampaignTemplateRule>) {
    onTemplateRulesChange(templateRules.map((r, i) => i === idx ? { ...r, ...patch } : r))
  }
  function removeRule(idx: number) {
    onTemplateRulesChange(templateRules.filter((_, i) => i !== idx))
  }
  function toggleMonth(idx: number, m: number) {
    const r = templateRules[idx]
    const has = r.months.includes(m)
    // Defensive: se já tá em outra rule, bloqueia adicionar (button já fica
    // disabled na UI, mas dupla camada de proteção).
    if (!has) {
      const takenByOthers = monthsTakenByOthers(idx)
      if (takenByOthers.has(m)) return
    }
    const months = has ? r.months.filter((x) => x !== m) : [...r.months, m].sort((a, b) => a - b)
    updateRule(idx, { months })
  }

  // Retorna Set de meses já ocupados por OUTRAS rules (≠ idx atual). Usado
  // pra desabilitar botões e prevenir duplicação na conf de Template by month.
  function monthsTakenByOthers(currentIdx: number): Set<number> {
    const taken = new Set<number>()
    templateRules.forEach((r, i) => {
      if (i === currentIdx) return
      ;(r.months || []).forEach((m) => taken.add(m))
    })
    return taken
  }

  return (
    <div className="flex flex-col gap-5">
      {/* ===== Como o email é escrito — escolha entre template e IA ===== */}
      <WriteModeChoice
        aiEnabled={aiGeneration.enabled}
        onChange={(useAi) => onAiGenerationChange({ ...aiGeneration, enabled: useAi })}
      />

      {/* Config da IA — primeiro no modo IA, que é o padrão */}
      {aiGeneration.enabled && (
        <AiGenerationBlock
          value={aiGeneration}
          onChange={onAiGenerationChange}
          creditsLeft={aiCreditsLeft}
          contactsPerMonth={contactsPerMonth}
        />
      )}

      {/* Template e regras por mês só existem no modo template. Com IA o email
          é escrito do zero a cada envio — não há template pra escolher nem pra
          sobrescrever por mês. */}
      {!aiGeneration.enabled && (
      <>
      <div>
        <Field label="Initial template">
          {initialTemplates.length === 0 ? (
            <Link to="/template" className="h-11 inline-flex items-center px-4 rounded-2xl border-2 border-dashed border-[#cbd5e1] text-xs text-[#64748b] hover:border-[#2f2b54] hover:text-[#2f2b54]">
              No initial templates yet — create one →
            </Link>
          ) : (
            <InitialTemplatePicker
              templates={initialTemplates}
              value={initialTemplateId}
              onChange={onInitialTemplateChange}
            />
          )}
        </Field>
      </div>

      <div className="border-t border-[#f0f2f6]" />

      {/* ===== Conditional rules (template por mês) — opt-in via switch ===== */}
      <div>
        <div className="flex items-center justify-between gap-3 mb-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-8 h-8 rounded-full bg-[#f0eaff] text-[#5e51a8] flex items-center justify-center shrink-0">
              <Calendar size={14} />
            </span>
            <div className="min-w-0">
              <div className="text-sm font-bold text-[#2f2b54]">Template by month</div>
              <div className="text-[11px] text-[#64748b]">
                Override the initial template when the campaign sends in specific months (e.g. Holiday pitch in Nov/Dec).
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onMonthRulesEnabledChange(!monthRulesEnabled)}
            aria-pressed={monthRulesEnabled}
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition ${
              monthRulesEnabled ? "bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1]" : "bg-gray-300"
            }`}
          >
            <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transform transition ${
              monthRulesEnabled ? "translate-x-5" : "translate-x-0.5"
            }`} />
          </button>
        </div>

        {!monthRulesEnabled ? null : templateRules.length < 12 && initialTemplates.length > 0 ? (
          <div className="pl-11 mt-3 mb-3 flex justify-end">
            <button
              type="button"
              onClick={addRule}
              className="h-8 px-3 rounded-full bg-[#f0eaff] text-[#5e51a8] text-xs font-bold hover:bg-[#e6dcff] inline-flex items-center gap-1"
            >
              <PlusIcon /> Add rule
            </button>
          </div>
        ) : null}

        {!monthRulesEnabled ? null : templateRules.length === 0 ? (
          <p className="text-xs text-[#98a2b3] pl-11">
            No rules yet — click <strong>Add rule</strong> to set one up.
          </p>
        ) : (
          <div className="pl-11 flex flex-col gap-3">
            {templateRules.map((rule, idx) => (
              <div key={idx} className="rounded-2xl border border-[#e6e8ec] bg-[#f8f9fb] p-3 flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <input
                    type="text"
                    value={rule.label}
                    onChange={(e) => updateRule(idx, { label: e.target.value.slice(0, 60) })}
                    placeholder="Rule name (e.g. Holiday push)"
                    className="flex-1 h-8 px-2 rounded-lg border border-[#e6e8ec] bg-white text-xs text-[#2f2b54] focus:outline-none focus:border-[#2f2b54]/40"
                  />
                  <button
                    type="button"
                    onClick={() => removeRule(idx)}
                    className="w-8 h-8 rounded-full text-[#98a2b3] hover:text-red-500 hover:bg-red-50 flex items-center justify-center shrink-0"
                    aria-label="Remove rule"
                  >
                    <X size={14} />
                  </button>
                </div>
                <InitialTemplatePicker
                  templates={initialTemplates}
                  value={rule.templateId}
                  onChange={(id) => updateRule(idx, { templateId: id })}
                />
                <div>
                  <div className="text-[10px] font-bold text-[#98a2b3] uppercase tracking-wider mb-1.5">
                    Active months {rule.months.length === 0 && <span className="font-normal normal-case text-[#cbd5e1]">(none selected → always)</span>}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {(() => {
                      const taken = monthsTakenByOthers(idx)
                      return MONTHS_LABEL.map((m, mIdx) => {
                        const monthNum = mIdx + 1
                        const active = rule.months.includes(monthNum)
                        const blocked = !active && taken.has(monthNum)
                        return (
                          <button
                            key={monthNum}
                            type="button"
                            onClick={() => toggleMonth(idx, monthNum)}
                            disabled={blocked}
                            title={blocked ? "Already used by another rule" : undefined}
                            className={`h-7 px-2.5 rounded-full text-[10px] font-bold transition ${
                              active
                                ? "bg-[#5e51a8] text-white"
                                : blocked
                                  ? "bg-[#fafbfc] border border-[#f0f2f6] text-[#cbd5e1] cursor-not-allowed line-through"
                                  : "bg-white border border-[#e6e8ec] text-[#64748b] hover:border-[#5e51a8]/40"
                            }`}
                          >
                            {m}
                          </button>
                        )
                      })
                    })()}
                  </div>
                  {/* Nota pro user entender o porquê dos meses bloqueados */}
                  {(() => {
                    const taken = monthsTakenByOthers(idx)
                    if (taken.size === 0) return null
                    return (
                      <p className="text-[10px] text-[#98a2b3] mt-1.5">
                        Months crossed out are already used by another rule. Each month can belong to one rule only.
                      </p>
                    )
                  })()}
                </div>
              </div>
            ))}
            <p className="text-[10px] text-[#98a2b3]">
              When today's month matches a rule, that template replaces the default for new sends. First matching rule wins.
            </p>
          </div>
        )}
      </div>
      </>
      )}
    </div>
  )
}

function PlusIcon() {
  return <span className="text-base leading-none -mt-0.5">+</span>
}

// ============================================================
// BrandsSummary — render no fechamento da Section quando o modal está fechado.
// Mostra empty state com CTA, ou avatares stacked + contador com botão Manage.
// ============================================================
function BrandsSummary({
  brands, brandEmailSelections, pickedBrandsCache, onOpenPicker, loading, brandsTotal,
}: {
  brands: Brand[]
  brandEmailSelections: Record<string, string[]>
  pickedBrandsCache: Record<string, Brand>
  onOpenPicker: () => void
  loading: boolean
  brandsTotal: number   // total absoluto de brands disponíveis (não só a página atual)
}) {
  const selectedIds = Object.keys(brandEmailSelections)
  // Resolve cada selectedId: cache primeiro (sobrevive a re-fetches), fallback
  // pra brands (1ª página). Evita perder brands adicionadas via swap.
  const selectedBrands = selectedIds
    .map((id) => pickedBrandsCache[id] || brands.find((b) => b._id === id))
    .filter(Boolean) as Brand[]
  const totalEmails = selectedIds.reduce(
    (sum, id) => sum + (brandEmailSelections[id]?.length || 0),
    0,
  )

  if (loading) {
    return <p className="text-sm text-[#64748b] text-center py-6">Loading brands…</p>
  }

  if (brands.length === 0) {
    return (
      <div className="rounded-2xl border-2 border-dashed border-[#e6e8ec] bg-[#fafbfc] px-5 py-8 text-center">
        <p className="text-xs text-[#64748b]">No brands in your list yet.</p>
        <Link to="/brands" className="mt-3 inline-block text-xs font-bold text-[#5e51a8] hover:underline">
          → Add brands in /brands
        </Link>
      </div>
    )
  }

  if (selectedBrands.length === 0) {
    return (
      <button
        type="button"
        onClick={onOpenPicker}
        className="w-full rounded-2xl border-2 border-dashed border-[#cbd5e1] bg-[#fafbfc] px-5 py-8 text-center hover:border-[#2f2b54] hover:bg-white transition flex flex-col items-center gap-2"
      >
        <div className="w-10 h-10 rounded-full bg-[#f0eaff] text-[#5e51a8] flex items-center justify-center">
          <Building2 size={18} />
        </div>
        <span className="text-sm font-bold text-[#2f2b54]">Pick brands →</span>
        <span className="text-xs text-[#64748b]">{brandsTotal} brands available in your list</span>
      </button>
    )
  }

  // Selected → mostra avatares stacked + contador + info
  const avatarStack = selectedBrands.slice(0, 6)
  const remaining = selectedBrands.length - avatarStack.length

  return (
    <button
      type="button"
      onClick={onOpenPicker}
      className="w-full text-left flex items-center gap-4 p-4 rounded-2xl border border-[#e6e8ec] bg-gradient-to-br from-[#f7f3ff] to-[#fff1f8] hover:border-[#5e51a8]/40 hover:shadow-sm transition"
    >
      {/* Avatares stacked */}
      <div className="flex -space-x-2 shrink-0">
        {avatarStack.map((b) => {
          const imgUrl = b.imageUrl ? toPublicUrl(b.imageUrl) : null
          return (
            <div
              key={b._id}
              title={b.name}
              className={`w-9 h-9 rounded-full border-2 border-white overflow-hidden flex items-center justify-center ${
                imgUrl ? "bg-gray-200" : `bg-gradient-to-br ${gradientFromString(b.name)}`
              }`}
            >
              {imgUrl ? (
                <img src={imgUrl} alt={b.name} className="w-full h-full object-cover" loading="lazy" />
              ) : (
                <span className="text-white text-xs font-bold">{initialOf(b.name)}</span>
              )}
            </div>
          )
        })}
        {remaining > 0 && (
          <div className="w-9 h-9 rounded-full border-2 border-white bg-[#e6e8ec] text-[#5e51a8] text-[10px] font-bold flex items-center justify-center">
            +{remaining}
          </div>
        )}
      </div>

      <div className="flex-1 min-w-0">
        <div className="text-sm font-bold text-[#2f2b54]">
          {selectedBrands.length} brand{selectedBrands.length === 1 ? "" : "s"} selected
        </div>
        <div className="text-xs text-[#64748b]">
          Reaching {totalEmails} contact{totalEmails === 1 ? "" : "s"} total
        </div>
      </div>

      <span className="text-xs font-bold text-[#5e51a8] inline-flex items-center gap-1 shrink-0">
        Manage <ChevronDown size={12} className="-rotate-90" />
      </span>
    </button>
  )
}

// ============================================================
// BrandPickerModal — full modal envolvendo a UX antiga (search + grid).
// State vive no parent (props in/out).
// ============================================================
function BrandPickerModal({
  brands, loading, loadingMore, hasMore, onLoadMore,
  brandSearch, onSearchChange, filteredBrands,
  availableTags, filterTags, onFilterTagsChange,
  brandEmailSelections, pickedBrandsCache,
  viewSelectedOnly, onToggleViewSelected,
  emailPopoverBrandId,
  onToggleBrand, onOpenEmailPicker, onClosePopover, onChangeBrandEmails,
  onClearAll, onClose,
  totalInitials, maxSustainableEmails, popularThreshold,
}: {
  brands: Brand[]
  loading: boolean
  loadingMore: boolean
  hasMore: boolean
  onLoadMore: () => void
  brandSearch: string
  onSearchChange: (v: string) => void
  filteredBrands: Brand[]
  availableTags: BrandTagCount[]
  filterTags: Set<string>
  onFilterTagsChange: (tags: Set<string>) => void
  brandEmailSelections: Record<string, string[]>
  pickedBrandsCache: Record<string, Brand>
  viewSelectedOnly: boolean
  onToggleViewSelected: () => void
  emailPopoverBrandId: string | null
  onToggleBrand: (id: string, b: Brand) => void
  onOpenEmailPicker: (id: string) => void
  onClosePopover: () => void
  onChangeBrandEmails: (id: string, emails: string[]) => void
  onClearAll: () => void
  onClose: () => void
  totalInitials: number
  maxSustainableEmails: number | null
  popularThreshold?: number
}) {
  const totalSelected = Object.keys(brandEmailSelections).length
  // Cap state pra UI: quantos emails ainda cabem antes de bater no cap
  const roomLeft = maxSustainableEmails !== null
    ? Math.max(0, maxSustainableEmails - totalInitials)
    : Infinity
  const atCap = maxSustainableEmails !== null && totalInitials >= maxSustainableEmails
  const [filterPopoverOpen, setFilterPopoverOpen] = useState(false)
  const filterBtnRef = useRef<HTMLButtonElement>(null)
  const sentinelRef = useRef<HTMLDivElement>(null)
  const scrollContainerRef = useRef<HTMLDivElement>(null)

  // Quando "Selected only" está ativo, monta a lista a partir do cache (todas as
  // brands selecionadas, mesmo as que não estão na página atual). Infinite scroll
  // desliga nesse modo.
  const displayedBrands: Brand[] = useMemo(() => {
    if (!viewSelectedOnly) return filteredBrands
    const ids = Object.keys(brandEmailSelections)
    return ids
      .map((id) => pickedBrandsCache[id] || filteredBrands.find((b) => b._id === id))
      .filter(Boolean) as Brand[]
  }, [viewSelectedOnly, filteredBrands, brandEmailSelections, pickedBrandsCache])

  const showInfiniteScroll = !viewSelectedOnly && hasMore

  // Infinite scroll: dispara onLoadMore quando o sentinel entra na viewport do scroll container
  useEffect(() => {
    const sentinel = sentinelRef.current
    const root = scrollContainerRef.current
    if (!sentinel || !root || !showInfiniteScroll) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !loadingMore && !loading) {
          onLoadMore()
        }
      },
      { root, rootMargin: "200px" },
    )
    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [showInfiniteScroll, loadingMore, loading, onLoadMore])

  return (
    <Portal>
      <div
        className="fixed inset-0 z-[1000] bg-black/50 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4"
        onClick={onClose}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="relative flex flex-col w-full max-w-md sm:max-w-3xl lg:max-w-5xl max-h-[95dvh] sm:max-h-[90vh] bg-white rounded-[24px] overflow-hidden shadow-2xl"
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[#e6e8ec] shrink-0">
            <div className="flex items-center gap-2 min-w-0 flex-wrap">
              <Building2 size={16} className="text-[#5e51a8] shrink-0" />
              <h2 className="text-base font-bold text-[#2f2b54] truncate">Pick brands</h2>
              <span className="text-[10px] font-bold rounded-full px-2 py-0.5 bg-[#f0eaff] text-[#5e51a8] tabular-nums shrink-0">
                {totalSelected} brands · {totalInitials} emails
              </span>
              {maxSustainableEmails !== null && (
                <span className={`text-[10px] font-bold rounded-full px-2 py-0.5 tabular-nums shrink-0 inline-flex items-center gap-1 ${
                  atCap
                    ? "bg-amber-100 text-amber-700 border border-amber-200"
                    : "bg-emerald-50 text-emerald-700 border border-emerald-200"
                }`}>
                  <Sparkles size={10} />
                  {atCap
                    ? `Cap reached (${maxSustainableEmails})`
                    : `${roomLeft} email${roomLeft === 1 ? "" : "s"} left of ${maxSustainableEmails}`}
                </span>
              )}
            </div>
            <button onClick={onClose} aria-label="Close" className="w-9 h-9 rounded-full hover:bg-[#f0f2f6] flex items-center justify-center text-[#64748b]">
              <X size={18} />
            </button>
          </div>

          {/* Toolbar */}
          <div className="px-5 py-3 border-b border-[#e6e8ec] flex items-center gap-2 flex-wrap shrink-0">
            <div className="flex-1 min-w-[200px] relative">
              <SearchIcon size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#98a2b3]" />
              <input
                value={brandSearch}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Search brands…"
                className="w-full h-10 pl-9 pr-9 rounded-full border border-[#e6e8ec] bg-white text-sm text-[#2f2b54] focus:outline-none focus:border-[#2f2b54]/40"
              />
              {brandSearch && (
                <button onClick={() => onSearchChange("")} className="absolute right-3 top-1/2 -translate-y-1/2 text-[#98a2b3] hover:text-[#2f2b54]">
                  <X size={14} />
                </button>
              )}
            </div>
            <button
              ref={filterBtnRef}
              type="button"
              onClick={() => setFilterPopoverOpen((o) => !o)}
              className={`h-10 px-3 rounded-full border text-xs font-bold inline-flex items-center gap-1.5 transition ${
                filterTags.size > 0
                  ? "border-[#5e51a8] bg-[#f7f3ff] text-[#5e51a8]"
                  : "border-[#e6e8ec] text-[#64748b] hover:bg-[#f0f2f6]"
              }`}
            >
              <FilterIcon size={12} /> Filter
              {filterTags.size > 0 && (
                <span className="ml-0.5 text-[9px] font-bold rounded-full px-1.5 py-0.5 bg-[#5e51a8] text-white tabular-nums">
                  {filterTags.size}
                </span>
              )}
            </button>
            {totalSelected > 0 && (
              <button
                type="button"
                onClick={onToggleViewSelected}
                aria-pressed={viewSelectedOnly}
                className={`h-10 px-3 rounded-full border text-xs font-bold inline-flex items-center gap-1.5 transition ${
                  viewSelectedOnly
                    ? "border-[#5e51a8] bg-[#5e51a8] text-white"
                    : "border-[#e6e8ec] text-[#5e51a8] hover:bg-[#f7f3ff]"
                }`}
                title={viewSelectedOnly ? "Show all brands" : "Show only selected"}
              >
                <Check size={12} strokeWidth={3} />
                Selected
                <span className={`ml-0.5 text-[9px] font-bold rounded-full px-1.5 py-0.5 tabular-nums ${
                  viewSelectedOnly ? "bg-white text-[#5e51a8]" : "bg-[#5e51a8] text-white"
                }`}>
                  {totalSelected}
                </span>
              </button>
            )}
          </div>

          {/* Active filter chips (abaixo da toolbar quando há filtros) */}
          {filterTags.size > 0 && (
            <div className="px-5 py-2 border-b border-[#e6e8ec] flex items-center gap-2 flex-wrap shrink-0">
              {[...filterTags].map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => {
                    const next = new Set(filterTags)
                    next.delete(tag)
                    onFilterTagsChange(next)
                  }}
                  className="inline-flex items-center gap-1.5 text-[11px] font-bold rounded-full px-3 py-1 bg-[#f0eaff] text-[#5e51a8] border border-[#e9e3ff] hover:bg-[#e6dcff] transition"
                >
                  {tag} <X size={11} />
                </button>
              ))}
              <button
                type="button"
                onClick={() => onFilterTagsChange(new Set())}
                className="text-[11px] font-bold text-[#98a2b3] hover:text-[#bf2d99] ml-1"
              >
                Clear filters
              </button>
            </div>
          )}

          {/* Body — scrollable container com sentinel pra infinite scroll.
              Mostra "Loading" só na primeira carga (brands === 0). Refetch
              subsequente usa overlay sutil pra não piscar a tela. */}
          <div ref={scrollContainerRef} className="flex-1 min-h-0 overflow-y-auto p-5 relative">
            {loading && brands.length === 0 ? (
              <p className="text-sm text-[#64748b] text-center py-8">Loading brands…</p>
            ) : brands.length === 0 ? (
              <div className="rounded-2xl border-2 border-dashed border-[#e6e8ec] bg-[#fafbfc] px-5 py-8 text-center">
                <p className="text-xs text-[#64748b]">
                  {brandSearch || filterTags.size > 0
                    ? "No brands match your search/filters."
                    : "No brands in your list yet."}
                </p>
                {!brandSearch && filterTags.size === 0 && (
                  <Link to="/brands" className="mt-3 inline-block text-xs font-bold text-[#5e51a8] hover:underline">
                    → Add brands in /brands
                  </Link>
                )}
              </div>
            ) : (
              <>
                {/* Overlay sutil enquanto refetcha em cima de dados stale */}
                {loading && !viewSelectedOnly && (
                  <div className="absolute top-3 right-3 z-10 text-[10px] font-bold text-[#5e51a8] bg-white/90 border border-[#e9e3ff] rounded-full px-2.5 py-1 shadow-sm">
                    Updating…
                  </div>
                )}

                {/* Banner sutil quando Selected only está ativo, com "Clear all" pra fácil acesso */}
                {viewSelectedOnly && (
                  <div className="mb-3 flex items-center justify-between gap-2 rounded-xl border border-[#e9e3ff] bg-[#f7f3ff] px-3 py-2">
                    <span className="text-xs text-[#5e51a8] font-bold">
                      Showing only your {totalSelected} selected brand{totalSelected === 1 ? "" : "s"}
                    </span>
                    <button
                      type="button"
                      onClick={onClearAll}
                      className="text-[10px] font-bold text-[#bf2d99] hover:underline"
                    >
                      Clear all
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {displayedBrands.map((b) => {
                    const selectedEmails = brandEmailSelections[b._id] || null
                    // Calcula se adicionar essa brand passaria do cap
                    // (só relevante pra brands ainda NÃO selecionadas)
                    const brandEmailCount = Array.isArray(b.emailList)
                      ? b.emailList.filter((e: any) => {
                          const addr = typeof e === "string" ? e : e?.email
                          return typeof addr === "string" && addr.trim().length > 0
                        }).length
                      : 0
                    const blockedByCap = selectedEmails === null
                      && maxSustainableEmails !== null
                      && totalInitials + brandEmailCount > maxSustainableEmails
                    return (
                      <BrandPickCard
                        key={b._id}
                        brand={b}
                        selectedEmails={selectedEmails}
                        onToggle={() => onToggleBrand(b._id, b)}
                        onOpenEmailPicker={() => onOpenEmailPicker(b._id)}
                        popoverOpen={emailPopoverBrandId === b._id}
                        onClosePopover={onClosePopover}
                        onChangeEmails={(emails) => onChangeBrandEmails(b._id, emails)}
                        blockedByCap={blockedByCap}
                        popularThreshold={popularThreshold}
                      />
                    )
                  })}
                </div>

                {/* Sentinel + loading indicator no fim da lista (só na view paginada) */}
                {showInfiniteScroll && (
                  <div ref={sentinelRef} className="py-6 flex items-center justify-center">
                    {loadingMore ? (
                      <span className="text-xs text-[#98a2b3]">Loading more…</span>
                    ) : (
                      <span className="text-[10px] text-[#cbd5e1] uppercase tracking-wider font-bold">
                        Scroll for more
                      </span>
                    )}
                  </div>
                )}
                {!viewSelectedOnly && !hasMore && displayedBrands.length > BRANDS_PER_PAGE_LABEL && (
                  <p className="text-[10px] text-[#cbd5e1] text-center py-4 uppercase tracking-wider font-bold">
                    End of list
                  </p>
                )}
              </>
            )}
          </div>

          {/* Footer */}
          <div className="px-5 py-3 border-t border-[#e6e8ec] flex items-center justify-end gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="h-10 px-5 rounded-full gradient-brand text-white text-sm font-bold inline-flex items-center gap-2 hover:opacity-90 shadow-sm shadow-fuchsia-500/20"
            >
              Done · {totalSelected} brand{totalSelected === 1 ? "" : "s"}
            </button>
          </div>

          {/* Filter popover — ancorado ao botão Filter, com lista de tags */}
          {filterPopoverOpen && (
            <FilterPopover
              anchorRef={filterBtnRef}
              availableTags={availableTags}
              selectedTags={filterTags}
              onChange={onFilterTagsChange}
              onClose={() => setFilterPopoverOpen(false)}
            />
          )}
        </div>
      </div>
    </Portal>
  )
}

const BRANDS_PER_PAGE_LABEL = 30  // só pra checar se vale a pena dizer "End of list"

// FilterPopover — popover do botão Filter com lista de tags multi-select.
function FilterPopover({
  anchorRef, availableTags, selectedTags, onChange, onClose,
}: {
  anchorRef: React.RefObject<HTMLButtonElement | null>
  availableTags: BrandTagCount[]
  selectedTags: Set<string>
  onChange: (tags: Set<string>) => void
  onClose: () => void
}) {
  const popRef = useRef<HTMLDivElement>(null)
  const [rect, setRect] = useState<{ top: number; right: number } | null>(null)
  const [search, setSearch] = useState("")

  useEffect(() => {
    function update() {
      const el = anchorRef.current
      if (!el) return
      const r = el.getBoundingClientRect()
      setRect({ top: r.bottom + 6, right: window.innerWidth - r.right })
    }
    update()
    // Atualiza posição em scroll externo (fora do popover) — não fecha mais,
    // pra permitir scroll interno da lista de tags. Click fora cuida do close.
    function onScroll(e: Event) {
      if (popRef.current?.contains(e.target as Node)) return
      update()
    }
    window.addEventListener("scroll", onScroll, true)
    window.addEventListener("resize", update)
    return () => {
      window.removeEventListener("scroll", onScroll, true)
      window.removeEventListener("resize", update)
    }
  }, [anchorRef])

  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (popRef.current?.contains(e.target as Node)) return
      if (anchorRef.current?.contains(e.target as Node)) return
      onClose()
    }
    document.addEventListener("mousedown", onDoc)
    return () => document.removeEventListener("mousedown", onDoc)
  }, [onClose, anchorRef])

  function toggleTag(t: string) {
    const next = new Set(selectedTags)
    if (next.has(t)) next.delete(t)
    else next.add(t)
    onChange(next)
  }

  const q = search.trim().toLowerCase()
  const filtered = q
    ? availableTags.filter((t) => t.id.toLowerCase().includes(q))
    : availableTags

  if (!rect) return null

  return (
    <Portal>
      <div
        ref={popRef}
        className="fixed z-[1100] rounded-2xl border border-[#e6e8ec] bg-white shadow-2xl overflow-hidden flex flex-col"
        style={{ top: rect.top, right: rect.right, width: 280, maxHeight: 380 }}
      >
        <div className="px-3 py-2.5 border-b border-[#e6e8ec]">
          <div className="text-xs font-bold text-[#2f2b54] mb-2">Filter by tag</div>
          <div className="relative">
            <SearchIcon size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#98a2b3]" />
            <input
              autoFocus
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search tags…"
              className="w-full h-8 pl-7 pr-2 rounded-lg border border-[#e6e8ec] bg-white text-xs text-[#2f2b54] focus:outline-none focus:border-[#2f2b54]/40"
            />
          </div>
        </div>

        <ul className="flex-1 min-h-0 overflow-y-auto">
          {filtered.length === 0 ? (
            <li className="px-3 py-4 text-center text-xs text-[#98a2b3]">
              {availableTags.length === 0 ? "No tags yet." : "No matches."}
            </li>
          ) : (
            filtered.map((t) => {
              const checked = selectedTags.has(t.id)
              return (
                <li key={t.id}>
                  <button
                    type="button"
                    onClick={() => toggleTag(t.id)}
                    className={`w-full flex items-center gap-2 px-3 py-2 text-left text-xs transition hover:bg-[#f8f9fb] ${
                      checked ? "bg-[#f7f3ff]" : ""
                    }`}
                  >
                    <div className={`w-4 h-4 rounded-md border-2 flex items-center justify-center shrink-0 ${
                      checked ? "border-[#5e51a8] bg-[#5e51a8] text-white" : "border-[#cbd5e1]"
                    }`}>
                      {checked && <Check size={10} strokeWidth={3} />}
                    </div>
                    <span className={`flex-1 min-w-0 truncate ${checked ? "font-bold text-[#5e51a8]" : "font-semibold text-[#2f2b54]"}`}>
                      {t.id}
                    </span>
                    <span className="text-[10px] text-[#98a2b3] tabular-nums shrink-0">{t.amount}</span>
                  </button>
                </li>
              )
            })
          )}
        </ul>

        {selectedTags.size > 0 && (
          <div className="px-3 py-2 border-t border-[#e6e8ec] flex items-center justify-between gap-2">
            <span className="text-[10px] text-[#98a2b3]">{selectedTags.size} selected</span>
            <button
              type="button"
              onClick={() => onChange(new Set())}
              className="text-[10px] font-bold text-[#bf2d99] hover:underline"
            >
              Clear all
            </button>
          </div>
        )}
      </div>
    </Portal>
  )
}

// ============================================================
// BrandPickCard — card visual rico pro multi-select de brands.
// Quando selecionado, mostra X/Y emails e abre um popover pra escolher
// quais emails da brand entram na campanha.
// ============================================================
function BrandPickCard({
  brand: b, selectedEmails, onToggle, onOpenEmailPicker,
  popoverOpen, onClosePopover, onChangeEmails,
  blockedByCap, popularThreshold,
}: {
  brand: Brand
  selectedEmails: string[] | null   // null = brand não selecionada
  onToggle: () => void
  onOpenEmailPicker: () => void
  popoverOpen: boolean
  onClosePopover: () => void
  onChangeEmails: (emails: string[]) => void
  blockedByCap?: boolean  // true = adicionar essa brand passaria do cap sustentável
  popularThreshold?: number  // threshold do top 10% (vem do listBrands)
}) {
  const selected = selectedEmails !== null
  const allEmails = useMemo(() => {
    if (!Array.isArray(b.emailList)) return [] as BrandEmail[]
    return b.emailList.map((e: any) => typeof e === "string" ? { email: e } : e)
  }, [b.emailList])
  const totalEmails = allEmails.length
  const selectedCount = selectedEmails?.length ?? 0
  const hasProEmail = allEmails.some((e) => e.pro)
  const tags = (b.tags || []).filter(Boolean).slice(0, 2)
  const imgUrl = b.imageUrl ? toPublicUrl(b.imageUrl) : null

  // Stats: ajudam o user a decidir quais brands incluir na campanha.
  // Reply rate só quando há ≥3 envios pra evitar ruído (1 reply em 1 envio = 100%).
  const convs = b.stats?.conversationCount || 0
  const replies = b.stats?.replyCount || 0
  const replyRate = convs >= 3 ? Math.round((replies / convs) * 100) : null
  const isPopular = !!(
    popularThreshold !== undefined
    && Number.isFinite(popularThreshold)
    && (b.stats?.score || 0) >= popularThreshold
  )

  const cardRef = useRef<HTMLDivElement>(null)

  return (
    <div ref={cardRef} className="relative">
      <button
        type="button"
        onClick={onToggle}
        aria-pressed={selected}
        title={blockedByCap ? "Adding this brand would exceed the sustainable cap. Raise weekly cap, cooldown, or sending window to pick more." : undefined}
        className={`w-full relative text-left flex items-start gap-3 p-3 rounded-2xl border-2 transition group ${
          selected
            ? "border-[#5e51a8] bg-gradient-to-br from-[#f7f3ff] to-[#fff1f8] shadow-sm"
            : blockedByCap
              ? "border-[#e6e8ec] bg-[#fafbfc] opacity-60 hover:border-amber-300"
              : "border-[#e6e8ec] bg-white hover:border-[#2f2b54]/40 hover:shadow-sm"
        }`}
      >
        {selected && (
          <div className="absolute top-2 right-2 w-5 h-5 rounded-full bg-[#5e51a8] text-white flex items-center justify-center shadow-sm">
            <Check size={11} strokeWidth={3} />
          </div>
        )}

        <div
          className={`w-11 h-11 rounded-full shrink-0 overflow-hidden flex items-center justify-center ${
            imgUrl ? "bg-gray-200" : `bg-gradient-to-br ${gradientFromString(b.name)}`
          }`}
        >
          {imgUrl ? (
            <img src={imgUrl} alt={b.name} className="w-full h-full object-cover" loading="lazy" />
          ) : (
            <span className="text-white text-sm font-bold">{initialOf(b.name)}</span>
          )}
        </div>

        <div className="flex-1 min-w-0 pr-4">
          <div className="flex items-center gap-1.5">
            <span className="text-sm font-bold text-[#2f2b54] truncate">{b.name}</span>
            {/* Flame inline ao lado do nome — indica que essa brand tá no top 10%
               de engajamento. Sutil pra não roubar atenção dos controles. */}
            {isPopular && (
              <Flame size={11} className="text-pink-500 shrink-0" />
            )}
          </div>

          {tags.length > 0 && (
            <div className="mt-1 flex flex-wrap gap-1">
              {tags.map((t) => (
                <span
                  key={t}
                  className={`text-[9px] font-bold rounded-full px-1.5 py-0.5 uppercase tracking-wider ${
                    selected ? "bg-white/70 text-[#5e51a8] border border-[#e9e3ff]" : "bg-[#f0f2f6] text-[#64748b]"
                  }`}
                >
                  {t}
                </span>
              ))}
            </div>
          )}

          <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
              <Mail size={10} className="text-[#98a2b3] shrink-0" />
              <span className={`tabular-nums font-semibold truncate ${
                selected ? "text-[#5e51a8]" : "text-[#64748b]"
              }`}>
                {selected ? `${selectedCount}/${totalEmails}` : totalEmails} contact{totalEmails === 1 ? "" : "s"}
                {selected && selectedCount < totalEmails && <span className="text-[#98a2b3] font-normal"> picked</span>}
              </span>
              {hasProEmail && (
                <span className="text-[8px] font-bold rounded px-1 py-0.5 uppercase tracking-wider bg-gradient-to-r from-amber-400 to-pink-500 text-white shrink-0">
                  PRO
                </span>
              )}
              {/* Reply rate inline — sinal mais útil pra decidir quais brands incluir
                 numa campanha. Cor verde > 30%, amarelo 10-30%, cinza < 10%. */}
              {replyRate !== null && (
                <>
                  <span className="text-[#cbd5e1]">·</span>
                  <span className={`inline-flex items-center gap-0.5 font-bold ${
                    replyRate >= 30
                      ? "text-emerald-600"
                      : replyRate >= 10
                        ? "text-amber-600"
                        : "text-[#64748b]"
                  }`}>
                    {replyRate}% reply
                  </span>
                </>
              )}
            </div>
            {totalEmails > 0 && (
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); onOpenEmailPicker() }}
                className={`-mr-4 text-[10px] font-bold inline-flex items-center gap-0.5 transition shrink-0 whitespace-nowrap ${
                  selected
                    ? "text-[#5e51a8] hover:text-[#bf2d99]"
                    : "text-[#64748b] hover:text-[#5e51a8]"
                }`}
              >
                {selected ? "Edit emails" : "Pick emails"} ↓
              </button>
            )}
          </div>
        </div>
      </button>

      {/* Popover inline com seletor de emails — disponível mesmo quando a brand
          não está selecionada; o usuário pode picar emails específicos pra
          adicionar (cada email marcado adiciona a brand com aquele subset). */}
      {popoverOpen && (
        <BrandEmailPopover
          anchorRef={cardRef}
          brand={b}
          allEmails={allEmails}
          selectedEmails={selectedEmails || []}
          onChange={onChangeEmails}
          onClose={onClosePopover}
        />
      )}
    </div>
  )
}

// ============================================================
// BrandEmailPopover — flutua abaixo do card via Portal + getBoundingClientRect.
// Lista os emails da brand com checkbox + PRO badge. Mudanças aplicadas inline.
// ============================================================
function BrandEmailPopover({
  anchorRef, brand: b, allEmails, selectedEmails, onChange, onClose,
}: {
  anchorRef: React.RefObject<HTMLDivElement | null>
  brand: Brand
  allEmails: BrandEmail[]
  selectedEmails: string[]
  onChange: (emails: string[]) => void
  onClose: () => void
}) {
  const popRef = useRef<HTMLDivElement>(null)
  const [rect, setRect] = useState<{ top: number; left: number; width: number } | null>(null)

  useEffect(() => {
    function update() {
      const el = anchorRef.current
      if (!el) return
      const r = el.getBoundingClientRect()
      setRect({ top: r.bottom + 6, left: r.left, width: Math.max(r.width, 280) })
    }
    update()
    window.addEventListener("scroll", update, true)
    window.addEventListener("resize", update)
    return () => {
      window.removeEventListener("scroll", update, true)
      window.removeEventListener("resize", update)
    }
  }, [anchorRef])

  // Click fora fecha
  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (popRef.current?.contains(e.target as Node)) return
      if (anchorRef.current?.contains(e.target as Node)) return
      onClose()
    }
    document.addEventListener("mousedown", onDoc)
    return () => document.removeEventListener("mousedown", onDoc)
  }, [onClose, anchorRef])

  function toggleEmail(email: string) {
    const has = selectedEmails.includes(email)
    if (has) onChange(selectedEmails.filter((x) => x !== email))
    else onChange([...selectedEmails, email])
  }
  function selectAllEmails() {
    onChange(allEmails.map((e) => e.email))
  }
  function clearAllEmails() {
    onChange([])
  }

  if (!rect) return null

  return (
    <Portal>
      <div
        ref={popRef}
        className="fixed z-[1100] rounded-2xl border-2 border-[#5e51a8] bg-white shadow-2xl overflow-hidden"
        style={{ top: rect.top, left: rect.left, width: rect.width, maxHeight: 360 }}
      >
        {/* Header */}
        <div className="px-3 py-2.5 border-b border-[#e6e8ec] flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-bold text-[#2f2b54] truncate">Pick emails for {b.name}</div>
            <div className="text-[10px] text-[#98a2b3]">
              {selectedEmails.length} of {allEmails.length} selected
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-full hover:bg-[#f0f2f6] text-[#64748b] flex items-center justify-center shrink-0"
            aria-label="Close"
          >
            <X size={12} />
          </button>
        </div>

        {/* Bulk actions */}
        <div className="px-3 py-1.5 border-b border-[#f0f2f6] flex items-center gap-2">
          <button
            type="button"
            onClick={selectAllEmails}
            className="text-[10px] font-bold text-[#5e51a8] hover:underline"
          >
            Select all
          </button>
          <span className="text-[#cbd5e1]">·</span>
          <button
            type="button"
            onClick={clearAllEmails}
            className="text-[10px] font-bold text-[#98a2b3] hover:text-[#bf2d99]"
          >
            Clear all
          </button>
        </div>

        {/* Email list */}
        <ul className="overflow-y-auto" style={{ maxHeight: 260 }}>
          {allEmails.length === 0 ? (
            <li className="px-3 py-4 text-center text-xs text-[#98a2b3]">
              This brand has no email contacts yet.
            </li>
          ) : (
            allEmails.map((e) => {
              const checked = selectedEmails.includes(e.email)
              return (
                <li key={e.email}>
                  <button
                    type="button"
                    onClick={() => toggleEmail(e.email)}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 text-left text-sm transition hover:bg-[#f8f9fb] ${
                      checked ? "bg-[#f7f3ff]" : ""
                    }`}
                  >
                    <div className={`w-4 h-4 rounded-md border-2 flex items-center justify-center shrink-0 ${
                      checked ? "border-[#5e51a8] bg-[#5e51a8] text-white" : "border-[#cbd5e1]"
                    }`}>
                      {checked && <Check size={10} strokeWidth={3} />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-semibold text-[#2f2b54] truncate">
                        {e.firstname ? `${e.firstname} · ` : ""}{maskEmail(e.email)}
                      </div>
                    </div>
                    {e.pro && (
                      <span className="text-[8px] font-bold rounded px-1 py-0.5 uppercase tracking-wider bg-gradient-to-r from-amber-400 to-pink-500 text-white shrink-0">
                        PRO
                      </span>
                    )}
                  </button>
                </li>
              )
            })
          )}
        </ul>
      </div>
    </Portal>
  )
}

// ============================================================
// LoopSequenceBlock — toggle pra ativar re-attempt infinito quando a brand
// não responde. Só cooldown é configurável (mín 60d hard limit anti-spam).
// ============================================================
// ============================================================
// OpenedNoreplyBlock — toggle + template picker pra follow-up condicional
// que dispara só pra quem ABRIU mas não respondeu. Single template, sem
// sequência. Delay opcional após o open detectado.
// ============================================================
function OpenedNoreplyBlock({
  enabled, onEnabledChange,
  templateId, onTemplateIdChange,
  delayDays, onDelayChange,
  templates,
  aiMode = false,
}: {
  enabled: boolean
  onEnabledChange: (v: boolean) => void
  templateId: string
  onTemplateIdChange: (id: string) => void
  delayDays: number
  onDelayChange: (d: number) => void
  templates: Template[]
  /** Campanha escreve por IA — não precisa de template pra ativar. */
  aiMode?: boolean
}) {
  // Com IA não há template pra escolher, então o toggle nunca fica bloqueado.
  const hasTpls = aiMode || templates.length > 0
  return (
    <div>
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <span className="w-8 h-8 rounded-full bg-pink-100 text-pink-700 flex items-center justify-center shrink-0">
            <Mail size={14} />
          </span>
          <div className="min-w-0">
            <div className="text-sm font-bold text-[#2f2b54]">Opened but no reply follow-up</div>
            <div className="text-[11px] text-[#64748b] mt-0.5">
              Targeted ping for contacts who OPENED a previous email but didn't reply.
              Different angle — acknowledges interest. Fires once per contact per cycle.
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onEnabledChange(!enabled)}
          aria-pressed={enabled}
          disabled={!hasTpls}
          className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition disabled:opacity-50 disabled:cursor-not-allowed ${
            enabled ? "bg-gradient-to-br from-pink-500 to-[#bf2d99]" : "bg-gray-300"
          }`}
        >
          <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transform transition ${
            enabled ? "translate-x-5" : "translate-x-0.5"
          }`} />
        </button>
      </div>

      {enabled && (
        <div className="mt-4 pl-11 flex flex-col gap-3">
          {!hasTpls ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-[11px] text-amber-900">
              <strong>No "opened but no reply" templates yet.</strong> Create one in{" "}
              <Link to="/template" className="font-bold underline">Templates</Link> →
              "Opened but no reply" section.
            </div>
          ) : (
            <>
              {aiMode ? (
                <p className="text-[11px] text-[#64748b] leading-relaxed">
                  AI writes this one too, told that the contact opened but didn't reply — so it
                  acknowledges the interest without being pushy about it. Uses AI credits like
                  any other email.
                </p>
              ) : (
                <Field label="Template">
                  <InitialTemplatePicker
                    templates={templates}
                    value={templateId}
                    onChange={onTemplateIdChange}
                  />
                </Field>
              )}
              <Field label="Delay after open detected (days)">
                <div className="flex items-center gap-3">
                  <input
                    type="number"
                    min={0}
                    max={14}
                    value={delayDays}
                    onChange={(e) => {
                      const n = Number(e.target.value) || 0
                      onDelayChange(Math.max(0, Math.min(14, n)))
                    }}
                    className="w-24 h-10 px-4 rounded-full border-2 border-[#e6e8ec] bg-white text-sm font-bold text-[#2f2b54] focus:outline-none focus:border-[#bf2d99] focus:ring-2 focus:ring-[#bf2d99]/10 no-spinner"
                  />
                  <span className="text-xs text-[#64748b]">
                    days between open detection and the conditional send (0 = same day)
                  </span>
                </div>
              </Field>
            </>
          )}
        </div>
      )}
    </div>
  )
}

function LoopSequenceBlock({
  cooldownDays, onCooldownChange,
  minCooldown, maxCooldown,
  followupSteps,
  showHeader = true,
}: {
  cooldownDays: number
  onCooldownChange: (v: number) => void
  minCooldown: number
  maxCooldown: number
  followupSteps: number
  /** false quando o bloco vive dentro de um <Advanced> que já o nomeia. */
  showHeader?: boolean
}) {
  return (
    <div>
      {showHeader ? (
        <div className="flex items-start gap-3 min-w-0 mb-4">
          <span className="w-8 h-8 rounded-full bg-[#f0eaff] text-[#5e51a8] flex items-center justify-center shrink-0">
            <Repeat size={14} />
          </span>
          <div className="min-w-0">
            <div className="text-sm font-bold text-[#2f2b54]">Loop sequence if no reply</div>
            <div className="text-[11px] text-[#64748b] mt-0.5">
              Cooldown counts from each initial in CALENDAR MONTHS (30d ≈ 1 month, 60d ≈ 2 months).
              After the cooldown, we send a new initial on the same day-of-month
              (follow-ups happen INSIDE the window). Always on — stops only on reply, pause, or delete.
            </div>
          </div>
        </div>
      ) : (
        <p className="text-[11px] text-[#64748b] mb-4 leading-relaxed">
          Cooldown counts from each initial in calendar months (30d ≈ 1 month). After it passes,
          we send a new initial on the same day-of-month — follow-ups happen inside the window.
          Always on: stops only on reply, pause, or delete.
        </p>
      )}

      <div className={`flex flex-col gap-3 ${showHeader ? "pl-11" : ""}`}>
        <Field label={`Cooldown between cycles (min ${minCooldown} days)`}>
          <div className="flex items-center gap-3">
            <input
              type="number"
              min={minCooldown}
              max={maxCooldown}
              value={cooldownDays}
              onChange={(e) => {
                const n = Number(e.target.value) || minCooldown
                onCooldownChange(Math.max(minCooldown, Math.min(maxCooldown, n)))
              }}
              onBlur={(e) => {
                const n = Number(e.target.value) || minCooldown
                onCooldownChange(Math.max(minCooldown, Math.min(maxCooldown, n)))
              }}
              className="w-28 h-10 px-4 rounded-full border-2 border-[#e6e8ec] bg-white text-sm font-bold text-[#2f2b54] focus:outline-none focus:border-[#5e51a8] focus:ring-2 focus:ring-[#5e51a8]/10 no-spinner"
            />
            <span className="text-xs text-[#64748b]">days from each initial to the next — rounded to nearest calendar month for alignment (follow-ups fire inside this window)</span>
          </div>
          <div className="flex items-center gap-1.5 mt-2 flex-wrap">
            {[30, 60, 90, 120, 180].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => onCooldownChange(d)}
                className={`h-7 px-3 rounded-full text-[11px] font-bold transition ${
                  cooldownDays === d
                    ? "bg-[#5e51a8] text-white"
                    : "bg-[#f0f2f6] text-[#64748b] hover:bg-[#e6e8ec]"
                }`}
              >
                {d}d{d === 30 ? " (~1m)" : d === 60 ? " (~2m)" : d === 90 ? " (~3m)" : d === 180 ? " (~6m)" : ""}
              </button>
            ))}
          </div>
        </Field>

        <div className="rounded-xl bg-[#f8f9fb] border border-[#e6e8ec] p-3 text-[11px] text-[#64748b]">
          <strong className="text-[#2f2b54]">Heads up:</strong> minimum cooldown is{" "}
          <strong className="text-[#2f2b54]">{minCooldown} days</strong> — we won't let you
          re-hit the same contact more often than that, regardless of campaign settings.
          This protects your sender reputation and the brand relationship.
          {followupSteps === 0 && (
            <> Without follow-ups, the loop just resends the initial template every {cooldownDays} days.</>
          )}
        </div>

      </div>
    </div>
  )
}

// ============================================================
// CampaignFollowupBlock — porta o design do BrandPopup pra cá:
// cadência inline + staircase com CornerDownRight + FuSlotRow custom.
// Sem gate de Pro (campaign é open pra todo plano).
// ============================================================
function CampaignFollowupBlock({
  enabled, onEnabledChange, delayDays, onDelayChange,
  templateIds, onTemplateIdsChange, followupTemplates,
  maxCount, minDelay, maxDelay,
  aiMode = false, steps = 0, onStepsChange,
}: {
  enabled: boolean
  onEnabledChange: (v: boolean) => void
  delayDays: number
  onDelayChange: (v: number) => void
  templateIds: string[]
  onTemplateIdsChange: (ids: string[]) => void
  followupTemplates: Template[]
  maxCount: number
  minDelay: number
  maxDelay: number
  /** Campanha escreve por IA — pede quantidade, não templates. */
  aiMode?: boolean
  steps?: number
  onStepsChange?: (n: number) => void
}) {
  const activeCount = aiMode ? steps : templateIds.filter(Boolean).length
  const visibleSlots = Math.max(1, templateIds.length || (enabled ? 1 : 0))
  const canAddMore = templateIds.length < maxCount
  const hasFuTemplates = followupTemplates.length > 0
  const [openSlotMenu, setOpenSlotMenu] = useState<number | null>(null)

  function updateSlot(i: number, id: string) {
    const next = [...templateIds]
    while (next.length <= i) next.push("")
    next[i] = id
    onTemplateIdsChange(next.filter((x, idx) => idx <= i || x))
  }
  function addSlot() {
    if (!canAddMore) return
    onTemplateIdsChange([...templateIds, ""])
  }
  function removeSlot(i: number) {
    onTemplateIdsChange(templateIds.filter((_, idx) => idx !== i))
  }

  return (
    <div>
      {/* Header row: ícone + label + toggle (mesma estética do BrandPopup) */}
      <div className="flex items-center gap-3">
        <div className="flex-1 flex items-center gap-2 min-w-0">
          <span className="w-8 h-8 rounded-full bg-[#f0eaff] text-[#5e51a8] flex items-center justify-center shrink-0">
            <Repeat size={14} />
          </span>
          <span className="min-w-0">
            <div className="text-sm font-bold text-[#2f2b54]">Auto follow-up</div>
            <div className="text-[11px] text-[#64748b] truncate">
              {enabled && activeCount > 0
                ? `${activeCount} follow-up${activeCount > 1 ? "s" : ""} · every ${delayDays}d${aiMode ? " · written by AI" : ""}`
                : "Disabled — brand only gets the initial email"}
            </div>
          </span>
        </div>
        <button
          type="button"
          onClick={() => onEnabledChange(!enabled)}
          aria-pressed={enabled}
          className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition ${
            enabled ? "bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1]" : "bg-gray-300"
          }`}
        >
          <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transform transition ${enabled ? "translate-x-5" : "translate-x-0.5"}`} />
        </button>
      </div>

      {/* Body — só renderiza quando enabled */}
      {enabled && (
        <div className="mt-4 pl-11 flex flex-col gap-3">
          {aiMode ? (
            /* Modo IA — não há templates pra escolher; só quantos e o intervalo */
            <>
              <div className="flex items-center gap-2 text-xs text-[#2f2b54] flex-wrap">
                <span>Send</span>
                <input
                  type="number"
                  min={1}
                  max={maxCount}
                  value={steps || 1}
                  onChange={(e) => onStepsChange?.(
                    Math.max(1, Math.min(maxCount, Number(e.target.value) || 1)),
                  )}
                  className="w-14 h-8 px-2 rounded-lg border border-[#e6e8ec] bg-white text-sm text-[#2f2b54] focus:outline-none focus:border-[#2f2b54]/40 no-spinner"
                />
                <span>follow-up{(steps || 1) > 1 ? "s" : ""}, waiting</span>
                <input
                  type="number"
                  min={minDelay}
                  max={maxDelay}
                  value={delayDays}
                  onChange={(e) => onDelayChange(Math.max(minDelay, Math.min(maxDelay, Number(e.target.value || 0))))}
                  className="w-14 h-8 px-2 rounded-lg border border-[#e6e8ec] bg-white text-sm text-[#2f2b54] focus:outline-none focus:border-[#2f2b54]/40 no-spinner"
                />
                <span>days between each</span>
              </div>
              <p className="text-[10px] text-[#98a2b3] leading-relaxed">
                AI writes each one on the spot, with the previous email as context so it brings a
                new angle instead of repeating itself. Each follow-up uses AI credits, same as the
                initial email.
              </p>
            </>
          ) : !hasFuTemplates ? (
            <div className="rounded-2xl border border-[#e6e8ec] bg-[#f8f9fb] p-3 text-xs text-[#64748b]">
              You don't have any <b className="text-[#2f2b54]">follow-up templates</b> yet. Create one in
              <Link to="/template" className="font-bold text-[#2f2b54] hover:underline"> /template → Follow-ups</Link> tab, then come back.
            </div>
          ) : (
            <>
              {/* Cadência */}
              <div className="flex items-center gap-2 text-xs text-[#2f2b54]">
                <span>Wait</span>
                <input
                  type="number"
                  min={minDelay}
                  max={maxDelay}
                  value={delayDays}
                  onChange={(e) => onDelayChange(Math.max(minDelay, Math.min(maxDelay, Number(e.target.value || 0))))}
                  className="w-14 h-8 px-2 rounded-lg border border-[#e6e8ec] bg-white text-sm text-[#2f2b54] focus:outline-none focus:border-[#2f2b54]/40 no-spinner"
                />
                <span>days between each follow-up</span>
              </div>

              {/* Slots de template em escada */}
              <div className="flex flex-col gap-2">
                {Array.from({ length: visibleSlots }).map((_, i) => (
                  <div
                    key={i}
                    className={`flex items-center gap-1.5 sm:gap-2 ${
                      i === 0 ? "pl-0"
                      : i === 1 ? "pl-3 sm:pl-7"
                      : "pl-6 sm:pl-14"
                    }`}
                  >
                    {i > 0 && (
                      <CornerDownRight size={14} className="text-[#bf2d99] shrink-0 -ml-2 sm:-ml-5" />
                    )}
                    <FuSlotRow
                      index={i}
                      selectedId={templateIds[i] || ""}
                      templates={followupTemplates}
                      open={openSlotMenu === i}
                      onToggle={() => setOpenSlotMenu((p) => (p === i ? null : i))}
                      onPick={(id) => { updateSlot(i, id); setOpenSlotMenu(null) }}
                      onRemove={visibleSlots > 1 ? () => removeSlot(i) : undefined}
                    />
                  </div>
                ))}
                {canAddMore && (
                  <button
                    type="button"
                    onClick={addSlot}
                    className="self-start text-xs font-bold text-[#5e51a8] hover:text-[#bf2d99] transition"
                  >
                    + Add another follow-up (max {maxCount})
                  </button>
                )}
              </div>

              <p className="text-[10px] text-[#98a2b3] leading-relaxed">
                Follow-ups stop automatically when the brand replies. Anti-spam: min {minDelay} days, max {maxCount} per contact.
              </p>
            </>
          )}
        </div>
      )}
    </div>
  )
}

// FuSlotRow — pill rosa "FU #N" + dropdown custom com avatar + preview do body.
// Mesmo componente do BrandPopup, replicado aqui pra não criar dependência cruzada.
function FuSlotRow({
  index, selectedId, templates, open, onToggle, onPick, onRemove,
}: {
  index: number
  selectedId: string
  templates: Template[]
  open: boolean
  onToggle: () => void
  onPick: (id: string) => void
  onRemove?: () => void
}) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const selected = templates.find((t) => templateId(t) === selectedId) || null

  useEffect(() => {
    if (!open) return
    function onDoc(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) onToggle()
    }
    document.addEventListener("mousedown", onDoc)
    return () => document.removeEventListener("mousedown", onDoc)
  }, [open, onToggle])

  return (
    <div className="flex flex-1 min-w-0 items-center gap-2">
      <span className="text-[10px] font-bold uppercase tracking-wider shrink-0 inline-flex items-center justify-center h-11 px-2.5 rounded-xl bg-gradient-to-br from-pink-50 to-violet-50 text-[#bf2d99] border border-pink-100">
        FU #{index + 1}
      </span>

      <div ref={wrapRef} className="flex-1 min-w-0 relative">
        <button
          type="button"
          onClick={onToggle}
          aria-haspopup="listbox"
          aria-expanded={open}
          className={`w-full h-11 flex items-center justify-between gap-2 pl-3 pr-3 rounded-2xl border-2 text-sm font-semibold transition ${
            open
              ? "border-[#2f2b54] bg-white"
              : selected
                ? "border-[#e6e8ec] bg-white text-[#2f2b54] hover:border-[#2f2b54]/40"
                : "border-dashed border-[#cbd5e1] bg-white text-[#64748b] hover:border-[#2f2b54]/40"
          }`}
        >
          <span className="flex items-center gap-2 min-w-0 flex-1">
            <span className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
              selected ? "bg-gradient-to-br from-pink-400 to-fuchsia-500 text-white" : "bg-[#f0f2f6] text-[#64748b]"
            }`}>
              {selected ? <Repeat size={14} /> : <Sparkles size={14} />}
            </span>
            <span className="flex flex-col items-start min-w-0 flex-1">
              <span className="text-sm font-semibold truncate w-full text-left">
                {selected ? selected.name || "(untitled)" : "Choose a follow-up template…"}
              </span>
              {selected && (
                <span className="text-[11px] font-normal text-[#64748b] truncate w-full text-left">
                  {htmlPreviewTpl(selected.body, 80)}
                </span>
              )}
            </span>
          </span>
          <ChevronDown size={16} className={`text-[#64748b] shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
        </button>

        {open && (
          <div
            role="listbox"
            className="absolute left-0 right-0 top-[calc(100%+6px)] z-30 bg-white border border-[#e6e8ec] rounded-2xl shadow-xl overflow-hidden max-h-[280px] overflow-y-auto"
          >
            {templates.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-[#64748b]">
                No follow-up templates yet. Create one in /template → Follow-ups.
              </div>
            ) : (
              templates.map((t) => {
                const tid = templateId(t)
                const active = tid === selectedId
                return (
                  <button
                    key={tid}
                    type="button"
                    role="option"
                    aria-selected={active}
                    onClick={() => onPick(tid)}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 text-left text-sm transition hover:bg-[#f8f9fb] ${
                      active ? "bg-[#f8f9fb]" : ""
                    }`}
                  >
                    <span className="w-7 h-7 rounded-full bg-gradient-to-br from-pink-400 to-fuchsia-500 text-white flex items-center justify-center shrink-0">
                      <Repeat size={14} />
                    </span>
                    <span className="flex-1 min-w-0">
                      <div className="font-semibold text-[#2f2b54] truncate">{t.name || "(untitled)"}</div>
                      <div className="text-[11px] text-[#64748b] truncate">{htmlPreviewTpl(t.body, 90)}</div>
                    </span>
                    {active && <Check size={14} className="text-[#2f2b54] shrink-0" />}
                  </button>
                )
              })
            )}
          </div>
        )}
      </div>

      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          className="w-9 h-9 rounded-full text-[#98a2b3] hover:text-red-500 hover:bg-red-50 flex items-center justify-center shrink-0"
          aria-label={`Remove FU ${index + 1}`}
        >
          <X size={14} />
        </button>
      )}
    </div>
  )
}

function htmlPreviewTpl(html: string, max = 80): string {
  const text = (html || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()
  return text.length > max ? text.slice(0, max) + "…" : text
}

function RuleRow({ children }: { children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2">
      <Check size={12} className="text-emerald-600 shrink-0 mt-0.5" strokeWidth={3} />
      <span>{children}</span>
    </li>
  )
}

/**
 * Advanced — bloco recolhido pra detalhes que são corretos e úteis, mas não
 * são decisão de setup (limites derivados, quota, painel de deliverability).
 * Mantém a informação acessível sem pesar a tela no primeiro contato.
 */
function Advanced({ label, hint, bare = false, children }: {
  label: string
  /** Valor atual resumido — deixa o usuário conferir sem precisar expandir. */
  hint?: string
  /**
   * true quando o bloco é o único conteúdo do card. Sem isso, a borda de topo
   * (que serve pra separar de conteúdo acima) vira uma linha solta no vazio.
   */
  bare?: boolean
  children: React.ReactNode
}) {
  const [open, setOpen] = useState(false)
  return (
    <div className={bare ? "" : "mt-5 border-t border-[#f0f2f6] pt-4"}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full inline-flex items-center gap-1.5 text-[11px] font-bold text-[#64748b] hover:text-[#5e51a8] uppercase tracking-wider transition-colors"
      >
        <ChevronDown size={14} className={`transition-transform ${open ? "rotate-180" : ""}`} />
        {label}
        {hint && !open && (
          <span className="ml-auto normal-case tracking-normal font-semibold text-[#98a2b3]">
            {hint}
          </span>
        )}
      </button>
      {/* Respiro maior quando aberto: o conteúdo do Advanced costuma ser denso
          (campos, painéis, sliders) e colava no botão. */}
      {open && (
        <div className="mt-5 pt-5 border-t border-[#f0f2f6] flex flex-col gap-5">
          {children}
        </div>
      )}
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-[10px] uppercase tracking-wider font-bold text-[#98a2b3]">{label}</span>
      {children}
    </label>
  )
}

