export type MarkdownInlinePart = { kind: "text" | "strong" | "emphasis" | "code"; text: string }
export type MarkdownBlock =
  | { kind: "paragraph"; parts: MarkdownInlinePart[] }
  | { kind: "heading"; level: 1 | 2 | 3; parts: MarkdownInlinePart[] }
  | { kind: "list"; ordered: boolean; items: MarkdownInlinePart[][] }
  | { kind: "table"; headers: MarkdownInlinePart[][]; rows: MarkdownInlinePart[][][] }

function parseInline(source: string): MarkdownInlinePart[] {
  const parts: MarkdownInlinePart[] = []
  const token = /(\*\*[^*]+\*\*|__[^_]+__|`[^`]+`|\*[^*]+\*)/g
  let cursor = 0
  for (const match of source.matchAll(token)) {
    const index = match.index ?? 0
    if (index > cursor) parts.push({ kind: "text", text: source.slice(cursor, index) })
    const value = match[0]
    const strong = (value.startsWith("**") && value.endsWith("**")) || (value.startsWith("__") && value.endsWith("__"))
    const code = value.startsWith("`") && value.endsWith("`")
    parts.push({
      kind: strong ? "strong" : code ? "code" : "emphasis",
      text: value.slice(strong || code ? 2 : 1, strong || code ? -2 : -1),
    })
    cursor = index + value.length
  }
  if (cursor < source.length) parts.push({ kind: "text", text: source.slice(cursor) })
  return parts
}

function tableCells(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "")
  return trimmed.split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, "|"))
}

function isTableDivider(line: string): boolean {
  const cells = tableCells(line)
  return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell))
}

/** Parse the safe Markdown subset used by chat. Raw HTML remains plain text. */
export function parseMarkdownBlocks(content: string): MarkdownBlock[] {
  const lines = String(content || "").replace(/\r\n?/g, "\n").split("\n")
  const blocks: MarkdownBlock[] = []
  let paragraph: string[] = []
  let list: { ordered: boolean; items: string[] } | null = null
  const flushParagraph = () => {
    if (paragraph.length) blocks.push({ kind: "paragraph", parts: parseInline(paragraph.join(" ")) })
    paragraph = []
  }
  const flushList = () => {
    if (list) blocks.push({ kind: "list", ordered: list.ordered, items: list.items.map(parseInline) })
    list = null
  }

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    const next = lines[index + 1] || ""
    if (line.includes("|") && next.includes("|") && isTableDivider(next)) {
      flushParagraph()
      flushList()
      const headers = tableCells(line).map(parseInline)
      index += 1
      const rows: MarkdownInlinePart[][][] = []
      while (index + 1 < lines.length && lines[index + 1].includes("|") && lines[index + 1].trim()) {
        index += 1
        const cells = tableCells(lines[index])
        rows.push(headers.map((_, cellIndex) => parseInline(cells[cellIndex] || "")))
      }
      blocks.push({ kind: "table", headers, rows })
      continue
    }
    const item = /^\s*(?:([-*+])\s+|(\d+)\.\s+)(.*)$/.exec(line)
    if (item) {
      flushParagraph()
      const ordered = Boolean(item[2])
      if (list && list.ordered !== ordered) flushList()
      if (!list) list = { ordered, items: [] }
      list.items.push(item[3])
      continue
    }
    flushList()
    const heading = /^(#{1,3})\s+(.+)$/.exec(line)
    if (heading) {
      flushParagraph()
      blocks.push({ kind: "heading", level: heading[1].length as 1 | 2 | 3, parts: parseInline(heading[2]) })
      continue
    }
    if (!line.trim()) {
      flushParagraph()
      continue
    }
    paragraph.push(line.trim())
  }
  flushParagraph()
  flushList()
  return blocks
}
