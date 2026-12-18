import { useEffect, useRef, useState, type FormEvent } from "react"
import { CheckCircle2, FileText } from "lucide-react"
import { useParams } from "react-router-dom"
import BrandLoadingLogo from "../components/BrandLoadingLogo"
import { getPublicEmailForm, recordPublicEmailFormView, submitPublicEmailForm, type EmailForm } from "../lib/api"

export default function PublicEmailForm() {
  const { token = "" } = useParams()
  const viewedTokenRef = useRef("")
  const [data, setData] = useState<{ form: Pick<EmailForm, "name" | "description" | "fields">; recipientName: string } | null>(null)
  const [answers, setAnswers] = useState<Record<string, string | boolean>>({})
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState("")
  useEffect(() => { setData(null); setDone(false); setError(""); getPublicEmailForm(token).then((value) => { setData(value); if (viewedTokenRef.current !== token) { viewedTokenRef.current = token; void recordPublicEmailFormView(token).catch(() => {}) } }).catch(() => setError("This form link is invalid, expired, or already submitted.")) }, [token])
  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError("")
    try { await submitPublicEmailForm(token, answers); setDone(true) }
    catch (cause: any) { setError(cause?.message || "Could not submit the form.") }
    finally { setBusy(false) }
  }
  return <main className="app-canvas flex min-h-dvh items-center justify-center px-4 py-10"><section className="w-full max-w-xl rounded-3xl border border-[#e6e8ec] bg-white p-6 shadow-xl sm:p-9"><div className="flex items-center gap-2 text-[#5e51a8]"><FileText size={17}/><span className="text-[10px] font-bold uppercase tracking-[.16em]">WeCollab Form</span></div>{done ? <div className="py-12 text-center"><CheckCircle2 size={42} className="mx-auto text-emerald-500"/><h1 className="mt-4 text-xl font-bold text-[#2f2b54]">Response received</h1><p className="mt-2 text-sm text-[#64748b]">Thank you. Your response was sent successfully.</p></div> : !data && !error ? <div className="py-12 text-center"><BrandLoadingLogo className="mx-auto h-10 w-10"/></div> : error && !data ? <div className="py-12 text-center"><h1 className="text-lg font-bold text-[#2f2b54]">Form unavailable</h1><p className="mt-2 text-xs text-[#64748b]">{error}</p></div> : data && <><h1 className="mt-4 text-xl font-bold text-[#2f2b54]">{data.form.name}</h1>{data.recipientName && <p className="mt-1 text-xs text-[#64748b]">Hello {data.recipientName},</p>}{data.form.description && <p className="mt-2 text-sm leading-6 text-[#64748b]">{data.form.description}</p>}<form onSubmit={(event) => void submit(event)} className="mt-6 space-y-4">{data.form.fields.map((field) => <label key={field.id} className="block text-xs font-semibold text-[#49435d]">{field.label}{field.required ? " *" : ""}{field.type === "textarea" ? <textarea required={field.required} rows={4} value={String(answers[field.id] || "")} onChange={(event) => setAnswers({ ...answers, [field.id]: event.target.value })} className="mt-1.5 w-full rounded-xl border border-[#e6e8ec] px-3 py-2.5 text-sm font-normal outline-none focus:border-[#5e51a8]"/> : field.type === "select" ? <select required={field.required} value={String(answers[field.id] || "")} onChange={(event) => setAnswers({ ...answers, [field.id]: event.target.value })} className="mt-1.5 h-10 w-full rounded-xl border border-[#e6e8ec] px-3 text-sm font-normal"><option value="">Select an option</option>{field.options.map((option) => <option key={option} value={option}>{option}</option>)}</select> : field.type === "checkbox" ? <span className="mt-2 flex items-center gap-2"><input type="checkbox" checked={answers[field.id] === true} required={field.required} onChange={(event) => setAnswers({ ...answers, [field.id]: event.target.checked })}/><span className="font-normal">Yes</span></span> : <input required={field.required} type={field.type === "number" ? "number" : field.type === "email" ? "email" : "text"} value={String(answers[field.id] || "")} onChange={(event) => setAnswers({ ...answers, [field.id]: event.target.value })} className="mt-1.5 h-10 w-full rounded-xl border border-[#e6e8ec] px-3 text-sm font-normal outline-none focus:border-[#5e51a8]"/>}</label>)}{error && <p role="alert" className="text-xs text-red-600">{error}</p>}<button disabled={busy} className="h-11 w-full rounded-full gradient-brand text-sm font-bold text-white disabled:opacity-50">{busy ? "Sending…" : "Submit response"}</button></form></>}</section></main>
}
