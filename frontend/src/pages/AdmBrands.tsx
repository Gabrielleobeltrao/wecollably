import { useEffect, useRef, useState } from "react"
import { useNavigate } from "react-router-dom"
import InputText from "../components/InputText"
import IconButton from "../components/IconButton"
import BrandsSearch from "../components/Search"
import Toast from "../components/Toast"
import {
  isAdmin,
  listBrands,
  type Brand as ApiBrand,
  type BrandEmail,
  createBrand,
  updateBrand,
  deleteBrand as apiDeleteBrand,
  uploadBrandImage,
  toPublicUrl,
} from "../lib/api"

// debounce simples para o search
function useDebounced<T>(value: T, delay = 300): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const id = setTimeout(() => setV(value), delay)
    return () => clearTimeout(id)
  }, [value, delay])
  return v
}

type BrandForm = {
  _id?: string
  name: string
  description: string
  tags: [string, string] | string[]
  emailList: BrandEmail[]
  imageUrl?: string
}

export default function AdmBrands() {
  const navigate = useNavigate()
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)

  // paginação da lista (coluna esquerda)
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [total, setTotal] = useState(0)
  const [listLoading, setListLoading] = useState(false)

  const [pageBrands, setPageBrands] = useState<ApiBrand[]>([])
  const [selectedBrand, setSelectedBrand] = useState<BrandForm | null>(null)
  const [refreshKey, setRefreshKey] = useState(0)

  // upload de imagem
  const fileRef = useRef<HTMLInputElement>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const [toast, setToast] = useState<{ type: "success" | "error" | "info"; message: string } | null>(null)

  // search
  const [q, setQ] = useState("")
  const debouncedQ = useDebounced(q, 300)

  // ref para rolar topo da lista ao paginar
  const listRef = useRef<HTMLDivElement>(null)

  // cleanup do preview URL
  useEffect(() => {
    return () => { if (previewUrl) URL.revokeObjectURL(previewUrl) }
  }, [previewUrl])

  // gate admin
  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const ok = await isAdmin()
        if (!ok) {
          localStorage.removeItem("accessToken")
          localStorage.removeItem("user")
          navigate("/*")
          return
        }
      } catch (e: any) {
        if (alive) setErr(e?.message || "Erro ao validar admin")
      } finally {
        if (alive) setLoading(false)
      }
    })()
    return () => { alive = false }
  }, [navigate])

  // quando o search muda, volta para página 1
  useEffect(() => { setPage(1) }, [debouncedQ])

  // carregar brands para a página atual
  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        setListLoading(true)
        const resp = await listBrands({ page, q: debouncedQ })
        if (!alive) return
        setPageBrands(resp.data)
        setTotalPages(resp.totalPages)
        setTotal(resp.total)
      } catch (e: any) {
        if (alive) setErr(e?.message || "Erro ao carregar brands")
      } finally {
        if (alive) setListLoading(false)
      }
    })()
    return () => { alive = false }
  }, [page, debouncedQ, refreshKey])

  // rolar lista para o topo quando paginar
  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTo({ top: 0, behavior: "smooth" })
    }
  }, [page, pageBrands.length])

  // Selecionar brand (normaliza string[] -> objetos e preserva pro)
  function pickBrand(b: ApiBrand) {
    const rows: BrandEmail[] = (b.emailList ?? []).map((e: any) =>
      typeof e === "string"
        ? { email: e, firstname: "", pro: false }
        : { email: e.email ?? "", firstname: e.firstname ?? "", pro: !!e.pro }
    )
    setSelectedBrand({
      _id: b._id,
      name: b.name,
      description: b.description,
      tags: b.tags?.length === 2 ? [b.tags[0], b.tags[1]] : ["", ""],
      emailList: rows.length ? rows : [{ email: "", firstname: "", pro: false }],
      imageUrl: b.imageUrl,
    })
    if (previewUrl) URL.revokeObjectURL(previewUrl)
    setPreviewUrl(null)
    if (fileRef.current) fileRef.current.value = ""
  }

  // Nova brand
  function newEmptyBrand(): BrandForm {
    return {
      name: "",
      description: "",
      tags: ["", ""],
      emailList: [{ email: "", firstname: "", pro: false }],
      imageUrl: undefined,
    }
  }

  // Setters
  function setField<K extends keyof BrandForm>(key: K, value: BrandForm[K]) {
    setSelectedBrand(prev => (prev ? { ...prev, [key]: value } : prev))
  }
  function setTag(idx: 0 | 1, value: string) {
    setSelectedBrand(prev => {
      if (!prev) return prev
      const arr = Array.isArray(prev.tags) ? [...prev.tags] : ["",""]
      if (!arr[0]) arr[0] = ""
      if (!arr[1]) arr[1] = ""
      arr[idx] = value
      return { ...prev, tags: [arr[0], arr[1]] }
    })
  }
  function addEmailRow() {
    setSelectedBrand(prev =>
      prev ? { ...prev, emailList: [...prev.emailList, { email: "", firstname: "", pro: false }] } : prev
    )
  }
  function removeEmailRow(i: number) {
    setSelectedBrand(prev => {
      if (!prev) return prev
      const next = prev.emailList.filter((_, idx) => idx !== i)
      return { ...prev, emailList: next.length ? next : [{ email: "", firstname: "", pro: false }] }
    })
  }
  function setEmailField(i: number, key: keyof BrandEmail, value: string | boolean) {
    setSelectedBrand(prev => {
      if (!prev) return prev
      const list = [...prev.emailList]
      list[i] = { ...list[i], [key]: value }
      return { ...prev, emailList: list }
    })
  }

  // Upload da imagem
  async function handleUpload() {
    if (!selectedBrand?._id) {
      setToast({ type: "info", message: "Save the brand before uploading an image." })
      return
    }
    const file = fileRef.current?.files?.[0]
    if (!file) {
      setToast({ type: "info", message: "Select a file first." })
      return
    }
    if (!/^image\/(png|jpe?g|webp|gif)$/.test(file.type)) {
      setToast({ type: "error", message: "Invalid image. Use PNG/JPG/WEBP/GIF." })
      return
    }
    try {
      setUploading(true)
      const updated = await uploadBrandImage(selectedBrand._id, file)
      setSelectedBrand(prev => prev ? { ...prev, imageUrl: updated.imageUrl } : prev)
      setRefreshKey(k => k + 1)
      setToast({ type: "success", message: "Image uploaded." })
    } catch (e: any) {
      setToast({ type: "error", message: e?.message || "Failed to upload image." })
    } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ""
      if (previewUrl) URL.revokeObjectURL(previewUrl)
      setPreviewUrl(null)
    }
  }

  // Validação
  function validate(b: BrandForm): string | null {
    if (!b.name.trim()) return "Name is required."
    if (!b.description.trim()) return "Description is required."
    const t0 = (b.tags?.[0] || "").trim()
    if (!t0) return "Please provide at least 1 tag."
    for (const { email } of b.emailList) {
      if (!email.trim()) return "There are empty emails in the list."
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) return `Invalid email: ${email}`
    }
    return null
  }

  // Salvar (criar/atualizar)
  async function handleSave() {
    if (!selectedBrand) return
    const errMsg = validate(selectedBrand)
    if (errMsg) {
      setToast({ type: "error", message: errMsg })
      return
    }

    try {
      const payload = {
        name: selectedBrand.name,
        description: selectedBrand.description,
        tags: [String(selectedBrand.tags[0] ?? ""), String(selectedBrand.tags[1] ?? "")] as [string, string],
        emailList: selectedBrand.emailList.map(r => ({
          email: r.email.trim(),
          firstname: r.firstname?.trim() || undefined,
          pro: !!r.pro,
        })),
      }

      if (selectedBrand._id) {
        const saved = await updateBrand(selectedBrand._id, payload)
        pickBrand(saved)
      } else {
        const created = await createBrand(payload)
        pickBrand(created)
      }

      setRefreshKey(k => k + 1)
      setToast({ type: "success", message: "Brand saved successfully." })
    } catch (e: any) {
      setToast({ type: "error", message: "Failed to save brand: " + (e?.message || e) })
    }
  }

  // Deletar
  async function handleDelete() {
    if (!selectedBrand?._id) { setSelectedBrand(null); return }
    if (!confirm("Tem certeza que deseja deletar esta Brand?")) return
    try {
      await apiDeleteBrand(selectedBrand._id)
      setSelectedBrand(null)
      setRefreshKey(k => k + 1)
      setToast({ type: "success", message: "Brand deleted successfully." })
    } catch (e: any) {
      setToast({ type: "error", message: "Failed to delete brand: " + (e?.message || e) })
    }
  }

  if (loading) return <p className="p-6">Carregando…</p>
  if (err) return <p className="p-6 text-red-500">{err}</p>

  return (
    <main className="flex w-full h-full">
      {/* COLUNA ESQUERDA */}
      <section className="flex flex-col gap-[16px] w-1/3 my-10">
        <h1 className="text-2xl font-bold">Manage Brands</h1>

        {/* Search */}
        <BrandsSearch value={q} onChange={setQ} />

        <div ref={listRef} className="flex flex-col gap-1 overflow-y-auto max-h-[60vh] pr-1">
          {pageBrands.map((brand) => (
            <div
              key={brand._id}
              className="mb-[10px] cursor-pointer"
              onClick={() => pickBrand(brand)}
            >
              <h3
                className={`mb-[10px] text-base ${
                  selectedBrand?._id === brand._id ? "font-bold" : "font-normal"
                }`}
              >
                {brand.name}
              </h3>
              <div
                className={`w-full h-[3px] ${
                  selectedBrand?._id === brand._id ? "bg-black" : "bg-gray-300"
                }`}
              />
            </div>
          ))}
          {!listLoading && pageBrands.length === 0 && (
            <p className="text-sm text-gray-500 mt-2">Nenhuma brand encontrada.</p>
          )}
        </div>

        {/* Paginação simples */}
        <div className="flex items-center justify-center gap-2">
          <button
            className="px-3 py-2 rounded border"
            disabled={page <= 1 || listLoading}
            onClick={() => setPage(p => Math.max(1, p - 1))}
          >
            Prev
          </button>

        <span className="text-sm">
            Page {page} / {totalPages} — {total} total
          </span>

          <button
            className="px-3 py-2 rounded border"
            disabled={page >= totalPages || listLoading}
            onClick={() => setPage(p => Math.min(totalPages, p + 1))}
          >
            Next
          </button>
        </div>

        <IconButton
          icon={
            <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"
              viewBox="0 0 24 24">
              <path fill="currentColor"
                d="M18 10h-4V6a2 2 0 0 0-4 0l.071 4H6a2 2 0 0 0 0 4l4.071-.071L10 18a2 2 0 0 0 4 0v-4.071L18 14a2 2 0 0 0 0-4" />
            </svg>
          }
          text="New Brand"
          className="bg-black min-h-[51px] w-full rounded-full justify-center text-white text-sm font-bold px-5 gap-2 hover:bg-opacity-80 transition my-2"
          onClick={() => setSelectedBrand(newEmptyBrand())}
        />
        
      </section>

      <div className="bg-gray-300 h-full w-[6px] mx-10 hidden md:flex" />

      {/* PAINEL DIREITO */}
      <section className="flex flex-col w-full mt-10 mr-10 gap-6 overflow-y-auto overflow-x-hidden">
        {selectedBrand ? (
          <>
            {/* Cabeçalho + Delete */}
            <div className="flex gap-2">
              <InputText
                placeholder="Brand Name"
                className="w-full"
                value={selectedBrand.name}
                onChange={(e) => setField("name", e.target.value)}
              />
              <IconButton
                icon={
                  <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"
                    viewBox="0 0 24 24">
                    <path fill="none" stroke="currentColor"
                      strokeLinecap="round" strokeLinejoin="round" strokeWidth="2"
                      d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                  </svg>
                }
                text="Delete"
                className="bg-black min-h-[51px] w-fit rounded-full justify-center text-white text-sm font-bold px-5 gap-2 hover:bg-opacity-80 transition"
                onClick={handleDelete}
              />
            </div>

            {/* Imagem */}
            <div className="flex flex-col gap-2">
              <h2 className="text-base font-bold">Brand image</h2>
              <div className="flex items-start gap-4">
                <div className="w-[240px] h-[140px] bg-gray-200 rounded-xl overflow-hidden">
                {previewUrl ? (
                  <img src={previewUrl} alt="preview" className="w-full h-full object-cover" />
                ) : selectedBrand.imageUrl ? (
                  <img
                    src={toPublicUrl(
                      selectedBrand.imageUrl
                        ? `${selectedBrand.imageUrl}?t=${selectedBrand._id || ""}-${Date.now()}`
                        : ""
                    )}
                    alt="brand"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-gray-300" />
                )}
                </div>
                <div className="flex flex-col gap-2">
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    onChange={(e) => {
                      if (previewUrl) URL.revokeObjectURL(previewUrl)
                      const f = e.target.files?.[0]
                      setPreviewUrl(f ? URL.createObjectURL(f) : null)
                    }}
                  />
                  <button
                    onClick={handleUpload}
                    disabled={!fileRef.current?.files?.length || uploading || !selectedBrand?._id}
                    className="rounded-full border px-4 py-2 w-fit hover:bg-gray-50 disabled:opacity-50"
                  >
                    {uploading ? "Uploading..." : "Upload image"}
                  </button>
                </div>
              </div>
            </div>

            {/* Description */}
            <div className="flex flex-col gap-2">
              <h2 className="text-base font-bold">Description</h2>
              <textarea
                className="w-full min-h-[120px] rounded-md border border-gray-300 p-3 focus:outline-none focus:ring-2 focus:ring-black"
                placeholder="Brand description"
                value={selectedBrand.description}
                onChange={(e) => setField("description", e.target.value)}
              />
            </div>

            {/* Tags (2) */}
            <div className="flex flex-col gap-2">
              <h2 className="text-base font-bold">Tags (2)</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <InputText
                  placeholder="Tag 1"
                  value={selectedBrand.tags?.[0] ?? ""}
                  onChange={(e) => setTag(0, e.target.value)}
                />
                <InputText
                  placeholder="Tag 2"
                  value={selectedBrand.tags?.[1] ?? ""}
                  onChange={(e) => setTag(1, e.target.value)}
                />
              </div>
            </div>

            {/* Email List */}
            <div className="flex flex-col gap-2">
              <h2 className="text-base font-bold">Email list</h2>
              <div className="flex flex-col gap-3">
                {selectedBrand.emailList.map((row, i) => (
                  <div key={i} className="flex flex-col md:flex-row gap-2 items-center">
                    <InputText
                      className="w-full md:w-6/12"
                      placeholder="email@dominio.com"
                      value={row.email}
                      onChange={(e) => setEmailField(i, "email", e.target.value)}
                    />
                    <InputText
                      className="w-full md:w-4/12"
                      placeholder="Firstname (opcional)"
                      value={row.firstname ?? ""}
                      onChange={(e) => setEmailField(i, "firstname", e.target.value)}
                    />
                    <label className="flex items-center gap-2 w-full md:w-2/12">
                      <input
                        type="checkbox"
                        checked={!!row.pro}
                        onChange={(e) => setEmailField(i, "pro", e.target.checked)}
                      />
                      <span className="text-sm">Pro</span>
                    </label>
                    <IconButton
                      icon={
                        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
                          <path
                            fill="none"
                            stroke="currentColor"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth="2"
                            d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"
                          />
                        </svg>
                      }
                      className="bg-black w-full md:w-1/12 rounded-full justify-center text-white text-sm font-bold px-5 gap-2 hover:bg-opacity-80 transition md:self-stretch"
                      onClick={() => removeEmailRow(i)}
                    />
                  </div>
                ))}
                <button
                  className="rounded-full border px-4 py-2 w-fit hover:bg-gray-50"
                  onClick={addEmailRow}
                >
                  + Add email
                </button>
              </div>
            </div>

            {/* Save */}
            <button
              className="bg-black min-h-[51px] w-2/3 rounded-full self-center text-white text-sm font-bold px-5 mb-10 gap-2 hover:bg-opacity-80 transition"
              onClick={handleSave}
            >
              Save changes
            </button>
          </>
        ) : (
          <div className="flex items-center justify-center h-full text-gray-500 text-lg font-medium">
            Please select a brand to edit
          </div>
        )}
      </section>
      <Toast
        open={!!toast}
        type={toast?.type}
        message={toast?.message || ""}
        onClose={() => setToast(null)}
      />
    </main>
  )
}
