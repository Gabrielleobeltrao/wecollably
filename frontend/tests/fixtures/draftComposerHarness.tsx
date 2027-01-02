import { StrictMode, useState } from "react"
import { createRoot } from "react-dom/client"
import BrandPopup from "../../src/components/BrandPopup"
import { BrandDraftComposerEventListener, requestOpenBrandDraft } from "../../src/components/BrandDraftComposerEvents"
import { loadBrandDraftForComposer } from "../../src/lib/brandDraftComposer"
import Brands from "../../src/pages/Brands"
import { MemoryRouter } from "react-router-dom"
import { ChatMessage } from "../../src/components/CreatorManagerChat"
import type { Brand, EmailDraft } from "../../src/lib/api"
import "../../src/index.css"

function DraftComposerHarness() {
  const isBrandsPage = new URLSearchParams(window.location.search).get("mode") === "brands"
  const [loaded, setLoaded] = useState<{ brand: Brand; draft: EmailDraft } | null>(null)
  const [error, setError] = useState("")
  async function open(draftId: string) {
    setError("")
    try { setLoaded(await loadBrandDraftForComposer(draftId)) }
    catch (cause: any) { setError(String(cause?.message || "Could not open draft")) }
  }
  if (isBrandsPage) return <MemoryRouter initialEntries={["/brands?draftId=manual-draft-1"]}><Brands /></MemoryRouter>
  return <main className="p-8">
    <h1>Draft composer test harness</h1>
    <ChatMessage
      message={{ id: "assistant-draft-result", role: "assistant", content: "I created an unsent pitch draft for LG.", createdAt: new Date().toISOString(), metadata: { kind: "email_draft_created", draftId: "ai-draft-1", brandName: "LG", subject: "AI pitch subject" } } as any}
      onOpenDraft={(id) => void open(id)}
    />
    <button onClick={() => void open("manual-draft-1")}>Open from Brands page (shared loader)</button>
    <button onClick={() => requestOpenBrandDraft("inbox-draft-1")}>Open Inbox draft on this page</button>
    <button onClick={() => void open("legacy-draft-1")}>Open legacy draft</button>
    <button onClick={() => setLoaded({
      brand: { _id: "brand-1", name: "LG", description: "Technology brand", tags: ["Technology"], emailList: [{ email: "partners@lg.test" }, { email: "press@lg.test" }] } as Brand,
      draft: { id: "raw-legacy", kind: "brand", brandId: "brand-1", brandName: "LG", recipients: [], recipientText: "", subject: "Legacy subject", html: "Hello LG team\n\nLegacy plain-text draft.", attachments: [], updatedAt: new Date().toISOString() },
    })}>Open raw legacy draft</button>
    {error && <p role="alert">{error}</p>}
    <BrandDraftComposerEventListener onOpenDraft={(draftId) => { void open(draftId) }} />
    {loaded && <BrandPopup
      brand={loaded.brand} detailsOpen={false} contactOpen
      onCloseDetails={() => setLoaded(null)} onCloseContact={() => setLoaded(null)}
      onOpenContact={() => {}} onDismissAll={() => setLoaded(null)}
      outreachDraft={loaded.draft} onOutreachDraftConsumed={() => {}}
      managerAiPermissions={{ pitchDraft: true, regularFollowupDraft: true, openedNoReplyDraft: true }}
    />}
  </main>
}

createRoot(document.getElementById("root")!).render(<StrictMode><DraftComposerHarness /></StrictMode>)
