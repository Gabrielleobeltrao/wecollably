import test from "node:test"
import assert from "node:assert/strict"
import { availableCreatorEmailVariableKeys, findInvalidEmailPlaceholders, normalizeEmailPlaceholderSyntax } from "../src/lib/emailTemplateVariables.js"
import { fillPlaceholders } from "../src/services/outreach.js"

test("registered bracketed variable labels normalize to canonical double-curly keys", () => {
  assert.equal(
    normalizeEmailPlaceholderSyntax("Hi [First Name], I'm reaching out to [Company Name]. [review later]"),
    "Hi {{firstName}}, I'm reaching out to {{companyName}}. [review later]",
  )
})

test("the final email renderer fills normalized variables and leaves unsupported brackets alone", () => {
  const rendered = fillPlaceholders("Hi [first name] at [company name]. Please review [the campaign]", {
    firstName: "Ari",
    companyName: "Acme",
  })
  assert.equal(rendered, "Hi Ari at Acme. Please review [the campaign]")
})

test("template normalization honors the generator's supported variable list", () => {
  assert.equal(
    normalizeEmailPlaceholderSyntax("[first name] · [Instagram handle]", ["firstName"]),
    "{{firstName}} · [Instagram handle]",
  )
})

test("Creator and Talent placeholder scopes stay separate and use the canonical syntax", () => {
  assert.equal(normalizeEmailPlaceholderSyntax("Hi [first name] at [company name]", ["firstName", "companyName"]), "Hi {{firstName}} at {{companyName}}")
  assert.equal(normalizeEmailPlaceholderSyntax("Hi [creator name]", ["firstName", "companyName"]), "Hi [creator name]")
  assert.equal(normalizeEmailPlaceholderSyntax("Hi [creator name]", ["creatorName"]), "Hi {{creatorName}}")
})

test("Creator generation exposes only populated, non-sensitive values plus outreach runtime variables", () => {
  const available = availableCreatorEmailVariableKeys({
    firstName: "Ari",
    creatorProfile: { niche: "Beauty", contentStyle: "Editorial", bio: "", languages: [] },
    address: { street: "Private Street", country: "US" },
    socialAccounts: { instagram: { connected: true, handle: "ari", followers: 1200 } },
  })
  assert.deepEqual(available.sort(), ["companyName", "contentStyle", "firstName", "instagramFollowers", "instagramHandle", "niche", "totalReach"].sort())
  assert.ok(!available.includes("address"))
  assert.ok(!available.includes("bio"))
  assert.ok(!available.includes("creatorName"))
})

test("placeholder validation preserves canonical variables through translation and rejects invented syntax", () => {
  const translated = normalizeEmailPlaceholderSyntax("Olá, {{firstName}} — uma ideia para {{companyName}}", ["firstName", "companyName"])
  assert.equal(translated, "Olá, {{firstName}} — uma ideia para {{companyName}}")
  assert.deepEqual(findInvalidEmailPlaceholders(translated, ["firstName", "companyName"]), [])
  assert.deepEqual(findInvalidEmailPlaceholders("Hi {{firstName}} [creator metrics] (portfolioUrl)", ["firstName"]), ["[creator metrics]", "(portfolioUrl)"])
  assert.deepEqual(findInvalidEmailPlaceholders("{{unknownMetric}}", ["firstName"]), ["unknownMetric"])
})
