import { useState } from "react"
import { Link } from "react-router-dom"
import { BrandLogoMark } from "../components/BrandIdentity"
import { authClient } from "../lib/authClient"
import InputText from "../components/InputText"

const FRONT_BASE = (import.meta.env.VITE_FRONT_URL ?? window.location.origin).replace(/\/+$/, "")

export default function ForgotPassword() {
  const [email, setEmail] = useState("")
  const [sent, setSent] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setLoading(true)
    try {
      const { error } = await authClient.requestPasswordReset({
        email:      email.trim().toLowerCase(),
        redirectTo: `${FRONT_BASE}/reset-password`,
      })
      if (error) {
        setError(error.message || "Failed to request reset")
        return
      }
      setSent(true)
    } catch (e: any) {
      setError(e?.message || "Failed to request reset")
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="flex w-full h-dvh justify-center items-center">
      <div className="flex flex-col items-center m-10 w-full max-w-md">
        <BrandLogoMark imageClassName="h-[128px] w-[128px]" trademarkClassName="text-[#2f2b54] text-sm" alt="WeCollably" />
        <h2 className="text-xl font-bold mb-5 mt-4">Forgot your password?</h2>

        {sent ? (
          <>
            <p className="text-center text-sm text-[#64748b]">
              If an account exists for <strong className="text-[#2f2b54]">{email}</strong>,
              we've sent a reset link. Check your inbox (and spam).
            </p>
            <Link to="/login" className="mt-6 text-sm text-[#2f2b54] font-bold hover:underline">
              Back to login
            </Link>
          </>
        ) : (
          <form onSubmit={onSubmit} className="flex flex-col w-full gap-4">
            {error && <p className="text-sm text-red-500 text-center">{error}</p>}
            <InputText
              type="email"
              required
              placeholder="External email used to register"
              value={email}
              onChange={e => setEmail(e.target.value)}
            />
            <p className="-mt-2 text-xs leading-5 text-[#77718f]">
              Use the external email registered to your Creator account. Business team members should use their external recovery email.
            </p>
            <button
              type="submit"
              disabled={loading}
              className="gradient-brand text-white rounded-full h-[40px] px-5 text-base font-bold hover:opacity-90 disabled:opacity-60"
            >
              {loading ? "Sending..." : "Send reset link"}
            </button>
            <p className="text-center text-sm text-[#64748b] mt-2">
              <Link to="/login" className="text-[#2f2b54] font-bold hover:underline">Back to login</Link>
            </p>
          </form>
        )}
      </div>
    </main>
  )
}
