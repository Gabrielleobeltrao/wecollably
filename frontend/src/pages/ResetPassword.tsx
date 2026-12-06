import { useMemo, useState } from "react"
import { useSearchParams, useNavigate } from "react-router-dom"
import { BrandLogoMark } from "../components/BrandIdentity"
import { authClient } from "../lib/authClient"

export default function ResetPassword() {
  const [sp] = useSearchParams()
  const navigate = useNavigate()
  const isBusinessSetup = sp.get("business") === "1"

  // BA gera o link como `${redirectTo}?token=...`
  const token = useMemo(() => sp.get("token") || "", [sp])

  const [pw, setPw] = useState("")
  const [pw2, setPw2] = useState("")
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [ok, setOk] = useState(false)

  const disabled = !token

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (pw.length < 8) return setError("Password must be at least 8 characters.")
    if (pw !== pw2)    return setError("Passwords do not match.")
    setLoading(true)
    try {
      const { error } = await authClient.resetPassword({ token, newPassword: pw })
      if (error) {
        setError(error.message || "Failed to reset password")
        return
      }
      setOk(true)
      setTimeout(() => navigate(isBusinessSetup ? "/business/login" : "/login"), 1500)
    } catch (e: any) {
      setError(e?.message || "Failed to reset password")
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="flex w-full h-dvh justify-center items-center">
      <div className="flex flex-col items-center m-10 w-full max-w-md">
        <BrandLogoMark imageClassName="h-[128px] w-[128px]" trademarkClassName="text-[#2f2b54] text-sm" alt="WeCollably" />
        <h2 className="text-xl font-bold mb-5 mt-4">Create a new password</h2>

        {disabled ? (
          <p className="text-sm text-red-500 text-center">Invalid or missing reset link. Please request a new one.</p>
        ) : ok ? (
          <p className="text-sm text-green-600 font-medium text-center">Password updated! Redirecting…</p>
        ) : (
          <form onSubmit={onSubmit} className="flex flex-col w-full gap-4">
            {error && <p className="text-sm text-red-500 text-center">{error}</p>}
            <input
              type="password"
              placeholder="New password"
              className="bg-[#e6e8ec] rounded-full min-h-[40px] w-full px-5 text-sm font-bold placeholder:text-gray-600 focus:outline-none"
              value={pw}
              onChange={e => setPw(e.target.value)}
              required
              minLength={8}
            />
            <input
              type="password"
              placeholder="Confirm password"
              className="bg-[#e6e8ec] rounded-full min-h-[40px] w-full px-5 text-sm font-bold placeholder:text-gray-600 focus:outline-none"
              value={pw2}
              onChange={e => setPw2(e.target.value)}
              required
              minLength={8}
            />
            <button
              type="submit"
              disabled={loading}
              className="gradient-brand text-white rounded-full h-[40px] px-5 text-base font-bold hover:opacity-90 disabled:opacity-60"
            >
              {loading ? "Saving..." : "Save new password"}
            </button>
          </form>
        )}
      </div>
    </main>
  )
}
