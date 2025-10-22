import { useMemo, useState } from "react"
import { useSearchParams, useNavigate } from "react-router-dom"
import { resetPasswordApi } from "../lib/api"

export default function ResetPassword() {
  const [sp] = useSearchParams()
  const navigate = useNavigate()

  const uid = useMemo(() => sp.get("uid") || "", [sp])
  const token = useMemo(() => sp.get("token") || "", [sp])

  const [pw, setPw] = useState("")
  const [pw2, setPw2] = useState("")
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [ok, setOk] = useState(false)

  const disabled = !uid || !token

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (pw.length < 8) return setError("Password must be at least 8 characters.")
    if (pw !== pw2) return setError("Passwords do not match.")
    setLoading(true)
    try {
      await resetPasswordApi({ uid, token, newPassword: pw })
      setOk(true)
      setTimeout(() => navigate("/login"), 1500)
    } catch (e: any) {
      setError(e.message || "Failed to reset password")
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="flex w-full h-dvh justify-center items-center">
      <div className="flex flex-col items-center m-10 w-full max-w-md">
        <img src="/wecollably.svg" className="h-[128px] w-[128px]"/>
        <h2 className="text-xl font-bold mb-5 mt-4">Create a new password</h2>

        {disabled ? (
          <p className="text-red-500">Invalid or missing reset link. Please request a new one.</p>
        ) : ok ? (
          <p className="text-green-600 font-medium">Password updated! Redirecting…</p>
        ) : (
          <form onSubmit={onSubmit} className="flex flex-col w-full gap-4">
            {error && <p className="text-red-500">{error}</p>}
            <input
              type="password"
              placeholder="New password"
              className="border rounded-lg h-10 px-3"
              value={pw}
              onChange={e => setPw(e.target.value)}
              required
              minLength={8}
            />
            <input
              type="password"
              placeholder="Confirm password"
              className="border rounded-lg h-10 px-3"
              value={pw2}
              onChange={e => setPw2(e.target.value)}
              required
              minLength={8}
            />
            <button
              type="submit"
              disabled={loading}
              className="gradient-brand text-white rounded-full h-[40px] px-5 text-base font-bold hover:bg-opacity-70 disabled:opacity-60"
            >
              {loading ? "Saving..." : "Save new password"}
            </button>
          </form>
        )}
      </div>
    </main>
  )
}