import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useLocation, useNavigate } from "react-router-dom"
import { ArrowRight, Loader2, PartyPopper, Sparkles } from "lucide-react"
import { fetchCurrentUser, updateFirstPitchTutorial } from "../lib/api"

type GuideStep = "home" | "brandIntro" | "brandContact" | "recipient" | "ai" | "aiPanel" | "aiGoal" | "aiGenerate" | "generating" | "send" | "sent"
type GuideProgress = { step: GuideStep }
type TargetRect = { left: number; top: number; width: number; height: number }
type CardPosition = { left: number; top: number }

const STORAGE_PREFIX = "wecollably.firstPitchGuide:"

const STEP_COPY: Record<GuideStep, { title: string; message: string }> = {
  home: { title: "Let's send your first pitch", message: "I'll guide you through a few quick steps. Click Brands in the menu to find a company to pitch." },
  brandIntro: { title: "This is a brand", message: "This card shows the brand and its available contact details. When you're ready, click Next and I'll point out how to start your pitch." },
  brandContact: { title: "Open the pitch form", message: "Click Contact on this brand to choose its email recipient." },
  recipient: { title: "Choose who to contact", message: "Select one available email. Then we'll create a personalized pitch with AI." },
  ai: { title: "Let's draft it with AI", message: "Tap AI generate. You can adjust the goal, tone, language and other options before creating your draft." },
  aiPanel: { title: "AI writing settings", message: "Here you can adjust the goal, tone, length, language, format and emoji. Click Next when you're ready to generate your draft." },
  aiGoal: { title: "Give the AI a direction", message: "Choose a goal such as Free product, or write a few details. Then generate your draft." },
  aiGenerate: { title: "Generate your draft", message: "Tap Generate. You can review and edit the subject and message before sending." },
  generating: { title: "Writing your pitch", message: "The AI is preparing a personalized draft using this brand's context. This can take a little while; the tutorial will continue automatically when the draft is ready." },
  send: { title: "Review and send", message: "Check the subject and message. When you're ready, send your first pitch." },
  sent: { title: "Your first pitch is on its way!", message: "You just took the first step toward a brand partnership. Your message is on its way, and replies will appear in your Inbox." },
}

const CONFETTI_COLORS = ["#ffd166", "#ff8b45", "#ee5bb7", "#8b5cf6", "#5ec9a8"]
const CONFETTI_PIECES = Array.from({ length: 36 }, (_, index) => ({
  left: `${(index * 43 + 7) % 100}%`,
  delay: `${(index % 9) * 0.12}s`,
  duration: `${3.2 + (index % 5) * 0.28}s`,
  width: `${6 + (index % 3) * 2}px`,
  height: `${9 + (index % 4) * 2}px`,
  color: CONFETTI_COLORS[index % CONFETTI_COLORS.length],
}))

function readProgress(userId: string): GuideProgress | null {
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${userId}`)
    if (!raw) return null
    const value = JSON.parse(raw)
    const validSteps: GuideStep[] = ["home", "brandIntro", "brandContact", "recipient", "ai", "aiPanel", "aiGoal", "aiGenerate", "generating", "send", "sent"]
    if (!validSteps.includes(value?.step)) return null
    // A generation request cannot survive a refresh; return to the last
    // actionable step so the creator can retry.
    return { step: value.step === "generating" ? "aiGenerate" : value.step }
  } catch {
    return null
  }
}

function targetSelector(step: GuideStep, mobile: boolean): string | null {
  switch (step) {
    case "home": return mobile ? '[data-tour-mobile="nav-brands"]' : '[data-tour-desktop="nav-brands"]'
    case "brandIntro": return '[data-first-pitch-brand-card]'
    case "brandContact": return '[data-first-pitch-contact]'
    case "recipient": return '[data-first-pitch-recipient]'
    case "ai": return '[data-first-pitch-ai-toggle]'
    case "aiPanel": return '[data-first-pitch-ai-panel]'
    case "aiGoal": return '[data-first-pitch-ai-panel]'
    case "aiGenerate": return '[data-first-pitch-ai-generate]'
    case "send": return '[data-tour="contact-send"]'
    case "sent": return null
    default: return null
  }
}

function routeForStep(step: GuideStep, pathname: string): boolean {
  if (step === "home") return pathname === "/HomeCreator"
  if (step === "sent") return pathname === "/brands" || pathname === "/inbox"
  if (["brandIntro", "brandContact", "recipient", "ai", "aiPanel", "aiGoal", "aiGenerate", "generating", "send"].includes(step)) return pathname === "/brands"
  return false
}

export default function FirstPitchGuide() {
  const location = useLocation()
  const navigate = useNavigate()
  const cardRef = useRef<HTMLDivElement | null>(null)
  const stepRef = useRef<GuideStep | null>(null)
  const aiReadyRef = useRef(false)
  const [userId, setUserId] = useState<string | null>(null)
  const [step, setStepState] = useState<GuideStep | null>(null)
  const [targetRect, setTargetRect] = useState<TargetRect | null>(null)
  const [cardPosition, setCardPosition] = useState<CardPosition | null>(null)
  const [viewport, setViewport] = useState({ width: window.innerWidth, height: window.innerHeight })
  const [busy, setBusy] = useState(false)
  const [saveError, setSaveError] = useState("")

  useEffect(() => {
    const updateViewport = () => setViewport({ width: window.innerWidth, height: window.innerHeight })
    window.addEventListener("resize", updateViewport)
    return () => window.removeEventListener("resize", updateViewport)
  }, [])

  const mobile = viewport.width < 1024
  const selector = useMemo(() => step ? targetSelector(step, mobile) : null, [step, mobile])
  const visible = !!step && routeForStep(step, location.pathname)

  const setStep = useCallback((next: GuideStep) => {
    stepRef.current = next
    setStepState(next)
    try { sessionStorage.setItem("wecollably.firstPitchStep", next) } catch {}
    if (userId) {
      try { localStorage.setItem(`${STORAGE_PREFIX}${userId}`, JSON.stringify({ step: next })) } catch {}
    }
    setSaveError("")
  }, [userId])

  useEffect(() => {
    let alive = true
    const load = async () => {
      try {
        const user: any = await fetchCurrentUser({ globalLoading: false, timeoutMs: 15_000 })
        if (!alive || !user) return
        setUserId(String(user.id || user._id || ""))
        if (!user.emailVerified || user.firstPitchTutorial !== "pending") return

        const id = String(user.id || user._id || "")
        const saved = id ? readProgress(id) : null
        const nextStep = saved?.step || "home"
        if (nextStep === "aiPanel") {
          try { aiReadyRef.current = sessionStorage.getItem("wecollably.firstPitchAiReady") === "true" } catch { aiReadyRef.current = false }
        }
        stepRef.current = nextStep
        setStepState(nextStep)
        try { sessionStorage.setItem("wecollably.firstPitchStep", nextStep) } catch {}
        if (nextStep === "sent" && location.pathname !== "/brands" && location.pathname !== "/inbox") {
          navigate("/brands", { replace: true })
        } else if (["brandIntro", "brandContact", "recipient", "ai", "aiPanel", "aiGoal", "aiGenerate", "generating", "send"].includes(nextStep) && location.pathname !== "/brands") {
          navigate("/brands", { replace: true })
        }
      } catch {
        // O tutorial pode tentar novamente na próxima navegação/foco.
      }
    }
    load()
    return () => { alive = false }
  }, [location.pathname, navigate])

  useEffect(() => {
    const refresh = () => {
      void fetchCurrentUser({ globalLoading: false, timeoutMs: 15_000 }).then((user: any) => {
        if (!user?.emailVerified || user?.firstPitchTutorial !== "pending") return
        const id = String(user.id || user._id || "")
        if (!id) return
        setUserId(id)
        const nextStep = readProgress(id)?.step || "home"
        stepRef.current = nextStep
        setStepState(nextStep)
        try { sessionStorage.setItem("wecollably.firstPitchStep", nextStep) } catch {}
      }).catch(() => {})
    }
    window.addEventListener("focus", refresh)
    return () => window.removeEventListener("focus", refresh)
  }, [])

  // If a user follows the highlighted menu item manually, advance with the route.
  useEffect(() => {
    if (step === "home" && location.pathname === "/brands") setStep("brandIntro")
    if (step === "brandIntro" && location.pathname === "/HomeCreator") setStep("home")
  }, [location.pathname, setStep, step])

  // Keep the spotlight attached to its target while the page or modal scrolls.
  useEffect(() => {
    if (!visible || !selector) {
      setTargetRect(null)
      return
    }

    let target: HTMLElement | null = null
    let tries = 0
    let scrollIntoViewDone = false
    const update = () => {
      const next = document.querySelector(selector) as HTMLElement | null
      if (next && next.getBoundingClientRect().width > 0 && next.getBoundingClientRect().height > 0) {
        target = next
        if (!scrollIntoViewDone && step !== "home" && step !== "sent") {
          next.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" })
          scrollIntoViewDone = true
        }
        const rect = next.getBoundingClientRect()
        setTargetRect({ left: rect.left, top: rect.top, width: rect.width, height: rect.height })
      } else if (tries++ > 24) {
        setTargetRect(null)
      }
    }
    update()
    const interval = window.setInterval(update, 200)
    const onMove = () => {
      if (!target?.isConnected) return update()
      const rect = target.getBoundingClientRect()
      setTargetRect({ left: rect.left, top: rect.top, width: rect.width, height: rect.height })
    }
    window.addEventListener("resize", onMove)
    window.addEventListener("scroll", onMove, true)
    return () => {
      window.clearInterval(interval)
      window.removeEventListener("resize", onMove)
      window.removeEventListener("scroll", onMove, true)
    }
  }, [selector, step, visible])

  // Place the chat bubble on the side of the spotlight with the most room.
  useEffect(() => {
    if (!visible || !targetRect || !cardRef.current) {
      setCardPosition(null)
      return
    }
    const card = cardRef.current
    const cardRect = card.getBoundingClientRect()
    const gap = 14
    const margin = 12
    const maxLeft = Math.max(margin, window.innerWidth - cardRect.width - margin)
    if (step === "brandIntro" && !mobile) {
      const rightSpace = window.innerWidth - (targetRect.left + targetRect.width + gap)
      const leftSpace = targetRect.left - gap
      const canPlaceRight = rightSpace >= cardRect.width + margin
      const canPlaceLeft = leftSpace >= cardRect.width + margin
      if (canPlaceRight || canPlaceLeft) {
        const left = canPlaceRight
          ? targetRect.left + targetRect.width + gap
          : targetRect.left - cardRect.width - gap
        const top = Math.max(margin, Math.min(window.innerHeight - cardRect.height - margin, targetRect.top))
        setCardPosition({ left: Math.max(margin, Math.min(maxLeft, left)), top })
        return
      }
    }
    let left = targetRect.left + targetRect.width / 2 - cardRect.width / 2
    left = Math.max(margin, Math.min(maxLeft, left))
    const below = targetRect.top + targetRect.height + gap
    const above = targetRect.top - cardRect.height - gap
    const top = below + cardRect.height <= window.innerHeight - margin
      ? below
      : above >= margin
        ? above
        : Math.max(margin, Math.min(window.innerHeight - cardRect.height - margin, below))
    setCardPosition({ left, top })
  }, [step, targetRect, visible, viewport])

  useEffect(() => {
    const listen = (name: string, handler: (event: CustomEvent<any>) => void) => {
      const fn = (event: Event) => handler(event as CustomEvent<any>)
      window.addEventListener(name, fn)
      return () => window.removeEventListener(name, fn)
    }
    const cleanup = [
      listen("first-pitch:contact-opened", (event) => {
        if (stepRef.current !== "brandContact") return
        const brandId = String(event.detail?.brandId || "")
        if (brandId) sessionStorage.setItem("wecollably.firstPitchBrand", brandId)
        setStep("recipient")
      }),
      listen("first-pitch:contact-closed", () => {
        if (["recipient", "ai", "aiPanel", "aiGoal", "aiGenerate", "generating", "send"].includes(stepRef.current || "")) {
          sessionStorage.removeItem("wecollably.firstPitchBrand")
          sessionStorage.removeItem("wecollably.firstPitchAiReady")
          setStep("brandIntro")
        }
      }),
      listen("first-pitch:recipient-selected", () => { if (stepRef.current === "recipient") setStep("ai") }),
      listen("first-pitch:ai-opened", (event) => {
        if (stepRef.current === "ai") {
          aiReadyRef.current = !!event.detail?.ready
          sessionStorage.setItem("wecollably.firstPitchAiReady", String(aiReadyRef.current))
          setStep("aiPanel")
        }
      }),
      listen("first-pitch:ai-input-ready", () => {
        if (stepRef.current === "aiPanel") {
          aiReadyRef.current = true
          sessionStorage.setItem("wecollably.firstPitchAiReady", "true")
          return
        }
        if (stepRef.current === "aiGoal") setStep("aiGenerate")
      }),
      listen("first-pitch:ai-closed", () => {
        if (["aiPanel", "aiGoal", "aiGenerate"].includes(stepRef.current || "")) {
          aiReadyRef.current = false
          sessionStorage.removeItem("wecollably.firstPitchAiReady")
          setStep("ai")
        }
      }),
      listen("first-pitch:ai-started", () => { if (stepRef.current === "aiGenerate") setStep("generating") }),
      listen("first-pitch:ai-finished", () => { if (stepRef.current === "generating") setStep("send") }),
      listen("first-pitch:ai-failed", () => { if (stepRef.current === "generating") setStep("aiGenerate") }),
      listen("first-pitch:sent", () => {
        if (stepRef.current !== "send") return
        setStep("sent")
      }),
    ]
    return () => cleanup.forEach(dispose => dispose())
  }, [navigate, setStep])

  async function finish(status: "completed" | "skipped"): Promise<boolean> {
    if (busy) return false
    setBusy(true)
    setSaveError("")
    try {
      await updateFirstPitchTutorial(status)
      if (userId) localStorage.removeItem(`${STORAGE_PREFIX}${userId}`)
      sessionStorage.removeItem("wecollably.firstPitchBrand")
      sessionStorage.removeItem("wecollably.firstPitchAiReady")
      sessionStorage.removeItem("wecollably.firstPitchStep")
      stepRef.current = null
      setStepState(null)
      if (step === "sent") window.dispatchEvent(new Event("first-pitch:finish"))
      return true
    } catch (error: any) {
      setSaveError(error?.message || "Could not save your tutorial progress. Please try again.")
      return false
    } finally {
      setBusy(false)
    }
  }

  function nextStep() {
    if (step === "brandIntro") setStep("brandContact")
    if (step === "aiPanel") setStep(aiReadyRef.current ? "aiGenerate" : "aiGoal")
  }

  async function viewSentEmail() {
    const completed = await finish("completed")
    if (completed) navigate("/inbox?firstPitch=sent", { replace: true })
  }

  const blockPointer = (event: React.SyntheticEvent<HTMLDivElement>) => {
    // Keep touch scrolling available while the tutorial is open; the click is
    // still captured by the shield and cannot reach the app underneath.
    if (event.type === "click" || (event.nativeEvent as PointerEvent).pointerType !== "touch") {
      event.preventDefault()
    }
    event.stopPropagation()
  }

  if (!visible || !step || (!targetRect && step !== "sent" && step !== "generating")) return null

  if (step === "generating") {
    return (
      <>
        <div aria-hidden="true" onPointerDown={blockPointer} onClick={blockPointer} className="fixed inset-0 bg-transparent" style={{ zIndex: 10019 }} />
        <div aria-hidden="true" className="fixed inset-0 bg-[#211e39]/55 backdrop-blur-[3px] pointer-events-none" style={{ zIndex: 10020 }} />
        <div className="fixed inset-0 z-[10022] flex items-center justify-center p-4 pointer-events-none">
          <div role="dialog" aria-modal="true" aria-live="polite" aria-label="AI is generating your pitch" className="pointer-events-auto w-full max-w-[420px] rounded-3xl border border-[#e9e3ff] bg-white p-6 text-center shadow-2xl shadow-[#2f2b54]/30 sm:p-8">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl gradient-brand text-white shadow-lg shadow-[#8b5cf6]/20">
              <Loader2 size={30} className="animate-spin" />
            </div>
            <p className="mt-5 text-[10px] font-extrabold uppercase tracking-[0.18em] text-[#8b5cf6]">AI is working</p>
            <h2 className="mt-2 text-xl font-bold text-[#2f2b54]">{STEP_COPY.generating.title}</h2>
            <p className="mt-2 text-sm leading-relaxed text-[#64748b]">{STEP_COPY.generating.message}</p>
            <div className="mx-auto mt-5 h-1.5 w-full max-w-[240px] overflow-hidden rounded-full bg-[#eeeafb]">
              <div className="first-pitch-progress h-full w-1/3 rounded-full gradient-brand" />
            </div>
            <p className="mt-3 text-[11px] font-medium text-[#98a2b3]">Please wait — you don’t need to click anything.</p>
          </div>
        </div>
        <style>{`@keyframes first-pitch-progress { 0% { transform: translateX(-110%); } 100% { transform: translateX(340%); } } .first-pitch-progress { animation: first-pitch-progress 1.5s ease-in-out infinite; } @media (prefers-reduced-motion: reduce) { .animate-spin, .first-pitch-progress { animation: none !important; } }`}</style>
      </>
    )
  }

  if (step === "sent") {
    return (
      <>
        <div aria-hidden="true" onPointerDown={blockPointer} onClick={blockPointer} className="fixed inset-0 bg-transparent" style={{ zIndex: 10019 }} />
        <div aria-hidden="true" className="fixed inset-0 bg-[#211e39]/45 backdrop-blur-[2px] pointer-events-none" style={{ zIndex: 10020 }} />
        <div aria-hidden="true" className="fixed inset-0 overflow-hidden pointer-events-none" style={{ zIndex: 10021 }}>
          {CONFETTI_PIECES.map((piece, index) => (
            <span key={index} className="first-pitch-confetti" style={{ left: piece.left, animationDelay: piece.delay, animationDuration: piece.duration, width: piece.width, height: piece.height, backgroundColor: piece.color }} />
          ))}
        </div>
        <div className="fixed inset-0 z-[10022] flex items-center justify-center p-4 pointer-events-none">
          <div role="dialog" aria-modal="true" aria-live="polite" aria-label="First pitch sent" className="pointer-events-auto relative w-full max-w-[460px] overflow-hidden rounded-3xl border border-white/80 bg-white p-6 text-center shadow-2xl shadow-[#2f2b54]/30 sm:p-8">
            <div className="absolute inset-x-0 top-0 h-1.5 gradient-brand" />
            <div className="mx-auto flex h-[72px] w-[72px] items-center justify-center rounded-[24px] gradient-brand text-white shadow-lg shadow-[#8b5cf6]/25">
              <PartyPopper size={34} />
            </div>
            <p className="mt-5 inline-flex items-center rounded-full bg-[#f5f0ff] px-3 py-1 text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#7055c7]">First pitch sent</p>
            <h2 className="mt-3 text-2xl font-extrabold tracking-tight text-[#2f2b54]">{STEP_COPY.sent.title}</h2>
            <p className="mx-auto mt-2 max-w-[360px] text-sm leading-relaxed text-[#64748b]">{STEP_COPY.sent.message}</p>
            {saveError && <p role="alert" className="mt-3 text-xs font-medium text-red-600">{saveError}</p>}
            <div className="mt-6 flex flex-col-reverse items-stretch justify-center gap-2 sm:flex-row sm:items-center">
              <button type="button" onClick={() => void finish("completed")} disabled={busy} className="h-11 rounded-full border border-[#e6e8ec] px-5 text-sm font-bold text-[#64748b] transition hover:bg-[#f8f9fb] disabled:opacity-50">
                {busy ? "Saving…" : "Finish tutorial"}
              </button>
              <button type="button" onClick={() => void viewSentEmail()} disabled={busy} className="inline-flex h-11 items-center justify-center gap-2 rounded-full gradient-brand px-5 text-sm font-bold text-white shadow-md transition hover:opacity-90 disabled:opacity-50">
                View sent email <ArrowRight size={16} />
              </button>
            </div>
          </div>
        </div>
        <style>{`@keyframes first-pitch-confetti { 0% { transform: translateY(-12vh) rotate(0deg); opacity: 0; } 10% { opacity: .95; } 100% { transform: translateY(110vh) rotate(720deg); opacity: 0; } } .first-pitch-confetti { position: absolute; top: -2vh; border-radius: 2px; animation-name: first-pitch-confetti; animation-timing-function: cubic-bezier(.2,.7,.4,1); animation-fill-mode: both; } @media (prefers-reduced-motion: reduce) { .first-pitch-confetti { animation: none !important; opacity: .45; } }`}</style>
      </>
    )
  }

  const copy = STEP_COPY[step]
  const cardTopStyle = cardPosition
    ? { left: cardPosition.left, top: cardPosition.top }
    : undefined
  const viewportWidth = window.innerWidth
  const viewportHeight = window.innerHeight
  const holeLeft = targetRect ? Math.max(0, targetRect.left - 7) : 0
  const holeTop = targetRect ? Math.max(0, targetRect.top - 7) : 0
  const holeRight = targetRect ? Math.min(viewportWidth, targetRect.left + targetRect.width + 7) : 0
  const holeBottom = targetRect ? Math.min(viewportHeight, targetRect.top + targetRect.height + 7) : 0
  return (
    <>
      {targetRect && <>
        <div aria-hidden="true" onPointerDown={blockPointer} onClick={blockPointer} className="fixed bg-transparent" style={{ zIndex: 10019, left: 0, top: 0, width: viewportWidth, height: holeTop }} />
        <div aria-hidden="true" onPointerDown={blockPointer} onClick={blockPointer} className="fixed bg-transparent" style={{ zIndex: 10019, left: 0, top: holeTop, width: holeLeft, height: holeBottom - holeTop }} />
        <div aria-hidden="true" onPointerDown={blockPointer} onClick={blockPointer} className="fixed bg-transparent" style={{ zIndex: 10019, left: holeRight, top: holeTop, width: viewportWidth - holeRight, height: holeBottom - holeTop }} />
        <div aria-hidden="true" onPointerDown={blockPointer} onClick={blockPointer} className="fixed bg-transparent" style={{ zIndex: 10019, left: 0, top: holeBottom, width: viewportWidth, height: viewportHeight - holeBottom }} />
      </>}
      {targetRect && <svg
        aria-hidden="true"
        className="fixed inset-0 pointer-events-none"
        style={{ zIndex: 10020, width: "100vw", height: "100vh" }}
        viewBox={`0 0 ${viewportWidth} ${viewportHeight}`}
        preserveAspectRatio="none"
      >
        <defs>
          <mask id="first-pitch-spotlight-mask" maskUnits="userSpaceOnUse">
            <rect x="0" y="0" width={viewportWidth} height={viewportHeight} fill="white" />
            <rect
              x={Math.max(0, targetRect.left - 7)}
              y={Math.max(0, targetRect.top - 7)}
              width={Math.min(viewportWidth, targetRect.width + 14)}
              height={Math.min(viewportHeight, targetRect.height + 14)}
              rx="14"
              fill="black"
            />
          </mask>
        </defs>
        <rect x="0" y="0" width={viewportWidth} height={viewportHeight} fill="#101322" fillOpacity="0.40" mask="url(#first-pitch-spotlight-mask)" />
      </svg>}
      {targetRect && <div
        aria-hidden="true"
        className="fixed pointer-events-none rounded-2xl border-2 border-white shadow-[0_0_0_5px_rgba(191,45,153,0.45),0_0_32px_rgba(255,255,255,0.55)]"
        style={{
          zIndex: 10021,
          left: targetRect.left - 7,
          top: targetRect.top - 7,
          width: targetRect.width + 14,
          height: targetRect.height + 14,
        }}
      />}
      {targetRect && (step === "brandIntro" || step === "aiPanel") && <div
        aria-hidden="true"
        onPointerDown={blockPointer}
        onClick={blockPointer}
        className="fixed bg-transparent"
        style={{ zIndex: 10021, left: targetRect.left, top: targetRect.top, width: targetRect.width, height: targetRect.height }}
      />}
      <div
        ref={cardRef}
        role="dialog"
        aria-live="polite"
        aria-label="First pitch tutorial"
        className="fixed z-[10022] w-[min(360px,calc(100vw-24px))] rounded-2xl border border-[#e9e3ff] bg-white p-4 shadow-2xl shadow-[#2f2b54]/25"
        style={cardTopStyle || { left: "50%", top: "50%", transform: "translate(-50%, -50%)" }}
      >
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl gradient-brand text-white shadow-sm">
            <Sparkles size={17} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <h2 className="text-sm font-bold leading-snug text-[#2f2b54]">{copy.title}</h2>
              <button
                type="button"
                onClick={() => void finish("skipped")}
                disabled={busy}
                className="shrink-0 text-[10px] font-semibold text-[#98a2b3] transition hover:text-[#5e51a8] disabled:opacity-50"
              >
                Skip
              </button>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-[#64748b]">{copy.message}</p>
            {saveError && <p role="alert" className="mt-2 text-[11px] font-medium text-red-600">{saveError}</p>}
            {(step === "brandIntro" || step === "aiPanel") && (
              <button type="button" onClick={nextStep} className="mt-3 inline-flex h-9 items-center justify-center rounded-full gradient-brand px-4 text-xs font-bold text-white transition hover:opacity-90">
                Next
              </button>
            )}
          </div>
        </div>
      </div>
    </>
  )
}
