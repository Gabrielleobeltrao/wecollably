const EDITABLE_FIELDS = ["type","title","notes","status","dueDate","startAt","endAt","timezone","eventKind","brandId","brandName","conversationId","collaborationId","checklist","priority","modality","currency","product","trackingNumber","trackingUrl","platform","format","publishedUrl","publishedAt","receivedAt","paidAt","amountMinor"] as const

export function serializeCreatorPlannerPayload(input: Record<string, unknown>): Record<string, unknown> {
  const payload: Record<string, unknown> = {}
  for (const key of EDITABLE_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(input, key) && input[key] !== undefined) payload[key] = input[key]
  }
  if (Object.prototype.hasOwnProperty.call(input, "amount")) {
    const raw = input.amount
    if (raw == null || (typeof raw === "string" && raw.trim() === "")) payload.amountMinor = null
    else {
      const amount = Number(raw)
      payload.amountMinor = Number.isFinite(amount) ? Math.round(amount * 100) : null
    }
  }
  return payload
}

export function creatorPlannerCompletionStatus(type: string, status: string): string {
  switch (type) {
    case "task": return status === "Done" ? "To do" : "Done"
    case "collaboration": return status === "Completed" ? "In progress" : "Completed"
    case "pr": return status === "Received" ? "In transit" : "Received"
    case "content": return status === "Published" ? "Scheduled" : "Published"
    case "payment": return status === "Paid" ? "Pending" : "Paid"
    case "event": return status === "Completed" ? "Planned" : "Completed"
    default: return status
  }
}
