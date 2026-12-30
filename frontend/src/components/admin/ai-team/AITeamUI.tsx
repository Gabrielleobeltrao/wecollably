import type { ReactNode } from "react"
import { Check, CircleAlert, CircleDashed, Clock3, X } from "lucide-react"

type AgentStatus = "Active" | "Idle" | "Degraded" | "Planned"
type LogStatus = "Succeeded" | "Failed" | "Partial" | "running" | "succeeded" | "partial" | "failed" | "blocked" | "skipped"
type AITeamAgent = { id?: string; initials: string; color: string }
type ModelName = string

export function AIPageHeader({ eyebrow, title, description, action }: { eyebrow?: string; title: string; description: string; action?: ReactNode }) {
  return <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
    <div className="min-w-0">
      {eyebrow && <p className="mb-1 text-[9px] font-extrabold uppercase tracking-[0.16em] text-[#968eaa]">{eyebrow}</p>}
      <h2 className="text-xl font-extrabold tracking-tight text-[#2f2b54] sm:text-2xl">{title}</h2>
      <p className="mt-1 max-w-3xl text-xs leading-relaxed text-[#77718f] sm:text-sm">{description}</p>
    </div>
    {action && <div className="shrink-0">{action}</div>}
  </div>
}

export function AIPanel({ title, description, action, children, className = "" }: { title: string; description?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={`min-w-0 rounded-2xl border border-[#e9e5ef] bg-white p-4 shadow-[0_2px_10px_rgba(47,43,84,0.035)] sm:rounded-3xl sm:p-5 ${className}`}>
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0"><h3 className="text-sm font-extrabold text-[#2f2b54]">{title}</h3>{description && <p className="mt-1 text-[10px] leading-relaxed text-[#89839a] sm:text-[11px]">{description}</p>}</div>
      {action}
    </div>
    {children}
  </section>
}

export function AIMetricCard({ label, value, detail, icon: Icon, tone = "violet" }: { label: string; value: string; detail: string; icon: React.ComponentType<{ size?: number; className?: string }>; tone?: "violet" | "pink" | "orange" | "teal" }) {
  const tones = {
    violet: "bg-[#f1edf8] text-[#5e51a8]",
    pink: "bg-[#fff0f7] text-[#bf2d99]",
    orange: "bg-[#fff3e8] text-[#c36522]",
    teal: "bg-[#eaf7f6] text-[#267f82]",
  }
  return <article className="min-w-0 rounded-2xl border border-[#e9e5ef] bg-white p-3.5 shadow-[0_2px_10px_rgba(47,43,84,0.03)] sm:rounded-3xl sm:p-4">
    <div className="flex items-start justify-between gap-2">
      <p className="text-[9px] font-bold uppercase tracking-[0.11em] text-[#89839a] sm:text-[10px]">{label}</p>
      <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${tones[tone]}`}><Icon size={15} /></span>
    </div>
    <p className="mt-3 truncate text-xl font-extrabold tracking-tight text-[#2f2b54] sm:text-2xl">{value}</p>
    <p className="mt-1 text-[9px] leading-relaxed text-[#89839a] sm:text-[10px]">{detail}</p>
  </article>
}

export function AIStatusBadge({ status }: { status: AgentStatus | LogStatus }) {
  const normalized = String(status).toLowerCase()
  const style = status === "Active" || normalized === "succeeded"
    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
    : status === "Planned"
      ? "border-[#ddd6eb] bg-[#f6f4fa] text-[#77718f]"
      : status === "Idle" || normalized === "partial" || normalized === "running"
      ? "border-amber-200 bg-amber-50 text-amber-700"
      : status === "Degraded" || normalized === "failed"
        ? "border-rose-200 bg-rose-50 text-rose-700"
        : "border-[#e9e5ef] bg-[#f8f7fb] text-[#77718f]"
  const Icon = status === "Active" || normalized === "succeeded" ? Check : status === "Planned" ? CircleDashed : status === "Idle" || normalized === "partial" || normalized === "running" ? CircleDashed : normalized === "failed" || status === "Degraded" ? X : CircleAlert
  return <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-1 text-[9px] font-bold leading-none ${style}`}><Icon size={10} />{status}</span>
}

export function AIAgentAvatar({ agent, size = "md" }: { agent: Pick<AITeamAgent, "id" | "initials" | "color">; size?: "sm" | "md" | "lg" }) {
  const sizeClass = size === "sm" ? "h-8 w-8 rounded-xl text-[10px]" : size === "lg" ? "h-14 w-14 rounded-2xl text-base" : "h-10 w-10 rounded-xl text-xs"
  return <span data-collab-avatar={"id" in agent ? agent.id : undefined} aria-hidden="true" className={`inline-flex shrink-0 items-center justify-center bg-gradient-to-br ${agent.color} font-extrabold text-white shadow-sm ${sizeClass}`}>{agent.initials}</span>
}

export function AIModelBadge({ model }: { model: ModelName | string }) {
  return <span className="inline-flex items-center rounded-lg border border-[#e9e5ef] bg-[#faf9fc] px-2 py-1 font-mono text-[9px] font-semibold text-[#675f7c]">{model}</span>
}

export function AIReadOnlyTag() {
  return <span className="inline-flex items-center gap-1 rounded-lg border border-[#e9e5ef] bg-[#faf9fc] px-2 py-1 text-[9px] font-bold text-[#77718f]"><Clock3 size={10} /> Read only</span>
}

export function AIDomainTags({ tags, className = "" }: { tags: string[]; className?: string }) {
  if (!tags.length) return null
  return <div className={`flex flex-wrap gap-1.5 ${className}`} aria-label="Domain tags">
    {tags.map((tag) => <span key={tag} className="inline-flex rounded-full border border-[#e6e0ef] bg-[#f8f5fb] px-2 py-1 text-[8px] font-bold text-[#6b5a9c]">{tag}</span>)}
  </div>
}

export function AIEmptyState({ title, description }: { title: string; description: string }) {
  return <div className="rounded-2xl border border-dashed border-[#ded8e9] bg-[#fbfaff] px-5 py-10 text-center">
    <p className="text-sm font-bold text-[#514786]">{title}</p><p className="mt-1 text-xs leading-relaxed text-[#89839a]">{description}</p>
  </div>
}

export function AILoadingState({ label = "Loading live AI Studio data…" }: { label?: string }) {
  return <div role="status" className="rounded-2xl border border-[#e9e5ef] bg-white px-5 py-10 text-center text-xs font-medium text-[#89839a]">{label}</div>
}

export function AIRequestError({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-4 text-xs text-rose-800"><p>{message}</p>{onRetry && <button type="button" onClick={onRetry} className="mt-2 font-bold underline">Retry</button>}</div>
}

export function formatCompact(value: number) {
  return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(value)
}

export function formatNumber(value: number) {
  return new Intl.NumberFormat("en-US").format(value)
}

export function formatUsd(value: number, compact = false) {
  if (!Number.isFinite(value)) return "—"
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: compact ? "compact" : "standard", maximumFractionDigits: compact ? 2 : 4 }).format(value)
}

export function formatLatency(value: number) {
  return value >= 1000 ? `${(value / 1000).toFixed(2)} s` : `${Math.round(value)} ms`
}

export function formatDateTime(value: string) {
  return new Date(value).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })
}

export function formatTimeAgo(value: string) {
  const minutes = Math.max(1, Math.round((Date.now() - new Date(value).getTime()) / 60_000))
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  return `${Math.round(hours / 24)}d ago`
}

export function agentKindLabel(kind: AgentStatus | string) {
  return kind
}
