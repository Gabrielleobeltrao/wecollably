import { useState } from "react"
import { Link, useNavigate } from "react-router-dom"
import { Mail, Lock, User as UserIcon, Eye, EyeOff, AlertCircle, ArrowRight, Check, Heart } from "lucide-react"
import { authClient } from "../lib/authClient"
import AuthLayout from "../components/AuthLayout"
import { clearAffiliateAttribution, ensureAffiliateAttributionBeforeSignup } from "../lib/affiliateAttribution"
import { trackAffiliateSupportCodeBeforeSignup } from "../lib/api"

const ERR_MAP: Record<string, string> = {
  USER_ALREADY_EXISTS: "An account with this email already exists. Try logging in.",
  INVALID_EMAIL: "Please enter a valid email address.",
  PASSWORD_TOO_SHORT: "Password must be at least 8 characters.",
}

export default function Register() {
  const navigate = useNavigate()

  const [firstName, setFirstName] = useState("")
  const [lastName,  setLastName]  = useState("")
  const [email,     setEmail]     = useState("")
  const [password,  setPassword]  = useState("")
  const [supportCode, setSupportCode] = useState("")
  const [showPwd,   setShowPwd]   = useState(false)

  const [err, setErr] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const pwdLongEnough = password.length >= 8

  async function onSubmit(ev: React.FormEvent) {
    ev.preventDefault()
    setErr(null)

    if (!firstName.trim() || !lastName.trim() || !email.trim() || password.length < 8) {
      setErr("Fill in name, email, and a password with at least 8 characters.")
      return
    }

    try {
      setLoading(true)
      const normEmail = email.trim().toLowerCase()
      const fullName = `${firstName.trim()} ${lastName.trim()}`.trim()
      // An explicitly entered supporter code takes precedence over a referral link.
      if (supportCode.trim()) await trackAffiliateSupportCodeBeforeSignup(supportCode)
      // Link attribution is optional, so a tracking outage must not block signup.
      await ensureAffiliateAttributionBeforeSignup().catch(() => {})
      const { error } = await authClient.signUp.email({
        email:     normEmail,
        password,
        name:      fullName,
        firstName: firstName.trim(),
        lastName:  lastName.trim(),
        rememberMe: true,
      } as any)

      if (error) {
        const code = String(error.code || "")
        setErr(ERR_MAP[code] || error.message || "Sign up failed")
        return
      }

      // Garantia: signup já cria sessão por padrão, mas pedimos signIn explícito
      // pra cobrir o caso de BA não auto-logar.
      await authClient.signIn.email({ email: normEmail, password, rememberMe: true }).catch(() => null)
      await authClient.getSession()
      clearAffiliateAttribution()
      navigate("/HomeCreator", { replace: true })
    } catch (e: any) {
      setErr(e?.message || "Sign up failed")
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthLayout
      marketingTitle="Join the creators landing collabs on autopilot."
      marketingSubtitle="Free to start. No credit card. Five minutes to your first verified pitch."
    >
      <h1 className="text-2xl sm:text-3xl font-bold text-[#2f2b54] tracking-tight">
        Create your account
      </h1>
      <p className="mt-1.5 text-sm text-[#615a8a]">
        Free forever. Upgrade when the brands roll in.
      </p>

      {err && (
        <div className="mt-5 flex items-start gap-2.5 rounded-2xl bg-red-50 border border-red-100 px-4 py-3 text-sm text-red-700">
          <AlertCircle size={16} className="shrink-0 mt-0.5" />
          <span>{err}</span>
        </div>
      )}

      <form onSubmit={onSubmit} className="mt-7 flex flex-col gap-4">
        {/* First + Last name */}
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-bold text-[#2f2b54] uppercase tracking-wide">First name</span>
            <div className="relative">
              <UserIcon size={15} className="absolute left-4 top-1/2 -translate-y-1/2 text-[#98a2b3] pointer-events-none" />
              <input
                type="text"
                autoComplete="given-name"
                required
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                placeholder="Sofia"
                className="w-full h-12 pl-11 pr-4 rounded-2xl border border-[#e6e8ec] bg-white text-sm text-[#2f2b54] placeholder:text-[#98a2b3] focus:outline-none focus:border-[#2f2b54]/40 focus:ring-2 focus:ring-[#2f2b54]/10 transition"
              />
            </div>
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-bold text-[#2f2b54] uppercase tracking-wide">Last name</span>
            <input
              type="text"
              autoComplete="family-name"
              required
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              placeholder="Martins"
              className="w-full h-12 px-4 rounded-2xl border border-[#e6e8ec] bg-white text-sm text-[#2f2b54] placeholder:text-[#98a2b3] focus:outline-none focus:border-[#2f2b54]/40 focus:ring-2 focus:ring-[#2f2b54]/10 transition"
            />
          </label>
        </div>

        {/* Email */}
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-bold text-[#2f2b54] uppercase tracking-wide">Email</span>
          <div className="relative">
            <Mail size={15} className="absolute left-4 top-1/2 -translate-y-1/2 text-[#98a2b3] pointer-events-none" />
            <input
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full h-12 pl-11 pr-4 rounded-2xl border border-[#e6e8ec] bg-white text-sm text-[#2f2b54] placeholder:text-[#98a2b3] focus:outline-none focus:border-[#2f2b54]/40 focus:ring-2 focus:ring-[#2f2b54]/10 transition"
            />
          </div>
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-bold text-[#2f2b54] uppercase tracking-wide">Support a creator (optional)</span>
          <div className="relative">
            <Heart size={15} className="absolute left-4 top-1/2 -translate-y-1/2 text-[#98a2b3] pointer-events-none" />
            <input
              type="text"
              autoComplete="off"
              value={supportCode}
              onChange={(e) => setSupportCode(e.target.value.toUpperCase())}
              placeholder="Enter their supporter code"
              maxLength={20}
              className="w-full h-12 pl-11 pr-4 rounded-2xl border border-[#e6e8ec] bg-white text-sm text-[#2f2b54] placeholder:text-[#98a2b3] focus:outline-none focus:border-[#2f2b54]/40 focus:ring-2 focus:ring-[#2f2b54]/10 transition"
            />
          </div>
          <span className="text-[10px] text-[#98a2b3]">This records who you support. It does not apply a discount.</span>
        </label>

        {/* Password */}
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-bold text-[#2f2b54] uppercase tracking-wide">Password</span>
          <div className="relative">
            <Lock size={15} className="absolute left-4 top-1/2 -translate-y-1/2 text-[#98a2b3] pointer-events-none" />
            <input
              type={showPwd ? "text" : "password"}
              autoComplete="new-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 8 characters"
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
          <div className={`text-[11px] flex items-center gap-1.5 font-semibold transition ${
            password.length === 0 ? "text-[#98a2b3]"
              : pwdLongEnough ? "text-emerald-600"
              : "text-amber-600"
          }`}>
            <Check size={12} strokeWidth={3} className={pwdLongEnough ? "opacity-100" : "opacity-40"} />
            At least 8 characters
          </div>
        </label>

        <button
          type="submit"
          disabled={loading}
          className="mt-2 h-12 inline-flex items-center justify-center gap-2 rounded-full gradient-brand text-white text-sm font-bold hover:opacity-90 disabled:opacity-50 transition shadow-lg shadow-fuchsia-500/20"
        >
          {loading ? "Creating account…" : (<>Create free account <ArrowRight size={16} /></>)}
        </button>

        <p className="text-[11px] text-center text-[#98a2b3] leading-relaxed">
          By creating an account you agree to our{" "}
          <Link to="/terms" className="text-[#5e51a8] font-semibold hover:underline">Terms</Link>{" "}
          and{" "}
          <Link to="/privacy" className="text-[#5e51a8] font-semibold hover:underline">Privacy Policy</Link>.
        </p>

        <p className="text-center text-sm text-[#615a8a] mt-2">
          Already have an account?{" "}
          <Link to="/login" className="text-[#2f2b54] font-bold hover:underline">
            Log in
          </Link>
        </p>
      </form>
    </AuthLayout>
  )
}
