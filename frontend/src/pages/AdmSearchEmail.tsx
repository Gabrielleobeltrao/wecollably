import { useEffect, useMemo, useRef, useState, useCallback } from "react"
import InputText from "../components/InputText"
import IconButton from "../components/IconButton"
import Search from "../components/Search"
import {
  listUsers,
  type UserRow,
  type UsersPage,
  searchEmailsApi,
  type GmailSearchItem,
  type GmailSearchResponse,
  listBrands,
  updateBrand,
  createBrand,
  uploadBrandImage,
  type Brand as ApiBrand,
  type BrandEmail,
} from "../lib/api"

type BrandForm = {
  name: string
  description: string
  tags: [string, string]
  emailList: { email: string; firstname?: string; pro?: boolean }[]
}

function newEmptyBrand(): BrandForm {
  return {
    name: "",
    description: "",
    tags: ["", ""],
    emailList: [{ email: "", firstname: "", pro: false }],
  }
}

export default function AdmSearchEmail() {
  // ---------- seleção ----------
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null)

  // ---------- USERS (esquerda) ----------
  const [users, setUsers] = useState<UserRow[]>([])
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const [page, setPage] = useState(1)
  const [limit] = useState(20)
  const [q, setQ] = useState("")
  const [pages, setPages] = useState(1)
  const [total, setTotal] = useState(0)
  const [hasPrev, setHasPrev] = useState(false)
  const [hasNext, setHasNext] = useState(false)

  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let alive = true
    setLoading(true)
    setErr(null)
    ;(async () => {
      try {
        const data: UsersPage = await listUsers({ page, limit, q })
        if (!alive) return
        setUsers(data.items)
        setPages(data.pages)
        setTotal(data.total)
        setHasPrev(data.hasPrev)
        setHasNext(data.hasNext)
      } catch (e: any) {
        if (alive) setErr(e?.message || "Erro ao carregar usuários")
      } finally {
        if (alive) setLoading(false)
      }
    })()
    return () => {
      alive = false
    }
  }, [page, limit, q])

  useEffect(() => {
    if (listRef.current) listRef.current.scrollTo({ top: 0, behavior: "smooth" })
  }, [page, users.length])

  const from = useMemo(
    () => (total === 0 ? 0 : (page - 1) * limit + 1),
    [page, limit, total]
  )
  const to = useMemo(
    () => Math.min(page * limit, total),
    [page, limit, total]
  )

  // ---------- remetentes (direita) ----------
  const [senders, setSenders] = useState<GmailSearchItem[]>([])
  const [sendersLoading, setSendersLoading] = useState(false)
  const [sendersErr, setSendersErr] = useState<string | null>(null)
  const [pageSenders, setPageSenders] = useState(1)
  const [limitSenders] = useState(20)
  const [hasNextSenders, setHasNextSenders] = useState(false)
  const [sendersTotal, setSendersTotal] = useState(0)

  // filtro All / Inbox / Sent
  const [filterBox, setFilterBox] = useState<"all" | "inbox" | "sent">("all")

  // -------- FUNÇÃO DE BUSCA MANUAL (acionada pelo botão e também pela paginação) --------
  const handleSearchEmails = useCallback(async () => {
    if (!selectedUserId) {
      setSendersErr("Selecione um usuário primeiro.")
      return
    }

    setSendersLoading(true)
    setSendersErr(null)
    try {
      const data: GmailSearchResponse = await searchEmailsApi({
        userId: selectedUserId,
        months: 6,
        page: pageSenders,
        limit: limitSenders,
        per: 2,
        labelsMode: filterBox,
      })
      setSenders(data.items)
      setHasNextSenders(data.hasNext)
      setSendersTotal(data.totalUniqueSenders)
    } catch (e: any) {
      setSendersErr(e?.message || "Erro ao buscar emails")
    } finally {
      setSendersLoading(false)
    }
  }, [selectedUserId, pageSenders, limitSenders, filterBox])

  // Quando TROCA o usuário:
  // - reset lista da direita
  // - reset página da direita
  // - NÃO busca automático
  useEffect(() => {
    setPageSenders(1)
    setSenders([])
    setHasNextSenders(false)
    setSendersTotal(0)
    setSendersErr(null)
  }, [selectedUserId])

  // Quando TROCA o filtro:
  // - reset página
  // - limpa resultados
  // - NÃO busca automático (agora só busca quando clicar no botão)
  useEffect(() => {
    setPageSenders(1)
    setSenders([])
    setHasNextSenders(false)
    setSendersTotal(0)
    setSendersErr(null)
  }, [filterBox])

  const selectedUserName =
    users.find((u) => u.id === selectedUserId)?.name ?? "—"

  // paginação da direita (Prev/Next)
  // agora a gente altera a página E já chama a busca,
  // porque isso é uma ação explícita do usuário (ele clicou Prev/Next).
  function goPrevSendersPage() {
    if (pageSenders <= 1 || sendersLoading) return
    const nextPage = Math.max(1, pageSenders - 1)
    setPageSenders(nextPage)
    // importante: como setState é async, chamamos a busca manualmente
    // usando o valor que sabemos que será o próximo page.
    // Então precisamos de uma mini-função que busca usando nextPage.
    fetchPage(nextPage)
  }

  function goNextSendersPage() {
    if (!hasNextSenders || sendersLoading) return
    const nextPage = pageSenders + 1
    setPageSenders(nextPage)
    fetchPage(nextPage)
  }

  // helper pra paginação que ignora o estado assíncrono
  async function fetchPage(targetPage: number) {
    if (!selectedUserId) {
      setSendersErr("Selecione um usuário primeiro.")
      return
    }

    setSendersLoading(true)
    setSendersErr(null)
    try {
      const data: GmailSearchResponse = await searchEmailsApi({
        userId: selectedUserId,
        months: 6,
        page: targetPage,
        limit: limitSenders,
        per: 2,
        labelsMode: filterBox,
      })
      setSenders(data.items)
      setHasNextSenders(data.hasNext)
      setSendersTotal(data.totalUniqueSenders)
    } catch (e: any) {
      setSendersErr(e?.message || "Erro ao buscar emails")
    } finally {
      setSendersLoading(false)
    }
  }

  // ================== MODAL: ADD TO BRAND ==================
  const [showAssignModal, setShowAssignModal] = useState(false)
  const [assignEmail, setAssignEmail] = useState("")
  const [assignFirstname, setAssignFirstname] = useState("")
  const [assignPro, setAssignPro] = useState<boolean>(false)
  const [assignLoading, setAssignLoading] = useState(false)

  const [brandsPage, setBrandsPage] = useState(1)
  const [brandsTotalPages, setBrandsTotalPages] = useState(1)
  const [brandsTotal, setBrandsTotal] = useState(0)
  const [brandsLoading, setBrandsLoading] = useState(false)
  const [brandsQ, setBrandsQ] = useState("")
  const [brandsItems, setBrandsItems] = useState<ApiBrand[]>([])
  const [selectedTargetBrand, setSelectedTargetBrand] = useState<ApiBrand | null>(null)

  useEffect(() => {
    if (!showAssignModal) return
    let alive = true
    ;(async () => {
      try {
        setBrandsLoading(true)
        const resp = await listBrands({ page: brandsPage, q: brandsQ })
        if (!alive) return
        setBrandsItems(resp.data)
        setBrandsTotalPages(resp.totalPages)
        setBrandsTotal(resp.total)

        if (
          selectedTargetBrand &&
          !resp.data.find((b) => b._id === selectedTargetBrand._id)
        ) {
          setSelectedTargetBrand(null)
        }
      } finally {
        if (alive) setBrandsLoading(false)
      }
    })()
    return () => {
      alive = false
    }
  }, [showAssignModal, brandsPage, brandsQ, selectedTargetBrand])

  useEffect(() => {
    setBrandsPage(1)
  }, [brandsQ])

  function openAssignToBrand(email: string, firstname?: string) {
    setAssignEmail(email)
    setAssignFirstname(firstname ?? "")
    setAssignPro(false)
    setBrandsQ("")
    setBrandsPage(1)
    setSelectedTargetBrand(null)
    setShowAssignModal(true)
  }
  function closeAssignModal() {
    setShowAssignModal(false)
    setAssignLoading(false)
  }

  function selectBrand(b: ApiBrand) {
    setSelectedTargetBrand(b)
    const entry = (b.emailList ?? [])
      .map((e: any) => (typeof e === "string" ? { email: e } : e))
      .find(
        (r: any) =>
          String(r.email || "").trim().toLowerCase() ===
          assignEmail.trim().toLowerCase()
      )
    if (entry) {
      setAssignFirstname(entry.firstname ?? "")
      setAssignPro(!!entry.pro)
    }
  }

  async function handleAssignToBrand() {
    if (!selectedTargetBrand) {
      alert("Selecione uma Brand.")
      return
    }
    setAssignLoading(true)
    try {
      const current: BrandEmail[] = (selectedTargetBrand.emailList ?? []).map(
        (e: any) =>
          typeof e === "string"
            ? { email: e, pro: false }
            : {
                email: e.email ?? "",
                firstname: e.firstname ?? "",
                pro: !!e.pro,
              }
      )

      const exists = current.some(
        (r) =>
          r.email.trim().toLowerCase() ===
          assignEmail.trim().toLowerCase()
      )
      const nextList = exists
        ? current.map((r) =>
            r.email.trim().toLowerCase() ===
            assignEmail.trim().toLowerCase()
              ? {
                  email: r.email,
                  firstname:
                    assignFirstname?.trim() || r.firstname || undefined,
                  pro: !!assignPro,
                }
              : r
          )
        : [
            ...current,
            {
              email: assignEmail.trim(),
              firstname: assignFirstname?.trim() || undefined,
              pro: !!assignPro,
            },
          ]

      const tags: [string, string] =
        Array.isArray(selectedTargetBrand.tags) &&
        selectedTargetBrand.tags.length >= 2
          ? [
              String(selectedTargetBrand.tags[0] ?? ""),
              String(selectedTargetBrand.tags[1] ?? ""),
            ]
          : ["", ""]

      const payload = {
        name: selectedTargetBrand.name,
        description: selectedTargetBrand.description,
        tags,
        emailList: nextList.map((r) => ({
          email: r.email.trim(),
          firstname: r.firstname?.trim() || undefined,
          pro: !!r.pro,
        })),
      }

      await updateBrand(selectedTargetBrand._id!, payload)
      closeAssignModal()
      alert("E-mail adicionado à Brand com sucesso!")
    } catch (e: any) {
      alert("Erro ao adicionar e-mail à Brand: " + (e?.message || e))
      setAssignLoading(false)
    }
  }

  // ================== MODAL: CREATE BRAND ==================
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [createLoading, setCreateLoading] = useState(false)
  const [createForm, setCreateForm] = useState<BrandForm>(newEmptyBrand())

  const fileRefCreate = useRef<HTMLInputElement>(null)
  const [previewCreateUrl, setPreviewCreateUrl] = useState<string | null>(null)
  const [uploadingCreateImg, setUploadingCreateImg] = useState(false)

  useEffect(() => {
    return () => {
      if (previewCreateUrl) URL.revokeObjectURL(previewCreateUrl)
    }
  }, [previewCreateUrl])

  function openCreateBrandModal(email?: string, firstname?: string) {
    const base = newEmptyBrand()
    if (email) base.emailList[0].email = email
    if (firstname) base.emailList[0].firstname = firstname
    setCreateForm(base)
    if (previewCreateUrl) URL.revokeObjectURL(previewCreateUrl)
    setPreviewCreateUrl(null)
    if (fileRefCreate.current) fileRefCreate.current.value = ""
    setShowCreateModal(true)
  }
  function closeCreateModal() {
    setShowCreateModal(false)
    setCreateLoading(false)
    setUploadingCreateImg(false)
  }

  function setCreateField<K extends keyof BrandForm>(key: K, value: BrandForm[K]) {
    setCreateForm((prev) => ({ ...prev, [key]: value }))
  }
  function setCreateTag(index: 0 | 1, value: string) {
    setCreateForm((prev) => {
      const t = [...prev.tags] as [string, string]
      t[index] = value
      return { ...prev, tags: t }
    })
  }
  function setCreateEmailField(
    i: number,
    key: "email" | "firstname" | "pro",
    value: string | boolean
  ) {
    setCreateForm((prev) => {
      const list = [...prev.emailList]
      list[i] = { ...list[i], [key]: value }
      return { ...prev, emailList: list }
    })
  }
  function addCreateEmailRow() {
    setCreateForm((prev) => ({
      ...prev,
      emailList: [
        ...prev.emailList,
        { email: "", firstname: "", pro: false },
      ],
    }))
  }
  function removeCreateEmailRow(i: number) {
    setCreateForm((prev) => {
      const list = prev.emailList.filter((_, idx) => idx !== i)
      return {
        ...prev,
        emailList: list.length
          ? list
          : [{ email: "", firstname: "", pro: false }],
      }
    })
  }

  function validateCreate(b: BrandForm): string | null {
    if (!b.name.trim()) return "Name é obrigatório."
    if (!b.description.trim()) return "Description é obrigatória."
    const t0 = (b.tags?.[0] || "").trim()
    const t1 = (b.tags?.[1] || "").trim()
    if (!t0 || !t1) return "Informe exatamente 2 tags."
    for (const { email } of b.emailList) {
      if (!email.trim()) return "Há e-mails vazios na lista."
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) {
        return `E-mail inválido: ${email}`
      }
    }
    return null
  }

  async function handleCreateBrand() {
    const errMsg = validateCreate(createForm)
    if (errMsg) {
      alert(errMsg)
      return
    }
    setCreateLoading(true)
    try {
      const payload = {
        name: createForm.name.trim(),
        description: createForm.description.trim(),
        tags: [
          createForm.tags[0].trim(),
          createForm.tags[1].trim(),
        ] as [string, string],
        emailList: createForm.emailList.map((r) => ({
          email: r.email.trim(),
          firstname: r.firstname?.trim() || undefined,
          pro: !!r.pro,
        })),
      }

      const created = await createBrand(payload)

      const file = fileRefCreate.current?.files?.[0]
      if (file) {
        if (!/^image\/(png|jpe?g|webp|gif)$/.test(file.type)) {
          alert("Imagem inválida. Use PNG/JPG/WEBP/GIF.")
        } else {
          setUploadingCreateImg(true)
          await uploadBrandImage(created._id, file)
        }
      }

      closeCreateModal()
      alert("Brand criada com sucesso!")
    } catch (e: any) {
      alert("Erro ao criar Brand: " + (e?.message || e))
      setCreateLoading(false)
      setUploadingCreateImg(false)
    } finally {
      if (fileRefCreate.current) fileRefCreate.current.value = ""
      if (previewCreateUrl) URL.revokeObjectURL(previewCreateUrl)
      setPreviewCreateUrl(null)
    }
  }

  return (
    <main className="flex w-full h-full">
      {/* COLUNA ESQUERDA */}
      <section className="flex flex-col gap-[16px] w-1/3 my-10">
        <h1 className="text-2xl font-bold">Search Email</h1>
        <h2 className="text-xl font-bold">Users</h2>

        {/* Search usuários */}
        <Search
          value={q}
          onChange={(value: string) => {
            setPage(1)
            setQ(value)
          }}
        />

        <div
          ref={listRef}
          className="flex flex-col gap-1 overflow-y-auto max-h-[60vh] pr-1"
        >
          {loading && (
            <div className="text-gray-500">Carregando…</div>
          )}
          {err && <div className="text-red-600">{err}</div>}

          {!loading &&
            users.map((u) => (
              <div
                key={u.id}
                className="mb-[10px] cursor-pointer"
                onClick={() => {
                  // usuário mudou => limpa resultados da direita
                  setSelectedUserId(u.id)
                }}
              >
                <h3
                  className={`text-base truncate ${
                    u.id === selectedUserId
                      ? "font-bold"
                      : "font-normal"
                  }`}
                >
                  {u.name}
                </h3>
                <h4
                  className={`mb-[10px] text-sm truncate ${
                    u.id === selectedUserId
                      ? "font-bold"
                      : "font-normal"
                  }`}
                >
                  {u.email}
                </h4>
                <div
                  className={`w-full h-[3px] ${
                    u.id === selectedUserId
                      ? "bg-black"
                      : "bg-gray-300"
                  }`}
                />
              </div>
            ))}

          {!loading && users.length === 0 && !err && (
            <div className="text-gray-500">
              Nenhum usuário encontrado.
            </div>
          )}
        </div>

        {/* Paginação da esquerda */}
        <div className="flex items-center justify-between text-sm">
          <button
            className="px-3 py-2 rounded border disabled:opacity-50"
            disabled={!hasPrev || loading}
            onClick={() =>
              setPage((p) => Math.max(1, p - 1))
            }
          >
            Prev
          </button>

          <span className="text-gray-600 whitespace-nowrap">
            {from}–{to} de {total} • pág. {page}/{pages}
          </span>

          <button
            className="px-3 py-2 rounded border disabled:opacity-50"
            disabled={!hasNext || loading}
            onClick={() => setPage((p) => p + 1)}
          >
            Next
          </button>
        </div>

        <button
          disabled={!selectedUserId || sendersLoading}
          className="bg-black min-h-[51px] w-full rounded-full justify-center text-white text-sm font-bold px-5 gap-2 hover:bg-opacity-80 transition disabled:opacity-50"
          onClick={handleSearchEmails}
          title={
            !selectedUserId
              ? "Selecione um usuário"
              : "Buscar emails (6 meses)"
          }
        >
          {sendersLoading ? "Searching…" : "Search emails"}
        </button>
      </section>

      {/* DIVISÓRIA */}
      <div className="bg-gray-300 h-full w-[6px] mx-10 hidden md:flex" />

      {/* PAINEL DIREITO */}
      <section className="flex flex-col w-full mt-10 mr-10 gap-6 overflow-y-auto overflow-x-hidden">
        {/* header direita */}
        <div className="flex flex-col md:flex-row md:items-start md:justify-between min-w-0 gap-4">
          <div className="min-w-0">
            <div className="text-base text-gray-500">
              Selected
            </div>
            <div className="text-base font-semibold truncate">
              {selectedUserName}
            </div>
          </div>

          {/* filtro All/Inbox/Sent */}
          <div className="flex items-center gap-2 flex-wrap text-sm">
            <button
              className={
                "px-3 py-1 rounded-full border " +
                (filterBox === "all"
                  ? "bg-black text-white border-black"
                  : "bg-white text-gray-700 border-gray-300")
              }
              onClick={() => setFilterBox("all")}
            >
              All
            </button>

            <button
              className={
                "px-3 py-1 rounded-full border " +
                (filterBox === "inbox"
                  ? "bg-black text-white border-black"
                  : "bg-white text-gray-700 border-gray-300")
              }
              onClick={() => setFilterBox("inbox")}
            >
              Inbox
            </button>

            <button
              className={
                "px-3 py-1 rounded-full border " +
                (filterBox === "sent"
                  ? "bg-black text-white border-black"
                  : "bg-white text-gray-700 border-gray-300")
              }
              onClick={() => setFilterBox("sent")}
            >
              Sent
            </button>
          </div>
        </div>

        {/* Lista de contatos */}
        <div className="min-w-0">
          {sendersErr && (
            <div className="text-red-600 mb-2">
              {sendersErr}
            </div>
          )}

          {!sendersLoading &&
            senders.length === 0 &&
            !!selectedUserId && (
              <div className="text-gray-500">
                {senders.length === 0
                  ? "Selecione o filtro e clique em “Search emails”."
                  : "Nenhum resultado com esse filtro."}
              </div>
            )}

          {sendersLoading && (
            <div className="text-gray-500">
              Loading emails...
            </div>
          )}

          {senders.map((sender) => (
            <div
              key={sender.contactEmail}
              className="flex flex-col min-w-0"
            >
              <div className="flex items-start justify-between px-4 py-3 gap-3">
                {/* bloco de texto */}
                <div className="min-w-0 flex-1 overflow-hidden">
                  <div
                    className="font-medium truncate"
                    title={
                      sender.displayName
                        ? `${sender.displayName} <${sender.contactEmail}>`
                        : sender.contactEmail
                    }
                  >
                    {sender.displayName
                      ? `${sender.displayName} <${sender.contactEmail}>`
                      : sender.contactEmail}
                  </div>

                  <ul className="list-disc list-inside text-sm text-gray-700 mt-1 space-y-1 max-h-16 overflow-hidden">
                    {sender.subjects.map((s) => (
                      <li
                        key={s.id}
                        className="truncate"
                        title={s.subject}
                      >
                        {s.subject}
                      </li>
                    ))}
                  </ul>

                  <div className="text-[10px] text-gray-400 mt-1 uppercase">
                    {sender.sourceLabels?.join(" / ")}
                  </div>
                </div>

                {/* ações */}
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    className="px-3 py-2 rounded-full text-nowrap bg-gray-900 text-white"
                    onClick={() =>
                      openCreateBrandModal(
                        sender.contactEmail,
                        sender.displayName?.split(" ")[0]
                      )
                    }
                  >
                    New Brand
                  </button>

                  <button
                    className="px-3 py-2 text-nowrap rounded-full border border-gray-300"
                    onClick={() =>
                      openAssignToBrand(
                        sender.contactEmail,
                        sender.displayName?.split(" ")[0]
                      )
                    }
                  >
                    Add to Brand
                  </button>
                </div>
              </div>

              <div className="w-full h-px bg-gray-200" />
            </div>
          ))}

          {/* Paginação direita */}
          {senders.length > 0 && (
            <div className="flex items-center justify-between text-sm mt-4 mb-10">
              <button
                className="rounded border px-4 py-2 disabled:opacity-50"
                disabled={pageSenders <= 1 || sendersLoading}
                onClick={goPrevSendersPage}
              >
                ← Prev
              </button>

              <div className="text-gray-600 truncate">
                Remetentes: página {pageSenders}
                {sendersTotal
                  ? ` • total ~ ${sendersTotal}`
                  : ""}
              </div>

              <button
                className="rounded border px-4 py-2 disabled:opacity-50"
                disabled={!hasNextSenders || sendersLoading}
                onClick={goNextSendersPage}
              >
                Next →
              </button>
            </div>
          )}
        </div>
      </section>

      {/* ====================== MODAL: ADD TO BRAND ====================== */}
      {showAssignModal && (
        <div className="fixed inset-0 z-50">
          <div
            className="absolute inset-0 bg-black/40"
            onClick={closeAssignModal}
          />
          <div className="absolute left-1/2 top-1/2 w-[95vw] max-w-3xl -translate-x-1/2 -translate-y-1/2">
            <div className="bg-white rounded-2xl shadow-xl p-5 md:p-6">
              <div className="flex items-start justify-between gap-4">
                <h2 className="text-xl font-bold">
                  Add e-mail to a Brand
                </h2>
                <button
                  onClick={closeAssignModal}
                  className="rounded-full border px-3 py-1 hover:bg-gray-50"
                >
                  Close
                </button>
              </div>

              {/* Email + Firstname + Pro */}
              <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="md:col-span-2">
                  <label className="text-sm text-gray-600">
                    Email
                  </label>
                  <input
                    className="w-full rounded-md border border-gray-300 p-3 bg-gray-100 text-gray-700"
                    value={assignEmail}
                    readOnly
                  />
                </div>

                <div>
                  <label className="text-sm text-gray-600">
                    Firstname (opcional)
                  </label>
                  <input
                    className="w-full rounded-md border border-gray-300 p-3"
                    value={assignFirstname}
                    onChange={(e) =>
                      setAssignFirstname(e.target.value)
                    }
                  />
                </div>

                <label className="flex items-center gap-2 md:col-span-3">
                  <input
                    type="checkbox"
                    checked={assignPro}
                    onChange={(e) =>
                      setAssignPro(e.target.checked)
                    }
                  />
                  <span className="text-sm">Pro</span>
                </label>
              </div>

              {/* Busca de Brand */}
              <div className="mt-5">
                <label className="text-sm font-semibold">
                  Choose a Brand
                </label>
                <div className="mt-2 flex items-center gap-2">
                  <input
                    className="flex-1 rounded-md border border-gray-300 p-3"
                    placeholder="Search brand by name…"
                    value={brandsQ}
                    onChange={(e) =>
                      setBrandsQ(e.target.value)
                    }
                  />
                  <span className="text-xs text-gray-500 whitespace-nowrap">
                    {brandsLoading
                      ? "Loading…"
                      : `${brandsTotal} total`}
                  </span>
                </div>
              </div>

              {/* Lista de Brands */}
              <div className="mt-3 max-h-[40vh] overflow-y-auto rounded-lg border border-gray-200">
                {brandsItems.length === 0 && !brandsLoading && (
                  <div className="p-4 text-sm text-gray-500">
                    Nenhuma brand encontrada.
                  </div>
                )}

                {brandsItems.map((b) => (
                  <label
                    key={b._id}
                    className="flex items-center justify-between gap-3 px-4 py-3 border-b last:border-b-0 cursor-pointer"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-medium truncate">
                        {b.name}
                      </div>
                      <div className="text-xs text-gray-500 truncate">
                        {Array.isArray(b.tags)
                          ? b.tags
                              .filter(Boolean)
                              .join(", ")
                          : ""}
                      </div>
                    </div>

                    <input
                      type="radio"
                      name="brand"
                      className="w-5 h-5"
                      checked={
                        selectedTargetBrand?._id === b._id
                      }
                      onChange={() => selectBrand(b)}
                    />
                  </label>
                ))}
              </div>

              {/* Paginação Brand */}
              <div className="mt-3 flex items-center justify-between text-sm">
                <button
                  className="rounded border px-3 py-2 disabled:opacity-50"
                  disabled={
                    brandsPage <= 1 || brandsLoading
                  }
                  onClick={() =>
                    setBrandsPage((p) =>
                      Math.max(1, p - 1)
                    )
                  }
                >
                  ← Prev
                </button>

                <div className="text-gray-600">
                  Page {brandsPage} / {brandsTotalPages}
                </div>

                <button
                  className="rounded border px-3 py-2 disabled:opacity-50"
                  disabled={
                    brandsPage >= brandsTotalPages ||
                    brandsLoading
                  }
                  onClick={() =>
                    setBrandsPage((p) =>
                      Math.min(brandsTotalPages, p + 1)
                    )
                  }
                >
                  Next →
                </button>
              </div>

              {/* Ações */}
              <div className="mt-5 flex items-center justify-end gap-2">
                <button
                  className="rounded-full border px-5 py-2 hover:bg-gray-50"
                  onClick={closeAssignModal}
                >
                  Cancel
                </button>

                <button
                  className="bg-black min-h-[44px] rounded-full text-white text-sm font-bold px-6 hover:bg-opacity-80 transition disabled:opacity-50"
                  disabled={
                    !selectedTargetBrand || assignLoading
                  }
                  onClick={handleAssignToBrand}
                >
                  {assignLoading ? "Adding…" : "Add"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ====================== MODAL: CREATE BRAND ====================== */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          {/* backdrop */}
          <div
            className="absolute inset-0 bg-black/40"
            onClick={closeCreateModal}
          />

          {/* wrapper central */}
          <div className="relative w-[95vw] max-w-3xl">
            {/* card */}
            <div className="bg-white rounded-2xl shadow-xl p-5 md:p-6 max-h-[90vh] overflow-y-auto">
              <div className="flex items-start justify-between gap-4">
                <h2 className="text-xl font-bold">
                  Create Brand
                </h2>
                <button
                  onClick={closeCreateModal}
                  className="rounded-full border px-3 py-1 hover:bg-gray-50"
                >
                  Close
                </button>
              </div>

              {/* Campos principais */}
              <div className="mt-4 grid grid-cols-1 gap-3">
                <div>
                  <label className="text-sm text-gray-600">
                    Brand Name
                  </label>
                  <InputText
                    className="w-full"
                    placeholder="Brand Name"
                    value={createForm.name}
                    onChange={(e) =>
                      setCreateField(
                        "name",
                        e.target.value
                      )
                    }
                  />
                </div>

                {/* Imagem da brand (opcional) */}
                <div className="mt-4">
                  <h3 className="text-base font-bold">
                    Brand image (optional)
                  </h3>
                  <div className="mt-2 flex items-start gap-4">
                    <div className="w-[240px] h-[140px] bg-gray-200 rounded-xl overflow-hidden">
                      {previewCreateUrl ? (
                        <img
                          src={previewCreateUrl}
                          alt="preview"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full bg-gray-300" />
                      )}
                    </div>

                    <div className="flex flex-col gap-2">
                      <input
                        ref={fileRefCreate}
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        onChange={(e) => {
                          if (previewCreateUrl)
                            URL.revokeObjectURL(
                              previewCreateUrl
                            )
                          const f = e.target.files?.[0]
                          setPreviewCreateUrl(
                            f
                              ? URL.createObjectURL(f)
                              : null
                          )
                        }}
                      />
                      <div className="text-xs text-gray-500">
                        {uploadingCreateImg
                          ? "Uploading after create…"
                          : "The image will be uploaded after creating the brand."}
                      </div>
                    </div>
                  </div>
                </div>

                <div>
                  <label className="text-sm text-gray-600">
                    Description
                  </label>
                  <textarea
                    className="w-full min-h-[120px] rounded-md border border-gray-300 p-3 focus:outline-none focus:ring-2 focus:ring-black"
                    placeholder="Brand description"
                    value={createForm.description}
                    onChange={(e) =>
                      setCreateField(
                        "description",
                        e.target.value
                      )
                    }
                  />
                </div>

                <div>
                  <label className="text-sm text-gray-600">
                    Tags (2)
                  </label>
                  <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <InputText
                      placeholder="Tag 1"
                      value={createForm.tags[0]}
                      onChange={(e) =>
                        setCreateTag(
                          0,
                          e.target.value
                        )
                      }
                    />
                    <InputText
                      placeholder="Tag 2"
                      value={createForm.tags[1]}
                      onChange={(e) =>
                        setCreateTag(
                          1,
                          e.target.value
                        )
                      }
                    />
                  </div>
                </div>
              </div>

              {/* Email inicial */}
              <div className="mt-4">
                <h3 className="text-base font-bold">
                  Initial email
                </h3>

                <div className="mt-2 flex flex-col gap-2">
                  {createForm.emailList.map(
                    (row, i) => (
                      <div
                        key={i}
                        className="flex flex-col md:flex-row gap-2 items-center"
                      >
                        <InputText
                          className="w/full md:w-7/12"
                          placeholder="email@dominio.com"
                          value={row.email}
                          onChange={(e) =>
                            setCreateEmailField(
                              i,
                              "email",
                              e.target.value
                            )
                          }
                        />

                        <InputText
                          className="w/full md:w-4/12"
                          placeholder="Firstname (opcional)"
                          value={
                            row.firstname ?? ""
                          }
                          onChange={(e) =>
                            setCreateEmailField(
                              i,
                              "firstname",
                              e.target.value
                            )
                          }
                        />

                        <label className="flex items-center gap-2 w-full md:w-1/12">
                          <input
                            type="checkbox"
                            checked={!!row.pro}
                            onChange={(e) =>
                              setCreateEmailField(
                                i,
                                "pro",
                                e.target.checked
                              )
                            }
                          />
                          <span className="text-sm">
                            Pro
                          </span>
                        </label>

                        <IconButton
                          icon={
                            <svg
                              xmlns="http://www.w3.org/2000/svg"
                              width="24"
                              height="24"
                              viewBox="0 0 24 24"
                            >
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
                          className="bg-black w-fit text-white rounded-full px-3 md:self-stretch"
                          onClick={() =>
                            removeCreateEmailRow(
                              i
                            )
                          }
                        />
                      </div>
                    )
                  )}

                  <button
                    className="rounded-full border px-4 py-2 w-fit hover:bg-gray-50"
                    onClick={addCreateEmailRow}
                  >
                    + Add email
                  </button>
                </div>
              </div>

              {/* Ações */}
              <div className="mt-6 flex items-center justify-end gap-2">
                <button
                  className="rounded-full border px-5 py-2 hover:bg-gray-50"
                  onClick={closeCreateModal}
                >
                  Cancel
                </button>

                  <button
                    className="bg-black min-h-[44px] rounded-full text-white text-sm font-bold px-6 hover:bg-opacity-80 transition disabled:opacity-50"
                    disabled={
                      createLoading ||
                      uploadingCreateImg
                    }
                    onClick={handleCreateBrand}
                  >
                    {createLoading
                      ? "Creating…"
                      : "Create Brand"}
                  </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </main>
  )
}