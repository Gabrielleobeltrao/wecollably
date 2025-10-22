import { useState } from "react"
import { requestPasswordReset } from "../lib/api"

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
      await requestPasswordReset(email.trim())
      setSent(true)
    } catch (e: any) {
      setError(e.message || "Failed to request reset")
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="flex w-full h-dvh justify-center items-center">
      <div className="flex flex-col items-center m-10 w-full max-w-md">
        <img src="/wecollably.svg" className="h-[128px] w-[128px]"/>
        <h2 className="text-xl font-bold mb-5 mt-4">Forgot your password?</h2>

        {sent ? (
          <p className="text-center text-gray-700">
            If the email exists, we’ve sent instructions to <strong>{email}</strong>.
            Please check your inbox (and spam).
          </p>
        ) : (
          <form onSubmit={onSubmit} className="flex flex-col w-full gap-4">
            {error && <p className="text-red-500">{error}</p>}
            <input
              type="email"
              required
              placeholder="Your email"
              className="border rounded-lg h-10 px-3"
              value={email}
              onChange={e => setEmail(e.target.value)}
            />
            <button
              type="submit"
              disabled={loading}
              className="gradient-brand text-white rounded-full h-[40px] px-5 text-base font-bold hover:bg-opacity-70 disabled:opacity-60"
            >
              {loading ? "Sending..." : "Send reset link"}
            </button>
          </form>
        )}
      </div>
    </main>
  )
}