import type { ReactNode } from "react"

function inline(text: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|__[^_]+__|`[^`]+`|\*[^*]+\*)/g).filter(Boolean)
  return parts.map((part, index) => {
    if ((part.startsWith("**") && part.endsWith("**")) || (part.startsWith("__") && part.endsWith("__"))) return <strong key={index}>{part.slice(2, -2)}</strong>
    if (part.startsWith("*") && part.endsWith("*")) return <em key={index}>{part.slice(1, -1)}</em>
    if (part.startsWith("`") && part.endsWith("`")) return <code key={index} className="rounded bg-black/5 px-1 py-0.5 font-mono text-[0.92em]">{part.slice(1, -1)}</code>
    return part
  })
}

/** Render the small Markdown subset used by Hub replies without interpreting HTML. */
export default function MarkdownMessageContent({ content, className = "" }: { content: string; className?: string }) {
  const lines = String(content || "").split(/\r?\n/)
  const nodes: ReactNode[] = []
  let list: Array<{ text: string; ordered: boolean }> = []
  const flushList = () => {
    if (!list.length) return
    const ordered = list[0].ordered
    const Tag = ordered ? "ol" : "ul"
    nodes.push(<Tag key={`list-${nodes.length}`} className={ordered ? "my-1 list-decimal space-y-1 pl-5" : "my-1 list-disc space-y-1 pl-5"}>{list.map((item, index) => <li key={index}>{inline(item.text)}</li>)}</Tag>)
    list = []
  }
  for (const line of lines) {
    const item = /^\s*(?:[-*+]\s+|(\d+)\.\s+)(.*)$/.exec(line)
    if (item) { list.push({ text: item[2], ordered: Boolean(item[1]) }); continue }
    flushList()
    if (!line.trim()) { nodes.push(<div key={`space-${nodes.length}`} className="h-2" />); continue }
    const heading = /^(#{1,3})\s+(.+)$/.exec(line)
    if (heading) nodes.push(<p key={`line-${nodes.length}`} className="font-bold">{inline(heading[2])}</p>)
    else nodes.push(<p key={`line-${nodes.length}`}>{inline(line)}</p>)
  }
  flushList()
  return <div className={className}>{nodes}</div>
}
