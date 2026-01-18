import type { ActivityItem } from "../lib/api"

function relTime(iso: string) {
  const d = new Date(iso)
  const diff = (Date.now() - d.getTime()) / 1000
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" })
  const steps: [number, Intl.RelativeTimeFormatUnit][] = [
    [60, "second"],
    [60, "minute"],
    [24, "hour"],
    [7, "day"],
    [4.345, "week"],
    [12, "month"],
    [Infinity, "year"],
  ]
  let v = diff
  let unit: Intl.RelativeTimeFormatUnit = "second"
  for (const [step, u] of steps) {
    if (Math.abs(v) < step) {
      unit = u
      break
    }
    v /= step
  }
  return rtf.format(-Math.round(v), unit)
}

function TypeIcon({ type }: { type: ActivityItem["type"] }) {
  const base = "w-4 h-4 flex-shrink-0"
  switch (type) {
    case "sent":
      return (
        <svg
          viewBox="0 0 24 24"
          className={base}
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        >
          <path d="M4 6h16v12H4z" />
          <path d="m4 7 8 6 8-6" />
        </svg>
      )
    case "followup":
      return (
        <svg
          viewBox="0 0 24 24"
          className={base}
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        >
          <path d="M13 3 4 14h7l-1 7 9-11h-7l1-7Z" />
        </svg>
      )
    case "opened":
      return (
        <svg
          viewBox="0 0 24 24"
          className={base}
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        >
          <circle cx="12" cy="12" r="3" />
          <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7Z" />
        </svg>
      )
    // 🔒 replies desativados visualmente
    // case "replied":
    //   return (
    //     <svg
    //       viewBox="0 0 24 24"
    //       className={base}
    //       fill="none"
    //       stroke="currentColor"
    //       strokeWidth="2"
    //     >
    //       <path d="M21 15a4 4 0 0 1-4 4H7l-4 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4z" />
    //     </svg>
    //   )
    case "failed":
      return (
        <svg
          viewBox="0 0 24 24"
          className={base}
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        >
          <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
          <path d="M12 9v4" />
          <path d="M12 17h.01" />
        </svg>
      )
  }
  return null
}

// --- util para mascarar e-mails ---
function maskEmailInText(s: string): string {
  return s.replace(
    /([a-zA-Z0-9._%+-]+)@([a-zA-Z0-9.-]+\.[A-Za-z]{2,})/g,
    (_full, local: string, domain: string) => {
      const prefix = local.slice(0, 3)
      return `${prefix}***@${domain}`
    }
  )
}

function Badge({
  children,
  tone = "slate",
}: {
  children: React.ReactNode
  tone?: "slate" | "muted" | "orange" | "violet" | "green" | "red" | "black"
}) {
  const tones: Record<string, string> = {
    slate: "bg-slate-100 text-slate-700",
    muted: "bg-[#f7f7f8] text-[#0f172a]",
    orange: "bg-[#fff6f0] text-[#e87428]",
    violet: "bg-violet-100 text-violet-700",
    green: "bg-green-100 text-green-700",
    red: "bg-red-100 text-red-700",
    black: "bg-[#111827] text-white",
  }
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium ${tones[tone]}`}
    >
      {children}
    </span>
  )
}

type Props = {
  item: ActivityItem
  onMarkReplied?: (logId: string) => void
  isMarking?: boolean
}

export default function ActivityCard({ item, onMarkReplied, isMarking }: Props) {
  const lines = item.subtitle ? item.subtitle.split(" • ") : []
  const maskedLine2 = lines[1] ? maskEmailInText(lines[1]) : undefined

  const openedAgo = item.firstOpenAt ? relTime(item.firstOpenAt) : null
  // 🔒 badge de replied desativado
  // const repliedAgo = item.replyAt ? relTime(item.replyAt) : null

  const canMark =
    typeof onMarkReplied === "function" &&
    !!item.logId &&
    (item.type === "followup" || item.type === "opened") &&
    item.stopReason !== "manual_replied"

  return (
    <div
      className="
        w-full max-w-full
        overflow-hidden
        rounded-xl border bg-white p-3
        hover:shadow-sm transition
      "
    >
      <div className="flex items-start gap-2 min-w-0">
        {/* ícone não pode esticar layout */}
        <div className="text-[#2f2b54] mt-0.5 flex-shrink-0">
          <TypeIcon type={item.type} />
        </div>

        {/* bloco de texto precisa poder encolher */}
        <div className="flex-1 min-w-0 overflow-hidden">
          {/* título */}
          <div className="text-base text-[#2f2b54] font-bold truncate">
            {item.title}
          </div>

          {/* subtítulo / email */}
          {lines.length > 0 && (
            <div className="mt-1 text-sm text-gray-600 min-w-0 overflow-hidden">
              <div className="font-medium truncate">{lines[0]}</div>
              {maskedLine2 && (
                <div className="text-gray-500 truncate">{maskedLine2}</div>
              )}
            </div>
          )}

          {/* badges */}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {item.type !== "opened" && (
              <Badge tone="muted">sent {relTime(item.at)}</Badge>
            )}

            {item.firstOpenAt && (
              <Badge tone="muted">
                opened {openedAgo}
              </Badge>
            )}

            {/* removido: badge de replied */}
            {/* {item.replyAt && (
              <Badge tone="green">replied {repliedAgo}</Badge>
            )} */}

            {item.type === "failed" && (
              <Badge tone="red">failed</Badge>
            )}

            {canMark && (
              <button
                type="button"
                disabled={isMarking}
                onClick={() => onMarkReplied?.(item.logId!)}
                className="ml-auto rounded-md border border-gray-300 bg-white px-2 py-0.5 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
              >
                {isMarking ? "Marking..." : "Mark as replied"}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
