import type { ButtonHTMLAttributes } from "react"

type IconButtonProps = {
  text: string
  className?: string
} & ButtonHTMLAttributes<HTMLButtonElement>

export default function Button({ text, type, onClick, className }: IconButtonProps) {

  return (
    <button
      type={type ?? "button"}
      onClick={onClick}
      className={`flex items-center bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] h-[51px] rounded-full justify-center text-white text-sm font-bold text-nowrap px-5 gap-2 hover:bg-opacity-80 transition ${className}`}
    >
      {text}
    </button>
  )
}