import { createHash } from "node:crypto"

export function hashBusinessInvitationToken(token: string) {
  return createHash("sha256").update(token).digest("hex")
}
