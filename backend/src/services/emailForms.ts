import { createHash, randomBytes } from "node:crypto"
import { EmailFormResponse } from "../models/emailForm.js"

export function hashEmailFormToken(token: string) { return createHash("sha256").update(token).digest("hex") }

export async function issueEmailFormLink(input: {
  formId: any; scope: "admin" | "business"; workspaceId?: any; recipientEmail: string; recipientName?: string; subject?: string; conversationId?: any; adminThreadId?: string; formName?: string; fields?: unknown[]
}) {
  const token = randomBytes(32).toString("base64url")
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
  const response = await EmailFormResponse.create({
    formId: input.formId, scope: input.scope, workspaceId: input.workspaceId || null, formName: input.formName || "", fieldsSnapshot: input.fields || [],
    recipientEmail: input.recipientEmail.trim().toLowerCase(), recipientName: input.recipientName || "",
    subject: input.subject || "", conversationId: input.conversationId || null, adminThreadId: input.adminThreadId || null,
    tokenHash: hashEmailFormToken(token), expiresAt,
  })
  const base = String(process.env.FRONT_BASE_URL || "https://wecollably.com").replace(/\/+$/, "")
  return { response, url: `${base}/form/${token}`, expiresAt }
}

export async function setEmailFormLinkDelivery(responseId: unknown, status: "sent" | "failed") {
  await EmailFormResponse.updateOne({ _id: responseId }, { $set: { deliveryStatus: status } })
}
