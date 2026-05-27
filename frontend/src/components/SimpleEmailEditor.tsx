import { useEditor, EditorContent } from "@tiptap/react"
import StarterKit from "@tiptap/starter-kit"
import Underline from "@tiptap/extension-underline"
import Link from "@tiptap/extension-link"
import TextAlign from "@tiptap/extension-text-align"
import { useEffect } from "react"
import {
  Heading2, Heading3, Bold, Italic, Underline as UnderlineIcon, Strikethrough,
  List, ListOrdered, AlignLeft, AlignCenter, AlignRight, Link as LinkIcon,
  Undo2, Redo2,
} from "lucide-react"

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

  const insertVariable = (name: "firstName" | "companyName") => {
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

        {/* Variables — chips à direita */}
        <div className="ml-auto flex items-center gap-1">
          <button
            type="button"
            onClick={() => insertVariable("firstName")}
            title="Insert {{firstName}}"
            className="text-[10px] font-bold rounded-full px-2 h-7 bg-[#f0f2f6] text-[#6f6aa1] hover:bg-[#2f2b54] hover:text-white transition font-mono"
          >
            {"{{firstName}}"}
          </button>
          <button
            type="button"
            onClick={() => insertVariable("companyName")}
            title="Insert {{companyName}}"
            className="text-[10px] font-bold rounded-full px-2 h-7 bg-[#f0f2f6] text-[#6f6aa1] hover:bg-[#2f2b54] hover:text-white transition font-mono"
          >
            {"{{companyName}}"}
          </button>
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
