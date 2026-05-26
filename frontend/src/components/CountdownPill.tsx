import { useEffect, useState } from "react"
import { Clock } from "lucide-react"

/**
 * Mostra contagem regressiva pra `targetISO`. Atualiza:
 *  - a cada 1s quando faltam <60s
 *  - a cada 60s quando faltam >=60s (poupa render)
 * Quando zera, chama `onExpire` e some.
 */
export default function CountdownPill({
  targetISO, className = "", onExpire,
}: {
  targetISO: string | null | undefined
  className?: string
  onExpire?: () => void
}) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (!targetISO) return
    const target = new Date(targetISO).getTime()
    const remaining = target - Date.now()
    if (remaining <= 0) { onExpire?.(); return }
    const tickMs = remaining < 60_000 ? 1_000 : 60_000
    const id = setInterval(() => setNow(Date.now()), tickMs)
    return () => clearInterval(id)
  }, [targetISO, onExpire])

  if (!targetISO) return null
  const remaining = new Date(targetISO).getTime() - now
  if (remaining <= 0) return null

  return (
    <span className={`inline-flex items-center gap-1 text-[10px] font-bold rounded-full px-2 py-0.5 bg-[#f0f2f6] text-[#6f6aa1] ${className}`}>
      <Clock size={10} /> {formatRemaining(remaining)}
    </span>
  )
}

function formatRemaining(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  if (h >= 1) return `${h}h ${m}m`
  if (m >= 1) return `${m}m ${s.toString().padStart(2, "0")}s`
  return `${s}s`
}
