import assert from "node:assert/strict"
import { test } from "node:test"
import { AiTeamConversation } from "../src/models/aiTeamConversation.js"
import { normalizeResponsesHubRouteOutput } from "../src/services/aiTeamManager.js"
import { parseMarkdownBlocks } from "../../frontend/src/lib/markdownBlocks.ts"

test("Hub route normalization preserves a long conversational response in full", () => {
  const response = `# Weekly plan\n\n${"Complete planning guidance. ".repeat(280)}\n\nClosing: choose your first post.`
  assert.ok(response.length > 6000)
  const normalized = normalizeResponsesHubRouteOutput({
    action: "answer", actionArgsJson: JSON.stringify({ responseLanguage: "en" }),
    response, responseLanguage: "en", hubTaskMemoryJson: "{}", creatorMemoryUpdatesJson: "[]",
  })
  assert.equal(normalized.response, response)
})

test("conversation persistence has no silent character cap for complete assistant messages", () => {
  const messageSchema = (AiTeamConversation.schema.path("messages") as any).schema
  assert.equal(messageSchema.path("content").options.maxlength, undefined)
  const content = "A complete answer. ".repeat(500)
  const conversation = new AiTeamConversation({ userId: "507f1f77bcf86cd799439211", messages: [{ role: "assistant", content }] })
  assert.equal(conversation.validateSync(), undefined)
  assert.equal((conversation.messages[0] as any).content, content)
})

test("chat Markdown parsing keeps long text and safely models headings, paragraphs, lists, emphasis, and tables", () => {
  const longParagraph = "A complete schedule paragraph. ".repeat(240)
  const source = `# Week plan\n\n${longParagraph}\n\n**Focus** and *tone* with \`short-form\`.\n\n- Draft a post\n- Review the caption\n\n| Day | Format |\n| --- | --- |\n| Monday | Reel |\n| Tuesday | Story |\n\n<script>alert(1)</script>`
  const blocks = parseMarkdownBlocks(source)
  assert.equal(blocks[0]?.kind, "heading")
  assert.equal(blocks[1]?.kind, "paragraph")
  assert.equal(blocks[1]?.kind === "paragraph" && blocks[1].parts.map((part) => part.text).join(""), longParagraph.trim())
  assert.ok(blocks.some((block) => block.kind === "list" && block.items.length === 2))
  assert.ok(blocks.some((block) => block.kind === "table" && block.rows.length === 2))
  assert.ok(blocks.some((block) => block.kind === "paragraph" && block.parts.some((part) => part.text.includes("<script>"))))
})

