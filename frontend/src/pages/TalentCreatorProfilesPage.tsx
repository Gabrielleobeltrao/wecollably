import { useEffect, useMemo, useState } from "react"
import { useOutletContext, useSearchParams } from "react-router-dom"
import { Check, ChevronDown, Copy, Globe2, LoaderCircle, Mail, MapPin, Pencil, Search, ShieldCheck, Sparkles, UserRound, UsersRound } from "lucide-react"
import ModalShell from "../components/ModalShell"
import CreatorProfileBannerArtwork from "../components/CreatorProfileBannerArtwork"
import CreatorTierBannerEffects from "../components/CreatorTierBannerEffects"
import { CreatorProfileOwnerView } from "./CreatorPublicProfile"
import { checkUsernameAvailable, getTalentManagedCreatorProfile, toPublicUrl, updateTalentManagedCreatorProfile, type PublicCreatorProfile, type TalentManagedCreatorProfileData, type TalentWorkspaceOverview } from "../lib/api"
import { CREATOR_PROFILE_BANNERS, creatorProfileBannerMotionClass, creatorProfileBannerMotionStyle, creatorProfileBannerPlanLabel, hasCreatorProfileBannerAccess, type CreatorProfileBannerId } from "../lib/creatorProfileThemes"

type AddressEntry = {
  _id?: string; label: string; country: string; city: string; street: string; number: string
  complement: string; neighborhood: string; state: string; zipCode: string; isPrimary: boolean; showOnProfile: boolean
}
const emptyAddress = (): AddressEntry => ({ label: "", country: "", city: "", street: "", number: "", complement: "", neighborhood: "", state: "", zipCode: "", isPrimary: false, showOnProfile: false })

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "CR"
}

function normalizeAddresses(values: any[]): AddressEntry[] {
  return values.map((item) => ({
    _id: item?._id ? String(item._id) : undefined, label: String(item?.label || ""), country: String(item?.country || ""), city: String(item?.city || ""),
    street: String(item?.street || ""), number: String(item?.number || ""), complement: String(item?.complement || ""), neighborhood: String(item?.neighborhood || ""),
    state: String(item?.state || ""), zipCode: String(item?.zipCode || ""), isPrimary: Boolean(item?.isPrimary), showOnProfile: Boolean(item?.showOnProfile),
  }))
}

export default function TalentCreatorProfilesPage() {
  const { workspace } = useOutletContext<{ workspace: TalentWorkspaceOverview }>()
  const [searchParams, setSearchParams] = useSearchParams()
  const [search, setSearch] = useState("")
  const [mobileCreatorSearch, setMobileCreatorSearch] = useState("")
  const [mobileCreatorPickerOpen, setMobileCreatorPickerOpen] = useState(false)
  const [data, setData] = useState<TalentManagedCreatorProfileData | null>(null)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState("")
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [bannerPickerOpen, setBannerPickerOpen] = useState(false)
  const [savingBanner, setSavingBanner] = useState(false)
  const [usernameDraft, setUsernameDraft] = useState("")
  const [usernameState, setUsernameState] = useState<"idle" | "checking" | "available" | "taken" | "invalid">("idle")
  const [usernameError, setUsernameError] = useState("")
  const [savingUsername, setSavingUsername] = useState(false)
  const [addresses, setAddresses] = useState<AddressEntry[]>([])
  const [savingAddresses, setSavingAddresses] = useState(false)
  const [addressNotice, setAddressNotice] = useState("")
  const [addressError, setAddressError] = useState("")
  const [nameDraft, setNameDraft] = useState({ firstName: "", lastName: "" })
  const [savingName, setSavingName] = useState(false)
  const [nameNotice, setNameNotice] = useState("")
  const [nameError, setNameError] = useState("")
  const [quickInfoOpen, setQuickInfoOpen] = useState(false)
  const [copiedInfoKey, setCopiedInfoKey] = useState("")
  const [copyInfoError, setCopyInfoError] = useState("")

  const creators = workspace.manager?.creators || []
  const filteredCreators = useMemo(() => creators.filter(({ creator }) => `${creator.name} ${creator.username}`.toLowerCase().includes(search.trim().toLowerCase())), [creators, search])
  const filteredMobileCreators = useMemo(() => creators.filter(({ creator }) => `${creator.name} ${creator.username}`.toLowerCase().includes(mobileCreatorSearch.trim().toLowerCase())), [creators, mobileCreatorSearch])
  const requestedId = searchParams.get("creatorId") || ""
  const selected = creators.find(({ creator }) => creator.id === requestedId) || filteredCreators[0] || creators[0]
  const selectedId = selected?.creator.id || ""
  const profile: PublicCreatorProfile | null = data?.profile || null
  const account: any = data?.account || null
  const selectedName = account ? `${account.firstName || ""} ${account.lastName || ""}`.trim() || selected?.creator.name || "Creator" : selected?.creator.name || "Creator"
  const currentBanner = (account?.publicProfile?.bannerTheme || profile?.bannerTheme || "signature") as CreatorProfileBannerId
  const currentUsername = String(account?.username || "")
  const remainingUsernameChanges = Math.max(0, Number(account?.platformEmailChangesRemaining ?? (2 - Number(account?.platformEmailChangeCount || 0))))
  const quickInfoGroups = useMemo(() => {
    type QuickInfoRow = { key: string; label: string; value: string; primary?: boolean }
    if (!account) return [] as Array<{ key: string; title: string; icon: typeof Mail; rows: QuickInfoRow[] }>
    const add = (key: string, label: string, raw: unknown) => {
      const value = String(raw || "").trim()
      return value ? { key, label, value } : null
    }
    const about = [
      add("niche", "Niche", profile?.niche), add("bio", "Bio", profile?.bio), add("content-style", "Content style", profile?.contentStyle),
      add("languages", "Languages", profile?.languages?.join(", ")), add("location", "Location", profile?.location || [account.city, account.country].filter(Boolean).join(", ")),
      add("birthday", "Birthday", account.birthday),
    ].filter(Boolean) as QuickInfoRow[]
    const social: QuickInfoRow[] = []
    for (const platform of ["instagram", "tiktok", "youtube"] as const) {
      const handle = String(account.socialAccounts?.[platform]?.handle || "").trim().replace(/^@/, "")
      const item = add(platform, `${platform === "instagram" ? "Instagram" : platform === "tiktok" ? "TikTok" : "YouTube"} handle`, handle ? `@${handle}` : "")
      if (item) social.push(item)
    }
    const savedAddresses = Array.isArray(account.addresses) ? account.addresses : []
    const addressRows: QuickInfoRow[] = []
    savedAddresses.forEach((address: any, index: number) => {
      const value = [
        [address.street, address.number].filter(Boolean).join(" "), address.complement, address.neighborhood,
        [address.city, address.state, address.zipCode].filter(Boolean).join(", "), address.country,
      ].filter(Boolean).join(", ")
      const label = String(address.label || "").trim()
      const item = add(`address-${index}`, label || `Address ${index + 1}`, value)
      if (item) addressRows.push({ ...item, primary: Boolean(address.isPrimary) })
    })
    return [
      { key: "social", title: "Social accounts", icon: Globe2, rows: social },
      { key: "about", title: "Profile information", icon: Sparkles, rows: about },
      { key: "addresses", title: "Saved addresses", icon: MapPin, rows: addressRows },
    ].filter((group) => group.rows.length)
  }, [account, profile, selectedName])

  useEffect(() => {
    if (!selectedId || requestedId === selectedId) return
    setSearchParams((current) => { const next = new URLSearchParams(current); next.set("creatorId", selectedId); return next }, { replace: true })
  }, [requestedId, selectedId, setSearchParams])

  useEffect(() => {
    if (!selectedId) { setData(null); return }
    let active = true
    setLoading(true)
    setLoadError("")
    setData(null)
    getTalentManagedCreatorProfile(selectedId)
      .then((result) => { if (active) setData(result) })
      .catch((error) => { if (active) setLoadError(error instanceof Error ? error.message.replaceAll("_", " ") : "Could not load this creator profile") })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [selectedId])

  useEffect(() => { setSettingsOpen(false) }, [selectedId])

  useEffect(() => {
    setUsernameDraft(String(account?.username || ""))
    setUsernameState("idle")
    setUsernameError("")
    setAddresses(normalizeAddresses(account?.addresses || []))
    setAddressNotice("")
    setAddressError("")
    setNameDraft({ firstName: String(account?.firstName || ""), lastName: String(account?.lastName || "") })
    setNameNotice("")
    setNameError("")
  }, [account])

  async function refreshProfile() {
    if (!selectedId) return
    const fresh = await getTalentManagedCreatorProfile(selectedId)
    setData(fresh)
  }

  async function copyQuickInfo(key: string, value: string) {
    setCopyInfoError("")
    try {
      await navigator.clipboard.writeText(value)
      setCopiedInfoKey(key)
      window.setTimeout(() => setCopiedInfoKey((current) => current === key ? "" : current), 1800)
    } catch {
      setCopyInfoError("Could not copy this value. Check clipboard permissions and try again.")
    }
  }

  async function saveBanner(theme: CreatorProfileBannerId) {
    if (!selectedId || !account || savingBanner) return
    setSavingBanner(true)
    try {
      setData(await updateTalentManagedCreatorProfile(selectedId, { publicProfile: { bannerTheme: theme } }))
      setBannerPickerOpen(false)
    } catch (error) {
      setLoadError(error instanceof Error ? error.message.replaceAll("_", " ") : "Could not save profile banner")
    } finally { setSavingBanner(false) }
  }

  async function checkUsername() {
    const candidate = usernameDraft.trim().toLowerCase()
    setUsernameError("")
    if (candidate === currentUsername.toLowerCase()) { setUsernameState("idle"); return }
    if (!remainingUsernameChanges) { setUsernameState("invalid"); setUsernameError("This creator has used both platform email changes."); return }
    setUsernameState("checking")
    try {
      const result = await checkUsernameAvailable(candidate)
      setUsernameState(result.available ? "available" : result.reason === "username_taken" ? "taken" : "invalid")
      if (!result.available) setUsernameError(result.reason === "username_taken" ? "That email handle is already in use." : "Use 3–30 lowercase letters, numbers, or hyphens.")
    } catch (error) {
      setUsernameState("invalid")
      setUsernameError(error instanceof Error ? error.message : "Could not check this email handle.")
    }
  }

  async function applyUsername() {
    if (!selectedId || usernameState !== "available" || savingUsername) return
    setSavingUsername(true)
    setUsernameError("")
    try {
      setData(await updateTalentManagedCreatorProfile(selectedId, { username: usernameDraft.trim().toLowerCase() }))
      setUsernameState("idle")
    } catch (error) {
      setUsernameError(error instanceof Error ? error.message.replaceAll("_", " ") : "Could not update the creator email handle")
    } finally { setSavingUsername(false) }
  }

  async function saveAddresses() {
    if (!selectedId || savingAddresses) return
    setSavingAddresses(true)
    setAddressError("")
    setAddressNotice("")
    try {
      setData(await updateTalentManagedCreatorProfile(selectedId, { addresses }))
      setAddressNotice("Creator addresses updated.")
    } catch (error) {
      setAddressError(error instanceof Error ? error.message.replaceAll("_", " ") : "Could not save addresses")
    } finally { setSavingAddresses(false) }
  }

  async function saveName() {
    if (!selectedId || savingName) return
    const firstName = nameDraft.firstName.trim()
    const lastName = nameDraft.lastName.trim()
    if (!firstName || !lastName) { setNameError("Enter the creator’s first and last name."); setNameNotice(""); return }
    setSavingName(true)
    setNameError("")
    setNameNotice("")
    try {
      setData(await updateTalentManagedCreatorProfile(selectedId, { firstName, lastName }))
      setNameNotice("Creator name updated.")
    } catch (error) {
      setNameError(error instanceof Error ? error.message.replaceAll("_", " ") : "Could not update the creator name")
    } finally { setSavingName(false) }
  }

  function selectCreator(creatorId: string) {
    setSearchParams((current) => { const next = new URLSearchParams(current); next.set("creatorId", creatorId); return next })
    setSettingsOpen(false)
    setMobileCreatorPickerOpen(false)
    setMobileCreatorSearch("")
  }

  return <div className="space-y-6">
    <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
      <div><div className="inline-flex items-center gap-2 rounded-full border border-[#e9e4f1] bg-white px-3 py-1.5 text-[10px] font-extrabold uppercase tracking-[.14em] text-[#76669f]"><UsersRound size={13} />Talent Manager</div><h1 className="mt-3 text-2xl font-extrabold tracking-tight text-[#2c2742] sm:text-3xl">Creator profiles</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-[#817b91]">Manage the creator’s public profile using the same profile controls available in their Creator workspace.</p></div>
      {selected && <div className="hidden items-center gap-2 rounded-xl border border-[#e7e1ef] bg-white px-3 py-2 text-[10px] font-semibold text-[#77718c] sm:inline-flex"><ShieldCheck size={14} className="text-emerald-600" />Editing for {selectedName}</div>}
    </header>

    {!creators.length ? <section className="rounded-3xl border border-dashed border-[#dcd6e8] bg-white px-6 py-14 text-center"><UsersRound size={27} className="mx-auto text-[#8b79bd]" /><h2 className="mt-3 text-sm font-extrabold text-[#342f49]">No managed creators yet</h2><p className="mx-auto mt-2 max-w-md text-xs leading-5 text-[#858095]">Creators linked to your manager account will appear here when their relationship is active.</p></section>
      : <div className="grid min-w-0 gap-5 lg:grid-cols-[270px_minmax(0,1fr)]">
        <div className="lg:hidden">
          <div className="rounded-2xl border border-[#e7e1ef] bg-white p-3 shadow-sm">
            <div className="mb-2 flex items-center justify-between gap-2 px-1"><div className="text-[10px] font-extrabold uppercase tracking-[.12em] text-[#8a8298]">Managed creator</div><span className="text-[10px] font-semibold text-[#9a94a8]">{creators.length} total</span></div>
            <button type="button" onClick={() => setMobileCreatorPickerOpen(true)} className="flex min-h-12 w-full items-center gap-3 rounded-xl border border-[#ece7f2] bg-[#fbfaff] px-3 py-2 text-left">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#e8e0fb] to-[#f8e3f1] text-[10px] font-extrabold text-[#6553a3]">{initials(selectedName)}</span>
              <span className="min-w-0 flex-1"><span className="block truncate text-xs font-bold text-[#302b43]">{selectedName}</span><span className="mt-0.5 block truncate text-[10px] text-[#8c869b]">{account?.username ? `@${account.username}` : "Creator account"}</span></span>
              <span className="inline-flex shrink-0 items-center gap-1 text-[10px] font-bold text-[#66558f]">Change <ChevronDown size={14} /></span>
            </button>
          </div>
          <div className="mt-5 border-t border-[#e9e4ef] pt-5"><div className="mb-4 text-[10px] font-extrabold uppercase tracking-[.12em] text-[#8a8298]">Creator profile</div></div>
        </div>
        <aside className="hidden self-start overflow-hidden rounded-3xl border border-[#eae7f0] bg-white lg:block">
          <div className="border-b border-[#f0edf4] p-4"><h2 className="text-sm font-extrabold text-[#302b43]">Managed creators <span className="ml-1 text-[10px] font-semibold text-[#9992a5]">{creators.length}</span></h2><label className="relative mt-3 block"><Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#9a94a8]" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find a creator" className="h-10 w-full rounded-xl border border-[#e9e5ef] bg-[#fbfaff] pl-9 pr-3 text-xs outline-none focus:border-[#9985ca]" /></label></div>
          <div className="max-h-[560px] overflow-y-auto p-2">{filteredCreators.map(({ creator }) => { const rowName = creator.id === selectedId ? selectedName : creator.name; const rowUsername = creator.id === selectedId ? account?.username || creator.username : creator.username; return <button key={creator.id} type="button" onClick={() => selectCreator(creator.id)} aria-current={selectedId === creator.id ? "true" : undefined} className={`flex w-full items-center gap-3 rounded-2xl p-3 text-left transition ${selectedId === creator.id ? "bg-[#f4f0fb] ring-1 ring-[#e7def4]" : "hover:bg-[#faf9fc]"}`}><span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#e8e0fb] to-[#f8e3f1] text-xs font-extrabold text-[#6553a3]">{initials(rowName)}</span><span className="min-w-0 flex-1"><span className="block truncate text-xs font-bold text-[#302b43]">{rowName}</span><span className="mt-1 block truncate text-[10px] text-[#8c869b]">{rowUsername ? `@${rowUsername}` : "Creator account"}</span></span></button>})}{!filteredCreators.length && <p className="p-4 text-xs text-[#898398]">No creators match that search.</p>}</div>
        </aside>

        <section className="min-w-0">
          {selected && <div className="mb-5 flex flex-col justify-between gap-3 border-b border-[#e9e4ef] pb-4 sm:flex-row sm:items-center"><div className="flex min-w-0 items-center gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#f1ebfa] text-sm font-extrabold text-[#6553a3]">{initials(selectedName)}</span><div className="min-w-0"><div className="truncate text-sm font-extrabold text-[#302b43]">{selectedName}</div><div className="mt-0.5 truncate text-[10px] text-[#8c869b]">{account?.username ? `@${account.username}` : "Creator account"} · managed profile</div></div></div><div className="flex shrink-0 items-center gap-2"><button type="button" onClick={() => { setCopiedInfoKey(""); setCopyInfoError(""); setQuickInfoOpen(true) }} disabled={!account} aria-label={`Copy ${selectedName} details`} title="Quick copy creator details" className="grid h-9 w-9 place-items-center rounded-xl border border-[#e5dfec] bg-white text-[#66558f] transition hover:bg-[#faf8fd] disabled:cursor-not-allowed disabled:opacity-50"><Copy size={14} /></button><button type="button" onClick={() => setSettingsOpen((open) => !open)} disabled={!account} className={`inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-xl border px-3.5 text-[11px] font-bold transition ${settingsOpen ? "border-[#b9acd7] bg-[#f5f1fb] text-[#5f518f]" : "border-[#e5dfec] bg-white text-[#66558f] hover:bg-[#faf8fd]"}`}><Pencil size={13} />{settingsOpen ? "Public profile" : "Profile settings"}</button></div></div>}
          {loading ? <div role="status" className="grid min-h-[380px] place-items-center text-xs text-[#817b91]"><span><LoaderCircle size={20} className="mx-auto mb-3 animate-spin text-[#7563a8]" />Loading creator profile…</span></div>
            : loadError ? <div role="alert" className="m-5 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-xs font-semibold text-rose-700">{loadError}</div>
              : account && selected ? settingsOpen ? <div className="space-y-5">
                <section className="rounded-2xl border border-[#eee9f4] bg-white p-4 sm:p-5"><div className="flex items-start gap-3"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#f4effa] text-[#7563a8]"><UserRound size={15} /></span><div className="min-w-0 flex-1"><h3 className="text-sm font-extrabold text-[#302b43]">Creator name</h3><p className="mt-1 text-[10px] leading-5 text-[#8c869b]">Update the name shown on the creator’s public profile.</p><div className="mt-3 grid gap-2 sm:grid-cols-2"><input value={nameDraft.firstName} onChange={(event) => { setNameDraft((current) => ({ ...current, firstName: event.target.value })); setNameError(""); setNameNotice("") }} placeholder="First name" className="h-10 rounded-xl border border-[#e8e3ed] bg-white px-3 text-xs outline-none focus:border-[#9985ca]" /><input value={nameDraft.lastName} onChange={(event) => { setNameDraft((current) => ({ ...current, lastName: event.target.value })); setNameError(""); setNameNotice("") }} placeholder="Last name" className="h-10 rounded-xl border border-[#e8e3ed] bg-white px-3 text-xs outline-none focus:border-[#9985ca]" /></div>{nameError && <p role="alert" className="mt-2 text-[10px] font-semibold text-rose-600">{nameError}</p>}{nameNotice && <p role="status" className="mt-2 text-[10px] font-semibold text-emerald-700">{nameNotice}</p>}<div className="mt-3 flex justify-end"><button type="button" onClick={() => void saveName()} disabled={savingName} className="inline-flex h-9 items-center gap-2 rounded-xl bg-[#5e51a8] px-4 text-[10px] font-bold text-white disabled:opacity-50">{savingName ? <LoaderCircle size={12} className="animate-spin" /> : <Check size={12} />}{savingName ? "Saving…" : "Save name"}</button></div></div></div></section>
                <section className="rounded-2xl border border-[#eee9f4] bg-white p-4 sm:p-5"><div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="text-sm font-extrabold text-[#302b43]">Public profile banner</h3><p className="mt-1 text-[10px] text-[#8c869b]">Available banners follow this creator’s plan and Talent access.</p></div><button type="button" onClick={() => setBannerPickerOpen(true)} className="inline-flex h-9 items-center gap-2 rounded-full border border-[#e5dfec] bg-white px-3.5 text-[10px] font-bold text-[#66558f] hover:bg-[#faf8fd]"><Pencil size={12} />Change banner</button></div><div style={creatorProfileBannerMotionStyle(currentBanner)} className={`relative mt-4 h-28 overflow-hidden rounded-2xl ${CREATOR_PROFILE_BANNERS.find((item) => item.id === currentBanner)?.gradient || CREATOR_PROFILE_BANNERS[0].gradient} ${creatorProfileBannerMotionClass(currentBanner)}`}><CreatorProfileBannerArtwork theme={currentBanner} /><CreatorTierBannerEffects theme={currentBanner} /></div><div className="mt-2 text-[10px] font-semibold text-[#817b91]">{CREATOR_PROFILE_BANNERS.find((item) => item.id === currentBanner)?.name || "WeCollably Signature"}</div></section>

                <section className="rounded-2xl border border-[#eee9f4] bg-white p-4 sm:p-5"><div className="flex items-start gap-3"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#f4effa] text-[#7563a8]"><Mail size={15} /></span><div className="min-w-0 flex-1"><h3 className="text-sm font-extrabold text-[#302b43]">Creator contact email</h3><p className="mt-1 text-[10px] leading-5 text-[#8c869b]">This is the creator’s public WeCollably email for brand outreach. Login email stays private and is not changed here.</p><div className="mt-3 flex flex-col gap-2 sm:flex-row"><div className="flex h-10 min-w-0 flex-1 items-center overflow-hidden rounded-xl border border-[#e8e3ed] bg-white"><input value={usernameDraft} maxLength={30} onChange={(event) => { setUsernameDraft(event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "")); setUsernameState("idle"); setUsernameError("") }} disabled={remainingUsernameChanges === 0} className="h-full min-w-0 flex-1 bg-transparent px-3 text-xs font-semibold text-[#353047] outline-none disabled:opacity-60" aria-label="Creator email handle" /><span className="pr-3 text-[10px] text-[#9992a5]">@wecollably.com</span></div><button type="button" onClick={() => void checkUsername()} disabled={!usernameDraft.trim() || usernameState === "checking"} className="h-10 rounded-xl border border-[#e5dfec] px-4 text-[10px] font-bold text-[#66558f] disabled:opacity-50">{usernameState === "checking" ? "Checking…" : "Check"}</button><button type="button" onClick={() => void applyUsername()} disabled={usernameState !== "available" || savingUsername} className="h-10 rounded-xl bg-[#5e51a8] px-4 text-[10px] font-bold text-white disabled:opacity-45">{savingUsername ? "Saving…" : "Apply"}</button></div><div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10px]"><span className={usernameError ? "text-rose-600" : usernameState === "available" ? "text-emerald-700" : "text-[#938da1]"}>{usernameError || (usernameState === "available" ? "Available to use" : `Current address: ${currentUsername}@wecollably.com`)}</span><span className="text-[#aaa4b2]">{remainingUsernameChanges} of 2 changes remaining</span></div></div></div></section>

                <section className="rounded-2xl border border-[#eee9f4] bg-white p-4 sm:p-5"><div className="flex flex-wrap items-start justify-between gap-3"><div className="flex items-start gap-3"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#f4effa] text-[#7563a8]"><MapPin size={15} /></span><div><h3 className="text-sm font-extrabold text-[#302b43]">Creator addresses</h3><p className="mt-1 text-[10px] leading-5 text-[#8c869b]">Manage shipping details and choose which city/country can appear publicly.</p></div></div><button type="button" onClick={() => setAddresses((current) => [...current, { ...emptyAddress(), isPrimary: current.length === 0 }])} className="h-8 rounded-lg border border-[#e5dfec] px-3 text-[10px] font-bold text-[#66558f]">Add address</button></div>
                  <div className="mt-4 space-y-3">{addresses.map((address, index) => <div key={address._id || `new-${index}`} className="rounded-xl border border-[#eeeaf3] bg-[#fcfbfe] p-3"><div className="grid gap-2 sm:grid-cols-2"><input value={address.label} onChange={(event) => setAddresses((list) => list.map((item, i) => i === index ? { ...item, label: event.target.value } : item))} placeholder="Label (Home, US address…)" className="h-9 rounded-lg border border-[#e9e5ef] bg-white px-3 text-[11px] outline-none focus:border-[#9985ca]" /><input value={address.country} onChange={(event) => setAddresses((list) => list.map((item, i) => i === index ? { ...item, country: event.target.value } : item))} placeholder="Country" className="h-9 rounded-lg border border-[#e9e5ef] bg-white px-3 text-[11px] outline-none focus:border-[#9985ca]" /><input value={address.city} onChange={(event) => setAddresses((list) => list.map((item, i) => i === index ? { ...item, city: event.target.value } : item))} placeholder="City" className="h-9 rounded-lg border border-[#e9e5ef] bg-white px-3 text-[11px] outline-none focus:border-[#9985ca]" /><input value={address.street} onChange={(event) => setAddresses((list) => list.map((item, i) => i === index ? { ...item, street: event.target.value } : item))} placeholder="Street" className="h-9 rounded-lg border border-[#e9e5ef] bg-white px-3 text-[11px] outline-none focus:border-[#9985ca]" /><input value={address.number} onChange={(event) => setAddresses((list) => list.map((item, i) => i === index ? { ...item, number: event.target.value } : item))} placeholder="Number" className="h-9 rounded-lg border border-[#e9e5ef] bg-white px-3 text-[11px] outline-none focus:border-[#9985ca]" /><input value={address.complement} onChange={(event) => setAddresses((list) => list.map((item, i) => i === index ? { ...item, complement: event.target.value } : item))} placeholder="Apartment / complement" className="h-9 rounded-lg border border-[#e9e5ef] bg-white px-3 text-[11px] outline-none focus:border-[#9985ca]" /></div><div className="mt-3 flex flex-wrap items-center justify-between gap-3"><div className="flex flex-wrap gap-4 text-[10px] text-[#77718c]"><label className="inline-flex items-center gap-1.5"><input type="radio" checked={address.isPrimary} onChange={() => setAddresses((list) => list.map((item, i) => ({ ...item, isPrimary: i === index })))} />Primary shipping address</label><label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={address.showOnProfile} onChange={(event) => setAddresses((list) => list.map((item, i) => i === index ? { ...item, showOnProfile: event.target.checked } : item))} />Show city/country publicly</label></div><button type="button" onClick={() => setAddresses((list) => list.filter((_, i) => i !== index).map((item, i) => ({ ...item, isPrimary: i === 0 && !list.some((remaining, oldIndex) => oldIndex !== index && remaining.isPrimary) ? true : item.isPrimary })))} className="text-[10px] font-bold text-rose-600">Remove</button></div></div>)}{!addresses.length && <p className="rounded-xl border border-dashed border-[#e6e0ed] px-4 py-5 text-center text-[10px] text-[#938da1]">No shipping addresses saved for this creator.</p>}</div>
                  {addressError && <p role="alert" className="mt-3 text-[10px] font-semibold text-rose-600">{addressError}</p>}{addressNotice && <p role="status" className="mt-3 text-[10px] font-semibold text-emerald-700">{addressNotice}</p>}<div className="mt-4 flex justify-end"><button type="button" onClick={() => void saveAddresses()} disabled={savingAddresses} className="inline-flex h-9 items-center gap-2 rounded-xl bg-[#5e51a8] px-4 text-[10px] font-bold text-white disabled:opacity-50">{savingAddresses ? <LoaderCircle size={12} className="animate-spin" /> : <Check size={12} />}{savingAddresses ? "Saving…" : "Save addresses"}</button></div>
                </section>
              </div> : <div><CreatorProfileOwnerView key={selectedId} managedCreatorId={selectedId} showIdentityHero showBannerEditPin={false} showIdentityNameEdit={false} showPublishedBadge={false} lowerIdentityDetails onManageAddresses={() => setSettingsOpen(true)} onSaved={() => { void refreshProfile().catch(() => undefined) }} /></div>
                : <div className="grid min-h-[380px] place-items-center px-6 text-center"><div><UserRound size={24} className="mx-auto text-[#9588b4]" /><p className="mt-3 text-xs font-bold text-[#514a68]">Choose a creator to manage their profile.</p></div></div>}
        </section>
      </div>}

    {mobileCreatorPickerOpen && <ModalShell icon={<UsersRound size={15} className="text-[#6f62a2]" />} title="Choose a creator" subtitle="Select whose public profile you want to manage." size="md" onClose={() => setMobileCreatorPickerOpen(false)}>
      <div className="flex min-h-0 flex-1 flex-col p-4">
        <label className="relative block shrink-0"><Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#9a94a8]" /><input autoFocus value={mobileCreatorSearch} onChange={(event) => setMobileCreatorSearch(event.target.value)} placeholder="Search creators" className="h-10 w-full rounded-xl border border-[#e9e5ef] bg-[#fbfaff] pl-9 pr-3 text-xs outline-none focus:border-[#9985ca]" /></label>
        <div className="mt-3 min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain">{filteredMobileCreators.map(({ creator }) => {
          const isSelected = creator.id === selectedId
          const name = isSelected ? selectedName : creator.name
          const username = isSelected ? account?.username || creator.username : creator.username
          return <button key={creator.id} type="button" onClick={() => selectCreator(creator.id)} aria-current={isSelected ? "true" : undefined} className={`flex w-full items-center gap-3 rounded-xl p-3 text-left transition ${isSelected ? "bg-[#f4f0fb] ring-1 ring-[#e7def4]" : "hover:bg-[#faf9fc]"}`}>
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#e8e0fb] to-[#f8e3f1] text-xs font-extrabold text-[#6553a3]">{initials(name)}</span>
            <span className="min-w-0 flex-1"><span className="block truncate text-xs font-bold text-[#302b43]">{name}</span><span className="mt-1 block truncate text-[10px] text-[#8c869b]">{username ? `@${username}` : "Creator account"}</span></span>
            {isSelected && <Check size={15} className="shrink-0 text-[#66558f]" />}
          </button>
        })}{!filteredMobileCreators.length && <p className="px-3 py-8 text-center text-xs text-[#898398]">No creators match that search.</p>}</div>
      </div>
    </ModalShell>}

    {quickInfoOpen && account && <ModalShell icon={<Copy size={15} className="text-[#6f62a2]" />} title="Creator details" subtitle="Saved information for forms and outreach. This view is read-only." size="md" className="sm:max-w-2xl" onClose={() => setQuickInfoOpen(false)}>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5">
        {copyInfoError && <p role="alert" className="mb-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[10px] font-semibold text-rose-700">{copyInfoError}</p>}
        <div className="mb-4 flex items-center gap-3 rounded-2xl border border-[#e9e3f1] bg-gradient-to-r from-[#faf8fd] to-[#fff8fc] p-4"><span className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-2xl border border-white bg-gradient-to-br from-[#e8e0fb] to-[#f8e3f1] text-sm font-extrabold text-[#6553a3] shadow-sm">{account.profilePhotoUrl ? <img src={toPublicUrl(account.profilePhotoUrl)} alt="" className="h-full w-full object-cover" /> : initials(selectedName)}</span><div className="min-w-0 flex-1"><div className="truncate text-sm font-extrabold text-[#302b43]">{selectedName}</div><div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] text-[#817b91]">{account.username && <span>@{account.username}</span>}{profile?.niche && <><span className="text-[#c5bfd0]">·</span><span>{profile.niche}</span></>}</div></div><button type="button" onClick={() => void copyQuickInfo("name", selectedName)} aria-label="Copy creator name" title={copiedInfoKey === "name" ? "Copied" : "Copy creator name"} className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl border transition ${copiedInfoKey === "name" ? "border-[#d8cce9] bg-[#f3effa] text-[#5e51a8]" : "border-[#e8e4ee] bg-white text-[#6d6388] hover:bg-[#f9f7fc]"}`}>{copiedInfoKey === "name" ? <Check size={14} /> : <Copy size={14} />}</button></div>
        {account.username && <div className="mb-4 flex items-center gap-3 rounded-xl border border-[#eeeaf3] bg-white px-3.5 py-3"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#f2eef9] text-[#71619f]"><Mail size={14} /></span><div className="min-w-0 flex-1"><div className="text-[9px] font-bold uppercase tracking-[.1em] text-[#8c869b]">Public contact email</div><div className="mt-1 truncate text-xs font-semibold text-[#38334e]">{String(account.username).toLowerCase()}@wecollably.com</div></div><button type="button" onClick={() => void copyQuickInfo("email", `${String(account.username).toLowerCase()}@wecollably.com`)} aria-label="Copy public contact email" title={copiedInfoKey === "email" ? "Copied" : "Copy public contact email"} className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg border transition ${copiedInfoKey === "email" ? "border-[#d8cce9] bg-[#f3effa] text-[#5e51a8]" : "border-[#e8e4ee] bg-white text-[#6d6388] hover:bg-[#f9f7fc]"}`}>{copiedInfoKey === "email" ? <Check size={13} /> : <Copy size={13} />}</button></div>}
        {quickInfoGroups.length ? <div className="space-y-4">{quickInfoGroups.map((group) => <section key={group.key} className="overflow-hidden rounded-2xl border border-[#eeeaf3] bg-white"><header className="flex items-center gap-2.5 border-b border-[#f1eef5] bg-[#fcfbfe] px-3.5 py-2.5"><span className="grid h-7 w-7 place-items-center rounded-lg bg-[#f1ecf8] text-[#71619f]"><group.icon size={13} /></span><h3 className="text-[10px] font-extrabold uppercase tracking-[.1em] text-[#514a68]">{group.title}</h3></header><div className="grid gap-2 p-2.5 sm:grid-cols-2">{group.rows.map((item) => <div key={item.key} className={`flex min-w-0 items-start gap-2.5 rounded-xl bg-[#faf9fc] p-3 ${item.key.startsWith("address-") ? "sm:col-span-2" : ""}`}><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-1.5 text-[9px] font-bold uppercase tracking-[.08em] text-[#8c869b]">{item.label}{item.primary && <span className="rounded-full bg-[#f0ebf8] px-1.5 py-0.5 text-[7px] font-extrabold tracking-normal text-[#685897]">Primary</span>}</div><div className="mt-1.5 whitespace-pre-wrap break-words text-[11px] leading-[1.15rem] text-[#38334e]">{item.value}</div></div><button type="button" onClick={() => void copyQuickInfo(item.key, item.value)} aria-label={`Copy ${item.label}`} title={copiedInfoKey === item.key ? "Copied" : `Copy ${item.label}`} className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg border transition ${copiedInfoKey === item.key ? "border-[#d8cce9] bg-[#f3effa] text-[#5e51a8]" : "border-[#e8e4ee] bg-white text-[#6d6388] hover:bg-[#f9f7fc]"}`}>{copiedInfoKey === item.key ? <Check size={13} /> : <Copy size={13} />}</button></div>)}</div></section>)}</div> : <div className="rounded-xl border border-dashed border-[#e6e0ed] px-4 py-10 text-center text-xs text-[#898398]">No creator details have been saved yet.</div>}
      </div>
    </ModalShell>}

    {bannerPickerOpen && account && <ModalShell icon={<Pencil size={15} className="text-[#6f62a2]" />} title="Choose profile banner" subtitle={`Available for ${selectedName}’s plan and Talent access.`} size="lg" onClose={() => !savingBanner && setBannerPickerOpen(false)}>
      <div className="grid min-h-0 flex-1 auto-rows-max gap-3 overflow-y-auto overscroll-contain p-4 sm:grid-cols-2 sm:gap-4 sm:p-5">{CREATOR_PROFILE_BANNERS.map((option) => {
        const locked = !hasCreatorProfileBannerAccess(option.id, account.planFeatures, profile?.isTalent === true)
        const active = option.id === currentBanner
        return <button key={option.id} type="button" disabled={locked || savingBanner} onClick={() => void saveBanner(option.id)} className={`group flex min-w-0 flex-col overflow-hidden rounded-2xl border bg-white text-left transition ${active ? "border-[#7665ae] ring-2 ring-[#7665ae]/15" : "border-[#e6e8ec] hover:border-[#cfc5e7] hover:shadow-md"} disabled:cursor-not-allowed disabled:opacity-60`}><div style={creatorProfileBannerMotionStyle(option.id)} className={`relative h-24 shrink-0 ${option.gradient} ${creatorProfileBannerMotionClass(option.id)}`}><CreatorProfileBannerArtwork theme={option.id} /><CreatorTierBannerEffects theme={option.id} />{active && <span className="absolute right-2 top-2 z-10 grid h-6 w-6 place-items-center rounded-full bg-white text-emerald-600 shadow-sm"><Check size={14} /></span>}</div><span className="p-3"><span className="block text-xs font-extrabold text-[#302b43]">{option.name}{option.requiredPlan && <span className="ml-2 text-[8px] font-bold uppercase text-[#9288a7]">{creatorProfileBannerPlanLabel(option.requiredPlan)}</span>}</span><span className="mt-1 block text-[10px] leading-4 text-[#858095]">{locked ? "Not available on this creator’s current plan." : option.description}</span></span></button>
      })}</div>
    </ModalShell>}
  </div>
}
