export const EMAIL_QUOTA_ADDON_PACKS = [
  { key: "20", emails: 20, label: "Starter Pack", priceCents: 199, savingsPercent: null },
  { key: "50", emails: 50, label: "Boost Pack", priceCents: 399, savingsPercent: 20 },
  { key: "100", emails: 100, label: "Growth", priceCents: 699, savingsPercent: 30 },
  { key: "200", emails: 200, label: "Power Pack", priceCents: 1199, savingsPercent: 40 },
] as const

export type EmailQuotaAddonPackKey = typeof EMAIL_QUOTA_ADDON_PACKS[number]["key"]

export function getEmailQuotaAddonPack(key: unknown) {
  return EMAIL_QUOTA_ADDON_PACKS.find((pack) => pack.key === String(key || "")) || null
}
