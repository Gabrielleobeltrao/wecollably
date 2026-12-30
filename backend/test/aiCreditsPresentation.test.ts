import test from "node:test"
import assert from "node:assert/strict"
import { formatAiCreditsAllowance, formatAiCreditsBalance, formatAiCreditsBadge, formatAiCreditsCharge, formatAiCreditsRemaining, formatAiCreditsTooltip, roundAiCreditsForDisplay } from "../../frontend/src/lib/aiCreditsPresentation.ts"

test("creator credit labels round only for display and preserve sub-credit balance meaning", () => {
  assert.equal(roundAiCreditsForDisplay(7.49), 7)
  assert.equal(roundAiCreditsForDisplay(7.5), 8)
  assert.equal(formatAiCreditsRemaining(7.49), "7 credits remaining")
  assert.equal(formatAiCreditsRemaining(0.49), "Less than 1 credit remaining")
  assert.equal(formatAiCreditsRemaining(449.6, 450), "449 credits remaining")
  assert.equal(formatAiCreditsBadge(0.49, 450), "<1 left")
  assert.equal(formatAiCreditsTooltip(0.49, 450), "Less than 1 credit remaining this billing cycle")
  assert.equal(formatAiCreditsCharge(0.014), "Less than 1 credit")
  assert.equal(formatAiCreditsCharge(1.5), "2 credits")
  assert.equal(formatAiCreditsAllowance(0.4), "<1")
  assert.equal(formatAiCreditsBalance(90, 90), "90 / 90 credits")
  assert.equal(formatAiCreditsBalance(0.4, 90), "<1 / 90 credits")
  assert.equal(formatAiCreditsBadge(449.6, 450), "449/450")
  assert.equal(formatAiCreditsRemaining(-0.2), "0 credits remaining")
  assert.equal(formatAiCreditsRemaining(Number.NaN), "0 credits remaining")
})
