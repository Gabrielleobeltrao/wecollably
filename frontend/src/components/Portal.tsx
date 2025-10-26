import { createPortal } from "react-dom"
import { type ReactNode } from "react"

/**
 * Componente que renderiza filhos diretamente no document.body,
 * fora da hierarquia normal do app. Ideal para modais e popups.
 */
export default function Portal({ children }: { children: ReactNode }) {
  if (typeof document === "undefined") return null
  return createPortal(children, document.body)
}