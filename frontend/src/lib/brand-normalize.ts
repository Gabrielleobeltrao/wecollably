import type { Brand, BrandEmail } from "./api"

export function normalizeBrandEmails(b: Brand): Brand & { emailList: BrandEmail[] } {
  const list = Array.isArray(b.emailList) ? b.emailList : []
  const normalized =
    list.length > 0 && typeof list[0] === "string"
      ? (list as string[]).map((e) => ({ email: e }))
      : (list as BrandEmail[])

  return { ...b, emailList: normalized }
}