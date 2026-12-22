/** Hunter-sourced email addresses must stop being available exactly at their stored 90-day expiry. */
export function isExpiredHunterContact(contact: unknown, now = Date.now()): boolean {
  if (!contact || typeof contact !== "object") return false
  const row = contact as { source?: unknown; hunterExpiresAt?: unknown }
  if (row.source !== "hunter" || !row.hunterExpiresAt) return false
  const expiresAt = new Date(row.hunterExpiresAt as string | Date).getTime()
  return Number.isFinite(expiresAt) && expiresAt <= now
}

export function filterActiveHunterContacts<T>(contacts: T[], now = Date.now()): T[] {
  return contacts.filter((contact) => !isExpiredHunterContact(contact, now))
}
