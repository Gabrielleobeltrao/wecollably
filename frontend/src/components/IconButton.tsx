import type { ReactNode } from "react"

type IconButtonProps = {
  icon: ReactNode
  text?: string
  onClick?: () => void
  className?: string
  disabled?: boolean
}

export default function IconButton({
  icon,
  text,
  onClick,
  className = "",
  disabled = false,
}: IconButtonProps) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`flex items-center gap-2 transition
        ${disabled ? "opacity-50 cursor-not-allowed" : "hover:opacity-80"}
        ${className}`}
    >
      {icon}
      {text && <span>{text}</span>}
    </button>
  )
}