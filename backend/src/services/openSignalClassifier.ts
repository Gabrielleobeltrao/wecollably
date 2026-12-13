/**
 * Email pixels report that a remote image was fetched, not that a person read
 * the message. These conservative rules only suppress signals that look
 * especially automated; everything else remains an unverified open signal.
 */
export const OPEN_SIGNAL_FAST_FETCH_MS = 5_000
export const OPEN_SIGNAL_BURST_WINDOW_MS = 60_000
export const OPEN_SIGNAL_BURST_MESSAGE_COUNT = 8

const AUTOMATED_SCANNER_UA = /(?:bot|crawler|spider|scanner|safe.?links|proofpoint|mimecast|barracuda|urlscan|headlesschrome|curl\/|wget\/|python-requests|go-http-client|java\/|httpclient)/i
const IMAGE_PROXY_UA = /(?:googleimageproxy|google[- ]image[- ]proxy|yahoo.*proxy)/i

export type OpenSignalClassification = "open_signal" | "suspected_automated"
export type OpenSignalReason =
  | "known_scanner_user_agent"
  | "fetched_within_5_seconds"
  | "many_messages_fetched_together"
  | "email_image_proxy"
  | "no_automation_rule_matched"

export function classifyOpenSignal(input: {
  sentAt: Date | string | null | undefined
  openedAt: Date
  userAgent: string
  priorMessagesInBurst: number
}): {
  classification: OpenSignalClassification
  reason: OpenSignalReason
  reasons: OpenSignalReason[]
  secondsAfterSend: number | null
  proxyHint: boolean
  followupEligible: boolean
} {
  const sentMs = input.sentAt ? new Date(input.sentAt).getTime() : Number.NaN
  const elapsedMs = Number.isFinite(sentMs) && input.openedAt.getTime() >= sentMs
    ? input.openedAt.getTime() - sentMs
    : null
  const secondsAfterSend = elapsedMs === null ? null : Math.round(elapsedMs / 100) / 10
  const ua = String(input.userAgent || "")
  const proxyHint = IMAGE_PROXY_UA.test(ua)
  const reasons: OpenSignalReason[] = []

  if (AUTOMATED_SCANNER_UA.test(ua)) reasons.push("known_scanner_user_agent")
  if (elapsedMs !== null && elapsedMs < OPEN_SIGNAL_FAST_FETCH_MS) {
    reasons.push("fetched_within_5_seconds")
  }
  if (input.priorMessagesInBurst + 1 >= OPEN_SIGNAL_BURST_MESSAGE_COUNT) {
    reasons.push("many_messages_fetched_together")
  }
  // Gmail/image proxies are useful context, but not enough by themselves to
  // reject a signal: proxies may also fetch images when a person opens mail.
  if (proxyHint) reasons.push("email_image_proxy")

  const suspectedAutomated = reasons.some((reason) =>
    reason === "known_scanner_user_agent" ||
    reason === "fetched_within_5_seconds" ||
    reason === "many_messages_fetched_together"
  )
  if (reasons.length === 0) reasons.push("no_automation_rule_matched")

  return {
    classification: suspectedAutomated ? "suspected_automated" : "open_signal",
    reason: reasons[0],
    reasons,
    secondsAfterSend,
    proxyHint,
    followupEligible: !suspectedAutomated,
  }
}
