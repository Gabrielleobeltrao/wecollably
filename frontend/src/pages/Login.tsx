import { useState } from "react"
import { login } from "../lib/api"
import { useNavigate } from "react-router-dom"
import InputText from "../components/InputText"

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
            await login(email, password)
            navigate("/HomeCreator")
        } catch (e: any) {
            setError(e.message)
        } finally {
          setLoading(false)
        }
    }

    return (
        <main className="flex w-full h-dvh justify-center items-center">
            <div className="flex flex-col items-center m-10 pb-[80px] w-full lg:w-1/3">
                <img src="/wecollably.svg" className="h-[128px] w-[128px]"/>
                <h2 className="text-xl font-bold mb-5 mt-10">Welcome Back</h2>
                {error && <p className="text-red-500">{error}</p>}
                <form 
                    onSubmit={onSubmit}
                    className="flex flex-col w-full gap-4"
                >
                    <InputText 
                        placeholder="Email"
                        type="email"
                        onChange= {(e) => setEmail(e.target.value)}
                    />
                    <InputText 
                        placeholder="Password"
                        type="password"
                        onChange= {(e) => setPassword(e.target.value)}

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
                        className="gradient-brand text-white rounded-full h-[40px] px-5 text-base font-bold hover:bg-opacity-70"
                    >
                        {loading ? "Loading..." : "Sign in"}
                    </button>
                </form>
            </div>
        </main>
    )
}