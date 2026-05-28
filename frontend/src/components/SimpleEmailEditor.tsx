import { useEditor, EditorContent } from "@tiptap/react"
import StarterKit from "@tiptap/starter-kit"
import Underline from "@tiptap/extension-underline"
import Link from "@tiptap/extension-link"
import TextAlign from "@tiptap/extension-text-align"
import { useEffect, useRef, useState } from "react"
import {
  Heading2, Heading3, Bold, Italic, Underline as UnderlineIcon, Strikethrough,
  List, ListOrdered, AlignLeft, AlignCenter, AlignRight, Link as LinkIcon,
  Undo2, Redo2, Sparkles, ChevronDown, Search as SearchIcon,
} from "lucide-react"
import Portal from "./Portal"

type Props = {
  value: string
  onChange: (value: string) => void
}

export default function SimpleEmailEditor({ value, onChange }: Props) {
  const editor = useEditor({
    extensions: [
      StarterKit,
      Underline,
      Link.configure({
        openOnClick: false,
        linkOnPaste: true,
        HTMLAttributes: { rel: "noopener noreferrer nofollow", target: "_blank" },
      }),
      TextAlign.configure({ types: ["heading", "paragraph"] }),
    ],
    content: value || "<p></p>",
    onUpdate: ({ editor }) => onChange(editor.getHTML()),
    editorProps: {
      attributes: {
        class:
          "min-h-[180px] px-4 py-3 bg-white focus:outline-none prose prose-sm max-w-none text-[#2f2b54]",
      },
    },
  })

  useEffect(() => {
    if (editor && value !== editor.getHTML()) {
      editor.commands.setContent(value || "")
    }
  }, [value, editor])

  const insertVariable = (name: string) => {
    if (!editor) return
    editor.chain().focus().insertContent(`{{${name}}}`).run()
  }

  const setLink = () => {
    if (!editor) return
    const prev = editor.getAttributes("link").href as string | undefined
    const url = window.prompt("URL:", prev || "https://")
    if (url === null) return
    if (url === "") editor.chain().focus().extendMarkRange("link").unsetLink().run()
    else editor.chain().focus().extendMarkRange("link").setLink({ href: url }).run()
  }

  if (!editor) return null

  return (
    <div className="rounded-2xl border border-[#e6e8ec] bg-white overflow-hidden">
      {/* Toolbar — discreta, em linha */}
      <div className="flex flex-wrap items-center gap-0.5 px-2 py-1.5 border-b border-[#f0f2f6] bg-[#f8f9fb]">
        <Btn onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()} active={editor.isActive("heading", { level: 2 })} title="Heading 2">
          <Heading2 size={14} />
        </Btn>
        <Btn onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()} active={editor.isActive("heading", { level: 3 })} title="Heading 3">
          <Heading3 size={14} />
        </Btn>
        <Sep />
        <Btn onClick={() => editor.chain().focus().toggleBold().run()}      active={editor.isActive("bold")}      title="Bold">      <Bold size={14} /></Btn>
        <Btn onClick={() => editor.chain().focus().toggleItalic().run()}    active={editor.isActive("italic")}    title="Italic">    <Italic size={14} /></Btn>
        <Btn onClick={() => editor.chain().focus().toggleUnderline().run()} active={editor.isActive("underline")} title="Underline"> <UnderlineIcon size={14} /></Btn>
        <Btn onClick={() => editor.chain().focus().toggleStrike().run()}    active={editor.isActive("strike")}    title="Strike">    <Strikethrough size={14} /></Btn>
        <Sep />
        <Btn onClick={() => editor.chain().focus().toggleBulletList().run()}  active={editor.isActive("bulletList")}  title="Bullet list">  <List size={14} /></Btn>
        <Btn onClick={() => editor.chain().focus().toggleOrderedList().run()} active={editor.isActive("orderedList")} title="Ordered list"> <ListOrdered size={14} /></Btn>
        <Sep />
        <Btn onClick={() => editor.chain().focus().setTextAlign("left").run()}   active={editor.isActive({ textAlign: "left" } as any)}   title="Align left">  <AlignLeft size={14} /></Btn>
        <Btn onClick={() => editor.chain().focus().setTextAlign("center").run()} active={editor.isActive({ textAlign: "center" } as any)} title="Align center"><AlignCenter size={14} /></Btn>
        <Btn onClick={() => editor.chain().focus().setTextAlign("right").run()}  active={editor.isActive({ textAlign: "right" } as any)}  title="Align right"> <AlignRight size={14} /></Btn>
        <Sep />
        <Btn onClick={setLink} active={editor.isActive("link")} title="Link"><LinkIcon size={14} /></Btn>
        <Sep />
        <Btn onClick={() => editor.chain().focus().undo().run()} title="Undo"><Undo2 size={14} /></Btn>
        <Btn onClick={() => editor.chain().focus().redo().run()} title="Redo"><Redo2 size={14} /></Btn>

        {/* Variables — botão único com popover agrupado */}
        <div className="ml-auto">
          <VariablePicker onInsert={insertVariable} />
        </div>
      </div>

      {/* Editor */}
      <EditorContent editor={editor} />
    </div>
  )
}

function Btn({
  onClick, active, title, children,
}: {
  onClick: () => void
  active?: boolean
  title: string
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-label={title}
      className={`w-7 h-7 rounded-md flex items-center justify-center transition ${
        active
          ? "bg-[#2f2b54] text-white"
          : "text-[#64748b] hover:bg-white hover:text-[#2f2b54]"
      }`}
    >
      {children}
    </button>
  )
}

function Sep() {
  return <div className="h-4 w-px bg-[#e6e8ec] mx-1" />
}

// ============================================================
// Variable Picker — popover agrupado por categoria
// ============================================================
type VarItem = { key: string; label: string; hint?: string }

function readUserFromLocalStorage(): any {
  try { return JSON.parse(localStorage.getItem("user") || "null") || {} }
  catch { return {} }
}

function VariablePicker({ onInsert }: { onInsert: (name: string) => void }) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const triggerRef = useRef<HTMLButtonElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)

  // Posição do popover (calculada a partir do trigger). Inicial null → não renderiza
  // até ter posição válida (evita flash no canto). Atualiza em open / scroll / resize.
  const POPOVER_W = 320
  const POPOVER_H = 420
  const MARGIN = 8
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)

  function computePosition() {
    const el = triggerRef.current
    if (!el) return null
    const r = el.getBoundingClientRect()
    const vw = window.innerWidth
    const vh = window.innerHeight

    // Alinha pela DIREITA do trigger por padrão; se estourar pra esquerda, alinha pela esquerda.
    let left = r.right - POPOVER_W
    if (left < MARGIN) left = Math.min(r.left, vw - POPOVER_W - MARGIN)
    left = Math.max(MARGIN, Math.min(left, vw - POPOVER_W - MARGIN))

    // Abaixo do trigger; se não couber, vira pra cima.
    let top = r.bottom + 6
    if (top + POPOVER_H > vh - MARGIN) top = Math.max(MARGIN, r.top - POPOVER_H - 6)

    return { top, left }
  }

  // Recalcula quando aberto + em scroll/resize. Quando fecha, limpa pos.
  useEffect(() => {
    if (!open) { setPos(null); return }
    function recalc() {
      const p = computePosition()
      if (p) setPos(p)
    }
    recalc()
    window.addEventListener("scroll", recalc, true)
    window.addEventListener("resize", recalc)
    return () => {
      window.removeEventListener("scroll", recalc, true)
      window.removeEventListener("resize", recalc)
    }
  }, [open])

  // Computa posição ANTES de abrir, pra primeira render já vir certa (sem flash no 0,0)
  function toggleOpen() {
    if (open) { setOpen(false); return }
    const p = computePosition()
    if (p) setPos(p)
    setOpen(true)
  }

  // Detecta conexões / preenchimento do user (re-checa a cada open pra pegar mudanças recentes)
  const [user, setUser] = useState<any>(() => readUserFromLocalStorage())
  useEffect(() => {
    if (open) setUser(readUserFromLocalStorage())
  }, [open])

  // Click fora fecha (precisa checar trigger E popover já que estão em árvores diferentes)
  useEffect(() => {
    if (!open) return
    function onDoc(e: MouseEvent) {
      const t = e.target as Node
      if (triggerRef.current?.contains(t)) return
      if (popoverRef.current?.contains(t)) return
      setOpen(false)
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false)
    }
    document.addEventListener("mousedown", onDoc)
    document.addEventListener("keydown", onKey)
    return () => {
      document.removeEventListener("mousedown", onDoc)
      document.removeEventListener("keydown", onKey)
    }
  }, [open])

  const igConnected = !!user?.socialAccounts?.instagram?.connected
  const ttConnected = !!user?.socialAccounts?.tiktok?.connected
  const ytConnected = !!user?.socialAccounts?.youtube?.connected
  const anySocial   = igConnected || ttConnected || ytConnected
  const cpHasAny    = !!(user?.creatorProfile?.niche || user?.creatorProfile?.contentStyle || user?.creatorProfile?.bio || (user?.creatorProfile?.languages?.length))

  // TikTok não expõe demographics via API (pública), então removemos esses 3
  // fields da lista pro user não usar variáveis que sempre ficariam vazias.
  const platformVars = (prefix: string): VarItem[] => {
    const all: VarItem[] = [
      { key: `${prefix}Handle`,      label: "Handle",       hint: "@username" },
      { key: `${prefix}Followers`,   label: "Followers",    hint: "12k" },
      { key: `${prefix}AvgViews`,    label: "Avg views",    hint: "8.5k" },
      { key: `${prefix}Engagement`,  label: "Engagement",   hint: "4.2%" },
      { key: `${prefix}TopCountry`,  label: "Top country",  hint: "US" },
      { key: `${prefix}AgeRange`,    label: "Age range",    hint: "18-34" },
      { key: `${prefix}GenderSplit`, label: "Gender split", hint: "70% F / 30% M" },
      { key: `${prefix}Verified`,    label: "Verified badge", hint: "✓ Verified" },
      { key: `${prefix}BlueCheck`,   label: "Official badge", hint: "✓ Official (TT/IG blue check)" },
    ]
    // Métricas computadas por plataforma
    if (prefix === "tiktok") {
      const filtered = all.filter((v) => !["TopCountry", "AgeRange", "GenderSplit"].some((s) => v.key.endsWith(s)))
      filtered.push(
        { key: "tiktokLikeRatio", label: "Like ratio",     hint: "12.3%" },
        { key: "tiktokAvgLikes",  label: "Avg likes/video", hint: "120" },
      )
      return filtered
    }
    if (prefix === "youtube") {
      return [
        ...all,
        { key: "youtubeViewsPerSub",         label: "Views per subscriber", hint: "12.4" },
        { key: "youtubeAvgLikes",            label: "Avg likes/video",      hint: "230" },
        { key: "youtubeAvgComments",         label: "Avg comments/video",   hint: "18" },
        { key: "youtubeDaysSinceLastUpload", label: "Last upload",          hint: "3 days ago" },
        { key: "youtubeChannelAge",          label: "Channel age",          hint: "5 years" },
        { key: "youtubeCountry",             label: "Channel country",      hint: "BR" },
        { key: "youtubeBio",                 label: "Channel bio",          hint: "Tech reviews…" },
        { key: "youtubeTopics",              label: "Channel topics",       hint: "Beauty, Lifestyle" },
        { key: "youtubeWatchTime",           label: "Watch time (28d)",     hint: "120h" },
        { key: "youtubeAvgViewDuration",     label: "Avg view duration",    hint: "3m 42s" },
      ]
    }
    return all
  }

  type Group = { title: string; enabled: boolean; lockedReason?: string; items: VarItem[] }
  const groups: Group[] = [
    {
      title: "Brand contact",
      enabled: true,
      items: [
        { key: "firstName",   label: "First name",   hint: "Person you're pitching" },
        { key: "companyName", label: "Company name", hint: "Brand name" },
      ],
    },
    {
      title: "Creator profile",
      enabled: cpHasAny,
      lockedReason: "Fill your pitch profile in /profile-influencer → Social accounts.",
      items: [
        { key: "niche",        label: "Niche",          hint: "Beauty" },
        { key: "contentStyle", label: "Content style",  hint: "GRWM, hauls…" },
        { key: "bio",          label: "Bio",            hint: "One-liner" },
        { key: "languages",    label: "Languages",      hint: "English, PT" },
        { key: "location",     label: "Location",       hint: "São Paulo, Brazil" },
        { key: "totalReach",   label: "Total reach",    hint: anySocial ? "Sum of all followers" : "Connect a social first" },
      ],
    },
    {
      title: "Instagram",
      enabled: false,
      lockedReason: "Instagram connection coming soon.",
      items: platformVars("instagram"),
    },
    {
      title: "TikTok",
      enabled: ttConnected,
      lockedReason: "Connect TikTok in /profile-influencer → Social accounts.",
      items: platformVars("tiktok"),
    },
    {
      title: "YouTube",
      enabled: ytConnected,
      lockedReason: "Connect YouTube in /profile-influencer → Social accounts.",
      items: (() => {
        const v = platformVars("youtube")
        // YouTube usa aliases mais idiomáticos pros 2 primeiros
        v[0] = { key: "youtubeChannel",     label: "Channel name", hint: "@channel" }
        v[1] = { key: "youtubeSubscribers", label: "Subscribers",  hint: "12k" }
        return v
      })(),
    },
  ]

  const q = query.trim().toLowerCase()
  const filtered = q
    ? groups
        .map((g) => ({
          ...g,
          items: g.items.filter(
            (it) => it.key.toLowerCase().includes(q) || it.label.toLowerCase().includes(q),
          ),
        }))
        .filter((g) => g.items.length > 0)
    : groups

  function handlePick(item: VarItem, enabled: boolean) {
    if (!enabled) return
    onInsert(item.key)
    setOpen(false)
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={toggleOpen}
        className={`text-[11px] font-bold rounded-full px-3 h-7 inline-flex items-center gap-1.5 transition ${
          open
            ? "bg-[#2f2b54] text-white"
            : "bg-[#f0eaff] text-[#5e51a8] hover:bg-[#e6dcff]"
        }`}
        title="Insert template variable"
      >
        <Sparkles size={11} /> Insert variable
        <ChevronDown size={11} className={`transition ${open ? "rotate-180" : ""}`} />
      </button>

      {open && pos && (
        <Portal>
        <div
          ref={popoverRef}
          style={{ position: "fixed", top: pos.top, left: pos.left, width: POPOVER_W, maxHeight: POPOVER_H, zIndex: 2000 }}
          className="rounded-2xl border border-[#e6e8ec] bg-white shadow-2xl shadow-fuchsia-500/10 flex flex-col overflow-hidden">
          {/* Search */}
          <div className="relative border-b border-[#f0f2f6]">
            <SearchIcon size={12} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#98a2b3] pointer-events-none" />
            <input
              type="text"
              placeholder="Search variables…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              autoFocus
              className="w-full h-9 pl-8 pr-3 text-xs text-[#2f2b54] placeholder:text-[#98a2b3] focus:outline-none"
            />
          </div>

          <div className="flex-1 overflow-y-auto p-2">
            {filtered.length === 0 && (
              <p className="text-center text-xs text-[#98a2b3] py-6">No variables match "{query}"</p>
            )}
            {filtered.map((g) => (
              <div key={g.title} className="mb-3 last:mb-0">
                <div className="flex items-center justify-between px-2 mb-1.5">
                  <span className="text-[9px] font-bold uppercase tracking-wider text-[#98a2b3]">
                    {g.title}
                  </span>
                  {!g.enabled && (
                    <span className="text-[9px] font-bold text-amber-600 bg-amber-50 px-1.5 py-0.5 rounded">
                      Locked
                    </span>
                  )}
                </div>
                {!g.enabled && g.lockedReason && (
                  <p className="text-[10px] text-[#98a2b3] italic px-2 mb-1.5 leading-snug">
                    {g.lockedReason}
                  </p>
                )}
                <div className="flex flex-col">
                  {g.items.map((it) => (
                    <button
                      key={it.key}
                      type="button"
                      onClick={() => handlePick(it, g.enabled)}
                      disabled={!g.enabled}
                      className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-left transition ${
                        g.enabled
                          ? "hover:bg-[#f0eaff] cursor-pointer"
                          : "opacity-40 cursor-not-allowed"
                      }`}
                      title={g.enabled ? `Insert {{${it.key}}}` : g.lockedReason}
                    >
                      <div className="min-w-0">
                        <div className="text-[11px] font-bold text-[#2f2b54] truncate">{it.label}</div>
                        <code className="text-[10px] font-mono text-[#6f6aa1] truncate">{`{{${it.key}}}`}</code>
                      </div>
                      {it.hint && (
                        <span className="text-[10px] text-[#98a2b3] shrink-0 ml-2 truncate max-w-[100px]">{it.hint}</span>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>

          {/* Footer */}
          <div className="border-t border-[#f0f2f6] px-3 py-2 text-[10px] text-[#98a2b3] leading-relaxed">
            Empty values are skipped (with leading space) so your text stays clean.
          </div>
        </div>
        </Portal>
      )}
    </>
  )
}
