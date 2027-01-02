import { expect, test, type Page } from "@playwright/test"

type FixtureDraft = { id: string; kind: "brand"; brandId: string; brandName: string; recipients: string[]; recipientText: string; subject: string; html: string; attachments: []; updatedAt: string }

function fixtureDraft(id: string, subject: string, html: string, recipients: string[] = []): FixtureDraft {
  return { id, kind: "brand", brandId: "brand-1", brandName: "LG", recipients, recipientText: "", subject, html, attachments: [], updatedAt: new Date().toISOString() }
}

async function installDraftApi(page: Page) {
  const drafts = new Map<string, FixtureDraft>([
    ["ai-draft-1", fixtureDraft("ai-draft-1", "AI pitch subject", "<p>Hello LG team</p><p>AI generated draft.</p>", ["PARTNERS@lg.test"])],
    ["manual-draft-1", fixtureDraft("manual-draft-1", "Manual subject", "<p>Hello LG team</p><p>Manual draft.</p>")],
    ["inbox-draft-1", fixtureDraft("inbox-draft-1", "Inbox subject", "<p>Draft opened from Inbox.</p>", ["press@lg.test"])],
    ["legacy-draft-1", fixtureDraft("legacy-draft-1", "Legacy subject", "Hello LG team\n\nLegacy plain-text draft.")],
  ])
  await page.route("http://127.0.0.1:8181/**", async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.pathname === "/outreach/drafts" && request.method() === "GET") {
      return route.fulfill({ json: { drafts: [...drafts.values()] } })
    }
    if (url.pathname === "/outreach/drafts" && request.method() === "POST") {
      const input = request.postDataJSON() as Partial<FixtureDraft>
      const id = String(input.id || `manual-new-${drafts.size}`)
      const saved = fixtureDraft(id, String(input.subject || ""), String(input.html || ""))
      saved.recipients = Array.isArray(input.recipients) ? input.recipients : []
      drafts.set(id, saved)
      return route.fulfill({ json: { draft: saved } })
    }
    if (url.pathname === "/brands/brand-1") {
      return route.fulfill({ json: { _id: "brand-1", name: "LG", description: "Technology brand", tags: ["Technology"], emailList: [{ email: "partners@lg.test" }, { email: "press@lg.test" }] } })
    }
    if (url.pathname === "/brands") {
      return route.fulfill({ json: { data: [{ _id: "brand-1", name: "LG", description: "Technology brand", tags: ["Technology"], emailList: [{ email: "partners@lg.test" }] }], page: 1, limit: 12, total: 1, totalPages: 1 } })
    }
    if (url.pathname === "/outreach/cooldown") return route.fulfill({ json: { data: [] } })
    return route.fulfill({ status: 200, json: {} })
  })
}

async function openAndEdit(page: Page, button: string, expectedText: string) {
  await page.getByRole("button", { name: button }).click()
  const editor = page.locator('[contenteditable="true"]').first()
  await expect(editor).toBeVisible()
  await expect(editor).toContainText(expectedText)
  await editor.fill("Edited draft body from the composer.")
  await page.getByRole("button", { name: /Save draft/ }).click()
  await expect(page.getByRole("button", { name: /Draft saved/ })).toBeVisible()
  await page.getByRole("button", { name: "Close" }).last().click()
  await expect(editor).toHaveCount(0)
  await page.getByRole("button", { name: button }).click()
  await expect(page.locator('[contenteditable="true"]').first()).toContainText("Edited draft body from the composer.")
}

test.beforeEach(async ({ page }) => {
  await installDraftApi(page)
  await page.goto("/tests/fixtures/draft-composer.html")
})

test("Hub chat draft opens, edits, saves, and reopens in the composer without a browser exception", async ({ page }) => {
  const pageErrors: string[] = []
  page.on("pageerror", (error) => pageErrors.push(error.message))
  page.on("console", (message) => { if (message.type() === "error") pageErrors.push(message.text()) })
  await page.getByRole("button", { name: /Review email and finish setup/ }).click()
  const editor = page.locator('[contenteditable="true"]').first()
  await expect(editor).toContainText("AI generated draft.")
  await expect(page.locator('[data-tour="contact-recipients"] button').first()).toHaveAttribute("aria-pressed", "true")
  await expect(page.locator('[data-tour="contact-send"]')).toHaveText("Send to 1 recipient")
  await editor.fill("Edited draft body from the composer.")
  await page.getByRole("button", { name: /Save draft/ }).click()
  await expect(page.getByRole("button", { name: /Draft saved/ })).toBeVisible()
  await page.getByRole("button", { name: "Close" }).last().click()
  await page.getByRole("button", { name: /Review email and finish setup/ }).click()
  await expect(page.locator('[contenteditable="true"]').first()).toContainText("Edited draft body from the composer.")
  expect(pageErrors).toEqual([])
})

test("opening a second brand draft after closing the first keeps the editor schema alive", async ({ page }) => {
  const pageErrors: string[] = []
  page.on("pageerror", (error) => pageErrors.push(error.message))
  page.on("console", (message) => { if (message.type() === "error") pageErrors.push(message.text()) })

  await page.getByRole("button", { name: /Review email and finish setup/ }).click()
  await expect(page.locator('[contenteditable="true"]').first()).toContainText("AI generated draft.")
  await page.getByRole("button", { name: "Close" }).last().click()

  await page.getByRole("button", { name: "Open from Brands page (shared loader)" }).click()
  await expect(page.locator('[contenteditable="true"]').first()).toContainText("Manual draft.")
  expect(pageErrors).toEqual([])
})

test("Inbox draft opens in a composer overlay without changing the current page", async ({ page }) => {
  const currentUrl = page.url()
  await page.getByRole("button", { name: "Open Inbox draft on this page" }).click()
  await expect(page.locator('[contenteditable="true"]').first()).toContainText("Draft opened from Inbox.")
  await expect(page.locator('[data-tour="contact-recipients"] button').nth(1)).toHaveAttribute("aria-pressed", "true")
  expect(page.url()).toBe(currentUrl)
})

test("send button label stays singular and readable while recipients are selected and deselected", async ({ page }) => {
  await page.getByRole("button", { name: "Open from Brands page (shared loader)" }).click()

  const recipientButtons = page.locator('[data-tour="contact-recipients"] button')
  const sendButton = page.locator('[data-tour="contact-send"]')
  await expect(recipientButtons).toHaveCount(2)
  await expect(sendButton).toHaveText("Select a recipient")
  await expect(sendButton).toBeDisabled()

  await recipientButtons.nth(0).click()
  await expect(sendButton).toHaveText("Send to 1 recipient")
  await recipientButtons.nth(1).click()
  await expect(sendButton).toHaveText("Send to 2 recipients")
  await recipientButtons.nth(0).click()
  await expect(sendButton).toHaveText("Send to 1 recipient")
  await recipientButtons.nth(1).click()
  await expect(sendButton).toHaveText("Select a recipient")
  await expect(sendButton).toBeDisabled()

  await recipientButtons.nth(1).click()
  await expect(sendButton).toHaveText("Send to 1 recipient")
  await expect(sendButton.locator("span")).toHaveCount(1)
  await expect(sendButton).toHaveAttribute("aria-label", "Send to 1 recipient")
})

test("manual brand-page draft opens, edits, saves, and reopens in the same composer", async ({ page }) => {
  const pageErrors: string[] = []
  page.on("pageerror", (error) => pageErrors.push(error.message))
  page.on("console", (message) => { if (message.type() === "error") pageErrors.push(message.text()) })
  await openAndEdit(page, "Open from Brands page", "Manual draft.")
  expect(pageErrors).toEqual([])
})

test("actual Brands page deep link opens, edits, saves, and restores a saved manual draft", async ({ page }) => {
  const pageErrors: string[] = []
  page.on("pageerror", (error) => pageErrors.push(error.message))
  page.on("console", (message) => { if (message.type() === "error") pageErrors.push(message.text()) })
  await page.goto("/tests/fixtures/draft-composer.html?mode=brands")
  const editor = page.locator('[contenteditable="true"]').first()
  await expect(editor).toBeVisible()
  await expect(editor).toContainText("Manual draft.")
  await editor.fill("Edited through the Brands page.")
  await page.getByRole("button", { name: /Save draft/ }).click()
  await expect(page.getByRole("button", { name: /Draft saved/ })).toBeVisible()
  await page.getByRole("button", { name: "Close" }).last().click()
  await page.reload()
  await expect(page.locator('[contenteditable="true"]').first()).toContainText("Edited through the Brands page.")
  expect(pageErrors).toEqual([])
})

test("legacy plain-text drafts are converted to composer HTML and stay editable", async ({ page }) => {
  const pageErrors: string[] = []
  page.on("pageerror", (error) => pageErrors.push(error.message))
  page.on("console", (message) => { if (message.type() === "error") pageErrors.push(message.text()) })
  await page.getByRole("button", { name: "Open legacy draft" }).click()
  const editor = page.locator('[contenteditable="true"]').first()
  await expect(editor).toContainText("Legacy plain-text draft.")
  await editor.fill("Legacy content edited safely.")
  await page.getByRole("button", { name: /Save draft/ }).click()
  await expect(page.getByRole("button", { name: /Draft saved/ })).toBeVisible()
  expect(pageErrors).toEqual([])
})

test("un-normalized legacy text can be reproduced in the composer to catch the historical browser failure", async ({ page }) => {
  const pageErrors: string[] = []
  page.on("pageerror", (error) => pageErrors.push(error.message))
  page.on("console", (message) => { if (message.type() === "error") pageErrors.push(message.text()) })
  await page.getByRole("button", { name: "Open raw legacy draft" }).click()
  const editor = page.locator('[contenteditable="true"]').first()
  await expect(editor).toBeVisible()
  await expect(editor).toContainText("Legacy plain-text draft.")
  expect(pageErrors).toEqual([])
})
