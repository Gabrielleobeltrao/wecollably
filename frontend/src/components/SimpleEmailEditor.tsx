import { useEditor, EditorContent } from "@tiptap/react"
import StarterKit from "@tiptap/starter-kit"
import Underline from "@tiptap/extension-underline"
import Link from "@tiptap/extension-link"
import TextAlign from "@tiptap/extension-text-align"
import { useEffect } from "react"

type Props = {
  value: string
  onChange: (value: string) => void
}

export default function SimpleEmailEditor({ value, onChange }: Props) {
  const editor = useEditor({
    extensions: [
      StarterKit,                    // negrito, itálico, listas, títulos, etc.
      Underline,                     // sublinhado
      Link.configure({
        openOnClick: false,
        linkOnPaste: true,
        HTMLAttributes: { rel: "noopener noreferrer nofollow", target: "_blank" },
      }),
      TextAlign.configure({ types: ["heading", "paragraph"] }),
    ],
    content: value || "<p>Email text</p>",
    onUpdate: ({ editor }) => onChange(editor.getHTML()),
    editorProps: {
      attributes: {
        class:
          "min-h-[220px] p-3 border rounded-xl bg-gray-200 focus:outline-none prose max-w-none text-gray-600",
      },
    },
  })

  useEffect(() => {
    if (editor && value !== editor.getHTML()) {
      editor.commands.setContent(value || "")
    }
  }, [value, editor])

  const insertVariable = (name: "firstName" | "companyName") => {
    if (!editor) return;
    const token = `{{${name}}}`;
    editor.chain().focus().insertContent(token).run();
  }

  const setLink = () => {
    if (!editor) return
    const prev = editor.getAttributes("link").href as string | undefined;
    const url = window.prompt("URL do link:", prev || "https://")
    if (url === null) return // cancelou
    if (url === "") {
      editor.chain().focus().extendMarkRange("link").unsetLink().run()
    } else {
      editor.chain().focus().extendMarkRange("link").setLink({ href: url }).run()
    }
  }

  if (!editor) return null

  const Btn = (props: any) => (
    <button
      {...props}
      className={
        "px-3 py-1.5 text-sm rounded-xl border shadow-sm transition " +
        (props["data-active"]
          ? "bg-black text-white border-black"
          : "bg-white text-gray-900 border-gray-300 hover:bg-gray-50")
      }
    />
  )

  const Sep = () => <div className="h-5 w-px bg-gray-200 mx-1" />

  return (
    <div className="space-y-2">
      {/* Toolbar mínima */}
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-1 rounded-xl border bg-gray-200 p-2 backdrop-blur">
        <Btn
          onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
          data-active={editor.isActive("heading", { level: 2 })}
        >
          H2
        </Btn>
        <Btn
          onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
          data-active={editor.isActive("heading", { level: 3 })}
        >
          H3
        </Btn>

        <Sep />

        <Btn
          onClick={() => editor.chain().focus().toggleBold().run()}
          data-active={editor.isActive("bold")}
        >
          B
        </Btn>
        <Btn
          onClick={() => editor.chain().focus().toggleItalic().run()}
          data-active={editor.isActive("italic")}
        >
          I
        </Btn>
        <Btn
          onClick={() => editor.chain().focus().toggleUnderline().run()}
          data-active={editor.isActive("underline")}
        >
          U
        </Btn>
        <Btn
          onClick={() => editor.chain().focus().toggleStrike().run()}
          data-active={editor.isActive("strike")}
        >
          S
        </Btn>

        <Sep />

        <Btn
          onClick={() => editor.chain().focus().toggleBulletList().run()}
          data-active={editor.isActive("bulletList")}
        >
          • Lista
        </Btn>
        <Btn
          onClick={() => editor.chain().focus().toggleOrderedList().run()}
          data-active={editor.isActive("orderedList")}
        >
          1. Lista
        </Btn>

        <Sep />

        <Btn
          onClick={() => editor.chain().focus().setTextAlign("left").run()}
          data-active={editor.isActive({ textAlign: "left" } as any)}
        >
          ⟸
        </Btn>
        <Btn
          onClick={() => editor.chain().focus().setTextAlign("center").run()}
          data-active={editor.isActive({ textAlign: "center" } as any)}
        >
          ⟺
        </Btn>
        <Btn
          onClick={() => editor.chain().focus().setTextAlign("right").run()}
          data-active={editor.isActive({ textAlign: "right" } as any)}
        >
          ⟹
        </Btn>

        <Sep />

        <Btn onClick={setLink} data-active={editor.isActive("link")}>
          Link
        </Btn>

        <Sep />

        <Btn onClick={() => editor.chain().focus().undo().run()}>↶</Btn>
        <Btn onClick={() => editor.chain().focus().redo().run()}>↷</Btn>
      </div>

      {/* Editor */}
      <EditorContent editor={editor} />

      {/* Rodapé com instrução + botões de variáveis */}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <span className="text-base text-gray-600">
          Add variables:
        </span>

        <button
          type="button"
          onClick={() => insertVariable("firstName")}
          className="rounded-xl border border-gray-300 bg-white px-3 py-1.5 text-sm shadow-sm transition hover:bg-gray-50"
        >
          {"{{firstName}}"}
        </button>

        <button
          type="button"
          onClick={() => insertVariable("companyName")}
          className="rounded-xl border border-gray-300 bg-white px-3 py-1.5 text-sm shadow-sm transition hover:bg-gray-50"
        >
          {"{{companyName}}"}
        </button>
      </div>
    </div>
  )
}