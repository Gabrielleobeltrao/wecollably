import test from "node:test"
import assert from "node:assert/strict"
import { normalizeEmailPlaceholderSyntax } from "../src/lib/emailTemplateVariables.js"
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
