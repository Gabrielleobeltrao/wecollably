/** Format only a complete, explicitly selected shipping address for outbound use. */
export function safePrimaryShippingAddress(user: any): string | null {
  const entries = Array.isArray(user?.addresses) ? user.addresses : []
  const address = entries.find((item: any) => item?.isPrimary === true) || (entries.length === 1 ? entries[0] : null)
  const legacyAddress = !address && user?.address && typeof user.address === "object"
    ? { ...user.address, city: user.city, country: user.country }
    : null
  const source = address || legacyAddress
  if (!source) return null
  const values = {
    street: String(source.street || "").trim(),
    number: String(source.number || "").trim(),
    complement: String(source.complement || "").trim(),
    neighborhood: String(source.neighborhood || "").trim(),
    city: String(source.city || "").trim(),
    state: String(source.state || "").trim(),
    zipCode: String(source.zipCode || "").trim(),
    country: String(source.country || "").trim(),
  }
  // Never disclose a partial address to a brand.
  if (!values.street || !values.city || !values.zipCode || !values.country) return null
  return [
    [values.street, values.number].filter(Boolean).join(", "),
    values.complement,
    values.neighborhood,
    [values.city, values.state, values.zipCode].filter(Boolean).join(", "),
    values.country,
  ].filter(Boolean).join("\n")
}
