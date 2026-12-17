export type InboundReplyPolicyInput = {
  assessment: {
    giftedProductOffer?: boolean
    noObligationDetected?: boolean
    hasCollaborationProposal?: boolean
    requiresCreatorAction?: boolean
    confidence?: number
    hasPaymentOrCompensation?: boolean
    hasRequiredContentDeliverable?: boolean
    hasContractOrLegalTerms?: boolean
    hasUsageRightsOrExclusivity?: boolean
    hasDeadlineOrCommitment?: boolean
    requestsShippingAddress?: boolean
  }
  risk: {
    hasAttachments: boolean
    hasLinks: boolean
    hasPossibleDeliverable: boolean
    hasPossibleDealTerms: boolean
  }
  isActiveMaxCreator: boolean
  replyEnabled: boolean
  giftOnlyAutoReplyEnabled: boolean
  exactKnownBrandContact: boolean
  primaryAddressAvailable: boolean
  addressSharingEnabled: boolean
}

export type AutoReplyDispatchGateInput = {
  isActiveMaxCreator: boolean
  platformAutomationsEnabled: boolean
  accountAutomationsEnabled: boolean
  inboxReadEnabled: boolean
  inboxReplyTriageEnabled: boolean
  inboxReplyEnabled: boolean
  giftOnlyAutoReplyEnabled: boolean
  sourceIsProcessing: boolean
  sourceIsLatestInbound: boolean
  conversationReservedForSource: boolean
  conversationActive: boolean
  exactKnownBrandContact: boolean
  requiresAddressShare: boolean
  addressSharingEnabled: boolean
  expectedAddressStillCurrent: boolean
}

/**
 * Last-boundary gate used immediately before a Manager auto-reply is delivered.
 * Every missing/false permission fails closed and no LLM-provided flag can
 * override these account, plan, thread, or address checks.
 */
export function getAutoReplyDispatchBlockReason(input: AutoReplyDispatchGateInput): string | null {
  if (!input.isActiveMaxCreator) return "max_plan_required"
  if (!input.platformAutomationsEnabled) return "platform_automations_paused"
  if (!input.accountAutomationsEnabled) return "account_automations_paused"
  if (!input.inboxReadEnabled || !input.inboxReplyTriageEnabled) return "inbox_triage_disabled"
  if (!input.inboxReplyEnabled || !input.giftOnlyAutoReplyEnabled) return "auto_reply_disabled"
  if (!input.sourceIsProcessing) return "source_no_longer_processing"
  if (!input.sourceIsLatestInbound) return "newer_inbound_message_exists"
  if (!input.conversationReservedForSource) return "thread_reservation_changed"
  if (!input.conversationActive) return "conversation_no_longer_active"
  if (!input.exactKnownBrandContact) return "brand_contact_no_longer_verified"
  if (input.requiresAddressShare && (!input.addressSharingEnabled || !input.expectedAddressStillCurrent)) {
    return "address_sharing_permission_changed"
  }
  return null
}

/**
 * Server-only policy for the narrow automatic reply path. The model supplies
 * classification signals, but all consent, plan, sender, risk, and address
 * gates are evaluated deterministically before the existing reply handler.
 */
export function isGiftOnlyAutoReplyEligible(input: InboundReplyPolicyInput): boolean {
  const { assessment, risk } = input
  const classificationSafe = assessment.giftedProductOffer === true
    && assessment.noObligationDetected === true
    && assessment.hasCollaborationProposal === false
    && assessment.requiresCreatorAction === false
    && Number(assessment.confidence) >= 0.9
    && assessment.hasPaymentOrCompensation === false
    && assessment.hasRequiredContentDeliverable === false
    && assessment.hasContractOrLegalTerms === false
    && assessment.hasUsageRightsOrExclusivity === false
    && assessment.hasDeadlineOrCommitment === false
  const permissionsSafe = input.isActiveMaxCreator
    && input.replyEnabled
    && input.giftOnlyAutoReplyEnabled
  const contentSafe = !risk.hasAttachments
    && !risk.hasLinks
    && !risk.hasPossibleDeliverable
    && !risk.hasPossibleDealTerms
  const addressSafe = assessment.requestsShippingAddress !== true
    || (input.primaryAddressAvailable && input.addressSharingEnabled)

  return Boolean(classificationSafe && permissionsSafe && contentSafe && addressSafe && input.exactKnownBrandContact)
}
