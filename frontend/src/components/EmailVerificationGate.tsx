import { useEffect, useRef, useState } from "react"
import { AlertCircle, Mail, RefreshCw, CheckCircle2, ShieldCheck, KeyRound, Inbox } from "lucide-react"
import Portal from "./Portal"
import { authClient } from "../lib/authClient"
import { fetchCurrentUser } from "../lib/api"

/**
 * Gate de verificação de email. Renderiza um modal sem botão de fechar quando
 * o user logado tem `emailVerified === false`. Não bloqueia a navegação no
 * router — só impede interação com a UI até verificar.
 *
 * Faz polling em segundo plano pra detectar verificação automática (user clicou no
 * link em outra aba). Botões pra reenviar email e trocar endereço.
 */
export default function EmailVerificationGate() {
  const [open, setOpen] = useState(false)
  const [email, setEmail] = useState<string>("")
  const [businessAccount, setBusinessAccount] = useState(false)
  const [resendBusy, setResendBusy] = useState(false)
  const [resendCooldown, setResendCooldown] = useState(0)
  const [resendOk, setResendOk] = useState(false)
  const [mode, setMode] = useState<"verify" | "change-email">("verify")
  const [newEmail, setNewEmail] = useState("")
  const [changeBusy, setChangeBusy] = useState(false)
  const [changeMsg, setChangeMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null)
  const pollRef = useRef<number | null>(null)
  const refreshInFlightRef = useRef(false)
  const verifiedRef = useRef(false)

  // Função única que checa o status atual e decide se abre/fecha o modal.
  async function refresh() {
    if (refreshInFlightRef.current) return
    refreshInFlightRef.current = true
    try {
      // É uma checagem de fundo. Não deve cobrir a tela inteira a cada poll.
      const user = await fetchCurrentUser({ globalLoading: false, timeoutMs: 15_000 })
      if (!user) {
        // Não logado → não mostra modal (login page tem sua tela própria)
        setOpen(false)
        return
      }
      const verified = !!user.emailVerified
      verifiedRef.current = verified
      const isBusiness = user.role === "Business"
      setBusinessAccount(isBusiness)
      setEmail(isBusiness ? (user.verificationEmail || "") : (user.email || ""))
      setOpen(!verified)
      if (verified && pollRef.current) {
        window.clearInterval(pollRef.current)
        pollRef.current = null
      }
    } catch {
      // Sem session ou erro de rede — não força modal
      setOpen(false)
    } finally {
      refreshInFlightRef.current = false
    }
  }

  // Carrega + polling
  useEffect(() => {
    pollRef.current = window.setInterval(() => {
      if (!verifiedRef.current) void refresh()
    }, 30_000)
    void refresh()
    return () => {
      if (pollRef.current) window.clearInterval(pollRef.current)
    }
  }, [])

  // Re-checa quando a aba volta a ter foco (user clicou no link em outra aba)
  useEffect(() => {
    function onFocus() { if (!verifiedRef.current) void refresh() }
    window.addEventListener("focus", onFocus)
    return () => window.removeEventListener("focus", onFocus)
  }, [])

  // Tick do cooldown do reenvio
  useEffect(() => {
    if (resendCooldown <= 0) return
    const id = window.setTimeout(() => setResendCooldown(c => c - 1), 1000)
    return () => window.clearTimeout(id)
  }, [resendCooldown])

  async function handleResend() {
    if (resendBusy || resendCooldown > 0 || !email) return
    setResendBusy(true)
    setResendOk(false)
    try {
      await authClient.sendVerificationEmail({ email })
      setResendOk(true)
      setResendCooldown(30) // 30s pra evitar abuso
    } catch (err: any) {
      console.error("[resend verification]", err)
    } finally {
      setResendBusy(false)
    }
  }

  async function handleChangeEmail(e: React.FormEvent) {
    e.preventDefault()
    if (changeBusy) return
    const next = newEmail.trim().toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(next)) {
      setChangeMsg({ type: "err", text: "Please enter a valid email." })
      return
    }
    if (next === email.toLowerCase()) {
      setChangeMsg({ type: "err", text: "This is already your current email." })
      return
    }
    if (/@(?:.*\.)?wecollably\.com$/i.test(next)) {
      setChangeMsg({ type: "err", text: "You can't use a @wecollably.com address." })
      return
    }
    setChangeBusy(true)
    setChangeMsg(null)
    try {
      await authClient.changeEmail({ newEmail: next })
      setChangeMsg({
        type: "ok",
        text: `Verification email sent to ${next}. Click the link to update your account and sign in with the new address.`,
      })
      setNewEmail("")
    } catch (err: any) {
      setChangeMsg({
        type: "err",
        text: err?.message || "Couldn't update email. Try again.",
      })
    } finally {
      setChangeBusy(false)
    }
  }

  if (!open) return null

  return (
    <Portal>
      <div
        className="fixed inset-0 z-[1100] bg-black/60 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4"
        // Sem onClick — não fecha clicando no backdrop
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-xl max-h-[95dvh] sm:max-h-[90vh] flex flex-col rounded-3xl bg-white shadow-2xl overflow-hidden"
          role="dialog"
          aria-modal="true"
          aria-labelledby="verify-title"
        >
          {/* Header — sem botão X, intencional */}
          <div className="shrink-0 p-6 flex items-start gap-4">
            <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
              <Mail size={22} />
            </div>
            <div className="flex-1 min-w-0">
              <h2 id="verify-title" className="text-base font-bold text-[#2f2b54]">
                Verify your email to continue
              </h2>
              <p className="text-sm text-[#64748b] mt-1 leading-relaxed">
                {email ? (
                  <>We sent a verification link to <span className="font-bold text-[#2f2b54] break-all">{email}</span>. Click it to unlock your WeCollably™ account.</>
                ) : (
                  <>This account needs an external recovery email before it can be verified. Ask your workspace owner to update it.</>
                )}
              </p>
            </div>
          </div>

          {mode === "verify" ? (
            <>
              {/* Body scrollable — segura o overflow no mobile quando os 3
                 bullets + tip box + resend feedback estouram o viewport. */}
              <div className="flex-1 min-h-0 overflow-y-auto">
              {/* Why verify — 3 bullets curtos com ícone, explica o porque sem fazer wall of text */}
              <div className="mx-6 mb-4 rounded-2xl border border-[#e9e3ff] bg-gradient-to-br from-[#f7f3ff] to-[#fff1f8] p-4">
                <div className="text-[10px] uppercase tracking-wider font-bold text-[#5e51a8] mb-3 flex items-center gap-1.5">
                  <ShieldCheck size={12} /> Why we need this
                </div>
                <ul className="flex flex-col gap-2.5">
                  <li className="flex items-start gap-2.5 text-xs text-[#2f2b54] leading-relaxed">
                    <span className="w-6 h-6 rounded-full bg-white text-[#5e51a8] flex items-center justify-center shrink-0 mt-0.5">
                      <ShieldCheck size={12} />
                    </span>
                    <span>
                      <strong>Keeps the platform clean.</strong> Confirms you're a real person, not a bot creating throwaway accounts to abuse the free creator email.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5 text-xs text-[#2f2b54] leading-relaxed">
                    <span className="w-6 h-6 rounded-full bg-white text-[#5e51a8] flex items-center justify-center shrink-0 mt-0.5">
                      <Inbox size={12} />
                    </span>
                    <span>
                      <strong>Protects your brand replies.</strong> When a brand responds, we forward it to this email — so it has to be one you actually own and check.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5 text-xs text-[#2f2b54] leading-relaxed">
                    <span className="w-6 h-6 rounded-full bg-white text-[#5e51a8] flex items-center justify-center shrink-0 mt-0.5">
                      <KeyRound size={12} />
                    </span>
                    <span>
                      <strong>Keeps your account recoverable.</strong> If you ever lose your password, the reset link goes here. No verified email, no recovery.
                    </span>
                  </li>
                </ul>
              </div>

              {/* Tip box */}
              <div className="mx-6 mb-4 rounded-2xl border border-[#e6e8ec] bg-[#f8f9fb] p-3 flex items-start gap-2 text-xs text-[#64748b]">
                <AlertCircle size={14} className="text-[#98a2b3] shrink-0 mt-0.5" />
                <span className="leading-relaxed">
                  Can't find it? Check your spam folder. The link expires in 24 hours.
                </span>
              </div>

              {/* Resend feedback */}
              {resendOk && (
                <div className="mx-6 mb-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-3 flex items-start gap-2 text-xs text-emerald-800">
                  <CheckCircle2 size={14} className="shrink-0 mt-0.5" />
                  <span className="leading-relaxed">
                    New verification email sent. Check your inbox.
                  </span>
                </div>
              )}
              </div>

              {/* Footer com 2 ações */}
              <div className="shrink-0 px-6 py-4 bg-[#fafbfc] border-t border-[#f0f2f6] flex flex-col gap-2">
                <button
                  type="button"
                  onClick={handleResend}
                  disabled={resendBusy || resendCooldown > 0 || !email}
                  className="w-full h-10 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white text-sm font-bold inline-flex items-center justify-center gap-2 hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed transition"
                >
                  {resendBusy ? (
                    <><RefreshCw size={14} className="animate-spin" /> Sending…</>
                  ) : resendCooldown > 0 ? (
                    <>Resend in {resendCooldown}s</>
                  ) : (
                    <>Resend verification email</>
                  )}
                </button>
                {!businessAccount && (
                  <button
                    type="button"
                    onClick={() => { setMode("change-email"); setChangeMsg(null); setResendOk(false) }}
                    className="w-full h-10 rounded-full text-xs font-bold text-[#6f6aa1] hover:text-[#2f2b54] hover:bg-[#f0f2f6] transition"
                  >
                    Typed the wrong email? Change it →
                  </button>
                )}
              </div>
            </>
          ) : (
            <>
              {/* Change email form — wrapper scrollable pra mobile */}
              <form onSubmit={handleChangeEmail} className="flex-1 min-h-0 overflow-y-auto px-6 pb-4 flex flex-col gap-3">
                <div>
                  <label className="text-[11px] uppercase tracking-wider font-bold text-[#98a2b3]">
                    New email address
                  </label>
                  <input
                    type="email"
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    placeholder="you@email.com"
                    autoFocus
                    className="mt-1 w-full h-10 px-4 rounded-full border border-[#e6e8ec] text-sm text-[#2f2b54] placeholder:text-[#98a2b3] focus:outline-none focus:border-[#2f2b54]/40"
                  />
                  <p className="text-[11px] text-[#98a2b3] mt-2 leading-relaxed">
                    This will become your new login email. We'll send a verification link to confirm.
                  </p>
                </div>

                {changeMsg && (
                  <div className={`rounded-2xl border p-3 text-xs leading-relaxed ${
                    changeMsg.type === "ok"
                      ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                      : "border-red-200 bg-red-50 text-red-700"
                  }`}>
                    {changeMsg.text}
                  </div>
                )}
              </form>

              <div className="shrink-0 px-6 py-4 bg-[#fafbfc] border-t border-[#f0f2f6] flex flex-col gap-2">
                <button
                  type="button"
                  onClick={handleChangeEmail as any}
                  disabled={changeBusy || !newEmail.trim()}
                  className="w-full h-10 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white text-sm font-bold inline-flex items-center justify-center gap-2 hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed transition"
                >
                  {changeBusy ? (
                    <><RefreshCw size={14} className="animate-spin" /> Sending…</>
                  ) : (
                    <>Send verification to new email</>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => { setMode("verify"); setChangeMsg(null) }}
                  className="w-full h-10 rounded-full text-xs font-bold text-[#6f6aa1] hover:text-[#2f2b54] hover:bg-[#f0f2f6] transition"
                >
                  ← Back to verification
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </Portal>
  )
}
