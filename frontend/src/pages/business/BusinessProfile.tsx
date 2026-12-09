import { useEffect, useState, type FormEvent } from "react"
import { Building2, Eye, EyeOff, ImagePlus, Mail, MapPin, Plus, Save, Trash2, UsersRound } from "lucide-react"
import { useBusinessWorkspace } from "../../components/business/BusinessLayout"
import BusinessBrandPreviewModal from "../../components/business/BusinessBrandPreviewModal"
import BusinessBannerManagerModal from "../../components/business/BusinessBannerManagerModal"
import {
  updateBusinessWorkspace,
  toPublicUrl,
  uploadBusinessWorkspaceLogo,
  uploadBusinessWorkspaceBanner,
  uploadBusinessWorkspaceCardBanner,
  BUSINESS_CATEGORIES,
  updateBusinessMemberCreatorVisibility,
  getBusinessTeamContacts,
  type BusinessTeamContact,
  type BusinessWorkspaceOverview,
} from "../../lib/api"

type ProfileDraft = BusinessWorkspaceOverview["workspace"]
export default function BusinessProfile() {
  const { overview, refresh, setOverview } = useBusinessWorkspace()
  const [draft, setDraft] = useState<ProfileDraft>(overview.workspace)
  const [saving, setSaving] = useState(false)
  const [directorySaving, setDirectorySaving] = useState(false)
  const [profileBannerUploading, setProfileBannerUploading] = useState(false)
  const [cardBannerUploading, setCardBannerUploading] = useState(false)
  const [logoUploading, setLogoUploading] = useState(false)
  const [notice, setNotice] = useState("")
  const [error, setError] = useState("")
  const [busyId, setBusyId] = useState("")
  const [previewOpen, setPreviewOpen] = useState(false)
  const [bannerManagerOpen, setBannerManagerOpen] = useState(false)
  const [teamContacts, setTeamContacts] = useState<BusinessTeamContact[]>([])

  const isAdmin = overview.membership.role === "owner" || overview.membership.role === "admin"
  const canEditProfile = isAdmin || overview.membership.permissions.canEditBusinessProfile
  const canManageTeam = isAdmin || overview.membership.permissions.canManageTeam
  const canManageCreatorVisibility = isAdmin || overview.membership.permissions.canManageCreatorVisibility
  useEffect(() => {
    let active = true
    if (!canManageTeam) {
      setTeamContacts([])
      return () => { active = false }
    }
    getBusinessTeamContacts()
      .then(({ contacts }) => { if (active) setTeamContacts(contacts) })
      .catch(() => { if (active) setTeamContacts([]) })
    return () => { active = false }
  }, [canManageTeam, overview.workspace.id])
  const previewEmailList = [
    ...(draft.contactEmail && draft.contactEmailVisible !== false ? [{ email: draft.contactEmail, pro: false }] : []),
    ...draft.contacts.filter((contact) => contact.visible !== false).map((contact) => ({
      email: contact.email,
      firstname: contact.name.trim().split(/\s+/)[0] || "",
      pro: true,
    })),
  ]
  const previewEmailSet = new Set(previewEmailList.map((entry) => entry.email.toLowerCase()))
  for (const member of teamContacts) {
    if (!member.showEmailToCreators || previewEmailSet.has(member.platformEmail.toLowerCase())) continue
    previewEmailSet.add(member.platformEmail.toLowerCase())
    previewEmailList.push({ email: member.platformEmail, firstname: member.name.trim().split(/\s+/)[0] || "", pro: true })
  }
  const previewBrand = {
    _id: draft.id,
    name: draft.name || "Business name",
    description: draft.description || "",
    tags: [...new Set([...(draft.categories?.length ? draft.categories : [draft.category]), ...draft.tags].filter(Boolean))],
    emailList: previewEmailList,
    imageUrl: draft.logoUrl,
    bannerUrl: draft.cardBannerUrl || draft.profileBannerUrl || draft.bannerUrl,
    profileBannerUrl: draft.profileBannerUrl || draft.bannerUrl,
    isWeCollabBusinessBrand: true,
  }

  function setField<K extends keyof ProfileDraft>(key: K, value: ProfileDraft[K]) {
    setDraft((current) => ({ ...current, [key]: value }))
  }

  async function toggleCreatorDirectoryVisibility() {
    if (!canEditProfile || saving || directorySaving) return
    const previous = draft.directoryVisible !== false
    const next = !previous
    setDirectorySaving(true); setError(""); setNotice("")
    setField("directoryVisible", next)
    try {
      const fresh = await updateBusinessWorkspace({ directoryVisible: next })
      setOverview(fresh)
      setField("directoryVisible", fresh.workspace.directoryVisible !== false)
      setNotice(next ? "Your Business profile is visible in the Creator Brands directory." : "Your Business profile is hidden from the Creator Brands directory.")
    } catch (cause: any) {
      setField("directoryVisible", previous)
      setError(String(cause?.message || "Could not update Creator directory visibility."))
    } finally { setDirectorySaving(false) }
  }

  async function saveProfile(event: FormEvent) {
    event.preventDefault()
    if (!canEditProfile || saving || directorySaving) return
    setSaving(true); setError(""); setNotice("")
    try {
      const fresh = await updateBusinessWorkspace({
        name: draft.name, description: draft.description, categories: draft.categories, tags: draft.tags,
        website: draft.website, contactEmail: draft.contactEmail,
        contactEmailVisible: draft.contactEmailVisible !== false,
        city: draft.city, country: draft.country,
        contacts: draft.contacts,
      })
      setOverview(fresh)
      setNotice("Business profile saved.")
    } catch (cause: any) { setError(String(cause?.message || "Could not save business profile.")) }
    finally { setSaving(false) }
  }

  function validateBannerFile(file: File) {
    if (!/^image\/(png|jpe?g|webp|gif)$/i.test(file.type)) {
      setError("Use a PNG, JPG, WEBP or GIF image.")
      return false
    }
    if (file.size > 5 * 1024 * 1024) {
      setError("The banner must be 5 MB or smaller.")
      return false
    }
    return true
  }

  async function uploadProfileBanner(file?: File) {
    if (!file || !canEditProfile || profileBannerUploading || cardBannerUploading) return
    if (!validateBannerFile(file)) return
    setProfileBannerUploading(true); setError(""); setNotice("")
    try {
      const result = await uploadBusinessWorkspaceBanner(file)
      setField("bannerUrl", result.bannerUrl)
      setField("profileBannerUrl", result.profileBannerUrl)
      await refresh().catch(() => undefined)
      setNotice("Expanded profile banner uploaded.")
    } catch (cause: any) {
      setError(String(cause?.message || "Could not upload profile banner."))
    } finally { setProfileBannerUploading(false) }
  }

  async function uploadCardBanner(file?: File) {
    if (!file || !canEditProfile || cardBannerUploading || profileBannerUploading) return
    if (!validateBannerFile(file)) return
    setCardBannerUploading(true); setError(""); setNotice("")
    try {
      const result = await uploadBusinessWorkspaceCardBanner(file)
      setField("cardBannerUrl", result.cardBannerUrl)
      await refresh().catch(() => undefined)
      setNotice("Directory card banner uploaded.")
    } catch (cause: any) {
      setError(String(cause?.message || "Could not upload card banner."))
    } finally { setCardBannerUploading(false) }
  }

  async function uploadLogo(file?: File) {
    if (!file || !canEditProfile || logoUploading) return
    if (!/^image\/(png|jpe?g|webp)$/i.test(file.type)) {
      setError("Use a PNG, JPG or WEBP image for the business logo.")
      return
    }
    if (file.size > 5 * 1024 * 1024) {
      setError("The business logo must be 5 MB or smaller.")
      return
    }
    setLogoUploading(true); setError(""); setNotice("")
    try {
      const result = await uploadBusinessWorkspaceLogo(file)
      setField("logoUrl", result.logoUrl)
      setNotice("Business logo uploaded. It will appear as the business avatar in Creator Inbox.")
    } catch (cause: any) {
      setError(String(cause?.message || "Could not upload business logo."))
    } finally { setLogoUploading(false) }
  }

  function updateContact(index: number, key: "name" | "email", value: string) {
    const contacts = [...draft.contacts]
    contacts[index] = { ...contacts[index], [key]: value }
    setField("contacts", contacts)
  }

  async function setTeamContactVisibility(userId: string, visible: boolean) {
    const canChangeTarget = userId === overview.membership.userId || canManageTeam
    if (!canChangeTarget || !canManageCreatorVisibility || busyId) return
    setBusyId(userId); setError(""); setNotice("")
    try {
      await updateBusinessMemberCreatorVisibility(userId, visible)
      await refresh()
      const { contacts } = await getBusinessTeamContacts()
      setTeamContacts(contacts)
      setNotice(visible ? "Team email is now visible in the Creator Brands directory." : "Team email is hidden from new creators.")
    } catch (cause: any) {
      setError(String(cause?.message || "Could not update team email visibility."))
    } finally { setBusyId("") }
  }

  return <section className="mx-auto min-h-full max-w-7xl px-4 py-5 sm:px-7 sm:py-8 lg:px-10">
    <section className="relative mt-2 overflow-hidden rounded-3xl border border-[#6f6aa1]/35 bg-white shadow-[0_16px_45px_rgba(47,43,84,0.10)] sm:mt-4">
      <div className="relative h-32 overflow-hidden bg-gradient-to-r from-[#2f2b54] via-[#6f6aa1] to-[#bf2d99] sm:h-40" style={(draft.profileBannerUrl || draft.bannerUrl) ? { backgroundImage: `linear-gradient(90deg, rgba(31,27,57,.35), rgba(31,27,57,.08)), url("${toPublicUrl(draft.profileBannerUrl || draft.bannerUrl)}")`, backgroundPosition: "center", backgroundSize: "cover" } : undefined}>
        {!(draft.profileBannerUrl || draft.bannerUrl) && <><div className="absolute -right-12 -top-24 h-64 w-64 rounded-full border border-white/20" /><div className="absolute right-20 -top-28 h-64 w-64 rounded-full border border-white/15" /><div className="absolute inset-0 bg-gradient-to-r from-[#2f2b54]/35 via-transparent to-[#bf2d99]/25" /></>}
        <button type="button" onClick={() => { setError(""); setNotice(""); setBannerManagerOpen(true) }} disabled={!canEditProfile || profileBannerUploading || cardBannerUploading} className="absolute right-3 top-3 z-10 inline-flex h-10 items-center gap-2 rounded-full border border-white/50 bg-[#211b35]/75 px-3 text-white shadow-md backdrop-blur transition hover:scale-[1.02] hover:bg-[#211b35]/90 disabled:cursor-not-allowed disabled:opacity-60" title="Manage Business banners">
          <ImagePlus size={15} />
          <span className="text-[10px] font-extrabold">Manage banners</span>
        </button>
      </div>
      <div className="px-4 pb-5 pt-4 sm:px-6 sm:pb-6 lg:px-7">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex min-w-0 flex-1 items-end gap-4">
            <div className="relative -mt-11 h-[76px] w-[76px] shrink-0 rounded-full border-4 border-white bg-white shadow-md sm:h-[84px] sm:w-[84px]">
              <span className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-gradient-to-br from-[#f3effb] to-[#e7dff4] text-[#75689f]">{draft.logoUrl ? <img src={toPublicUrl(draft.logoUrl)} alt={`${draft.name || "Business"} logo`} className="h-full w-full object-cover" /> : <Building2 size={29} />}</span>
              {canEditProfile && <label title="Upload business logo" className={`absolute bottom-0 right-0 flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border-2 border-white gradient-brand text-white shadow-sm ${logoUploading ? "pointer-events-none opacity-60" : "hover:scale-105"}`}><ImagePlus size={13} /><input type="file" accept="image/png,image/jpeg,image/webp" disabled={logoUploading} onChange={(event) => { void uploadLogo(event.target.files?.[0]); event.currentTarget.value = "" }} className="sr-only" /></label>}
            </div>
            <div className="min-w-0 flex-1 pb-1">
              <div className="text-[9px] font-extrabold uppercase tracking-[.16em] text-[#8a7db5]">Business profile</div>
              <h1 className="mt-1 truncate text-xl font-black tracking-tight text-[#2f2b54] sm:text-2xl">{draft.name || "Business name"}</h1>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="text-[11px] font-semibold text-[#5e5874] sm:text-xs">{overview.platformEmail || "Platform address is being set up"}</span>
                {(draft.categories?.length ? draft.categories : [draft.category]).filter(Boolean).map((category) => <span key={category} className="rounded-full bg-[#f3effb] px-2.5 py-1 text-[9px] font-bold text-[#6f629f]">{category}</span>)}
              </div>
            </div>
          </div>
          <button type="button" onClick={() => setPreviewOpen(true)} className="inline-flex h-9 shrink-0 items-center gap-2 rounded-full border border-[#e5e0ef] bg-white px-4 text-[11px] font-bold text-[#655393] shadow-sm transition hover:border-[#b8acd7] hover:bg-[#faf8ff]"><Eye size={14} /> Preview</button>
        </div>
      </div>
    </section>

    <section className="mt-4 flex flex-wrap items-center gap-4 rounded-3xl border border-[#ece7f2] bg-white p-4 shadow-sm sm:px-5">
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${draft.directoryVisible !== false ? "bg-emerald-50 text-emerald-700" : "bg-[#f5f3f8] text-[#82799a]"}`}>{draft.directoryVisible !== false ? <Eye size={18} /> : <EyeOff size={18} />}</span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2"><h2 className="text-xs font-extrabold text-[#302b4e]">Creator Brands directory</h2><span className={`rounded-full px-2.5 py-1 text-[9px] font-bold ${draft.directoryVisible !== false ? "bg-emerald-50 text-emerald-700" : "bg-[#f5f3f8] text-[#82799a]"}`}>{draft.directoryVisible !== false ? "Visible" : "Hidden"}</span></div>
        <p className="mt-1 max-w-2xl text-[10px] leading-5 text-[#89839a]">{draft.directoryVisible !== false ? "Creators can find your Business card and profile. Turning this off hides it from the directory; your workspace, inboxes and existing conversations stay intact." : "Your Business card and profile are hidden from the Creator directory. Turn visibility back on whenever you are ready."}</p>
      </div>
      <button type="button" role="switch" aria-checked={draft.directoryVisible !== false} aria-label="Show Business profile in Creator Brands directory" onClick={() => void toggleCreatorDirectoryVisibility()} disabled={!canEditProfile || saving || directorySaving} className={`relative inline-flex h-8 w-[58px] shrink-0 items-center rounded-full p-1 transition disabled:cursor-not-allowed disabled:opacity-50 ${draft.directoryVisible !== false ? "bg-gradient-to-r from-[#6255a5] to-[#bf2d99]" : "bg-[#c8c4d0]"}`}>
        <span className={`h-6 w-6 rounded-full bg-white shadow transition-transform ${draft.directoryVisible !== false ? "translate-x-[26px]" : "translate-x-0"}`} />
        {directorySaving && <span className="absolute inset-0 flex items-center justify-center"><span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/70 border-t-transparent" /></span>}
      </button>
    </section>

    {notice && <div role="status" className="mt-4 rounded-xl border border-emerald-100 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">{notice}</div>}{error && <div role="alert" className="mt-4 rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700">{error}</div>}

    <form onSubmit={saveProfile} className="mt-4 space-y-5">
      <section className="rounded-3xl border border-[#ece7f2] bg-white p-5 sm:p-7">
        <div className="flex items-center gap-2 text-sm font-extrabold text-[#302b4e]"><Building2 size={17} className="text-[#7b6ca8]" /> Business details</div>
        <p className="mt-1 text-xs leading-5 text-[#89839a]">Your profile appears in the Creator Brands directory. The square logo is used as the brand avatar; the banner is the profile cover.</p>
        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <FormInput label="Business name" value={draft.name} onChange={(value) => setField("name", value)} disabled={!canEditProfile} required />
          <div className="min-w-0 md:col-span-2"><div className="mb-1.5 text-[10px] font-extrabold uppercase tracking-wide text-[#746d84]">Categories · choose 2</div><div className="grid gap-3 sm:grid-cols-2"><label className="block min-w-0"><span className="sr-only">First category</span><select value={draft.categories?.[0] || (BUSINESS_CATEGORIES.includes(draft.category as typeof BUSINESS_CATEGORIES[number]) ? draft.category : "")} onChange={(event) => setField("categories", [event.target.value, ...(draft.categories?.slice(1) || [])])} disabled={!canEditProfile} required className="h-10 w-full rounded-xl border border-[#e7e2ef] bg-white px-3 text-xs text-[#302b4e] outline-none focus:border-[#8e80bf] disabled:bg-[#faf9fc]"><option value="" disabled>Select a category</option>{BUSINESS_CATEGORIES.map((category) => <option key={category} value={category} disabled={draft.categories?.[1] === category}>{category}</option>)}</select></label><label className="block min-w-0"><span className="sr-only">Second category</span><select value={draft.categories?.[1] || ""} onChange={(event) => setField("categories", [draft.categories?.[0] || (BUSINESS_CATEGORIES.includes(draft.category as typeof BUSINESS_CATEGORIES[number]) ? draft.category : "Other"), event.target.value])} disabled={!canEditProfile} required className="h-10 w-full rounded-xl border border-[#e7e2ef] bg-white px-3 text-xs text-[#302b4e] outline-none focus:border-[#8e80bf] disabled:bg-[#faf9fc]"><option value="" disabled>Select a second category</option>{BUSINESS_CATEGORIES.map((category) => <option key={category} value={category} disabled={(draft.categories?.[0] || draft.category) === category}>{category}</option>)}</select></label></div><p className="mt-1.5 text-[10px] text-[#89839a]">Choose two distinct categories, like Creator Brands.</p></div>
          <FormInput label="Website" value={draft.website} onChange={(value) => setField("website", value)} disabled={!canEditProfile} placeholder="https://yourbrand.com" />
          <div className="min-w-0"><FormInput label="WeCollab contact email · Free" icon={<Mail size={14} />} type="email" value={draft.contactEmail} onChange={(value) => setField("contactEmail", value)} disabled={!canEditProfile} required /><div className="mt-1.5 flex justify-end"><VisibilityToggle visible={draft.contactEmailVisible !== false} onClick={() => setField("contactEmailVisible", draft.contactEmailVisible === false)} disabled={!canEditProfile} /></div></div>
          <label className="block md:col-span-2"><span className="mb-1.5 block text-[10px] font-extrabold uppercase tracking-wide text-[#746d84]">Description</span><textarea value={draft.description} onChange={(event) => setField("description", event.target.value)} disabled={!canEditProfile} rows={4} placeholder="Tell creators about your business and the partnerships you are looking for." className="w-full resize-y rounded-2xl border border-[#e7e2ef] px-4 py-3 text-sm text-[#302b4e] outline-none focus:border-[#8e80bf] disabled:bg-[#faf9fc]" /></label>
          <FormInput label="Tags (comma separated, up to 5)" value={draft.tags.join(", ")} onChange={(value) => setField("tags", [...new Set(value.split(",").map((tag) => tag.trim()).filter(Boolean))].slice(0, 5))} disabled={!canEditProfile} placeholder="Skincare, Clean beauty" />
          <div className="grid grid-cols-2 gap-3"><FormInput label="City" icon={<MapPin size={14} />} value={draft.city} onChange={(value) => setField("city", value)} disabled={!canEditProfile} /><FormInput label="Country" value={draft.country} onChange={(value) => setField("country", value)} disabled={!canEditProfile} /></div>
        </div>
      </section>

      <section className="rounded-3xl border border-[#ece7f2] bg-white p-5 sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><div className="flex items-center gap-2 text-sm font-extrabold text-[#302b4e]"><UsersRound size={17} className="text-[#7b6ca8]" /> WeCollab contacts</div><p className="mt-1 max-w-2xl text-xs leading-5 text-[#89839a]">The Free address and optional Pro addresses appear in the Creator Brands directory when visible. Hiding an address stops new creators from finding it; existing conversations stay in the inbox. Team email visibility is shared with the Team page.</p></div>{canEditProfile && <button type="button" onClick={() => setField("contacts", [...draft.contacts, { id: `new-${Date.now()}`, name: "", email: "", visible: true }])} className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#e4ddef] px-3 text-xs font-bold text-[#655393] hover:bg-[#faf8ff]"><Plus size={14} /> Add Pro contact</button>}</div>
        {!canManageTeam && canManageCreatorVisibility && overview.platformEmail && <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#e8e2f2] bg-[#faf8fd] p-4"><div className="min-w-0"><div className="text-xs font-bold text-[#3b3655]">Your team email</div><div className="mt-1 break-all text-[11px] text-[#77718f]">{overview.platformEmail}</div><p className="mt-1 text-[10px] leading-4 text-[#9690a4]">Choose whether creators can find this address on the Business brand. Existing conversations stay in the inbox if you hide it.</p></div><VisibilityToggle visible={overview.membership.showEmailToCreators === true} onClick={() => void setTeamContactVisibility(overview.membership.userId, !overview.membership.showEmailToCreators)} disabled={Boolean(busyId)} /></div>}
        <div className="mt-4 space-y-3">
          {draft.contacts.length === 0 && teamContacts.length === 0 && <p className="rounded-2xl border border-dashed border-[#e5dfed] bg-[#fcfbfe] px-4 py-5 text-center text-xs text-[#9690a4]">No additional WeCollab contacts added yet.</p>}
          {draft.contacts.map((contact, index) => <div key={contact.id || index} className="rounded-2xl border border-[#eeeaf5] bg-[#fdfcff] p-4"><div className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]"><FormInput label="Name" value={contact.name} onChange={(value) => updateContact(index, "name", value)} disabled={!canEditProfile} required /><FormInput label="Email" icon={<Mail size={14} />} type="email" value={contact.email} onChange={(value) => updateContact(index, "email", value)} disabled={!canEditProfile} required /><div className="flex items-center gap-2"><span className="rounded-full bg-amber-50 px-2.5 py-1.5 text-[9px] font-bold text-amber-800">PRO</span><VisibilityToggle visible={contact.visible !== false} onClick={() => setField("contacts", draft.contacts.map((item, itemIndex) => itemIndex === index ? { ...item, visible: item.visible === false } : item))} disabled={!canEditProfile} compact /><button type="button" disabled={!canEditProfile} onClick={() => setField("contacts", draft.contacts.filter((_, itemIndex) => itemIndex !== index))} aria-label="Remove contact" title="Remove contact" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#eeeaf5] text-[#a47a8e] hover:bg-red-50 disabled:hidden"><Trash2 size={14} /></button></div></div></div>)}
          {teamContacts.map((member) => <div key={member.userId} className="rounded-2xl border border-[#eeeaf5] bg-[#fdfcff] p-4"><div className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]"><FormInput label="Name · Team account" value={member.name} onChange={() => {}} disabled /><FormInput label="Email · Team account" icon={<Mail size={14} />} type="email" value={member.platformEmail} onChange={() => {}} disabled /><div className="flex items-center justify-end gap-2"><span className="rounded-full bg-amber-50 px-2.5 py-1.5 text-[9px] font-bold text-amber-800">PRO</span><VisibilityToggle visible={member.showEmailToCreators} onClick={() => void setTeamContactVisibility(member.userId, !member.showEmailToCreators)} disabled={!(canManageTeam && canManageCreatorVisibility) || Boolean(busyId)} compact /></div></div></div>)}
        </div>
      </section>

      {canEditProfile && <div className="flex justify-end"><button type="submit" disabled={saving} className="inline-flex h-11 items-center gap-2 rounded-full gradient-brand px-6 text-sm font-bold text-white shadow-md disabled:opacity-55">{saving ? "Saving…" : <><Save size={15} /> Save business profile</>}</button></div>}
    </form>
    {previewOpen && <BusinessBrandPreviewModal brand={previewBrand} onClose={() => setPreviewOpen(false)} />}
    {bannerManagerOpen && <BusinessBannerManagerModal
      businessName={draft.name}
      cardBannerUrl={draft.cardBannerUrl}
      cardFallbackUrl={draft.profileBannerUrl || draft.bannerUrl}
      profileBannerUrl={draft.profileBannerUrl || draft.bannerUrl}
      cardUploading={cardBannerUploading}
      profileUploading={profileBannerUploading}
      notice={notice}
      error={error}
      onUploadCard={(file) => void uploadCardBanner(file)}
      onUploadProfile={(file) => void uploadProfileBanner(file)}
      onClose={() => setBannerManagerOpen(false)}
    />}
  </section>
}

function FormInput({ label, value, onChange, placeholder = "", disabled = false, required = false, type = "text", icon }: {
  label: string; value: string; onChange: (value: string) => void; placeholder?: string; disabled?: boolean; required?: boolean; type?: string; icon?: React.ReactNode
}) {
  return <label className="block min-w-0"><span className="mb-1.5 block text-[10px] font-extrabold uppercase tracking-wide text-[#746d84]">{label}</span><span className="relative block">{icon && <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[#aaa4b8]">{icon}</span>}<input type={type} value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} disabled={disabled} required={required} className={`h-10 w-full rounded-xl border border-[#e7e2ef] bg-white pr-3 text-xs text-[#302b4e] outline-none focus:border-[#8e80bf] disabled:bg-[#faf9fc] disabled:text-[#77718f] ${icon ? "pl-9" : "pl-3"}`} /></span></label>
}

function VisibilityToggle({ visible, onClick, disabled = false, compact = false }: { visible: boolean; onClick: () => void; disabled?: boolean; compact?: boolean }) {
  const Icon = visible ? Eye : EyeOff
  const action = visible ? "Hide from creators" : "Show to creators"
  return <button type="button" onClick={onClick} disabled={disabled} aria-pressed={visible} aria-label={action} title={action} className={`inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl border transition disabled:cursor-not-allowed disabled:opacity-50 ${visible ? "border-[#e7e2ef] text-[#72669b] hover:bg-[#f7f4fc]" : "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100"} ${compact ? "w-9" : "px-2.5 text-[10px] font-bold"}`}><Icon size={14} />{!compact && (visible ? "Visible to creators" : "Hidden from creators")}</button>
}
