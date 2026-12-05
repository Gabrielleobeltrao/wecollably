import { BadgeCheck } from "lucide-react"

type Props = {
  label?: string
  size?: number
  iconOnly?: boolean
  variant?: "soft" | "overlay" | "inverse"
  title?: string
  className?: string
}

/** The shared WeCollab verification mark used across profiles, email contacts, and directory brands. */
export default function WeCollabVerifiedBadge({
  label = "WeCollab Verified",
  size = 12,
  iconOnly = false,
  variant = "soft",
  title = "Verified by WeCollab",
  className = "",
}: Props) {
  const variantClass = variant === "overlay"
    ? "border border-white/80 bg-white/95 text-[#5e51a8] shadow-sm"
    : variant === "inverse"
      ? "text-white"
    : "bg-[#f4effb] text-[#5e51a8]"

  return <span
    title={title}
    aria-label={iconOnly ? title : undefined}
    className={`inline-flex shrink-0 items-center gap-1 ${iconOnly ? "" : `rounded-full px-1.5 py-0.5 text-[8px] font-bold ${variantClass}`} ${className}`}
  >
    <BadgeCheck size={size} strokeWidth={2.5} className={variant === "inverse" ? "text-white" : "text-[#bf2d99]"} />
    {!iconOnly && <span>{label}</span>}
  </span>
}
