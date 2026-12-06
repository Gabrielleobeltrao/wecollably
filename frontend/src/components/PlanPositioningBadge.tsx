type Props = { label: string }

const STYLES: Record<string, { badge: string; dot: string }> = {
  explore: {
    badge: "border-[#ded6f0] bg-[#f1edf8] text-[#5e51a8]",
    dot: "bg-[#8a70c5]",
  },
  "do it yourself": {
    badge: "border-[#d8d3f0] bg-[#e9e5f8] text-[#514786]",
    dot: "bg-[#5e51a8]",
  },
  "ai assisted": {
    badge: "border-[#f0c9e6] bg-[#fce8f6] text-[#a82a88]",
    dot: "bg-[#bf2d99]",
  },
  "ai managed": {
    badge: "border-[#f3d7b5] bg-[#fff0dc] text-[#a8591c]",
    dot: "bg-[#e87428]",
  },
}

export default function PlanPositioningBadge({ label }: Props) {
  const style = STYLES[label.trim().toLowerCase()] || STYLES.explore

  return (
    <span className={`inline-flex w-fit items-center gap-1.5 rounded-full border px-2.5 py-1 text-[9px] font-extrabold uppercase tracking-[0.12em] shadow-sm ${style.badge}`}>
      <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${style.dot}`} />
      {label}
    </span>
  )
}
