import { Sparkles } from "lucide-react"

/**
 * Overlays decorativos animados pros tier de plano. Compartilhados entre o
 * PlanWelcomePopup (admin/Stripe upgrade) e os cards de pricing da landing.
 *
 * Keyframes (plan-shimmer, plan-drift, plan-float-up, plan-pulse-glow) vivem
 * em index.css pra serem reusados sem duplicação.
 */

/** Spotlight drift pro Pro — luz radial semi-transparente que desliza
 *  diagonal por cima do gradient. Camada propositadamente MAIOR que o
 *  container (-30% em cada lado) pra translação não expor bordas. */
export function DriftingSpotlight() {
  return (
    <div className="absolute inset-0 pointer-events-none overflow-hidden">
      <div
        className="absolute"
        style={{
          left:   "-30%",
          right:  "-30%",
          top:    "-30%",
          bottom: "-30%",
          background: "radial-gradient(ellipse 55% 80% at 50% 50%, rgba(255,255,255,0.22), transparent 70%)",
          animation: "plan-drift 8s ease-in-out infinite",
        }}
      />
    </div>
  )
}

/** Pontinhos flutuantes pro Plus — 5 bolinhas brancas semi-transparentes
 *  subindo/sumindo, mais discretas que os sparkles do Max. */
export function FloatingDots() {
  const items = [
    { left: "12%", top: "70%", size: 4, delay: "0s",   dur: "5.5s", opacity: 0.7 },
    { left: "25%", top: "30%", size: 3, delay: "1.2s", dur: "6.0s", opacity: 0.5 },
    { left: "45%", top: "80%", size: 5, delay: "0.6s", dur: "4.8s", opacity: 0.6 },
    { left: "62%", top: "25%", size: 4, delay: "2.0s", dur: "5.2s", opacity: 0.7 },
    { left: "82%", top: "60%", size: 6, delay: "0.3s", dur: "5.6s", opacity: 0.55 },
  ]
  return (
    <div className="absolute inset-0 pointer-events-none overflow-hidden">
      {/* Glow radial duplo de fundo */}
      <div className="absolute inset-0 opacity-30" style={{
        background: "radial-gradient(circle at 30% 20%, #f3bf3f 0%, transparent 40%), radial-gradient(circle at 80% 80%, #e87428 0%, transparent 45%)",
      }} />
      {items.map((it, i) => (
        <span
          key={i}
          className="absolute rounded-full bg-white"
          style={{
            left: it.left,
            top:  it.top,
            width:  it.size,
            height: it.size,
            opacity: it.opacity,
            animation: `plan-float-up ${it.dur} ${it.delay} ease-in-out infinite`,
            boxShadow: "0 0 8px rgba(255,255,255,0.6)",
          }}
        />
      ))}
    </div>
  )
}

/** Sparkles flutuantes pro Max — 6 ícones Sparkles em posições random subindo
 *  + fade out. Cada um com delay/duração próprios pra parecer aleatório.
 *  Glow radial decorativo de fundo. */
export function FloatingSparkles() {
  const items = [
    { left: "8%",  top: "70%", size: 12, delay: "0s",   dur: "3.8s" },
    { left: "20%", top: "30%", size: 14, delay: "0.6s", dur: "4.4s" },
    { left: "35%", top: "85%", size: 10, delay: "1.2s", dur: "3.2s" },
    { left: "55%", top: "20%", size: 12, delay: "0.3s", dur: "4.6s" },
    { left: "72%", top: "65%", size: 16, delay: "1.8s", dur: "3.6s" },
    { left: "88%", top: "40%", size: 10, delay: "0.9s", dur: "4.0s" },
  ]
  return (
    <div className="absolute inset-0 pointer-events-none overflow-hidden">
      <div className="absolute inset-0 opacity-40" style={{
        background: "radial-gradient(circle at 25% 25%, #f3bf3f 0%, transparent 35%), radial-gradient(circle at 75% 75%, #bf2d99 0%, transparent 40%)",
      }} />
      {items.map((it, i) => (
        <Sparkles
          key={i}
          size={it.size}
          className="absolute text-amber-200 drop-shadow-[0_0_4px_rgba(255,255,255,0.8)]"
          style={{
            left: it.left,
            top:  it.top,
            animation: `plan-float-up ${it.dur} ${it.delay} ease-in-out infinite`,
          }}
        />
      ))}
    </div>
  )
}

/** Small drifting dots for the Aurora banner; Spotlight uses shooting stars instead. */
export function FloatingTalentParticles() {
  const dots = [
    { left: "6%", top: "72%", size: 4, delay: "0.8s", dur: "5.2s", opacity: 0.7 },
    { left: "22%", top: "52%", size: 3, delay: "2.2s", dur: "4.8s", opacity: 0.6 },
    { left: "43%", top: "78%", size: 5, delay: "1.1s", dur: "5.6s", opacity: 0.65 },
    { left: "64%", top: "26%", size: 3, delay: "0.3s", dur: "4.9s", opacity: 0.65 },
    { left: "82%", top: "61%", size: 4, delay: "1.8s", dur: "5.4s", opacity: 0.6 },
    { left: "96%", top: "34%", size: 3, delay: "2.6s", dur: "5.1s", opacity: 0.68 },
  ]
  return (
    <div aria-hidden="true" className="talent-banner-particles absolute inset-0 z-[1] pointer-events-none overflow-hidden">
      {dots.map((item, index) => (
        <span
          key={`dot-${index}`}
          className="absolute rounded-full bg-white"
          style={{
            left: item.left,
            top: item.top,
            width: item.size,
            height: item.size,
            opacity: item.opacity,
            animation: `plan-float-up ${item.dur} ${item.delay} ease-in-out infinite`,
            boxShadow: "0 0 7px rgba(255,255,255,.7)",
          }}
        />
      ))}
    </div>
  )
}

/** Shooting versions of the Spotlight banner's own four-point star symbol. */
export function TalentSpotlightShootingStars() {
  const stars = ["one", "two", "three", "four", "five", "six", "seven", "eight"]
  return (
    <div aria-hidden="true" className="talent-spotlight-shooting-stars absolute inset-0 z-[1] pointer-events-none overflow-hidden">
      {stars.map((star) => (
        <span key={star} className={`talent-shooting-star talent-shooting-star--${star}`}>
          <span className="talent-shooting-star__tail" />
          <svg viewBox="0 0 24 24" className="relative z-[1] h-full w-full overflow-visible">
            <path d="M12 0 16.2 7.8 24 12l-7.8 4.2L12 24l-4.2-7.8L0 12l7.8-4.2Z" fill="currentColor" />
          </svg>
        </span>
      ))}
    </div>
  )
}
