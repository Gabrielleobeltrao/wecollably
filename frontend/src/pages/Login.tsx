import { useState } from "react"
import { Link, useNavigate } from "react-router-dom"
import { authClient } from "../lib/authClient"
import InputText from "../components/InputText"

const ERR_MAP: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "Invalid email or password.",
  USER_NOT_FOUND: "Account not found. Try signing up.",
  EMAIL_NOT_VERIFIED: "Verify your email before logging in. Check your inbox.",
}

export default function Login() {
  const navigate = useNavigate()

  const [email, setEmail] = useState<string>("")
  const [password, setPassword] = useState<string>("")
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setLoading(true)
    try {
      const { error } = await authClient.signIn.email({ email, password })
      if (error) {
        const code = String(error.code || "")
        setError(ERR_MAP[code] || error.message || "Sign in failed")
        return
      }
      // Força BA a buscar/cachear a session antes de navegar — evita race
      // em que ProtectedRoute.useSession ainda devolve null e redireciona pra /login.
      await authClient.getSession()
      navigate("/HomeCreator", { replace: true })
    } catch (e: any) {
      setError(e?.message || "Sign in failed")
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="flex w-full h-dvh justify-center items-center">
      <div className="flex flex-col items-center m-10 pb-[80px] w-full lg:w-1/3">
        <img src="/wecollably.svg" className="h-[128px] w-[128px]" />
        <h2 className="text-xl font-bold mb-5 mt-10">Welcome Back</h2>
        {error && <p className="text-sm text-red-500 text-center mb-3">{error}</p>}
        <form onSubmit={onSubmit} className="flex flex-col w-full gap-4">
          <InputText
            placeholder="Email"
            type="email"
            value={email}
            required
            onChange={(e) => setEmail(e.target.value)}
          />
          <InputText
            placeholder="Password"
            type="password"
            value={password}
            required
            onChange={(e) => setPassword(e.target.value)}
          />
          <button
            type="button"
            className="self-end text-sm hover:underline"
            onClick={() => navigate("/forgot-password")}
          >
            Forgot your password?
          </button>
          <button
            type="submit"
            disabled={loading}
            className="gradient-brand text-white rounded-full h-[40px] px-5 text-base font-bold hover:opacity-90 disabled:opacity-50"
          >
            {loading ? "Loading..." : "Sign in"}
          </button>
          <p className="text-center text-sm text-[#64748b] mt-2">
            New here? <Link to="/register" className="text-[#2f2b54] font-bold hover:underline">Create an account</Link>
          </p>
        </form>
      </div>
    </main>
  )
}
