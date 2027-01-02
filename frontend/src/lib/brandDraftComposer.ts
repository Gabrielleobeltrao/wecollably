import { getBrand, listEmailDrafts, type Brand, type EmailDraft } from "./api"

function composerHtml(value: unknown) {
  const body = String(value || "")
  if (/<\/?(?:p|div|span|br|strong|b|em|i|u|s|a|img|table|thead|tbody|tfoot|tr|td|th|ul|ol|li|h[1-4]|blockquote|hr)\b/i.test(body)) return body
  const escaped = body.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  return escaped.trim() ? escaped.trim().split(/\n{2,}/).map((paragraph) => `<p>${paragraph.replace(/\n/g, "<br>")}</p>`).join("") : ""
}

/** Shared by the Hub card and the brand-directory deep link. The API also
 * normalizes legacy content; this final guard keeps older cached responses
 * safe for the rich text editor. */
export async function loadBrandDraftForComposer(draftId: string): Promise<{ brand: Brand; draft: EmailDraft }> {
  const id = String(draftId || "").trim()
  if (!id) throw new Error("This brand draft is no longer available. Open Email drafts to check its status.")
  const { drafts } = await listEmailDrafts()
  const candidate = (Array.isArray(drafts) ? drafts : []).find((item) => String(item?.id || "") === id && item?.kind === "brand")
  if (!candidate?.brandId) throw new Error("This brand draft is no longer available. Open Email drafts to check its status.")
  const response: any = await getBrand(String(candidate.brandId), { globalLoading: false })
  const rawBrand: any = response?.brand && typeof response.brand === "object" ? response.brand : response
  if (!rawBrand || typeof rawBrand !== "object" || !String(rawBrand._id || "")) {
    throw new Error("The brand for this draft could not be loaded. Your draft is still saved.")
  }
  const brand: Brand = {
    ...rawBrand,
    _id: String(rawBrand._id),
    name: String(rawBrand.name || candidate.brandName || "Brand"),
    description: String(rawBrand.description || ""),
    tags: Array.isArray(rawBrand.tags) ? rawBrand.tags.map((tag: unknown) => String(tag)) : [],
    emailList: Array.isArray(rawBrand.emailList) ? rawBrand.emailList : [],
  }
  return {
    brand,
    draft: {
      ...candidate,
      recipients: Array.isArray(candidate.recipients) ? candidate.recipients.filter((value): value is string => typeof value === "string") : [],
      attachments: Array.isArray(candidate.attachments) ? candidate.attachments : [],
      subject: String(candidate.subject || ""),
      html: composerHtml(candidate.html),
    },
  }
}
