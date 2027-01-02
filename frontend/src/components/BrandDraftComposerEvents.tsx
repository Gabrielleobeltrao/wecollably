import { useEffect, useRef } from "react"

export const OPEN_BRAND_DRAFT_EVENT = "wecollably:open-brand-draft"

export function requestOpenBrandDraft(draftId: string) {
  const id = String(draftId || "").trim()
  if (!id || typeof window === "undefined") return
  window.dispatchEvent(new CustomEvent(OPEN_BRAND_DRAFT_EVENT, { detail: { draftId: id } }))
}

export function BrandDraftComposerEventListener({ onOpenDraft }: { onOpenDraft: (draftId: string) => void }) {
  const callbackRef = useRef(onOpenDraft)
  callbackRef.current = onOpenDraft

  useEffect(() => {
    const handleRequest = (event: Event) => {
      const draftId = String((event as CustomEvent<{ draftId?: unknown }>).detail?.draftId || "").trim()
      if (draftId) callbackRef.current(draftId)
    }
    window.addEventListener(OPEN_BRAND_DRAFT_EVENT, handleRequest)
    return () => window.removeEventListener(OPEN_BRAND_DRAFT_EVENT, handleRequest)
  }, [])

  return null
}
