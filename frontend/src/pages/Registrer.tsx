import { useState, useEffect } from "react"
import { useNavigate, useSearchParams } from "react-router-dom"
import { connectGmailViaRedirect, completeRegistration, login } from "../lib/api"
import IconButton from "../components/IconButton"
import InputText from "../components/InputText"

export default function Register() {

    const navigate = useNavigate()

    const [gmailEmail, setGmailEmail] = useState<string | null>(null)
    const [rt, setRt] = useState<string | null>(null)
    const [err, setErr] = useState<string | null>(null)
    const [sp] = useSearchParams()
    const [loading, setLoading] = useState(false)

    const [firstName, setFirstName] = useState("")
    const [lastName,  setLastName]  = useState("")
    const [password,  setPassword]  = useState("")
    const [phone,     setPhone]     = useState("")
    const [country,   setCountry]   = useState("")
    const [city,      setCity]      = useState("")

    useEffect(() => {
        const status = sp.get("gmail")
        const email = sp.get("email")
        const token = sp.get("rt")
        const urlError = sp.get("error")
    
        if (status === "connected" && email && token) {
          setGmailEmail(email)
          setRt(token)
        } else if (status === "error" || urlError) {
          setErr(urlError || "Falha ao conectar Gmail")
        }
    }, [sp])

    async function onSubmit(e: React.FormEvent) {
        e.preventDefault();
        setErr(null);
    
        if (!rt) return setErr("Conecte seu Gmail antes de finalizar.");
        if (!firstName || !lastName || password.length < 8) {
          return setErr("Preencha nome, sobrenome e senha (mín. 8 caracteres).");
        }
    
        try {
          setLoading(true);
          const data = await completeRegistration({
            rt,
            firstName,
            lastName,
            password,
            phone,
            country,
            city,
          })
    
          const emailForLogin = gmailEmail ?? data.user?.email
            await login(emailForLogin, password)
            navigate("/HomeCreator")
    
        } catch (e: any) {
          setErr(e?.message || "Erro ao finalizar cadastro");
        } finally {
          setLoading(false);
        }
    }

    return(
        <main className="flex w-full h-dvh justify-center items-center">
            <div className="flex flex-col items-center m-10 pb-[80px] w-full lg:w-1/3">
                <img src="/wecollably.svg" className="h-[128px] w-[128px]"/>
                <h2 className="text-xl font-bold mb-5 mt-10">Get Started</h2>
                <form
                    className="flex flex-col w-full gap-4"
                    onSubmit={onSubmit}
                >
                    {err && <p className="text-red-500 text-center">{err}</p>}
                    <IconButton 
                        icon= {<svg xmlns="http://www.w3.org/2000/svg" width="31.84" height="24" viewBox="0 0 256 193">
                        <path fill="#4285f4" d="M58.182 192.05V93.14L27.507 65.077L0 49.504v125.091c0 9.658 7.825 17.455 17.455 17.455z" />
                        <path fill="#34a853" d="M197.818 192.05h40.727c9.659 0 17.455-7.826 17.455-17.455V49.505l-31.156 17.837l-27.026 25.798z" />
                        <path fill="#ea4335" d="m58.182 93.14l-4.174-38.647l4.174-36.989L128 69.868l69.818-52.364l4.669 34.992l-4.669 40.644L128 145.504z" />
                        <path fill="#fbbc04" d="M197.818 17.504V93.14L256 49.504V26.231c0-21.585-24.64-33.89-41.89-20.945z" />
                        <path fill="#c5221f" d="m0 49.504l26.759 20.07L58.182 93.14V17.504L41.89 5.286C24.61-7.66 0 4.646 0 26.23z" />
                        </svg>}
                        text={gmailEmail ? `Connected: ${gmailEmail}` : "Connect Gmail*"}
                        className={`rounded-full gap-2 h-[40px] w-full px-5 text-base font-bold justify-center transition
                        ${gmailEmail 
                          ? "cursor-not-allowed bg-green-200 hover:bg-green-200" 
                          : "bg-gray-200 text-gray-600 hover:bg-gray-300"}`}
                        onClick={() => connectGmailViaRedirect()}
                    />
                    <div className="flex md:flex-row flex-col gap-4">
                        <InputText 
                            placeholder="First Name*"
                            className="w-full"
                            required = {true}
                            onChange={(e:any)=>setFirstName(e.target.value)}
                        />
                        <InputText 
                            placeholder="Last Name*"
                            className="w-full"
                            required = {true}
                            onChange={(e:any)=>setLastName(e.target.value)}
                        />
                    </div>
                    <InputText 
                        placeholder="Password*"
                        type="password"
                        required = {true}
                        onChange={(e:any)=>setPassword(e.target.value)}
                    />
                    <InputText 
                        placeholder="Phone Number"
                        type="number"
                        onChange={(e:any)=>setPhone(e.target.value)}
                    />
                    <div className="flex md:flex-row flex-col gap-4">
                        <InputText 
                            placeholder="Country"
                            className="w-full"
                            onChange={(e:any)=>setCountry(e.target.value)}
                        />
                        <InputText 
                            placeholder="City"
                            className="w-full"
                            onChange={(e:any)=>setCity(e.target.value)}
                        />
                    </div>
                    <button 
                        type="submit"
                        className="gradient-brand text-white rounded-full h-[40px] px-5 text-base font-bold hover:bg-opacity-70"
                    >
                        {loading ? "Loading..." : "Sing up"}
                    </button>
                </form>
            </div>
        </main>
    )
}