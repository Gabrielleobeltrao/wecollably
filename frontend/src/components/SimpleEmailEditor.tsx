import { useEditor, useEditorState, EditorContent } from "@tiptap/react"
import { Node as TiptapNode, mergeAttributes } from "@tiptap/core"
import StarterKit from "@tiptap/starter-kit"
import Underline from "@tiptap/extension-underline"
import Link from "@tiptap/extension-link"
import TextAlign from "@tiptap/extension-text-align"
import { TextStyleKit } from "@tiptap/extension-text-style"
import { useEffect, useMemo, useRef, useState } from "react"
import {
  Heading2, Heading3, Bold, Italic, Underline as UnderlineIcon, Strikethrough,
  List, ListOrdered, AlignLeft, AlignCenter, AlignRight, Link as LinkIcon,
  Undo2, Redo2, Sparkles, ChevronDown, Search as SearchIcon, Code, Eye, Palette,
} from "lucide-react"
import Portal from "./Portal"
import EmailHtmlPreview from "./EmailHtmlPreview"

type Props = {
  value: string
  onChange: (value: string) => void
  subject?: string
  variableGroups?: Array<{ title: string; enabled?: boolean; lockedReason?: string; items: Array<{ key: string; label: string; hint?: string }> }>
}

// Estilo inline aplicado em todo <a> criado pelo editor. Clientes de email
// (Gmail/Outlook/Apple Mail) ignoram CSS classes — só respeitam style inline.
// Mantém cores da marca consistentes em todas as inboxes.
const LINK_INLINE_STYLE = "color:#5e51a8;font-weight:600;text-decoration:underline"

// Preserve externally hosted creator photos in AI-generated signature HTML.
// The email editor otherwise drops <img> nodes when opening saved HTML visually.
const EmailImage = TiptapNode.create({
  name: "image",
  inline: true,
  group: "inline",
  atom: true,
  addAttributes() {
    return {
      src: { default: null },
      alt: { default: null },
      title: { default: null },
      width: { default: null },
      height: { default: null },
      style: { default: null },
    }
  },
  parseHTML() {
    return [{ tag: "img[src]" }]
  },
  renderHTML({ HTMLAttributes }) {
    return ["img", mergeAttributes(HTMLAttributes)]
  },
})

function toColorInputValue(value?: string) {
  const color = String(value || "").trim()
  if (/^#[\da-f]{6}$/i.test(color)) return color

  const shortHex = color.match(/^#([\da-f])([\da-f])([\da-f])$/i)
  if (shortHex) return `#${shortHex[1]}${shortHex[1]}${shortHex[2]}${shortHex[2]}${shortHex[3]}${shortHex[3]}`

  const rgb = color.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i)
  if (rgb) {
    return `#${rgb.slice(1, 4).map((channel) => Number(channel).toString(16).padStart(2, "0")).join("")}`
  }

  return "#2f2b54"
}

export default function SimpleEmailEditor({ value, onChange, subject, variableGroups }: Props) {
  // Modo de edição: "visual" = Tiptap WYSIWYG; "html" = textarea raw HTML.
  // HTML mode é pra colar de MJML/Stripo/Beefree, escrever tabelas, media queries
  // pra dark-mode, etc. — coisas que o Tiptap não tem toolbar.
  const [mode, setMode] = useState<"visual" | "html">("visual")
  const [previewOpen, setPreviewOpen] = useState(false)
  // Tiptap treats extension instances as editor configuration. Recreating
  // configured extensions on every toolbar/content render makes useEditor
  // repeatedly reconfigure the live schema and can race editor teardown when
  // a user opens another draft immediately after closing one.
  const extensions = useMemo(() => [
    StarterKit,
    EmailImage,
    Underline,
    Link.configure({
      openOnClick: false,
      linkOnPaste: true,
      HTMLAttributes: {
        rel: "noopener noreferrer nofollow",
        target: "_blank",
        style: LINK_INLINE_STYLE,
      },
    }),
    TextAlign.configure({ types: ["heading", "paragraph"] }),
    TextStyleKit.configure({ backgroundColor: false, fontFamily: false, lineHeight: false }),
  ], [])
  const editor = useEditor({
    extensions,
    content: value || "<p></p>",
    onUpdate: ({ editor }) => onChange(editor.getHTML()),
    editorProps: {
      attributes: {
        class:
          "min-h-[180px] px-4 py-3 bg-white focus:outline-none prose prose-sm max-w-none text-[#2f2b54]",
      },
    },
  })

  // Tiptap 3 does not make toolbar state reactive through useEditor alone.
  // Subscribe to selection/transaction state so active buttons update on the
  // same click that applies the formatting, including collapsed-cursor marks.
  const toolbarState = useEditorState({
    editor,
    selector: ({ editor: currentEditor }) => {
      if (!currentEditor || currentEditor.isDestroyed) return null
      const textStyle = currentEditor.getAttributes("textStyle")
      return {
        heading2: currentEditor.isActive("heading", { level: 2 }),
        heading3: currentEditor.isActive("heading", { level: 3 }),
        bold: currentEditor.isActive("bold"),
        italic: currentEditor.isActive("italic"),
        underline: currentEditor.isActive("underline"),
        strike: currentEditor.isActive("strike"),
        bulletList: currentEditor.isActive("bulletList"),
        orderedList: currentEditor.isActive("orderedList"),
        alignLeft: currentEditor.isActive({ textAlign: "left" } as any),
        alignCenter: currentEditor.isActive({ textAlign: "center" } as any),
        alignRight: currentEditor.isActive({ textAlign: "right" } as any),
        link: currentEditor.isActive("link"),
        textColor: String(textStyle.color || ""),
        fontSize: String(textStyle.fontSize || ""),
      }
    },
  })
  const colorInputValue = toColorInputValue(toolbarState?.textColor)

  useEffect(() => {
    // Só re-sync content do editor quando o valor externo difere E estamos em
    // modo visual. Em HTML mode, deixa o textarea ser source of truth pra não
    // perder reformatações manuais (espaços, indentação) que o Tiptap remove.
    if (editor && !editor.isDestroyed && mode === "visual" && value !== editor.getHTML()) {
      editor.commands.setContent(value || "")
    }
  }, [value, editor, mode])

  // Ao voltar pro modo visual depois de editar HTML, re-injeta o conteúdo no
  // Tiptap pra parse limpo. Sem isso, o editor mostra o conteúdo antigo.
  function switchToVisual() {
    if (editor && !editor.isDestroyed) editor.commands.setContent(value || "")
    setMode("visual")
  }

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

  if (!editor || editor.isDestroyed) return null

  return (
    <div className="rounded-2xl border border-[#e6e8ec] bg-white overflow-hidden">
      {/* Toolbar — discreta, em linha. Em HTML mode, escondemos botões de
          formatação (não fazem sentido em raw HTML) e mantemos só o toggle
          visual/html + insert variable. */}
      <div className="flex flex-wrap items-center gap-0.5 px-2 py-1.5 border-b border-[#f0f2f6] bg-[#f8f9fb]">
        {mode === "visual" && (
          <>
            <Btn onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()} active={toolbarState?.heading2} title="Heading 2">
              <Heading2 size={14} />
            </Btn>
            <Btn onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()} active={toolbarState?.heading3} title="Heading 3">
              <Heading3 size={14} />
            </Btn>
            <Sep />
            <Btn onClick={() => editor.chain().focus().toggleBold().run()}      active={toolbarState?.bold}      title="Bold">      <Bold size={14} /></Btn>
            <Btn onClick={() => editor.chain().focus().toggleItalic().run()}    active={toolbarState?.italic}    title="Italic">    <Italic size={14} /></Btn>
            <Btn onClick={() => editor.chain().focus().toggleUnderline().run()} active={toolbarState?.underline} title="Underline"> <UnderlineIcon size={14} /></Btn>
            <Btn onClick={() => editor.chain().focus().toggleStrike().run()}    active={toolbarState?.strike}    title="Strike">    <Strikethrough size={14} /></Btn>
            <Sep />
            <Btn onClick={() => editor.chain().focus().toggleBulletList().run()}  active={toolbarState?.bulletList}  title="Bullet list">  <List size={14} /></Btn>
            <Btn onClick={() => editor.chain().focus().toggleOrderedList().run()} active={toolbarState?.orderedList} title="Ordered list"> <ListOrdered size={14} /></Btn>
            <Sep />
            <Btn onClick={() => editor.chain().focus().setTextAlign("left").run()}   active={toolbarState?.alignLeft}   title="Align left">  <AlignLeft size={14} /></Btn>
            <Btn onClick={() => editor.chain().focus().setTextAlign("center").run()} active={toolbarState?.alignCenter} title="Align center"><AlignCenter size={14} /></Btn>
            <Btn onClick={() => editor.chain().focus().setTextAlign("right").run()}  active={toolbarState?.alignRight}  title="Align right"> <AlignRight size={14} /></Btn>
            <Sep />
            <Btn onClick={setLink} active={toolbarState?.link} title="Link"><LinkIcon size={14} /></Btn>
            <Sep />
            <label title="Text color" className="relative inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-[#64748b] transition hover:bg-white hover:text-[#2f2b54] focus-within:ring-2 focus-within:ring-[#6f4b9d]/30">
              <Palette size={14} />
              <span aria-hidden="true" className="absolute bottom-[3px] left-[7px] right-[7px] h-[2px] rounded-full" style={{ backgroundColor: colorInputValue }} />
              <input
                type="color"
                value={colorInputValue}
                aria-label="Choose text color"
                onChange={(event) => editor.chain().focus().setColor(event.target.value).run()}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              />
            </label>
            <Btn onClick={() => editor.chain().focus().unsetColor().run()} title="Reset text color"><span className="text-[11px] font-extrabold">A</span></Btn>
            <select
              aria-label="Text size"
              title="Text size"
              value={toolbarState?.fontSize || ""}
              onChange={(event) => {
                const chain = editor.chain().focus()
                if (event.target.value) chain.setFontSize(event.target.value).run()
                else chain.unsetFontSize().run()
              }}
              className="h-7 max-w-[74px] rounded-md border border-[#e6e8ec] bg-white px-1.5 text-[10px] font-semibold text-[#475467] outline-none focus:border-[#6f4b9d]"
            >
              <option value="">Size</option>
              {[12, 14, 16, 18, 24, 32].map((size) => <option key={size} value={`${size}px`}>{size}px</option>)}
            </select>
            <Sep />
            <Btn onClick={() => editor.chain().focus().undo().run()} title="Undo"><Undo2 size={14} /></Btn>
            <Btn onClick={() => editor.chain().focus().redo().run()} title="Redo"><Redo2 size={14} /></Btn>
          </>
        )}
        {mode === "html" && (
          <span className="text-[10px] font-bold uppercase tracking-wider text-[#bf2d99] px-2 inline-flex items-center gap-1.5">
            <Code size={12} /> Raw HTML mode
          </span>
        )}

        <div className="ml-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setPreviewOpen(true)}
            disabled={!value.trim()}
            title={value.trim() ? "Preview this email" : "Add email content to preview"}
            className="inline-flex h-7 items-center gap-1 rounded-full border border-[#e6e8ec] bg-white px-2.5 text-[10px] font-bold text-[#5e51a8] transition hover:border-[#5e51a8]/40 hover:bg-[#f7f3ff] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Eye size={12} /> Preview
          </button>

          {/* Toggle Visual / HTML. Mode switch é o último botão pra ser previsível. */}
          <button
            type="button"
            onClick={() => mode === "visual" ? setMode("html") : switchToVisual()}
            title={mode === "visual" ? "Switch to raw HTML" : "Back to visual editor"}
            className={`inline-flex items-center gap-1 text-[10px] font-bold rounded-full px-2.5 h-7 transition ${
              mode === "html"
                ? "bg-[#bf2d99] text-white"
                : "bg-white border border-[#e6e8ec] text-[#64748b] hover:border-[#bf2d99]/40 hover:text-[#bf2d99]"
            }`}
          >
            <Code size={11} /> {mode === "visual" ? "HTML" : "Visual"}
          </button>

          {/* Variables — funciona em ambos modos. Em HTML, insere o token na textarea. */}
          <VariablePicker
            groupsOverride={variableGroups}
            onInsert={(name) => {
              if (mode === "visual") {
                insertVariable(name)
              } else {
                onChange((value || "") + `{{${name}}}`)
              }
            }}
          />
        </div>
      </div>

      {/* Editor area — Tiptap em visual, textarea em HTML */}
      {mode === "visual" ? (
        <EditorContent editor={editor} />
      ) : (
        <textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          spellCheck={false}
          placeholder='Paste full HTML here. Use inline styles (style="…") — email clients ignore CSS classes. Tip: tables work better than divs for cross-client layouts.'
          className="block w-full min-h-[240px] px-4 py-3 bg-white text-[12px] font-mono text-[#2f2b54] placeholder:text-[#98a2b3] focus:outline-none resize-y"
        />
      )}
      <EmailHtmlPreview
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        html={value}
        subject={subject}
      />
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
      onMouseDown={(event) => event.preventDefault()}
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

function VariablePicker({ onInsert, groupsOverride }: { onInsert: (name: string) => void; groupsOverride?: Array<{ title: string; enabled?: boolean; lockedReason?: string; items: VarItem[] }> }) {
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
  const hasAddress  = !!(user?.addresses?.length || user?.address?.street || user?.address?.zipCode || user?.city || user?.country)
  const savedSignatures: any[] = Array.isArray(user?.templates)
    ? user.templates.filter((template: any) => template?.type === "signature" && /^[a-z0-9_]{1,60}$/i.test(String(template.signatureKey || "")))
    : []

  // Gera os 7 vars padrão por plataforma. YouTube usa aliases mais idiomáticos
  // pros 2 primeiros (Channel/Subscribers em vez de Handle/Followers).
  function platformVars(prefix: "instagram" | "tiktok" | "youtube"): VarItem[] {
    return [
      { key: `${prefix}Handle`,      label: "Handle",         hint: "@yourname" },
      { key: `${prefix}Followers`,   label: "Followers",      hint: "32k" },
      { key: `${prefix}AvgViews`,    label: "Avg views",      hint: "5.2k" },
      { key: `${prefix}Engagement`,  label: "Engagement",     hint: "4.5%" },
      { key: `${prefix}TopCountry`,  label: "Top country",    hint: "US" },
      { key: `${prefix}AgeRange`,    label: "Age range",      hint: "18-34" },
      { key: `${prefix}GenderSplit`, label: "Gender split",   hint: "70% F / 30% M" },
    ]
  }

  type Group = { title: string; enabled: boolean; lockedReason?: string; items: VarItem[] }
  const defaultGroups: Group[] = [
    ...(savedSignatures.length ? [{
      title: "Email signatures",
      enabled: true,
      items: savedSignatures.map((signature: any) => ({
        key: `signature_${String(signature.signatureKey).toLowerCase()}`,
        label: String(signature.name || "Email signature"),
        hint: "Reusable footer",
      })),
    }] : []),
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
      title: "Addresses",
      enabled: hasAddress,
      lockedReason: "Add an address in /profile-influencer → Addresses.",
      items: [
        { key: "address",        label: "Primary (1 line)",  hint: "Av. Paulista 1000 — São Paulo, SP, Brazil" },
        { key: "addressBlock",   label: "Primary (block)",   hint: "Multi-line for 'Ship to:'" },
        { key: "addressCountry", label: "Primary country",   hint: "Brazil" },
        { key: "addressLabel",   label: "Primary label",     hint: "e.g. Brazil home" },
        { key: "addresses",      label: "All addresses",     hint: "Full list with labels — great for forwarders" },
      ],
    },
    {
      title: "Instagram",
      enabled: igConnected,
      lockedReason: "Fill your Instagram numbers in /profile-influencer → Social accounts.",
      items: platformVars("instagram"),
    },
    {
      title: "TikTok",
      enabled: ttConnected,
      lockedReason: "Fill your TikTok numbers in /profile-influencer → Social accounts.",
      items: platformVars("tiktok"),
    },
    {
      title: "YouTube",
      enabled: ytConnected,
      lockedReason: "Fill your YouTube numbers in /profile-influencer → Social accounts.",
      items: (() => {
        const v = platformVars("youtube")
        // YouTube usa aliases mais idiomáticos pros 2 primeiros
        v[0] = { key: "youtubeChannel",     label: "Channel name", hint: "@channel" }
        v[1] = { key: "youtubeSubscribers", label: "Subscribers",  hint: "12k" }
        return v
      })(),
    },
  ]
  const groups: Group[] = groupsOverride
    ? groupsOverride.map((group) => ({ ...group, enabled: group.enabled !== false }))
    : defaultGroups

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
