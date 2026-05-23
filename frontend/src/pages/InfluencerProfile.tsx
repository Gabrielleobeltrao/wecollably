import { useEffect, useState } from "react"
import IconButton from "../components/IconButton"
import InputText from "../components/InputText"
import { useNavigate } from "react-router-dom"
import Button from "../components/Button"
import {
  saveProfile,
  getBillingInfo,
  openBillingPortal,
  createProCheckoutSession,
  cancelAtPeriodEnd,
} from "../lib/api"
import type { BillingInfo } from "../lib/api"
import SimpleEmailEditor from "../components/SimpleEmailEditor"
import UpgradePlan from "../components/UpgradePlan"
import Toast from "../components/Toast"

type User = {
  firstName?: string
  lastName?: string
  birthday?: string
  phone?: string
  email?: string
  country?: string
  city?: string
  role?: string
  plan?: string
  monthEmailsSent?: number
  emailsPerMonthLimit?: number
  followupSettings?: {
    enabled?: boolean
    delayDays?: number
    maxCount?: number
    monthlyLimit?: number | null
  }
  followupTemplates?: { body: string }[]
}

// 🔥 campos que realmente aparecem nos <InputText /> do form de "Personal Information"
type EditableUserField =
  | "firstName"
  | "lastName"
  | "birthday"
  | "phone"
  | "email"
  | "country"
  | "city"

type PersonalInfoItem = {
  id: string
  field: EditableUserField
  type?: string
  className?: string
  mask?: string
}

export default function InfluencerProfile() {
  const navigate = useNavigate()
  const user = JSON.parse(localStorage.getItem("user") ?? "null")

  const [profileMenu, setProfileMenu] = useState<string>("Personal Information")
  const [showUpgrade, setShowUpgrade] = useState(false)

  const [form, setForm] = useState<User>({
    firstName: user?.firstName ?? "",
    lastName: user?.lastName ?? "",
    birthday: user?.birthday ?? "",
    phone: user?.phone ?? "",
    email: user?.email ?? "",
    country: user?.country ?? "",
    city: user?.city ?? "",
  })

  const [forwardReplies, setForwardReplies] = useState<boolean>(
    !!user?.notifications?.forwardReplies,
  )
  const [savingNotif, setSavingNotif] = useState(false)

  async function handleToggleForward(next: boolean) {
    setForwardReplies(next)
    setSavingNotif(true)
    try {
      const updated = await saveProfile({ notifications: { forwardReplies: next } })
      localStorage.setItem("user", JSON.stringify(updated))
    } catch (e: any) {
      setForwardReplies(!next) // revert
      setToast({ type: "error", message: e?.message || "Failed to update notification setting" })
    } finally {
      setSavingNotif(false)
    }
  }

  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [toast, setToast] = useState<{ type: "success" | "error" | "info"; message: string } | null>(null)

  // ===== Billing state =====
  const [billing, setBilling] = useState<BillingInfo | null>(null)
  const [billingLoading, setBillingLoading] = useState(false)

  function fmtDate(d?: string | null) {
    if (!d) return "—"
    const dt = new Date(d)
    if (isNaN(+dt)) return "—"
    return dt.toLocaleDateString()
  }

  async function loadBilling() {
    if (billingLoading) return
    setBillingLoading(true)
    try {
      const data = await getBillingInfo()
      setBilling(data)
    } catch (e: any) {
      setErr(e?.message || "Failed to load billing info")
    } finally {
      setBillingLoading(false)
    }
  }

  useEffect(() => {
    if (profileMenu === "Billing & Payments") {
      loadBilling()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileMenu])

  // agora field é EditableUserField, então TS sabe que são só strings
  const personalInformations: PersonalInfoItem[] = [
    { id: "First Name", field: "firstName" },
    { id: "Last Name", field: "lastName" },
    { id: "Birthday (MM/DD/YYYY)", field: "birthday", className: "col-span-2", mask: "00/00/0000" },
    { id: "Phone Number", field: "phone", type: "number" },
    { id: "E-mail", field: "email", type: "email" },
    { id: "Country", field: "country" },
    { id: "City", field: "city" },
  ]

  function handleChange(field: EditableUserField, value: string) {
    setForm((prev) => ({ ...prev, [field]: value }))
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setErr(null)
    setMsg(null)
    setSaving(true)
    try {
      const updatedUser = await saveProfile(form)
      localStorage.setItem("user", JSON.stringify(updatedUser))
      setForm((prev) => ({ ...prev, ...updatedUser }))
      setMsg("Perfil atualizado!")
    } catch (e: any) {
      setErr(e?.message || "Erro ao salvar")
    } finally {
      setSaving(false)
    }
  }

  function handleLogout() {
    localStorage.removeItem("accessToken")
    localStorage.removeItem("user")
    navigate("/login", { replace: true })
  }

  // ===== Follow-up =====
  const [fuEnabled, setFuEnabled] = useState<boolean>(!!user?.followupSettings?.enabled)
  const [fuDelayDays, setFuDelayDays] = useState<number>(user?.followupSettings?.delayDays ?? 15)
  const [fuMaxCount, setFuMaxCount] = useState<number>(user?.followupSettings?.maxCount ?? 0)
  const [fuMonthlyLimit, setFuMonthlyLimit] = useState<number | null>(
    user?.followupSettings?.monthlyLimit ?? null
  )
  const [fuBody, setFuBody] = useState<string>(
    Array.isArray(user?.followupTemplates) && user.followupTemplates[0]?.body
      ? user.followupTemplates[0].body
      : `<p>Hi,{{firstName}}</p>
        <p></p>
        <p>I hope this message finds you well!</p>
        <p></p>
        <p>I wanted to follow up on my previous email to see if you had a chance to consider my proposal and the possibility of being included in your PR list. I understand how busy things can get and wanted to reiterate my enthusiasm for your brand.. I'm truly excited about the potential of collaborating with {{companyName}} and bringing our shared vision to life.</p>
        <p></p>
        <p>Looking forward to hearing from you soon!</p>`
  )

  async function handleSaveFollowups() {
    setErr(null)
    setMsg(null)

    if (user?.plan !== "pro") {
      setShowUpgrade(true)
      return
    }

    try {
      const updatedUser = await saveProfile({
        followupSettings: {
          enabled: fuEnabled,
          delayDays: Math.max(1, Number(fuDelayDays || 1)),
          maxCount: Math.max(0, Number(fuMaxCount || 0)),
          monthlyLimit:
            fuMonthlyLimit === null || (fuMonthlyLimit as unknown as string) === ""
              ? null
              : Math.max(0, Number(fuMonthlyLimit)),
        },
        followupTemplates: fuBody?.trim() ? [{ body: fuBody }] : [],
      })

      localStorage.setItem("user", JSON.stringify(updatedUser))
      setMsg("Follow-up salvo!")
    } catch (e: any) {
      setErr(e?.message || "Erro ao salvar follow-up")
    }
  }

  // ===== Render =====
  return (
    <main className="flex flex-col lg:flex-row lg:h-screen">
      <div className="py-0 lg:py-10 pt-10">
        <section
          className="flex flex-col bg-[#e6e8ec] h-fit lg:h-full lg:min-w-[350px] mr-4 lg:mr-10 rounded-[30px]"
        >
          <h1 className="text-lg text-[#2f2b54] font-bold self-center mt-10">
            {user?.firstName} {user?.lastName}
          </h1>
          <h2 className="text-sm text-[#64748b] self-center mt-5">{user?.role}</h2>
          <h2 className="text-sm text-[#2f2b54] self-center font-bold mt-5 mb-10">
            {user?.plan}
          </h2>

          <div className="flex flex-col gap-[15px] w-full lg:mt-[75px] mb-5 px-10 py-[15px]">
            <IconButton
              icon={
                <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
                  <g fill="none" stroke="currentColor" strokeWidth="2.5">
                    <path
                      strokeLinejoin="round"
                      d="M4 18a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z"
                    />
                    <circle cx="12" cy="7" r="3" />
                  </g>
                </svg>
              }
              onClick={() => setProfileMenu("Personal Information")}
              text="Personal Information"
              className={`w-full gap-2 text-sm font-bold text-[#64748b] px-4 py-[10px] rounded-[20px] [&_svg]:w-5 [&_svg]:h-5
              ${profileMenu === "Personal Information" ? "bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white" : "hover:bg-gray-300 transition"}
              `}
            />

            <IconButton
              icon={
                <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
                  <path
                    fill="currentColor"
                    d="M3 4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h10.5a6.5 6.5 0 0 1-.5-2H3V8l8 5l8-5v3a7 7 0 0 1 .5 0a6.5 6.5 0 0 1 1.5.18V6c0-1.1-.9-2-2-2zm0 2h16l-8 5zm16 6l-2.25 2.25L19 16.5V15a2.5 2.5 0 0 1 2.5 2.5c0 .4-.09.78-.26 1.12l1.09 1.09c.42-.63.67-1.39.67-2.21c0-2.21-1.79-4-4-4zm-3.33 3.29c-.42.63-.67 1.39-.67 2.21c0 2.21 1.79 4 4 4V23l2.25-2.25L19 18.5V20a2.5 2.5 0 0 1-2.5-2.5c0-.4.09-.78.26-1.12z"
                  />
                </svg>
              }
              onClick={() => {
                setProfileMenu("Follow-ups")
                if (user?.plan === "free") setShowUpgrade(true)
              }}
              text={`Follow-ups${user?.plan === "free" ? " (PRO)" : ""}`}
              className={`w-full gap-2 text-sm font-bold text-[#64748b] px-4 py-[10px] rounded-[20px] [&_svg]:w-5 [&_svg]:h-5
              ${profileMenu === "Follow-ups" ? "bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white" : "hover:bg-gray-300 transition"}
              `}
            />

            <IconButton
              icon={
                <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 32 32">
                  <path
                    fill="currentColor"
                    d="M2 9.5A4.5 4.5 0 0 1 6.5 5h19A4.5 4.5 0 0 1 30 9.5v13a4.5 4.5 0 0 1-4.5 4.5h-19A4.5 4.5 0 0 1 2 22.5zM6.5 7A2.5 2.5 0 0 0 4 9.5V11h24V9.5A2.5 2.5 0 0 0 25.5 7zM4 22.5A2.5 2.5 0 0 0 6.5 25h19a2.5 2.5 0 0 0 2.5-2.5V13H4zM21 19h3a1 1 0 1 1 0 2h-3a1 1 0 1 1 0-2"
                  />
                </svg>
              }
              onClick={() => setProfileMenu("Billing & Payments")}
              text="Billing & Payments"
              className={`w-full gap-2 text-sm font-bold text-[#64748b] px-4 py-[10px] rounded-[20px] [&_svg]:w-5 [&_svg]:h-5
              ${profileMenu === "Billing & Payments" ? "bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white" : "hover:bg-gray-300 transition"}
              `}
            />
          </div>
        </section>
      </div>

      <section className="flex flex-col gap-10 w-full pr-4 lg:pr-10">
        <div className="flex flex-col gap-5 h-full">
          {err && <p className="text-red-500 text-center">{err}</p>}
          {msg && <p className="text-green-600 text-center">{msg}</p>}

          {profileMenu === "Personal Information" && (
            <div className="flex flex-col gap-5 py-10">
              <h2 className="text-lg text-[#2f2b54] font-bold">Personal Information</h2>

              <form
                onSubmit={handleSubmit}
                className="flex flex-col lg:grid lg:grid-cols-2 gap-[20px]"
              >
                {personalInformations.map((item) => (
                  <InputText
                    key={item.id}
                    text={item.id}
                    className={item.className}
                    mask={item.mask}
                    value={form[item.field] ?? ""}
                    onChange={(e) => handleChange(item.field, e.target.value)}
                    type={item.type}
                  />
                ))}
                <Button
                  type="submit"
                  text={saving ? "Saving..." : "Save"}
                  className="col-span-2 mt-4"
                  disabled={saving}
                />
              </form>

              {/* Notifications */}
              <div className="bg-[#f0f2f6] rounded-2xl p-4 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[#2f2b54]">Forward replies to my email</div>
                  <div className="text-xs text-[#64748b] mt-1">
                    When a brand replies, also send a copy to {form.email}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleToggleForward(!forwardReplies)}
                  disabled={savingNotif}
                  aria-pressed={forwardReplies}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition disabled:opacity-50 ${
                    forwardReplies ? "bg-[#2f2b54]" : "bg-gray-300"
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 rounded-full bg-white shadow transform transition ${
                      forwardReplies ? "translate-x-5" : "translate-x-0.5"
                    }`}
                  />
                </button>
              </div>

              <IconButton
                icon={
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    width="24"
                    height="24"
                    viewBox="0 0 24 24"
                  >
                    <path
                      fill="currentColor"
                      d="M5 21q-.825 0-1.412-.587T3 19V5q0-.825.588-1.412T5 3h6q.425 0 .713.288T12 4t-.288.713T11 5H5v14h6q.425 0 .713.288T12 20t-.288.713T11 21zm12.175-8H10q-.425 0-.712-.288T9 12t.288-.712T10 11h7.175L15.3 9.125q-.275-.275-.275-.675t.275-.7t.7-.313t.725.288L20.3 11.3q.3.3.3.7t-.3.7l-3.575 3.575q-.3.3-.712.288t-.713-.313q-.275-.3-.262-.712t.287-.688z"
                    />
                  </svg>
                }
                text="Logout"
                onClick={handleLogout}
                className="w-fit self-end gap-2 text-sm font-bold text-red-400 px-4 py-[10px] rounded-[20px] hover:bg-gray-200 transition [&_svg]:w-5 [&_svg]:h-5"
              />
            </div>
          )}

          {profileMenu === "Follow-ups" && (
            <div className="flex flex-col gap-5 max-h-full overflow-y-auto pr-2 py-10">
              <div>
                <h2 className="text-lg text-[#2f2b54] font-bold">Follow-ups</h2>

                <h3 className="my-3 bg-white text-[#64748b] rounded-lg p-4 leading-relaxed text-sm">
                  <strong className="text-[#2f2b54] font-semibold">How it works:</strong> The
                  follow-up system automatically sends additional messages{" "}
                  <strong className="text-[#2f2b54] font-semibold"> after your email has been sent</strong>, as long as the follow-up feature
                  is active.
                  <br />
                  <br />
                  Each follow-up counts as a <strong className="text-[#2f2b54] font-semibold">regular email</strong>, so it will{" "}
                  <strong className="text-[#2f2b54] font-semibold">consume your monthly email limit</strong>.
                  <br />
                  <br />
                  If the recipient <strong className="text-[#2f2b54] font-semibold">replies</strong> to your email at any time, the
                  follow-up flow is <strong className="text-[#2f2b54] font-semibold">automatically stopped</strong> for that email — the
                  system recognizes that no further follow-ups are needed.
                </h3>
              </div>

              <div>
                <label className="flex items-center gap-3 cursor-pointer mb-4">
                  <div className="relative">
                    <input
                      type="checkbox"
                      className="sr-only peer"
                      checked={fuEnabled}
                      onChange={(e) => setFuEnabled(e.target.checked)}
                    />
                    <div className="w-11 h-6 bg-gray-300 rounded-full peer-checked:bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] transition-colors" />
                    <div className="absolute left-1 top-1 bg-white w-4 h-4 rounded-full transition-transform peer-checked:translate-x-5" />
                  </div>
                  <span className="text-gray-800">Enable automatic follow-ups</span>
                </label>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-7">
                  <InputText
                    text="Delay (days)"
                    type="number"
                    className="no-spinner"
                    min={1}
                    value={fuDelayDays?.toString() ?? ""}
                    onChange={(e) => setFuDelayDays(Math.max(1, Number(e.target.value || 1)))}
                  />

                  <InputText
                    text="Max follow-ups per contact"
                    type="number"
                    className="no-spinner"
                    min={0}
                    value={fuMaxCount?.toString() ?? ""}
                    onChange={(e) => setFuMaxCount(Math.max(0, Number(e.target.value || 0)))}
                  />

                  <InputText
                    text="Monthly limit for follow-up"
                    type="number"
                    className="no-spinner"
                    min={0}
                    placeholder="empty = unlimited"
                    value={fuMonthlyLimit?.toString() ?? ""}
                    onChange={(e) => {
                      const v = e.target.value
                      setFuMonthlyLimit(v === "" ? null : Math.max(0, Number(v)))
                    }}
                  />
                </div>
              </div>

              <div className="mt-5">
                <h3 className="font-bold text-[#2f2b54] mb-3 ">Follow-up Message</h3>
                <p className="text-sm text-gray-600 mb-3">
                  This text will be used in all automatic follow-ups. You can use HTML and variables.
                </p>

                <SimpleEmailEditor value={fuBody} onChange={setFuBody} />

                <div className="flex justify-end mt-4">
                  <Button type="button" text="Save Follow-ups" onClick={handleSaveFollowups} />
                </div>
              </div>
            </div>
          )}

          {profileMenu === "Billing & Payments" && (
            <div className="flex flex-col gap-5 py-10">
              <div className="flex items-center">
                <h2 className="text-lg text-[#2f2b54] font-bold">Billing & Payments</h2>

                {!!billing && (
                  <IconButton
                    icon={
                      <svg
                        xmlns="http://www.w3.org/2000/svg"
                        width="20"
                        height="20"
                        viewBox="0 0 24 24"
                        className={billingLoading ? "animate-spin" : undefined}
                      >
                        <path
                          fill="currentColor"
                          d="M22 12c0 5.523-4.477 10-10 10S2 17.523 2 12S6.477 2 12 2v2a8 8 0 1 0 4.5 1.385V8h-2V2h6v2H18a9.99 9.99 0 0 1 4 8"
                        />
                      </svg>
                    }
                    text={billingLoading ? "Refreshing..." : "Refresh"}
                    onClick={loadBilling}
                    disabled={billingLoading}
                    className="ml-auto gap-2 font-bold text-[#2f2b54] hover:text-[#6f6aa1] transition disabled:opacity-50"
                  />
                )}
              </div>

              {billingLoading && (
                <div className="text-sm text-[#64748b]">Loading billing info…</div>
              )}

              {!billingLoading && billing && (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                    <div className="p-4 rounded-[20px] border bg-white">
                      <div className="text-[#64748b] text-sm">Plan</div>
                      <div className="text-[#2f2b54] font-semibold text-sm capitalize">
                        {billing.plan}
                      </div>
                      <div className="text-xs mt-1 opacity-70">
                        Status: {billing.status ?? "—"}
                      </div>
                    </div>

                    <div className="p-4 rounded-[20px] border bg-white">
                      <div className="text-[#64748b] text-sm">Paid through</div>
                      <div className="text-[#2f2b54] font-semibold text-sm">
                        {fmtDate(billing.paidThrough)}
                      </div>
                    </div>

                    <div className="p-4 rounded-[20px] border bg-white">
                      <div className="text-[#64748b] text-sm">Next charge</div>
                      <div className="text-[#2f2b54] font-semibold text-sm">
                        {fmtDate(billing.nextChargeAt)}
                      </div>
                      {billing.cancelAtPeriodEnd && (
                        <div className="text-xs mt-1 text-[#2f2b54]">
                          Will cancel at period end
                        </div>
                      )}
                    </div>
                  </div>

                  {!billingLoading && !!billing && (
                    <div className="flex flex-wrap items-center gap-3 mt-2 justify-between">
                      {billing.plan === "free" && (
                        <Button
                          type="button"
                          text="Upgrade to Pro"
                          onClick={() =>
                            createProCheckoutSession().catch((e) =>
                              setToast({ type: "error", message: e?.message || "Failed to start checkout." })
                            )
                          }
                          className="gradient-brand"
                        />
                      )}

                      {billing.plan === "pro" && (
                        <Button
                          type="button"
                          text="Open Billing Portal"
                          onClick={() =>
                            openBillingPortal().catch((e) =>
                              setToast({ type: "error", message: e?.message || "Failed to open billing portal." })
                            )
                          }
                        />
                      )}

                      {billing.plan === "pro" && !billing.cancelAtPeriodEnd && (
                        <IconButton
                          icon=""
                          text="Cancel at period end"
                          className="font-bold text-red-400 ml-auto"
                          onClick={async () => {
                            try {
                              await cancelAtPeriodEnd()
                              await loadBilling()
                              setToast({ type: "success", message: "Cancellation at period end activated." })
                            } catch (e: any) {
                              setToast({ type: "error", message: e?.message || "Failed to cancel." })
                            }
                          }}
                        />
                      )}
                    </div>
                  )}

                  {billing.plan === "free" && billing.status === "past_due" && (
                    <div className="mt-3 p-3 rounded-[16px] bg-[#fff6f6] border border-red-200 text-sm text-red-700">
                      Payment failed. Please update your card in the Billing Portal to restore Pro access.
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </section>

      <UpgradePlan
        open={showUpgrade}
        onClose={() => setShowUpgrade(false)}
        user={{
          plan: user?.plan,
          monthEmailsSent: user?.monthEmailsSent,
          emailsPerMonthLimit: user?.emailsPerMonthLimit,
        }}
        reason="You need the Pro plan to use this feature. Upgrade to continue automated follow-up."
        ctaLabel="Upgrade to Pro"
      />
      <Toast
        open={!!toast}
        type={toast?.type}
        message={toast?.message || ""}
        onClose={() => setToast(null)}
      />
    </main>
  )
}
