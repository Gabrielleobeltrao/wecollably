import { useEffect, useState } from "react"
import { Link } from "react-router-dom"
import { FileText } from "lucide-react"
import { listTalentEmailTemplates, type TalentEmailTemplate, type TalentEmailTemplateType } from "../../lib/api"

export default function TalentTemplatePicker({ onApply, disabled = false, templateType = "initial" }: { onApply: (template: TalentEmailTemplate | null) => void; disabled?: boolean; templateType?: TalentEmailTemplateType }) {
  const [templates, setTemplates] = useState<TalentEmailTemplate[]>([])
  const [selectedId, setSelectedId] = useState("")
  useEffect(() => { let live = true; listTalentEmailTemplates().then((rows) => { if (live) setTemplates(rows) }).catch(() => {}); return () => { live = false } }, [])
  const availableTemplates = templates.filter((template) => (template.type || "initial") === templateType)
  return <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#ece8f2] bg-[#fbfaff] p-2.5">
    <FileText size={14} className="shrink-0 text-[#806bb8]" />
    <label className="min-w-[150px] flex-1 text-[10px] font-bold text-[#655d77]">Use a saved template
      <select value={selectedId} disabled={disabled} onChange={(event) => { const id = event.target.value; setSelectedId(id); onApply(availableTemplates.find((row) => row.id === id) || null) }} className="mt-1 h-9 w-full rounded-lg border border-[#e8e4ee] bg-white px-2.5 text-[11px] font-medium outline-none focus:border-[#9985ca] disabled:opacity-60">
        <option value="">Choose a template…</option>{availableTemplates.map((template) => <option key={template.id} value={template.id}>{template.name}</option>)}
      </select>
    </label>
    <Link to="/talent/templates" className="shrink-0 px-2 text-[10px] font-bold text-[#75609f] hover:underline">Manage</Link>
    <p className="w-full text-[9px] leading-4 text-[#8c849b]">Creator variables are filled separately for each selected sender when the email is sent.</p>
  </div>
}
