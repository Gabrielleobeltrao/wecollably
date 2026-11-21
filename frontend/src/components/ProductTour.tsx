import { useEffect, useState } from "react"
// v3 do react-joyride não exporta `Joyride` como default — só named.
// Tipos (Step/EventData) também são puros TS, precisam de `import type`
// pra não estourar "Importing binding name 'Step' is not found" no bundler.
import { Joyride, STATUS } from "react-joyride"
import type { Step, EventData, TooltipRenderProps } from "react-joyride"
import { useLocation } from "react-router-dom"
import { Sparkles, ArrowRight } from "lucide-react"
import { fetchCurrentUser, markTourComplete, type TourKey } from "../lib/api"

/**
 * Tours por rota — registry tipado.
 *
 * Cada entry:
 *   - `key` no User.toursCompleted (dispara só se for null)
 *   - `path` que dispara o tour quando o user entra
 *   - `buildSteps()` retorna os Steps baseado em viewport (mobile vs desktop)
 *   - `onStepBefore(index)` opcional — hook pra abrir popups antes do step
 *     renderizar (usado no tour da Brands pra abrir o popup de contato).
 *
 * Anchors:
 *   - data-tour-desktop="x" sidebar lg+
 *   - data-tour-mobile="x" bottom bar mobile
 *   - data-tour="x" page-scoped (igual nos dois viewports)
 */
type TourSpec = {
  key: TourKey
  path: string
  buildSteps: (sel: (k: string) => string) => Step[]
  // Decide se o tour deve disparar pra um user específico. Útil quando o tour
  // depende de um elemento condicional (ex: card "Create template" só existe
  // quando templates.length < templateLimit). Sem essa checagem o tour fica
  // travado num spinner procurando o target que nunca aparece.
  canStart?: (user: any) => boolean
}

function fireTour(name: string, payload?: unknown) {
  window.dispatchEvent(new CustomEvent(`product-tour:${name}`, { detail: payload }))
}

const TOURS: TourSpec[] = [
  // ===== HOME — intro de navegação =====
  {
    key: "home",
    path: "/HomeCreator",
    buildSteps: (sel): Step[] => [
      {
        target: "body",
        placement: "center" as const,
        title: "Welcome to WeCollably",
        content: "Quick 30-second tour. Skip anytime.",
      },
      {
        target: sel("nav-brands"),
        title: "Find brands",
        content: "Verified PR directory with vetted emails.",
      },
      {
        target: sel("nav-template"),
        title: "Write your pitches",
        content: "Reusable templates with placeholders + AI.",
      },
      {
        target: sel("nav-inbox"),
        title: "Track replies",
        content: "Brand replies land here automatically.",
      },
    ],
  },

  // ===== BRANDS — busca + abre popup de contato =====
  {
    key: "brands",
    path: "/brands",
    buildSteps: (): Step[] => {
      // Helper: espera um seletor aparecer no DOM (polling). Usado pelo
      // `before` hook dos steps que dependem do popup montar.
      const waitFor = (selector: string, timeoutMs = 3000): Promise<void> =>
        new Promise((resolve) => {
          const t0 = Date.now()
          const tick = () => {
            if (document.querySelector(selector)) return resolve()
            if (Date.now() - t0 > timeoutMs) return resolve()
            requestAnimationFrame(tick)
          }
          tick()
        })

      return [
        {
          target: '[data-tour="brands-search"]',
          title: "Search & filter",
          content: "Search by name or filter by tags, country, or PRO emails.",
        },
        {
          target: '[data-tour="brands-grid"] > *:first-child',
          title: "Click the card",
          content: "Opens the Details popup with description, contacts, and socials.",
        },
        {
          target: '[data-tour="brands-grid"] > *:first-child [data-tour="brand-contact-btn"]',
          title: "Or click Contact",
          content: "Shortcut directly to the Contact popup, skipping Details.",
        },
        {
          target: '[data-tour="contact-recipients"]',
          title: "Pick recipients",
          content: "Multi-select contacts. PRO ones need a paid plan.",
          before: async () => {
            fireTour("brands:open-demo-contact")
            await waitFor('[data-tour="contact-recipients"]')
          },
        },
        {
          target: '[data-tour="contact-template"]',
          title: "Pick a template",
          content: "Drop in a saved template — placeholders fill per recipient.",
        },
        {
          target: '[data-tour="contact-followup"]',
          title: "Auto follow-up",
          content: "Polite nudge if no reply. Plus / Max only.",
        },
        {
          target: '[data-tour="contact-send"]',
          title: "Send it",
          content: "Goes from your @wecollably.com address. Replies route to your real inbox.",
        },
      ]
    },
  },

  // ===== TEMPLATES — section overview + abre editor + abre modal AI =====
  // Mesmo padrão do Brands tour: steps que precisam de modal aberto usam
  // `before` hook que dispatcha window event + espera o anchor aparecer.
  {
    key: "templates",
    path: "/template",
    buildSteps: (): Step[] => {
      const waitFor = (selector: string, timeoutMs = 3000): Promise<void> =>
        new Promise((resolve) => {
          const t0 = Date.now()
          const tick = () => {
            if (document.querySelector(selector)) return resolve()
            if (Date.now() - t0 > timeoutMs) return resolve()
            requestAnimationFrame(tick)
          }
          tick()
        })

      // Steps "Blank" e "AI" só renderizam se o card de criar existir (não
      // existe quando o user já maxou o limite do plano).
      const hasCreateCard = !!document.querySelector('[data-tour="template-new"]')

      return [
        {
          target: '[data-tour="templates-section"]',
          title: "Three template types",
          content: "Initial outreach, follow-ups, and opened-but-no-reply.",
          placement: "top" as const,
        },
        ...(hasCreateCard ? [
          {
            target: '[data-tour="template-blank"]',
            title: "+ Blank",
            content: "Write your own template from scratch.",
            placement: "top" as const,
          },
          {
            target: '[data-tour="template-ai"]',
            title: "✨ AI",
            content: "Let AI draft it for you.",
            placement: "top" as const,
          },
        ] : []),
        {
          target: '[data-tour="template-name"]',
          title: "Blank · Name",
          content: "Internal label — recipients don't see it.",
          placement: "auto" as const,
          before: async () => {
            fireTour("templates:open-editor")
            await waitFor('[data-tour="template-name"]')
          },
        },
        {
          target: '[data-tour="template-subject"]',
          title: "Blank · Subject",
          content: "Inbox preview line. Supports placeholders.",
          placement: "auto" as const,
        },
        {
          target: '[data-tour="template-editor-body"]',
          title: "Blank · Body",
          content: "Write the pitch. Use ✨ Insert variable for placeholders.",
          placement: "auto" as const,
        },
        {
          target: '[data-tour="template-attachments"]',
          title: "Blank · Attachments",
          content: "Up to 5 files, 10MB total. Ride every email.",
          placement: "auto" as const,
        },
        {
          target: '[data-tour="template-save"]',
          title: "Blank · Save",
          content: "Available in the contact popup from now on.",
          placement: "auto" as const,
        },
        {
          target: '[data-tour="template-ai-controls"]',
          title: "AI · Personalize",
          content: "Tone, length, goal, language, format, emoji.",
          placement: "auto" as const,
          before: async () => {
            fireTour("templates:open-ai")
            await waitFor('[data-tour="template-ai-controls"]')
          },
        },
        {
          target: '[data-tour="template-ai-prompt"]',
          title: "AI · Describe",
          content: "Your niche, the brand vibe, and what you want.",
          placement: "auto" as const,
        },
        {
          target: '[data-tour="template-ai-generate"]',
          title: "AI · Generate",
          content: "AI fills the editor. Refine before saving.",
          placement: "auto" as const,
        },
      ]
    },
  },

  // ===== INBOX — tabs + search + quick filters + buckets =====
  {
    key: "inbox",
    path: "/inbox",
    buildSteps: (): Step[] => {
      // Aguarda o cabeçalho da busca estar visível antes de apontar o tour.
      const waitForVisible = (selector: string, timeoutMs = 3000): Promise<void> =>
        new Promise((resolve) => {
          const t0 = Date.now()
          const tick = () => {
            const el = document.querySelector(selector) as HTMLElement | null
            if (el && el.getBoundingClientRect().width > 0) return resolve()
            if (Date.now() - t0 > timeoutMs) return resolve()
            requestAnimationFrame(tick)
          }
          tick()
        })

      return [
        {
          target: '[data-tour="inbox-tabs"]',
          title: "Mailboxes",
          content: "Open the mailbox menu to switch between All, Favorites, Received, Sent, Archived, and Trash.",
        },
        {
          target: '[data-tour="inbox-filters"]',
          title: "Search",
          content: "Free text or from:domain.com to filter by sender.",
          before: async () => { await waitForVisible('[data-tour="inbox-filters"]') },
        },
        {
          target: '[data-tour="inbox-quickfilters"]',
          title: "Quick filters",
          content: "Set the date range and sort order, or combine quick filters like Unread, Attachments, and Cold.",
        },
        {
          target: '[data-tour="inbox-bucket"]',
          title: "Auto-bucketed",
          content: "Most actionable first: replied → opened → cold.",
          placement: "bottom" as const,
        },
      ]
    },
  },
]

/**
 * Tour engine — escolhe o tour baseado em location.pathname, dispara só se o
 * user precisar (toursCompleted[key] vazio + email verificado).
 */
export default function ProductTour() {
  const location = useLocation()
  const [run, setRun] = useState(false)
  const [steps, setSteps] = useState<Step[]>([])
  const [tour, setTour] = useState<TourSpec | null>(null)

  useEffect(() => {
    setRun(false)
    setSteps([])
    const spec = TOURS.find((t) => t.path === location.pathname)
    if (!spec) return setTour(null)
    setTour(spec)
    let canceled = false
    ;(async () => {
      try {
        const user: any = await fetchCurrentUser()
        if (canceled) return
        if (!user) return
        if (!user.emailVerified) return
        // O guia de primeiro pitch assume a experiência inicial inteira e
        // evita que outro tour apareça por cima dele.
        if (user.firstPitchTutorial === "pending") return
        // Para contas novas, o primeiro pitch substitui os tours gerais de
        // Home e Brands, mesmo depois de concluído ou pulado.
        if (user.firstPitchTutorial && (spec.key === "home" || spec.key === "brands")) return
        if (user.toursCompleted?.[spec.key]) return
        // canStart gate — evita disparar tour cujo target não vai existir
        // (ex: Templates quando o user já maxou o limite do plano).
        if (spec.canStart && !spec.canStart(user)) return

        const isMobile = window.matchMedia("(max-width: 1023px)").matches
        const sel = (key: string) =>
          isMobile ? `[data-tour-mobile="${key}"]` : `[data-tour-desktop="${key}"]`

        setSteps(spec.buildSteps(sel))
        // Delay garante que elementos da página já renderizaram
        setTimeout(() => !canceled && setRun(true), 400)
      } catch { /* silencioso */ }
    })()
    return () => { canceled = true }
  }, [location.pathname])

  function handleEvent(data: EventData) {
    const finished = data.status === STATUS.FINISHED || data.status === STATUS.SKIPPED
    if (finished && tour) {
      setRun(false)
      fireTour(`${tour.key}:end`)
      markTourComplete(tour.key).catch(() => {})
    }
  }

  if (!run || steps.length === 0) return null

  return (
    <>
      {/* O `styles.floater/tooltip.zIndex` do react-joyride v3 não vence o
          inline-style que a biblioteca aplica no wrapper Floater. Forçamos
          via CSS global com !important. Sem isso o tooltip do welcome
          (placement="center") fica atrás do overlay. */}
      <style>{`
        #react-joyride-portal,
        #react-joyride-portal > div,
        .__floater,
        .__floater__body { z-index: 10003 !important; }
      `}</style>
      <Joyride
        steps={steps}
        run={run}
        continuous
        onEvent={handleEvent}
        tooltipComponent={WeCollablyTooltip}
        // v3 mudou: comportamento (botões, click no overlay, beacon, progress)
        // foi todo pra `options`. Top-level só tem continuous/onEvent/etc.
        options={{
          skipBeacon: true,
          overlayColor: "rgba(15, 23, 42, 0.7)",
          // Bottom nav mobile usa z-[200], "More" popover z-[201].
          // Subimos pra cobrir tudo. Veja `<style>` acima — esses valores
          // são reforçados com !important nos wrappers do floater.
          zIndex: 10000,
          spotlightRadius: 16,
          // Tempo que joyride espera o target aparecer no DOM antes de
          // pular o step. Default é 1s — pouco quando o step precisa de um
          // popup que monta em re-render (tour da Brands, step contact-*).
          targetWaitTimeout: 5000,
          // Botões visíveis no tooltip — sem 'close' (sem X), só Back/Next/Skip.
          buttons: ["back", "primary", "skip"],
          // Click no overlay (área escura) não fecha o tour.
          overlayClickAction: false,
        }}
        // Floating UI config — flip eagerly e shift sempre que tooltip
        // vazaria do viewport (crítico no mobile com modais grandes onde
        // pouco espaço sobra fora do target).
        floatingOptions={{
          flipOptions: {
            padding: 12,
            fallbackPlacements: ["top", "bottom", "right", "left"],
            // crossAxis evita flip "lateral" indesejado em telas estreitas
            crossAxis: true,
          },
          shiftOptions: {
            // Empurra o tooltip pra dentro do viewport quando flip não basta.
            // Padding 12 garante 12px de buffer das bordas.
            padding: 12,
          },
        }}
        styles={{
          // spotlight é SVGAttributes (não CSSProperties) — zIndex em SVG é
          // tratado pelo nosso CSS `<style>` injetado acima via !important.
          overlay: { zIndex: 10000 },
          floater: { zIndex: 10002 },
          tooltip: { zIndex: 10002 },
        }}
      />
    </>
  )
}

/**
 * Tooltip custom no design WeCollably:
 *   - Card branco rounded-3xl + shadow forte
 *   - Badge gradient navy com label do passo
 *   - Skip text-only à esquerda, Back text-only no meio, Next/Got it gradient à direita
 *   - Progress dots embaixo
 */
function WeCollablyTooltip({
  index, size, step, backProps, skipProps, primaryProps, tooltipProps, isLastStep,
}: TooltipRenderProps) {
  const isFirst = index === 0
  // Quando o primeiro passo for "Welcome" (Home tour), mostramos "WELCOME"
  // em vez de "Step 1 of N" — fica menos burocrático no abre.
  const isWelcome = isFirst && step.title === "Welcome to WeCollably"
  return (
    <div
      {...tooltipProps}
      // max-h + max-w mantêm o tooltip dentro do viewport mesmo com modais
      // ocupando boa parte da tela. No mobile usamos calc(100vw-2rem) =
      // viewport width - 32px de buffer total. max-h(60svh) deixa metade
      // da tela livre pro spotlight e pra o flip middleware achar onde caber.
      className="bg-white rounded-3xl shadow-2xl p-4 sm:p-5 max-w-[340px] w-[calc(100vw-2rem)] max-h-[60svh] sm:max-h-[calc(100svh_-_2rem)] flex flex-col gap-3 sm:gap-4 overflow-hidden"
    >
      <div className="shrink-0 flex items-center justify-between gap-3">
        <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-white px-2.5 py-1 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1]">
          <Sparkles size={11} /> {isWelcome ? "Welcome" : `Step ${index + 1} of ${size}`}
        </span>
        <button
          {...skipProps}
          className="text-[11px] font-semibold text-[#98a2b3] hover:text-[#64748b] transition"
        >
          Skip
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-1.5">
        {step.title && (
          <h3 className="text-base font-bold text-[#2f2b54] leading-tight">{step.title}</h3>
        )}
        <p className="text-[13px] text-[#64748b] leading-relaxed">{step.content as React.ReactNode}</p>
      </div>

      <div className="shrink-0 flex items-center justify-center gap-1.5">
        {Array.from({ length: size }, (_, i) => (
          <span
            key={i}
            className={`h-1.5 rounded-full transition-all ${
              i === index
                ? "w-6 bg-gradient-to-r from-[#bf2d99] to-[#5e51a8]"
                : i < index
                  ? "w-1.5 bg-[#5e51a8]"
                  : "w-1.5 bg-[#e6e8ec]"
            }`}
          />
        ))}
      </div>

      <div className="shrink-0 flex items-center justify-between gap-2 pt-1">
        {index > 0 ? (
          <button
            {...backProps}
            className="text-xs font-semibold text-[#64748b] hover:text-[#2f2b54] px-2 py-2 transition"
          >
            Back
          </button>
        ) : (
          <span />
        )}
        <button
          {...primaryProps}
          className="inline-flex items-center gap-1.5 text-xs font-bold text-white px-4 py-2.5 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] hover:opacity-90 transition"
        >
          {isLastStep ? "Got it" : isWelcome ? "Let's go" : "Next"}
          <ArrowRight size={13} />
        </button>
      </div>
    </div>
  )
}
