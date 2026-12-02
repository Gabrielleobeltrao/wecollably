import { X } from "lucide-react"
import Portal from "./Portal"

/**
 * Casca comum dos modais full-screen (Pick brands, Swap replied, …).
 *
 * Existe porque os dois nasceram separados e divergiram no detalhe — overlay
 * black/40 vs black/50, px-6 vs px-5, rounded-3xl vs rounded-[24px], botão de
 * fechar com e sem área de clique. Nada disso era decisão de design, só
 * histórico. Centralizar aqui mantém os dois alinhados e o próximo de graça.
 *
 * Padrão para modais do sistema: cartão branco, overlay preto translúcido e
 * blur leve. Renderiza via Portal para cobrir também sidebar e escapar do
 * stacking context do Layout (wrapper com z-10 prendia o modal abaixo do sidebar z-30).
 */
export default function ModalShell({
  icon,
  title,
  titleId,
  subtitle,
  badges,
  size = "lg",
  className = "",
  footer,
  onClose,
  children,
}: {
  icon?: React.ReactNode
  title: string
  titleId?: string
  /** Linha de apoio abaixo do título. Use pra explicar a regra da tela. */
  subtitle?: React.ReactNode
  /** Chips à direita do título (contadores, capacidade, avisos). */
  badges?: React.ReactNode
  size?: "md" | "lg"
  /** Classes extras para controlar o tamanho deste modal específico. */
  className?: string
  footer?: React.ReactNode
  onClose: () => void
  children: React.ReactNode
}) {
  const maxW = size === "md"
    ? "max-w-md sm:max-w-2xl"
    : "max-w-md sm:max-w-3xl lg:max-w-5xl"

  return (
    <Portal>
      <div
        className="fixed inset-0 z-[1000] bg-black/50 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4"
        onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
        role="dialog"
        aria-modal="true"
      >
        <div className={`relative flex flex-col w-full ${maxW} max-h-[95dvh] sm:max-h-[90vh] ${className} bg-white rounded-[24px] overflow-hidden shadow-2xl`}>
          {/* Header */}
          <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-[#e6e8ec] shrink-0">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap min-w-0">
                {icon}
                <h2 id={titleId} className="text-base font-bold text-[#2f2b54] truncate">{title}</h2>
                {badges}
              </div>
              {subtitle && (
                <p className="text-[11px] text-[#64748b] mt-1">{subtitle}</p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="w-9 h-9 shrink-0 rounded-full hover:bg-[#f0f2f6] flex items-center justify-center text-[#64748b] hover:text-[#2f2b54] transition-colors"
            >
              <X size={18} />
            </button>
          </div>

          {/* Body — quem usa decide o layout interno */}
          <div className="flex-1 min-h-0 flex flex-col">{children}</div>

          {footer && (
            <div className="shrink-0 border-t border-[#e6e8ec] bg-[#fafbfc] px-5 py-3">
              {footer}
            </div>
          )}
        </div>
      </div>
    </Portal>
  )
}
