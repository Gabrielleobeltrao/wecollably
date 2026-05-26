import { useState } from "react"
import { Link } from "react-router-dom"
import { Mail, CheckCircle2 } from "lucide-react"
import { authClient } from "../lib/authClient"
import InputText from "../components/InputText"

const ERR_MAP: Record<string, string> = {
  USER_ALREADY_EXISTS: "An account with this email already exists. Try logging in.",
  INVALID_EMAIL: "Please enter a valid email address.",
  PASSWORD_TOO_SHORT: "Password must be at least 8 characters.",
}

export default function Register() {
  const [firstName, setFirstName] = useState("")
  const [lastName,  setLastName]  = useState("")
  const [email,     setEmail]     = useState("")
  const [password,  setPassword]  = useState("")
  const [phone,     setPhone]     = useState("")
  const [country,   setCountry]   = useState("")
  const [city,      setCity]      = useState("")

  const [err, setErr] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [verifyEmail, setVerifyEmail] = useState<string | null>(null)

  async function onSubmit(ev: React.FormEvent) {
    ev.preventDefault()
    setErr(null)

    if (!firstName.trim() || !lastName.trim() || !email.trim() || password.length < 8) {
      setErr("Fill in name, email and a password with at least 8 characters.")
      return
    }

    try {
      setLoading(true)
      const fullName = `${firstName.trim()} ${lastName.trim()}`.trim()
      const { error } = await authClient.signUp.email({
        email:     email.trim().toLowerCase(),
        password,
        name:      fullName,
        firstName: firstName.trim(),
        lastName:  lastName.trim(),
        phone:     phone || undefined,
        country:   country || undefined,
        city:      city || undefined,
      } as any)

      if (error) {
        const code = String(error.code || "")
        setErr(ERR_MAP[code] || error.message || "Sign up failed")
        return
      }

      // Email verification required — mostra tela "check your inbox"
      setVerifyEmail(email.trim().toLowerCase())
    } catch (e: any) {
      setErr(e?.message || "Sign up failed")
    } finally {
      setLoading(false)
    }
  }

  // ===== Estado pós-signup: aguardando verificação =====
  if (verifyEmail) {
    return (
      <main className="flex w-full h-dvh justify-center items-center px-4">
        <div className="flex flex-col items-center text-center max-w-md">
          <div className="w-16 h-16 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] flex items-center justify-center text-white mb-6">
            <Mail size={28} />
          </div>
          <h2 className="text-xl font-bold text-[#2f2b54] mb-3">Check your email</h2>
          <p className="text-sm text-[#64748b] mb-6">
            We sent a verification link to <span className="font-semibold text-[#2f2b54]">{verifyEmail}</span>.
            Click it to finish creating your account.
          </p>
          <div className="flex gap-2 items-center text-xs text-[#98a2b3] mb-6">
            <CheckCircle2 size={14} />
            <span>You'll be signed in automatically once verified.</span>
          </div>
          <Link
            to="/login"
            className="text-sm text-[#2f2b54] font-bold hover:underline"
          >
            Go to login
          </Link>
        </div>
      </main>
    )
  }

  // ===== Formulário de signup =====
  return (
    <main className="flex w-full h-dvh justify-center items-center">
      <div className="flex flex-col items-center m-10 pb-[80px] w-full lg:w-1/3">
        <img src="/wecollably.svg" className="h-[96px] w-[96px]" />
        <h2 className="text-xl font-bold mb-5 mt-6">Create your account</h2>

        <form className="flex flex-col w-full gap-4" onSubmit={onSubmit}>
          {err && <p className="text-sm text-red-500 text-center">{err}</p>}

          <div className="flex md:flex-row flex-col gap-4">
            <InputText text="First name*" placeholder="First name" className="w-full" required value={firstName} onChange={(e: any) => setFirstName(e.target.value)} />
            <InputText text="Last name*"  placeholder="Last name"  className="w-full" required value={lastName}  onChange={(e: any) => setLastName(e.target.value)} />
          </div>

          <InputText text="Email*" type="email" placeholder="you@example.com" className="w-full" required value={email} onChange={(e: any) => setEmail(e.target.value)} />
          <InputText text="Password* (min 8 chars)" type="password" placeholder="Password" className="w-full" required value={password} onChange={(e: any) => setPassword(e.target.value)} />

          <div className="flex md:flex-row flex-col gap-4">
            <InputText text="Phone"   placeholder="(optional)" className="w-full" value={phone}   onChange={(e: any) => setPhone(e.target.value)} />
            <InputText text="Country" placeholder="(optional)" className="w-full" value={country} onChange={(e: any) => setCountry(e.target.value)} />
            <InputText text="City"    placeholder="(optional)" className="w-full" value={city}    onChange={(e: any) => setCity(e.target.value)} />
          </div>

          <button type="submit" disabled={loading} className="mt-4 bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white rounded-full h-[44px] text-sm font-bold disabled:opacity-50">
            {loading ? "Creating…" : "Sign up"}
          </button>

          <p className="text-center text-sm text-[#64748b] mt-2">
            Already have an account? <Link to="/login" className="text-[#2f2b54] font-bold hover:underline">Log in</Link>
          </p>
        </form>
      </div>
    </main>
  )
}
