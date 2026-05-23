import { useState } from "react"
import { Link, useNavigate } from "react-router-dom"
import { signup } from "../lib/api"
import InputText from "../components/InputText"

const ERROR_MESSAGES: Record<string, string> = {
  invalid_email:            "Please enter a valid email address.",
  firstName_too_short:      "First name must be at least 2 characters.",
  lastName_too_short:       "Last name must be at least 2 characters.",
  password_too_short:       "Password must be at least 8 characters.",
  email_already_registered: "This email is already registered. Try logging in.",
  server_error:             "Something went wrong. Please try again.",
}

export default function Register() {
  const navigate = useNavigate()

  const [firstName, setFirstName] = useState("")
  const [lastName,  setLastName]  = useState("")
  const [email,     setEmail]     = useState("")
  const [password,  setPassword]  = useState("")
  const [phone,     setPhone]     = useState("")
  const [country,   setCountry]   = useState("")
  const [city,      setCity]      = useState("")

  const [err, setErr] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  async function onSubmit(ev: React.FormEvent) {
    ev.preventDefault()
    setErr(null)

    if (!firstName.trim() || !lastName.trim() || !email.trim() || password.length < 8) {
      setErr("Fill in name, email and a password with at least 8 characters.")
      return
    }

    try {
      setLoading(true)
      await signup({
        email,
        firstName,
        lastName,
        password,
        phone:   phone   || undefined,
        country: country || undefined,
        city:    city    || undefined,
      })
      navigate("/HomeCreator")
    } catch (e: any) {
      const code = String(e?.message || "")
      setErr(ERROR_MESSAGES[code] || code || "Sign up failed")
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="flex w-full h-dvh justify-center items-center">
      <div className="flex flex-col items-center m-10 pb-[80px] w-full lg:w-1/3">
        <img src="/wecollably.svg" className="h-[96px] w-[96px]" />
        <h2 className="text-xl font-bold mb-5 mt-6">Create your account</h2>

        <form className="flex flex-col w-full gap-4" onSubmit={onSubmit}>
          {err && <p className="text-sm text-red-500 text-center">{err}</p>}

          <div className="flex md:flex-row flex-col gap-4">
            <InputText
              text="First name*"
              placeholder="First name"
              className="w-full"
              required
              value={firstName}
              onChange={(e: any) => setFirstName(e.target.value)}
            />
            <InputText
              text="Last name*"
              placeholder="Last name"
              className="w-full"
              required
              value={lastName}
              onChange={(e: any) => setLastName(e.target.value)}
            />
          </div>

          <InputText
            text="Email*"
            type="email"
            placeholder="you@example.com"
            className="w-full"
            required
            value={email}
            onChange={(e: any) => setEmail(e.target.value)}
          />

          <InputText
            text="Password* (min 8 chars)"
            type="password"
            placeholder="Password"
            className="w-full"
            required
            value={password}
            onChange={(e: any) => setPassword(e.target.value)}
          />

          <div className="flex md:flex-row flex-col gap-4">
            <InputText
              text="Phone"
              placeholder="(optional)"
              className="w-full"
              value={phone}
              onChange={(e: any) => setPhone(e.target.value)}
            />
            <InputText
              text="Country"
              placeholder="(optional)"
              className="w-full"
              value={country}
              onChange={(e: any) => setCountry(e.target.value)}
            />
            <InputText
              text="City"
              placeholder="(optional)"
              className="w-full"
              value={city}
              onChange={(e: any) => setCity(e.target.value)}
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="mt-4 bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white rounded-full h-[44px] text-sm font-bold disabled:opacity-50"
          >
            {loading ? "Creating…" : "Sign up"}
          </button>

          <p className="text-center text-sm text-[#64748b] mt-2">
            Already have an account?{" "}
            <Link to="/login" className="text-[#2f2b54] font-bold hover:underline">
              Log in
            </Link>
          </p>
        </form>
      </div>
    </main>
  )
}
