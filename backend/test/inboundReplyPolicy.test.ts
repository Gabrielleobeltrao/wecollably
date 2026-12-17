import assert from "node:assert/strict"
import test from "node:test"
import { getAutoReplyDispatchBlockReason, isGiftOnlyAutoReplyEligible, type AutoReplyDispatchGateInput, type InboundReplyPolicyInput } from "../src/services/inboundReplyPolicy.js"

const safeCase: InboundReplyPolicyInput = {
  assessment: {
    giftedProductOffer: true,
    noObligationDetected: true,
    hasCollaborationProposal: false,
    requiresCreatorAction: false,
    confidence: 0.95,
    hasPaymentOrCompensation: false,
    hasRequiredContentDeliverable: false,
    hasContractOrLegalTerms: false,
    hasUsageRightsOrExclusivity: false,
    hasDeadlineOrCommitment: false,
    requestsShippingAddress: false,
  },
  risk: { hasAttachments: false, hasLinks: false, hasPossibleDeliverable: false, hasPossibleDealTerms: false },
  isActiveMaxCreator: true,
  replyEnabled: true,
  giftOnlyAutoReplyEnabled: true,
  exactKnownBrandContact: true,
  primaryAddressAvailable: false,
  addressSharingEnabled: false,
}

test("automatic gift acknowledgement requires an explicit safe classification and account opt-ins", () => {
  assert.equal(isGiftOnlyAutoReplyEligible(safeCase), true)
  assert.equal(isGiftOnlyAutoReplyEligible({ ...safeCase, isActiveMaxCreator: false }), false)
  assert.equal(isGiftOnlyAutoReplyEligible({ ...safeCase, replyEnabled: false }), false)
  assert.equal(isGiftOnlyAutoReplyEligible({ ...safeCase, giftOnlyAutoReplyEnabled: false }), false)
  assert.equal(isGiftOnlyAutoReplyEligible({ ...safeCase, exactKnownBrandContact: false }), false)
})

test("automatic gift acknowledgement fails closed on deal, deliverable, attachment, or link risk", () => {
  assert.equal(isGiftOnlyAutoReplyEligible({ ...safeCase, assessment: { ...safeCase.assessment, hasCollaborationProposal: true } }), false)
  assert.equal(isGiftOnlyAutoReplyEligible({ ...safeCase, assessment: { ...safeCase.assessment, hasRequiredContentDeliverable: true } }), false)
  assert.equal(isGiftOnlyAutoReplyEligible({ ...safeCase, assessment: { ...safeCase.assessment, hasPaymentOrCompensation: true } }), false)
  assert.equal(isGiftOnlyAutoReplyEligible({ ...safeCase, assessment: { ...safeCase.assessment, confidence: 0.89 } }), false)
  assert.equal(isGiftOnlyAutoReplyEligible({ ...safeCase, risk: { ...safeCase.risk, hasAttachments: true } }), false)
  assert.equal(isGiftOnlyAutoReplyEligible({ ...safeCase, risk: { ...safeCase.risk, hasLinks: true } }), false)
  assert.equal(isGiftOnlyAutoReplyEligible({ ...safeCase, risk: { ...safeCase.risk, hasPossibleDeliverable: true } }), false)
  assert.equal(isGiftOnlyAutoReplyEligible({ ...safeCase, risk: { ...safeCase.risk, hasPossibleDealTerms: true } }), false)
})

test("shipping address is shared only with separate consent and a complete saved address", () => {
  const addressRequested = { ...safeCase, assessment: { ...safeCase.assessment, requestsShippingAddress: true } }
  assert.equal(isGiftOnlyAutoReplyEligible(addressRequested), false)
  assert.equal(isGiftOnlyAutoReplyEligible({ ...addressRequested, addressSharingEnabled: true }), false)
  assert.equal(isGiftOnlyAutoReplyEligible({ ...addressRequested, primaryAddressAvailable: true }), false)
  assert.equal(isGiftOnlyAutoReplyEligible({ ...addressRequested, primaryAddressAvailable: true, addressSharingEnabled: true }), true)
})

const safeDispatch: AutoReplyDispatchGateInput = {
  isActiveMaxCreator: true,
  platformAutomationsEnabled: true,
  accountAutomationsEnabled: true,
  inboxReadEnabled: true,
  inboxReplyTriageEnabled: true,
  inboxReplyEnabled: true,
  giftOnlyAutoReplyEnabled: true,
  sourceIsProcessing: true,
  sourceIsLatestInbound: true,
  conversationReservedForSource: true,
  conversationActive: true,
  exactKnownBrandContact: true,
  requiresAddressShare: false,
  addressSharingEnabled: false,
  expectedAddressStillCurrent: true,
}

test("last-boundary automatic reply gate fails closed when plan, global/account consent, or thread state changes", () => {
  assert.equal(getAutoReplyDispatchBlockReason(safeDispatch), null)
  for (const key of [
    "isActiveMaxCreator",
    "platformAutomationsEnabled",
    "accountAutomationsEnabled",
    "inboxReadEnabled",
    "inboxReplyTriageEnabled",
    "inboxReplyEnabled",
    "giftOnlyAutoReplyEnabled",
    "sourceIsProcessing",
    "sourceIsLatestInbound",
    "conversationReservedForSource",
    "conversationActive",
    "exactKnownBrandContact",
  ] as const) {
    assert.notEqual(getAutoReplyDispatchBlockReason({ ...safeDispatch, [key]: false }), null, `${key} must block dispatch`)
  }
})

test("last-boundary automatic reply rechecks explicit address consent and the saved address", () => {
  const withAddress = { ...safeDispatch, requiresAddressShare: true, addressSharingEnabled: true, expectedAddressStillCurrent: true }
  assert.equal(getAutoReplyDispatchBlockReason(withAddress), null)
  assert.equal(getAutoReplyDispatchBlockReason({ ...withAddress, addressSharingEnabled: false }), "address_sharing_permission_changed")
  assert.equal(getAutoReplyDispatchBlockReason({ ...withAddress, expectedAddressStillCurrent: false }), "address_sharing_permission_changed")
})
