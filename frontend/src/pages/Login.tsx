import { useRef, useState } from "react"
import { Link, useLocation, useNavigate } from "react-router-dom"
import { Mail, Lock, Eye, EyeOff, AlertCircle, ArrowRight } from "lucide-react"
import { authClient } from "../lib/authClient"
import AuthLayout from "../components/AuthLayout"
import { API_ORIGIN, apiFetch, getMyTalentWorkspace } from "../lib/api"

const ERR_MAP: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "Invalid email or password.",
  USER_NOT_FOUND: "Account not found. Try signing up.",
}

function getRequestedPaidPlan(search: string, fromSearch = ""): "pro" | "plus" | "max" | null {
  const plan = new URLSearchParams(search).get("plan") || new URLSearchParams(fromSearch).get("checkoutPlan")
  return plan === "pro" || plan === "plus" || plan === "max" ? plan : null
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  let timeoutId: number | undefined
  const timeout = new Promise<never>((_, reject) => {
    timeoutId = window.setTimeout(() => reject(new Error(message)), timeoutMs)
  })
  return Promise.race([promise, timeout]).finally(() => {
    if (timeoutId !== undefined) window.clearTimeout(timeoutId)
  })
}

export default function Login() {
  const navigate = useNavigate()
  const location = useLocation()
  const { refetch: refreshSession } = authClient.useSession()
  const fromSearch = (location.state as { from?: { search?: string } } | null)?.from?.search || ""
  const requestedPlan = getRequestedPaidPlan(location.search, fromSearch)

  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [showPwd, setShowPwd] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const submitting = useRef(false)

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()

    // Safari and password managers can fill controlled inputs without firing
    // React's onChange event. Read the submitted DOM values before re-rendering
    // for the loading state, so the first Enter submit doesn't replace them
    // with stale empty state.
    const formData = new FormData(e.currentTarget)
    const submittedEmail = String(formData.get("email") ?? email).trim()
    const submittedPassword = String(formData.get("password") ?? password)
    if (!submittedEmail || !submittedPassword || submitting.current) return

    submitting.current = true
    setEmail(submittedEmail)
    setPassword(submittedPassword)
    setError(null)
    setLoading(true)
    try {
      const signIn = await authClient.signIn.email({ email: submittedEmail, password: submittedPassword, rememberMe: true })
      if (signIn.error) {
        const code = String(signIn.error.code || "")
        setError(ERR_MAP[code] || signIn.error.message || "Sign in failed")
        return
      }

      // signIn updates BetterAuth's session hook asynchronously. Refresh that
      // hook before navigating so ProtectedRoute doesn't see the previous
      // signed-out session and immediately send the user back to this page.
      const sessionConfirmed = await withTimeout((async () => {
        for (let attempt = 0; attempt < 6; attempt += 1) {
          const sessionResult = await authClient.getSession({ query: { disableCookieCache: true } })
          if (!sessionResult.error && sessionResult.data?.session && sessionResult.data?.user) return true
          if (attempt < 5) await new Promise(resolve => window.setTimeout(resolve, [250, 500, 750, 1_000, 1_500][attempt]))
        }
        return false
      })(), 15_000, "We couldn't confirm your sign-in. Please try again.")

      if (!sessionConfirmed) {
        setError("We couldn't confirm your sign-in. Please try again.")
        return
      }

      await withTimeout(
        refreshSession({ query: { disableCookieCache: true } }),
        12_000,
        "Your account signed in, but the session is taking too long to sync. Please try again.",
      )

      // Use a fresh, non-cacheable profile response to distinguish Creator and
      // Business accounts. Never navigate into a protected route if this check
      // fails; doing so unmounts the form and loses the typed credentials.
      const userResponse = await apiFetch(`${API_ORIGIN}/user/me`, {
        method: "GET",
        globalLoading: false,
        timeoutMs: 12_000,
        cache: "no-store",
      })
      if (!userResponse.ok) {
        setError("We couldn't verify your account right now. Please try again.")
        return
      }
      const currentUser: any = await userResponse.json().catch(() => null)
      if (!currentUser) {
        setError("We couldn't verify your account right now. Please try again.")
        return
      }
      if (currentUser?.role === "Business") {
        await authClient.signOut().catch(() => undefined)
        setError("This is a Business account. Please use the Business sign-in page.")
        return
      }
      const talentWorkspace = await getMyTalentWorkspace().catch(() => null)
      const activeTalentAssignment = talentWorkspace?.platformRole !== "Adm"
        && talentWorkspace?.creatorViews.some((view) => view.status === "active") === true
      if (activeTalentAssignment) navigate("/talent/overview", { replace: true })
      else navigate(requestedPlan ? `/HomeCreator?checkoutPlan=${requestedPlan}` : "/HomeCreator", { replace: true })
    } catch (e: any) {
      setError(e?.message || "Sign in failed")
    } finally {
      submitting.current = false
      setLoading(false)
    }
  }

  return (
    <AuthLayout
      marketingTitle="Welcome back. Your creator era keeps growing."
      marketingSubtitle="Pick up where you left off — check your inbox, fire off a fresh pitch, and let follow-ups do their thing."
    >
      <h1 className="text-2xl sm:text-3xl font-bold text-[#2f2b54] tracking-tight">
        Sign in
      </h1>
      <p className="mt-1.5 text-sm text-[#615a8a]">
        Sign in with your account email or your WeCollably™ email. Both use the same password.
      </p>

      {error && (
        <div className="mt-5 flex items-start gap-2.5 rounded-2xl bg-red-50 border border-red-100 px-4 py-3 text-sm text-red-700">
          <AlertCircle size={16} className="shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={onSubmit} className="mt-7 flex flex-col gap-4">
        {/* Email */}
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-bold text-[#2f2b54] uppercase tracking-wide">Email</span>
          <div className="relative">
            <Mail size={15} className="absolute left-4 top-1/2 -translate-y-1/2 text-[#98a2b3] pointer-events-none" />
            <input
              name="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="example@wecollably.com"
              className="w-full h-12 pl-11 pr-4 rounded-2xl border border-[#e6e8ec] bg-white text-sm text-[#2f2b54] placeholder:text-[#98a2b3] focus:outline-none focus:border-[#2f2b54]/40 focus:ring-2 focus:ring-[#2f2b54]/10 transition"
            />
          </div>
        </label>

        {/* Password */}
        <label className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[#2f2b54] uppercase tracking-wide">Password</span>
            <Link
              to="/forgot-password"
              className="text-[11px] font-bold text-[#5e51a8] hover:text-[#bf2d99] transition"
            >
              Forgot?
            </Link>
          </div>
          <div className="relative">
            <Lock size={15} className="absolute left-4 top-1/2 -translate-y-1/2 text-[#98a2b3] pointer-events-none" />
            <input
              name="password"
              type={showPwd ? "text" : "password"}
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full h-12 pl-11 pr-12 rounded-2xl border border-[#e6e8ec] bg-white text-sm text-[#2f2b54] placeholder:text-[#98a2b3] focus:outline-none focus:border-[#2f2b54]/40 focus:ring-2 focus:ring-[#2f2b54]/10 transition"
            />
            <button
              type="button"
              onClick={() => setShowPwd((p) => !p)}
              aria-label={showPwd ? "Hide password" : "Show password"}
              className="absolute right-3 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full text-[#98a2b3] hover:text-[#2f2b54] hover:bg-[#f0f2f6] flex items-center justify-center transition"
            >
              {showPwd ? <EyeOff size={15} /> : <Eye size={15} />}
            </button>
          </div>
        </label>

        <button
          type="submit"
          disabled={loading}
          className="mt-2 h-12 inline-flex items-center justify-center gap-2 rounded-full gradient-brand text-white text-sm font-bold hover:opacity-90 disabled:opacity-50 transition shadow-lg shadow-fuchsia-500/20"
        >
          {loading ? "Signing in…" : (<>Sign in <ArrowRight size={16} /></>)}
        </button>

        <p className="text-center text-sm text-[#615a8a] mt-2">
          New here?{" "}
          <Link to={requestedPlan ? `/register?plan=${requestedPlan}` : "/register"} className="text-[#2f2b54] font-bold hover:underline">
            Create an account
          </Link>
        </p>
      </form>
    </AuthLayout>
  )
}
