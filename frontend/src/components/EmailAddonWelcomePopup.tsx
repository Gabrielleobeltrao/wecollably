import { useState } from "react"
import { Check, Gift, MailPlus, Sparkles, X } from "lucide-react"
import Portal from "./Portal"
import { dismissEmailAddonNotice, type PendingEmailAddonNotice } from "../lib/api"

export default function EmailAddonWelcomePopup({ notice, onClose }: { notice: PendingEmailAddonNotice; onClose: () => void }) {
  const [busy, setBusy] = useState(false)
  const isGift = notice.source === "admin_gift"
  const emailCount = new Intl.NumberFormat().format(notice.emailsAdded)

  async function dismiss() {
    if (busy) return
    setBusy(true)
    try { await dismissEmailAddonNotice() } catch { /* keep the workspace usable */ }
    finally { onClose() }
  }

  return (
    <Portal>
      <div className="fixed inset-0 z-[1100] flex items-center justify-center bg-black/40 p-3 backdrop-blur-sm" onClick={(event) => { if (event.target === event.currentTarget) void dismiss() }}>
        <section role="dialog" aria-modal="true" aria-labelledby="email-addon-welcome-title" className="relative w-full max-w-md overflow-hidden rounded-3xl bg-white shadow-2xl">
          <div className={`relative overflow-hidden px-6 pb-7 pt-8 text-center text-white ${isGift
            ? "bg-[linear-gradient(135deg,#f3bf3f_0%,#e87428_30%,#bf2d99_67%,#5e51a8_100%)] bg-[length:200%_200%] animate-[plan-shimmer_6s_ease-in-out_infinite] motion-reduce:animate-none"
            : "bg-[linear-gradient(125deg,#2f2b54_0%,#6554aa_42%,#bf2d99_72%,#e87428_100%)]"
          }`}>
            <span aria-hidden="true" className="absolute -right-10 -top-12 h-40 w-40 rounded-full bg-white/10 blur-2xl" />
            {isGift && <>
              <span aria-hidden="true" className="absolute left-8 top-10 text-amber-100/80 animate-[plan-float-up_3.6s_ease-in-out_infinite] motion-reduce:animate-none"><Sparkles size={16} /></span>
              <span aria-hidden="true" className="absolute bottom-8 right-9 text-white/70 animate-[plan-float-up_4.2s_ease-in-out_infinite] motion-reduce:animate-none"><Sparkles size={13} /></span>
            </>}
            <button type="button" aria-label="Close" onClick={() => void dismiss()} disabled={busy} className="absolute right-3 top-3 grid h-9 w-9 place-items-center rounded-full bg-white/10 text-white/85 transition hover:bg-white/20 disabled:opacity-50"><X size={17} /></button>
            <div className={`relative mx-auto grid h-16 w-16 place-items-center rounded-2xl ring-1 shadow-lg ${isGift ? "bg-white/20 ring-white/45" : "bg-white/15 ring-white/30"}`}>
              {isGift ? <Gift size={30} /> : <MailPlus size={30} />}
            </div>
            <p className="relative mt-4 text-[10px] font-extrabold uppercase tracking-[0.2em] text-white/75">{isGift ? "A gift from WeCollably" : "More room for outreach"}</p>
            <h2 id="email-addon-welcome-title" className="relative mt-1 text-2xl font-extrabold">{isGift ? "A little extra, just for you" : "Extra email allowance added"}</h2>
            <p className="relative mx-auto mt-2 max-w-xs text-sm leading-relaxed text-white/85">
              {isGift
                ? `WeCollably added ${emailCount} extra email sends to your account as a gift. Put them toward your next brand conversations.`
                : `Your account now has ${emailCount} additional email sends.`}
            </p>
          </div>
          <div className="px-6 py-5">
            <div className="flex items-start gap-3 rounded-2xl border border-[#e9e2f2] bg-[#fbf9ff] p-4">
              <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-[#eee8f8] text-[#6654a6]"><Check size={12} strokeWidth={3} /></span>
              <p className="text-xs leading-relaxed text-[#625b76]">
                {isGift
                  ? "This gift does not change your plan or monthly limit. The extra balance is used after your monthly allowance and stays available until used."
                  : "Your plan limit stays unchanged. Extra emails are used only after the monthly allowance and remain available until used."}
              </p>
            </div>
            <button type="button" onClick={() => void dismiss()} disabled={busy} className={`mt-5 h-11 w-full rounded-full text-sm font-extrabold text-white transition hover:brightness-105 disabled:opacity-50 ${isGift ? "bg-gradient-to-r from-[#e87428] via-[#bf2d99] to-[#5e51a8]" : "bg-gradient-to-r from-[#5e51a8] to-[#bf2d99]"}`}>
              {isGift ? "Thanks, let’s go" : "Got it"}
            </button>
          </div>
        </section>
      </div>
    </Portal>
  )
}
