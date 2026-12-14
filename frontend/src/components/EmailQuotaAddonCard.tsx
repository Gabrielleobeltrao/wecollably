import { useEffect, useState } from "react"
import { ArrowRight, Check, Loader2, MailPlus, Plus, Repeat, X } from "lucide-react"
import Portal from "./Portal"
import { createEmailAddonCheckout, getEmailAddonOptions, type EmailAddonPack } from "../lib/api"

const PACKS: EmailAddonPack["key"][] = ["20", "50", "100", "200"]

function formatCount(value: number) {
  return new Intl.NumberFormat().format(value)
}

function formatPrice(pack: EmailAddonPack) {
  if (!pack.price) return ""
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: pack.price.currency,
    maximumFractionDigits: 2,
  }).format(pack.price.amount)
}

export default function EmailQuotaAddonCard({
  balance,
  followupUsed,
  followupLimit,
  followupsAvailable,
}: {
  balance: number
  followupUsed: number
  followupLimit: number | null
  followupsAvailable: boolean
}) {
  const [open, setOpen] = useState(false)
  const [packs, setPacks] = useState<EmailAddonPack[]>([])
  const [loading, setLoading] = useState(false)
  const [selected, setSelected] = useState<EmailAddonPack["key"]>("50")
  const [error, setError] = useState("")

  useEffect(() => {
    if (!open || packs.length) return
    let alive = true
    setLoading(true)
    getEmailAddonOptions()
      .then((options) => { if (alive) setPacks(options) })
      .catch((e: any) => { if (alive) setError(e?.message || "Could not load email add-ons.") })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [open, packs.length])

  const selectedPack = packs.find((pack) => pack.key === selected)
  const followupCount = followupsAvailable
    ? followupLimit && followupLimit > 0 ? `${formatCount(followupUsed)} / ${formatCount(followupLimit)}` : `${formatCount(followupUsed)} sent`
    : "Not on plan"

  return (
    <>
      <div className="mt-1 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 border-t border-[#eef0f4] pt-3">
        <div className="grid min-w-0 grid-cols-2 divide-x divide-[#e8e7ee]">
          <div className="min-w-0 pr-2">
            <div className="flex items-center gap-1 text-[9px] font-bold text-[#817a95]"><Repeat size={11} className="shrink-0 text-[#7663ae]" /> <span className="truncate">Follow-ups</span></div>
            <div className="mt-0.5 truncate text-[11px] font-extrabold tabular-nums text-[#514477]">{followupCount}</div>
          </div>
          <div className="min-w-0 pl-2">
            <div className="flex items-center gap-1 text-[9px] font-bold text-[#817a95]"><MailPlus size={11} className="shrink-0 text-[#7663ae]" /> <span className="truncate">Extra balance</span></div>
            <div className="mt-0.5 truncate text-[11px] font-extrabold tabular-nums text-[#514477]">{formatCount(balance)} available</div>
          </div>
        </div>
        <button
          type="button"
          aria-label="Add extra emails"
          title="Add extra emails"
          onClick={() => { setError(""); setOpen(true) }}
          className="inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-full border border-[#d8cbed] bg-white px-2.5 text-[10px] font-bold text-[#5e51a8] transition hover:border-[#bba9de] hover:bg-[#faf7ff]"
        >
          <Plus size={12} /> Add
        </button>
      </div>

      {open && (
        <Portal>
          <div className="fixed inset-0 z-[1200] flex items-center justify-center bg-black/40 p-3 backdrop-blur-sm" onClick={(event) => { if (event.target === event.currentTarget) setOpen(false) }}>
            <section role="dialog" aria-modal="true" aria-labelledby="email-addon-title" className="flex max-h-[calc(100dvh-1rem)] w-full max-w-3xl flex-col overflow-hidden rounded-[26px] bg-white shadow-[0_28px_90px_-24px_rgba(47,43,84,0.5)] ring-1 ring-white/70">
              <header className="relative isolate overflow-hidden bg-[linear-gradient(120deg,#2f2b54_0%,#5e51a8_30%,#bf2d99_70%,#e87428_100%)] bg-[length:180%_180%] px-4 py-3.5 text-white animate-[plan-shimmer_8s_ease-in-out_infinite] motion-reduce:animate-none sm:px-6 sm:py-4">
                <div aria-hidden="true" className="pointer-events-none absolute -right-8 -top-20 -z-10 h-56 w-56 rounded-full border border-white/15 bg-white/10 blur-2xl" />
                <div aria-hidden="true" className="pointer-events-none absolute right-28 top-8 -z-10 h-20 w-20 rounded-full border border-white/20 bg-white/10 blur-xl" />
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <div className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/15 px-2.5 py-1 text-white shadow-sm backdrop-blur-sm">
                      <MailPlus size={12} />
                      <span className="text-[9px] font-extrabold uppercase tracking-[0.15em]">Email add-ons</span>
                    </div>
                    <h2 id="email-addon-title" className="mt-2 text-lg font-extrabold tracking-tight sm:text-xl">Add extra sending capacity</h2>
                    <p className="mt-1 max-w-xl text-xs leading-relaxed text-white/80">Your plan limit stays the same. Add-on emails are used after your monthly allowance and stay available until used.</p>
                  </div>
                  <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-white/20 bg-white/15 text-white transition hover:bg-white/25"><X size={16} /></button>
                </div>
              </header>

              <div className="bg-[radial-gradient(ellipse_at_top,rgba(191,45,153,0.055),transparent_52%),#fcfbfe] px-3 py-3 sm:px-6 sm:py-4">
                {loading ? (
                  <div className="flex min-h-28 items-center justify-center text-[#756a98]"><Loader2 size={22} className="animate-spin" /></div>
                ) : (
                  <div className="grid grid-cols-2 gap-2 sm:gap-3">
                    {PACKS.map((key) => {
                      const pack = packs.find((item) => item.key === key)
                      const active = selected === key
                      return (
                        <button
                          key={key}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setSelected(key)}
                          className={`group relative isolate min-h-[116px] overflow-hidden rounded-[19px] border p-3 text-left transition duration-200 hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#8b70c4]/25 sm:min-h-[124px] sm:rounded-[21px] sm:p-4 ${active
                            ? "border-transparent bg-[linear-gradient(120deg,#2f2b54_0%,#5e51a8_30%,#bf2d99_70%,#e87428_100%)] bg-[length:180%_180%] text-white shadow-[0_14px_34px_-18px_rgba(94,81,168,0.8)] animate-[plan-shimmer_8s_ease-in-out_infinite] motion-reduce:animate-none"
                            : "border-[#e8e2f0] bg-white text-[#342d5d] shadow-[0_5px_18px_-14px_rgba(47,43,84,0.35)] hover:border-[#c6b5df] hover:shadow-[0_14px_30px_-18px_rgba(94,81,168,0.35)]"
                          }`}
                        >
                          {!active && <span aria-hidden="true" className="absolute inset-x-0 top-0 h-1 bg-[linear-gradient(90deg,#f3bf3f_0%,#e87428_24%,#bf2d99_62%,#5e51a8_100%)] bg-[length:180%_100%] animate-[plan-shimmer_8s_ease-in-out_infinite] motion-reduce:animate-none" />}
                          {active && <span aria-hidden="true" className="pointer-events-none absolute -right-10 -top-16 -z-10 h-40 w-40 rounded-full border border-white/15 bg-white/10 blur-2xl" />}
                          <div className="flex items-center justify-between gap-2">
                            <div className={`truncate text-xs font-bold ${active ? "text-white/80" : "text-[#827995]"}`}>{pack?.label || `${Number(key)} emails`}</div>
                            {active ? (
                              <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full border border-white/40 bg-white/20 text-white"><Check size={12} strokeWidth={3} /></span>
                            ) : (
                              <span className="h-5 w-5 shrink-0 rounded-full border border-[#ded5ea] bg-[#fbfaff] transition group-hover:border-[#a993cf]" />
                            )}
                          </div>
                          <div className="mt-2 flex items-baseline gap-1.5">
                            <span className="text-[28px] font-black leading-none tracking-tight tabular-nums sm:text-[30px]">{formatCount(pack?.emails ?? Number(key))}</span>
                            <span className={`text-[11px] font-semibold ${active ? "text-white/75" : "text-[#817a95]"}`}>emails</span>
                          </div>
                          <div className={`mt-2 flex items-center justify-between gap-1.5 border-t pt-2 ${active ? "border-white/20" : "border-[#eee9f5]"}`}>
                            {pack?.price && <span className={`text-base font-extrabold tracking-tight sm:text-[17px] ${active ? "text-white" : "text-[#5e51a8]"}`}>{formatPrice(pack)}</span>}
                            {!!pack?.savingsPercent ? (
                              <span className={`shrink-0 rounded-full px-2 py-0.5 text-[9px] font-extrabold ${active ? "border border-white/20 bg-white/15 text-white" : "bg-[#f7eaf5] text-[#a02b83]"}`}>Save {pack.savingsPercent}%</span>
                            ) : (
                              <span className={`text-[9px] font-semibold ${active ? "text-white/70" : "text-[#9690a5]"}`}>One-time</span>
                            )}
                          </div>
                        </button>
                      )
                    })}
                  </div>
                )}
                {error && <p className="mt-2 rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</p>}
                <div className="mt-2 flex items-center gap-2.5 rounded-xl border border-[#e9e2f2] bg-white/85 px-3 py-2 text-[10px] leading-snug text-[#77718f] shadow-sm sm:text-[11px]">
                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-[linear-gradient(135deg,#f3bf3f_0%,#e87428_32%,#bf2d99_68%,#5e51a8_100%)] text-white"><MailPlus size={12} /></span>
                  <span><span className="font-bold text-[#514477]">Separate from your plan.</span> Monthly allowance resets on your plan date; add-on emails remain until used.</span>
                </div>
              </div>

              <footer className="flex items-center justify-end gap-2 border-t border-[#eee9f5] bg-white px-4 py-3 sm:px-6">
                <button type="button" onClick={() => setOpen(false)} className="h-9 rounded-full px-3 text-[11px] font-bold text-[#77718f] hover:bg-[#f7f5fa] sm:px-4">Not now</button>
                <button
                  type="button"
                  disabled={!selectedPack?.available || loading}
                  onClick={() => void createEmailAddonCheckout(selected).catch((e: any) => setError(e?.message || "Could not start checkout."))}
                  className="inline-flex h-9 items-center justify-center gap-1.5 rounded-full bg-[linear-gradient(120deg,#2f2b54_0%,#5e51a8_30%,#bf2d99_70%,#e87428_100%)] bg-[length:180%_180%] px-4 text-[11px] font-extrabold text-white shadow-md shadow-[#5e51a8]/20 transition hover:brightness-110 animate-[plan-shimmer_8s_ease-in-out_infinite] motion-reduce:animate-none disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {selectedPack?.available ? <>Continue to checkout <ArrowRight size={14} /></> : "Checkout coming soon"}
                </button>
              </footer>
            </section>
          </div>
        </Portal>
      )}
    </>
  )
}
