import type { ReactNode } from "react"
import { parseMarkdownBlocks, type MarkdownInlinePart } from "../lib/markdownBlocks"

function renderInline(parts: MarkdownInlinePart[]): ReactNode[] {
  return parts.map((part, index) => {
    if (part.kind === "strong") return <strong key={index}>{part.text}</strong>
    if (part.kind === "emphasis") return <em key={index}>{part.text}</em>
    if (part.kind === "code") return <code key={index} className="rounded bg-black/5 px-1 py-0.5 font-mono text-[0.92em]">{part.text}</code>
    return part.text
  })
}

/** Render a safe Markdown subset. React escapes text and arbitrary HTML is never interpreted. */
export default function MarkdownMessageContent({ content, className = "" }: { content: string; className?: string }) {
  const blocks = parseMarkdownBlocks(content)
  return <div className={className}>
    {blocks.map((block, index) => {
      if (block.kind === "heading") {
        const className = block.level === 1 ? "my-2 text-base font-bold" : block.level === 2 ? "my-2 text-sm font-bold" : "my-1 font-bold"
        if (block.level === 1) return <h1 key={index} className={className}>{renderInline(block.parts)}</h1>
        if (block.level === 2) return <h2 key={index} className={className}>{renderInline(block.parts)}</h2>
        return <h3 key={index} className={className}>{renderInline(block.parts)}</h3>
      }
      if (block.kind === "paragraph") return <p key={index} className="my-1 whitespace-pre-wrap">{renderInline(block.parts)}</p>
      if (block.kind === "list") {
        const Tag = block.ordered ? "ol" : "ul"
        return <Tag key={index} className={block.ordered ? "my-2 list-decimal space-y-1 pl-5" : "my-2 list-disc space-y-1 pl-5"}>
          {block.items.map((item, itemIndex) => <li key={itemIndex}>{renderInline(item)}</li>)}
        </Tag>
      }
      return <div key={index} className="my-3 w-full max-w-full overflow-x-auto rounded-lg border border-[#e9e5ef]">
        <table className="w-full min-w-[420px] border-collapse text-left text-xs">
          <thead className="bg-[#f7f5fa]"><tr>{block.headers.map((cell, cellIndex) => <th key={cellIndex} className="border-b border-[#e9e5ef] px-3 py-2 font-semibold">{renderInline(cell)}</th>)}</tr></thead>
          <tbody>{block.rows.map((row, rowIndex) => <tr key={rowIndex} className="even:bg-[#fbfafe]">{row.map((cell, cellIndex) => <td key={cellIndex} className="border-b border-[#f0edf4] px-3 py-2 align-top">{renderInline(cell)}</td>)}</tr>)}</tbody>
        </table>
      </div>
    })}
  </div>
}
