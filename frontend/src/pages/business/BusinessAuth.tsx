import { useEffect, useRef, useState, type FormEvent } from "react"
import { AlertCircle, ArrowRight, Building2, Lock, Mail, UserRound } from "lucide-react"
import { Link, useNavigate, useSearchParams } from "react-router-dom"
import { authClient } from "../../lib/authClient"
import { acceptBusinessInvitation, completeBusinessFirstAccess, createBusinessWorkspace, getBusinessFirstAccessStatus, getBusinessInvitation, getMyBusinessWorkspace } from "../../lib/api"
import { getBusinessLandingPath } from "../../lib/businessAccess"
import { BrandWordmark } from "../../components/BrandIdentity"

type Mode = "login" | "register"

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  let timeoutId: number | undefined
  const timeout = new Promise<never>((_, reject) => {
    timeoutId = window.setTimeout(() => reject(new Error(message)), timeoutMs)
  })
  return Promise.race([promise, timeout]).finally(() => {
    if (timeoutId !== undefined) window.clearTimeout(timeoutId)
  })
}

export default function BusinessAuth({ mode }: { mode: Mode }) {
  const navigate = useNavigate()
  const { refetch: refreshSession } = authClient.useSession()
  const [searchParams] = useSearchParams()
  const inviteToken = searchParams.get("invite") || ""
  const firstAccessRedirect = searchParams.get("firstAccess") === "1"
  const [inviteInfo, setInviteInfo] = useState<{ firstName: string; lastName: string; email: string; platformLogin: boolean; workspaceName: string; expiresAt: string } | null>(null)
  const [inviteLoading, setInviteLoading] = useState(Boolean(inviteToken))
  const [firstName, setFirstName] = useState("")
  const [lastName, setLastName] = useState("")
  const [businessName, setBusinessName] = useState("")
  const [email, setEmail] = useState("")
  const [contactEmail, setContactEmail] = useState("")
  const [password, setPassword] = useState("")
  const [firstAccessPending, setFirstAccessPending] = useState(false)
  const [temporaryPassword, setTemporaryPassword] = useState("")
  const [newPassword, setNewPassword] = useState("")
  const [confirmNewPassword, setConfirmNewPassword] = useState("")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const submitting = useRef(false)

  useEffect(() => {
    if (!inviteToken) { setInviteInfo(null); setInviteLoading(false); return }
    let active = true
    setInviteLoading(true)
    getBusinessInvitation(inviteToken)
      .then(({ invitation }) => {
        if (!active) return
        setInviteInfo(invitation)
        setFirstName(invitation.firstName)
        setLastName(invitation.lastName)
        setEmail(invitation.email)
        setError("")
      })
      .catch((cause: any) => {
        if (!active) return
        setInviteInfo(null)
        setError(String(cause?.message || "This team invitation is invalid or expired."))
      })
      .finally(() => { if (active) setInviteLoading(false) })
    return () => { active = false }
  }, [inviteToken])

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    // Safari/password managers may fill controlled fields without firing
    // React's onChange. Read the actual submitted values before busy state
    // triggers a render, then sync them into React state to prevent emptying.
    const formData = new FormData(event.currentTarget)
    const submittedEmail = String(formData.get("email") ?? email).trim().toLowerCase()
    const submittedPassword = String(formData.get("password") ?? formData.get("newPassword") ?? password)
    const submittedTemporaryPassword = String(formData.get("temporaryPassword") ?? temporaryPassword)
    const submittedNewPassword = String(formData.get("newPassword") ?? newPassword)
    const submittedConfirmNewPassword = String(formData.get("confirmNewPassword") ?? confirmNewPassword)
    if (submitting.current) return

    if (firstAccessPending) {
      setNewPassword(submittedNewPassword)
      setConfirmNewPassword(submittedConfirmNewPassword)
    } else {
      setEmail(submittedEmail)
      setPassword(submittedPassword)
    }
    submitting.current = true
    setError("")
    setBusy(true)
    const normalizedEmail = (inviteInfo?.email || submittedEmail).trim().toLowerCase()
    try {
      if (inviteToken && !inviteInfo) throw new Error("This team invitation is invalid or expired.")
      if (mode === "login") {
        if (firstAccessPending) {
          if (submittedNewPassword.length < 8) throw new Error("Password must contain at least 8 characters.")
          if (submittedNewPassword !== submittedConfirmNewPassword) throw new Error("The passwords do not match.")
          const changed: any = await (authClient as any).changePassword({
            currentPassword: submittedTemporaryPassword,
            newPassword: submittedNewPassword,
            revokeOtherSessions: true,
          })
          if (changed?.error) throw new Error(changed.error.message || "Could not set your password.")
          await completeBusinessFirstAccess(submittedNewPassword)
          const workspace = await getMyBusinessWorkspace()
          navigate(getBusinessLandingPath(workspace), { replace: true })
          return
        }

        const result = await authClient.signIn.email({ email: normalizedEmail, password: submittedPassword, rememberMe: true })
        if (result.error) throw new Error(result.error.message || "Business sign in failed.")
        const sessionConfirmed = await withTimeout((async () => {
          for (let attempt = 0; attempt < 6; attempt += 1) {
            const sessionResult = await authClient.getSession({ query: { disableCookieCache: true } })
            if (!sessionResult.error && sessionResult.data?.session && sessionResult.data?.user) return true
            if (attempt < 5) await new Promise(resolve => window.setTimeout(resolve, [250, 500, 750, 1_000, 1_500][attempt]))
          }
          return false
        })(), 15_000, "We couldn't confirm your sign-in. Please try again.")
        if (!sessionConfirmed) throw new Error("We couldn't confirm your sign-in. Please try again.")
        await withTimeout(
          refreshSession({ query: { disableCookieCache: true } }),
          12_000,
          "Your account signed in, but the session is taking too long to sync. Please try again.",
        )
        if (inviteToken) await acceptBusinessInvitation(inviteToken)
        const firstAccess = await getBusinessFirstAccessStatus()
        if (firstAccess.required) {
          setEmail(normalizedEmail)
          setTemporaryPassword(password)
          setPassword("")
          setFirstAccessPending(true)
          return
        }
        const workspace = await getMyBusinessWorkspace()
        navigate(getBusinessLandingPath(workspace), { replace: true })
        return
      }

      if (!inviteToken && businessName.trim().length < 2) throw new Error("Enter your business name.")
      const signupFirstName = inviteInfo?.firstName || firstName.trim()
      const signupLastName = inviteInfo?.lastName || lastName.trim()
      if (!signupFirstName || !signupLastName) throw new Error("Enter the account owner’s first and last name.")
      if (submittedPassword.length < 8) throw new Error("Password must contain at least 8 characters.")
      if (!inviteToken && !contactEmail.trim()) throw new Error("Enter a business contact email.")

      const fullName = `${signupFirstName} ${signupLastName}`
      const signup = await authClient.signUp.email({
        email: normalizedEmail,
        password: submittedPassword,
        name: fullName,
        firstName: signupFirstName,
        lastName: signupLastName,
        rememberMe: true,
        ...(inviteInfo?.platformLogin ? { fetchOptions: { headers: { "x-business-invite-token": inviteToken } } } : {}),
      } as any)
      if (signup.error) throw new Error(signup.error.message || "Business account creation failed.")
      const signIn = await authClient.signIn.email({ email: normalizedEmail, password: submittedPassword, rememberMe: true })
      if (signIn.error) throw new Error(signIn.error.message || "Business sign in failed after account creation.")
      const sessionConfirmed = await withTimeout((async () => {
        for (let attempt = 0; attempt < 6; attempt += 1) {
          const sessionResult = await authClient.getSession({ query: { disableCookieCache: true } })
          if (!sessionResult.error && sessionResult.data?.session && sessionResult.data?.user) return true
          if (attempt < 5) await new Promise(resolve => window.setTimeout(resolve, [250, 500, 750, 1_000, 1_500][attempt]))
        }
        return false
      })(), 15_000, "We couldn't confirm your sign-in. Please try again.")
      if (!sessionConfirmed) throw new Error("We couldn't confirm your sign-in. Please try again.")
      await withTimeout(
        refreshSession({ query: { disableCookieCache: true } }),
        12_000,
        "Your account signed in, but the session is taking too long to sync. Please try again.",
      )
      let workspace
      if (inviteToken) {
        await acceptBusinessInvitation(inviteToken)
        workspace = await getMyBusinessWorkspace()
      } else {
        workspace = await createBusinessWorkspace({ name: businessName.trim(), contactEmail: contactEmail.trim() })
      }
      navigate(getBusinessLandingPath(workspace), { replace: true })
    } catch (cause: any) {
      const message = String(cause?.message || "Could not open your business workspace.")
      if (message === "business_workspace_not_found") {
        setError("This login does not have a business workspace yet. Create one or open the invitation sent to your email.")
      } else if (message === "business_invitation_email_mismatch") {
        setError("Use the generated WeCollably™ sign-in email shown on this invitation.")
      } else if (message === "USER_ALREADY_EXISTS" || /already exists|already registered/i.test(message)) {
        setError("An account already uses this email. Sign in, or use the invitation link if you were invited to a workspace.")
      } else setError(message.replaceAll("_", " "))
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }

  const loginHref = inviteToken ? `/business/login?invite=${encodeURIComponent(inviteToken)}` : "/business/login"

  return <main className="grid min-h-dvh bg-[#fbfaff] lg:grid-cols-2">
    <aside className="relative hidden overflow-hidden gradient-brand p-12 text-white lg:flex lg:flex-col lg:justify-between"><div className="absolute -left-20 -top-24 h-96 w-96 rounded-full bg-pink-300/40 blur-3xl" /><div className="absolute -bottom-24 -right-20 h-96 w-96 rounded-full bg-amber-200/35 blur-3xl" /><Link to="/for-business" className="relative flex items-center gap-2"><img src="/wecollably-white.svg" className="h-9 w-9" alt="" /><span className="text-xl font-bold"><BrandWordmark trademarkColor="#ffffff" /> for Business</span></Link><div className="relative max-w-lg"><span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-bold"><Building2 size={14} /> Business workspace access</span><h1 className="mt-6 text-4xl font-black leading-tight">Keep your creator partnerships moving.</h1><p className="mt-4 leading-7 text-white/80">Share an inbox with your team, organize business contacts and build a home for your brand on WeCollably™.</p><div className="mt-8 flex gap-3 text-xs font-bold"><span className="rounded-full border border-white/20 bg-white/10 px-3 py-2">Shared inbox</span><span className="rounded-full border border-white/20 bg-white/10 px-3 py-2">Team roles</span><span className="rounded-full border border-white/20 bg-white/10 px-3 py-2">Business profile</span></div></div><div className="relative text-xs text-white/65">© {new Date().getFullYear()} WeCollably™</div></aside>

    <section className="flex items-center justify-center px-5 py-10 sm:px-9"><div className="w-full max-w-lg"><Link to="/for-business" className="mb-7 inline-flex items-center gap-2 lg:hidden"><img src="/wecollably.svg" className="h-8 w-8" alt="" /><span className="font-bold gradient-brand-text"><BrandWordmark /> for Business</span></Link><div className="mb-7"><div className="text-[10px] font-extrabold uppercase tracking-[.16em] text-[#8a7db5]">{firstAccessPending ? "Secure first access" : inviteToken ? "Team invitation" : "Business workspace"}</div><h2 className="mt-2 text-3xl font-black tracking-tight text-[#2f2b54]">{firstAccessPending ? "Create your password" : mode === "login" ? "Welcome back" : inviteToken ? "Join your team" : "Create your account and workspace"}</h2><p className="mt-2 text-sm leading-6 text-[#77718f]">{firstAccessPending ? "Your temporary code worked. Choose a personal password to finish setting up your account." : mode === "login" ? inviteToken ? "Sign in with the WeCollably™ address prepared for your team." : "Use your account email or WeCollably™ address. Team members can also sign in with their recovery email after setup; use the same password." : inviteToken ? "Create your account using the WeCollably™ login prepared for your team." : "Create your personal sign-in and company workspace together. Your account becomes the workspace owner, while your Business profile stays separate."}</p></div>
      {firstAccessRedirect && mode === "login" && !firstAccessPending && <div className="mb-5 rounded-2xl border border-[#e9e4f1] bg-white px-4 py-3 text-xs leading-5 text-[#746d84]">This team account needs first-time setup. Sign in with its WeCollably™ address and the temporary code sent to the recovery email.</div>}
      {error && <div role="alert" className="mb-5 flex items-start gap-2.5 rounded-2xl border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-700"><AlertCircle size={16} className="mt-0.5 shrink-0" /><span>{error}</span></div>}
      {inviteToken && inviteInfo && <div className="mb-5 rounded-2xl border border-[#e9e4f1] bg-white p-4"><div className="text-[10px] font-extrabold uppercase tracking-wide text-[#8a7db5]">{inviteInfo.workspaceName} team account</div>{(inviteInfo.firstName || inviteInfo.lastName) && <div className="mt-1 text-sm font-bold text-[#302b4e]">{inviteInfo.firstName} {inviteInfo.lastName}</div>}<div className="mt-1 text-sm font-semibold text-[#655393]">{inviteInfo.email}</div><p className="mt-1.5 text-[11px] leading-5 text-[#89839a]">{inviteInfo.platformLogin ? "Use this WeCollably™ address to sign in. The recovery email is only used for the invitation and account recovery." : "This invitation was created before WeCollably™ team logins were introduced. Sign in using the invited email address."}</p></div>}
      <form onSubmit={onSubmit} className="space-y-4">
        {mode === "register" && (!inviteToken || Boolean(inviteInfo && !inviteInfo.platformLogin)) && <>
          <div className="grid grid-cols-2 gap-3"><Field label="First name" icon={<UserRound size={15} />} value={firstName} onChange={setFirstName} placeholder="First name" autoComplete="given-name" required /><Field label="Last name" value={lastName} onChange={setLastName} placeholder="Last name" autoComplete="family-name" required /></div>
          {!inviteToken && <Field label="Business name" icon={<Building2 size={15} />} value={businessName} onChange={setBusinessName} placeholder="Your company" required />}
        </>}
        {!firstAccessPending && <Field name="email" label={inviteInfo?.platformLogin ? "WeCollably™ sign-in email" : mode === "login" ? "Email" : !inviteToken ? "Personal account email" : "Account email"} icon={<Mail size={15} />} type="email" value={inviteInfo?.email || email} onChange={setEmail} placeholder={inviteInfo?.platformLogin || mode === "login" ? "first.business@wecollably.com" : "you@company.com"} autoComplete="email" required readOnly={Boolean(inviteToken)} />}
        {mode === "register" && !inviteToken && <>
          <Field label="Business contact email" icon={<Mail size={15} />} type="email" value={contactEmail} onChange={setContactEmail} placeholder="partnerships@company.com" autoComplete="email" required />
        </>}
        {firstAccessPending ? <>
          <div className="rounded-2xl border border-[#e9e4f1] bg-white px-4 py-3"><div className="text-[9px] font-extrabold uppercase tracking-wide text-[#8a7db5]">WeCollably™ sign-in email</div><div className="mt-1 break-all text-sm font-bold text-[#514a68]">{email}</div><p className="mt-1 text-[10px] leading-4 text-[#9690a4]">Your recovery email is only used for account recovery; sign in with this WeCollably™ address.</p></div>
          <Field name="newPassword" label="New password" icon={<Lock size={15} />} type="password" value={newPassword} onChange={setNewPassword} placeholder="At least 8 characters" autoComplete="new-password" required />
          <Field name="confirmNewPassword" label="Confirm new password" icon={<Lock size={15} />} type="password" value={confirmNewPassword} onChange={setConfirmNewPassword} placeholder="Enter your new password again" autoComplete="new-password" required />
        </> : <Field name={mode === "login" ? "password" : "newPassword"} label={mode === "login" ? "Password or temporary access code" : "Password"} icon={<Lock size={15} />} type="password" value={password} onChange={setPassword} placeholder="At least 8 characters" autoComplete={mode === "login" ? "current-password" : "new-password"} required />}
        <button type="submit" disabled={busy || inviteLoading || Boolean(inviteToken && !inviteInfo)} className="mt-3 inline-flex h-12 w-full items-center justify-center gap-2 rounded-full gradient-brand text-sm font-bold text-white shadow-lg shadow-fuchsia-500/15 disabled:opacity-55">{busy || inviteLoading ? "Please wait…" : <>{firstAccessPending ? "Set password and continue" : mode === "login" ? "Sign in to business" : inviteToken ? "Accept invitation" : "Create account + workspace"} <ArrowRight size={16} /></>}</button>
      </form>
      {!firstAccessPending && <p className="mt-6 text-center text-sm text-[#77718f]">{mode === "login" ? <>New to WeCollably™ for Business? <Link to={inviteToken ? `/business/register?invite=${encodeURIComponent(inviteToken)}` : "/business/register"} className="font-bold text-[#5e51a8]">Create an account</Link></> : <>Already have an account? <Link to={loginHref} className="font-bold text-[#5e51a8]">Business log in</Link></>}</p>}
      <p className="mt-6 text-center text-[11px] text-[#a09aae]">Your personal account and Business workspace are separate parts of this setup.</p>
    </div></section>
  </main>
}

function Field({ name, label, icon, type = "text", value, onChange, placeholder, autoComplete, required = false, readOnly = false }: {
  name?: string
  label: string; icon?: React.ReactNode; type?: string; value: string; onChange: (value: string) => void
  placeholder: string; autoComplete?: string; required?: boolean; readOnly?: boolean
}) {
  return <label className="block"><span className="mb-1.5 block text-[10px] font-extrabold uppercase tracking-wide text-[#655d79]">{label}</span><span className="relative block">{icon && <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[#a09aae]">{icon}</span>}<input name={name} type={type} value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} autoComplete={autoComplete} required={required} readOnly={readOnly} className={`h-12 w-full rounded-2xl border border-[#e6e1ee] bg-white text-sm text-[#2f2b54] outline-none transition placeholder:text-[#aaa4b8] focus:border-[#8e80bf] focus:ring-2 focus:ring-[#8e80bf]/10 read-only:bg-[#faf9fc] ${icon ? "pl-11" : "px-4"}`} /></span></label>
}
