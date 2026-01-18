import { useEffect, useMemo, useState } from "react"
import IconButton from "../components/IconButton"
import InputText from "../components/InputText"
import SimpleEmailEditor from "../components/SimpleEmailEditor"
import { deleteTemplate, saveTemplate } from "../lib/api"
import UpgradePlan from "../components/UpgradePlan"
import Toast from "../components/Toast"

type Template = {
  id: string
  name: string
  title: string
  body: string
}

export default function InfluencerTemplate() {
  const [selectedTemplate, setSelectedTemplate] = useState<Template | null>(null)
  const [allTemplates, setAllTemplates] = useState<Template[]>([])
  const [refreshKey, setRefreshKey] = useState(0)

  const [showUpgrade, setShowUpgrade] = useState(false)
  const [toast, setToast] = useState<{ type: "success" | "error" | "info"; message: string } | null>(null)
  const [user, setUser] = useState<{
    plan: "free" | "pro"
    monthEmailsSent?: number
    emailsPerMonthLimit?: number
  } | null>(null)

  const [plan, setPlan] = useState<"free" | "pro">("free")
  const [templateLimit, setTemplateLimit] = useState<number>(3)

  useEffect(() => {
    const userData = localStorage.getItem("user")
    if (userData) {
      const parsed = JSON.parse(userData)
      if (Array.isArray(parsed.templates)) setAllTemplates(parsed.templates)
      if (parsed.plan) setPlan(parsed.plan)
      if (typeof parsed.templateLimit === "number") setTemplateLimit(parsed.templateLimit)
      setUser({
        plan: parsed?.plan === "pro" ? "pro" : "free",
        monthEmailsSent: parsed?.monthEmailsSent ?? 0,
        emailsPerMonthLimit: parsed?.emailsPerMonthLimit ?? 0,
      })
    }
  }, [refreshKey])

  const used = allTemplates.length
  const remaining = useMemo(() => Math.max(templateLimit - used, 0), [templateLimit, used])
  const canCreate = remaining > 0

  async function handleSave() {
    if (!selectedTemplate) return

    const isCreating = !selectedTemplate.id
    if (isCreating && !canCreate) {
      setShowUpgrade(true)
      return
    }

    try {
      await saveTemplate({
        id: selectedTemplate.id,
        name: selectedTemplate.name,
        title: selectedTemplate.title,
        body: selectedTemplate.body,
      })

      setSelectedTemplate(null)
      setRefreshKey((prev) => prev + 1)
      setToast({ type: "success", message: "Template saved successfully." })
    } catch (e: any) {
      setToast({ type: "error", message: e?.message || "Error saving template." })
    }
  }

  async function handleDelete() {
    if (!selectedTemplate?.id) {
      setSelectedTemplate(null)
      return
    }

    try {
      await deleteTemplate(selectedTemplate.id)
      setSelectedTemplate(null)
      setRefreshKey((prev) => prev + 1)
      setToast({ type: "success", message: "Template deleted successfully." })
    } catch (e: any) {
      setToast({ type: "error", message: e?.message || "Error deleting template." })
    }
  }

  return (
    <main className="flex flex-col lg:flex-row w-full pr-4 lg:pr-0 lg:h-screen">
      {/* coluna esquerda: lista de templates / botão new */}
      <section className="flex flex-col gap-[30px] w-full lg:w-1/2 my-10 lg:overflow-y-auto">
        <div className="flex items-center gap-2">
          <h1 className="text-xl text-[#2f2b54] font-bold">Templates</h1>
          <span className="text-base text-[#2f2b54] self-end mb-[2px]">
            {used}/{templateLimit}
          </span>
        </div>

        <div className="flex flex-col gap-1 overflow-y-auto">
          {allTemplates.map((template) => (
            <div
              key={template.id}
              className="mb-[10px] cursor-pointer"
              onClick={() => setSelectedTemplate(template)}
            >
              <h3
                className={`mb-[10px] text-base ${
                  selectedTemplate?.id === template.id
                    ? "font-bold text-[#2f2b54]"
                    : "font-normal text-[#64748b]"
                }`}
              >
                {template.name}
              </h3>
              <div
                className={`w-full h-[3px] ${
                  selectedTemplate?.id === template.id
                    ? "bg-[#2f2b54]"
                    : "bg-[#e6e8ec]"
                }`}
              />
            </div>
          ))}
        </div>

        <IconButton
          icon={
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="24"
              height="24"
              viewBox="0 0 24 24"
            >
              <path
                fill="currentColor"
                d="M18 10h-4V6a2 2 0 0 0-4 0l.071 4H6a2 2 0 0 0 0 4l4.071-.071L10 18a2 2 0 0 0 4 0v-4.071L18 14a2 2 0 0 0 0-4"
              />
            </svg>
          }
          text="New Template"
          className="min-h-[51px] w-full rounded-full justify-center text-sm font-bold px-5 gap-2 bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white hover:bg-opacity-80"
          onClick={() => {
            if (!canCreate) {
              setShowUpgrade(true)
              return
            }
            setSelectedTemplate({
              id: "",
              name: "",
              title: "",
              body: "<p>Email text</p>",
            })
          }}
        />
      </section>

      {/* divisor vertical desktop */}
      <div className="bg-[#e6e8ec] h-full w-[6px] mx-10 hidden lg:block" />

      {/* coluna direita: editor + botão salvar */}
      {/*
        AQUI TEMOS O BOTÃO "Save changes".
        Adicionamos pb-[100px] pra garantir espaço extra
        pro botão não ficar atrás da bottom bar fixa no mobile.
      */}
      <section className="flex flex-col w-full mt-10 mr-10 pb-[100px] lg:pb-10 gap-10 lg:overflow-y-auto">
        {selectedTemplate ? (
          <>
            <div className="flex gap-2">
              <InputText
                placeholder="Template Name"
                className="w-full"
                value={selectedTemplate?.name ?? ""}
                onChange={(e) =>
                  setSelectedTemplate(
                    (prev) => prev && { ...prev, name: e.target.value }
                  )
                }
              />
              <IconButton
                icon={
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    width="24"
                    height="24"
                    viewBox="0 0 24 24"
                  >
                    <path
                      fill="none"
                      stroke="currentColor"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth="2"
                      d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"
                    />
                  </svg>
                }
                text="Delete"
                className="bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] min-h-[51px] w-fit rounded-full justify-center text-white text-sm font-bold px-5 gap-2 hover:bg-opacity-80 transition"
                onClick={handleDelete}
              />
            </div>

            <div className="flex flex-col gap-2 overflow-y-auto">
              <h2 className="text-base text-[#2f2b54] font-bold mb-2">Email</h2>
              <InputText
                placeholder="Email title"
                className="w-full font-normal"
                value={selectedTemplate?.title ?? ""}
                onChange={(e) =>
                  setSelectedTemplate(
                    (prev) => prev && { ...prev, title: e.target.value }
                  )
                }
              />
              <SimpleEmailEditor
                value={selectedTemplate?.body ?? "<p>Email text</p>"}
                onChange={(newBody) =>
                  setSelectedTemplate(
                    (prev) => prev && { ...prev, body: newBody }
                  )
                }
              />
            </div>

            <button
              className="bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] min-h-[51px] w-2/3 rounded-full self-center text-white text-sm font-bold px-5 gap-2 hover:bg-opacity-80 transition"
              onClick={handleSave}
            >
              Save changes
            </button>
          </>
        ) : (
          <div className="flex items-center justify-center h-full text-[#64748b] text-lg font-medium">
            Please select a template to edit
          </div>
        )}
      </section>

      <UpgradePlan
        open={showUpgrade}
        onClose={() => setShowUpgrade(false)}
        user={{
          plan: user?.plan,
          monthEmailsSent: user?.monthEmailsSent,
          emailsPerMonthLimit: user?.emailsPerMonthLimit,
        }}
        reason={`You've reached your ${plan} plan template limit.`}
        ctaLabel={plan === "free" ? "Upgrade to Pro" : "Increase limit"}
      />
      <Toast
        open={!!toast}
        type={toast?.type}
        message={toast?.message || ""}
        onClose={() => setToast(null)}
      />
    </main>
  )
}
