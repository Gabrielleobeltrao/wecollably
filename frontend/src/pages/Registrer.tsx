import { Link } from "react-router-dom"

/**
 * TEMPORÁRIO — a tela antiga dependia do OAuth Gmail (Connect Gmail button + callback).
 * Como o Gmail foi removido na Etapa 4, signup está desligado até a refatoração
 * de email+senha (futura issue).
 */
export default function Register() {
  return (
    <main className="flex w-full h-dvh justify-center items-center">
      <div className="flex flex-col items-center m-10 max-w-md text-center">
        <img src="/wecollably.svg" className="h-[128px] w-[128px]" />
        <h2 className="text-xl font-bold mb-3 mt-10">Sign up is temporarily disabled</h2>
        <p className="text-sm text-[#64748b] mb-6">
          We're upgrading our onboarding flow. New accounts will reopen shortly.
          If you already have an account, please log in.
        </p>
        <Link
          to="/login"
          className="bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white rounded-full px-6 py-2 text-sm font-bold"
        >
          Go to login
        </Link>
      </div>
    </main>
  )
}
