import { useEffect, useState, type FormEvent } from "react"
import { Building2, Eye, EyeOff, ImagePlus, Mail, MapPin, Plus, Save, Settings2, Trash2, UsersRound } from "lucide-react"
import { useBusinessWorkspace } from "../../components/business/BusinessLayout"
import BusinessBrandPreviewModal from "../../components/business/BusinessBrandPreviewModal"
import {
  createBusinessMailbox,
  deleteBusinessMailbox,
  updateBusinessWorkspace,
  toPublicUrl,
  uploadBusinessWorkspaceLogo,
  uploadBusinessWorkspaceBanner,
  BUSINESS_CATEGORIES,
  updateBusinessMemberCreatorVisibility,
  type BusinessWorkspaceOverview,
} from "../../lib/api"

type ProfileDraft = BusinessWorkspaceOverview["workspace"]
type Tab = "profile" | "settings"
export default function BusinessProfile() {
  const { overview, refresh, setOverview } = useBusinessWorkspace()
  const [tab, setTab] = useState<Tab>("profile")
  const [draft, setDraft] = useState<ProfileDraft>(overview.workspace)
  const [saving, setSaving] = useState(false)
  const [bannerUploading, setBannerUploading] = useState(false)
  const [logoUploading, setLogoUploading] = useState(false)
  const [notice, setNotice] = useState("")
  const [error, setError] = useState("")
  const [aliasLocalPart, setAliasLocalPart] = useState("")
  const [aliasName, setAliasName] = useState("")
  const [busyId, setBusyId] = useState("")
  const [previewOpen, setPreviewOpen] = useState(false)

  useEffect(() => setDraft(overview.workspace), [overview.workspace])
  const canManage = overview.membership.role === "owner" || overview.membership.role === "admin"
  const teamContacts = canManage
    ? overview.team.filter((member) => member.role !== "owner" && Boolean(member.platformEmail))
    : []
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
    bannerUrl: draft.bannerUrl,
    isWeCollabBusinessBrand: true,
  }

  function setField<K extends keyof ProfileDraft>(key: K, value: ProfileDraft[K]) {
    setDraft((current) => ({ ...current, [key]: value }))
  }

  async function saveProfile(event: FormEvent) {
    event.preventDefault()
    if (!canManage || saving) return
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

  async function uploadBanner(file?: File) {
    if (!file || !canManage || bannerUploading) return
    if (!/^image\/(png|jpe?g|webp|gif)$/i.test(file.type)) {
      setError("Use a PNG, JPG, WEBP or GIF image.")
      return
    }
    if (file.size > 5 * 1024 * 1024) {
      setError("The banner must be 5 MB or smaller.")
      return
    }
    setBannerUploading(true); setError(""); setNotice("")
    try {
      const result = await uploadBusinessWorkspaceBanner(file)
      setField("bannerUrl", result.bannerUrl)
      setNotice("Business banner uploaded.")
    } catch (cause: any) {
      setError(String(cause?.message || "Could not upload business banner."))
    } finally { setBannerUploading(false) }
  }

  async function uploadLogo(file?: File) {
    if (!file || !canManage || logoUploading) return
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

  async function addMailbox(event: FormEvent) {
    event.preventDefault()
    if (!canManage || busyId) return
    setBusyId("mailbox"); setError(""); setNotice("")
    try {
      await createBusinessMailbox({ localPart: aliasLocalPart.trim().toLowerCase(), displayName: aliasName.trim() || overview.workspace.name })
      await refresh()
      setAliasLocalPart(""); setAliasName(""); setNotice("Business address added.")
    } catch (cause: any) { setError(String(cause?.message || "Could not add business address.")) }
    finally { setBusyId("") }
  }

  async function archiveMailbox(id: string) {
    if (!canManage || busyId) return
    setBusyId(id); setError(""); setNotice("")
    try { await deleteBusinessMailbox(id); await refresh(); setNotice("Business address removed from this workspace.") }
    catch (cause: any) { setError(String(cause?.message || "Could not remove business address.")) }
    finally { setBusyId("") }
  }

  function updateContact(index: number, key: "name" | "email", value: string) {
    const contacts = [...draft.contacts]
    contacts[index] = { ...contacts[index], [key]: value }
    setField("contacts", contacts)
  }

  async function setTeamContactVisibility(userId: string, visible: boolean) {
    if (!canManage || busyId) return
    setBusyId(userId); setError(""); setNotice("")
    try {
      await updateBusinessMemberCreatorVisibility(userId, visible)
      await refresh()
      setNotice(visible ? "Team email is now visible in the Creator Brands directory." : "Team email is hidden from new creators.")
    } catch (cause: any) {
      setError(String(cause?.message || "Could not update team email visibility."))
    } finally { setBusyId("") }
  }

  return <section className="mx-auto min-h-full max-w-7xl px-4 py-5 sm:px-7 sm:py-8 lg:px-10">
    <section className="relative mt-2 overflow-hidden rounded-3xl border border-[#6f6aa1]/35 bg-white shadow-[0_16px_45px_rgba(47,43,84,0.10)] sm:mt-4">
      <div className="relative h-32 overflow-hidden bg-gradient-to-r from-[#2f2b54] via-[#6f6aa1] to-[#bf2d99] sm:h-40" style={draft.bannerUrl ? { backgroundImage: `linear-gradient(90deg, rgba(31,27,57,.35), rgba(31,27,57,.08)), url("${toPublicUrl(draft.bannerUrl)}")`, backgroundPosition: "center", backgroundSize: "cover" } : undefined}>
        {!draft.bannerUrl && <><div className="absolute -right-12 -top-24 h-64 w-64 rounded-full border border-white/20" /><div className="absolute right-20 -top-28 h-64 w-64 rounded-full border border-white/15" /><div className="absolute inset-0 bg-gradient-to-r from-[#2f2b54]/35 via-transparent to-[#bf2d99]/25" /></>}
        <label className={`absolute right-3 top-3 z-10 inline-flex h-10 cursor-pointer items-center gap-2 rounded-full border border-white/50 bg-[#211b35]/75 px-3 text-white shadow-md backdrop-blur transition hover:scale-[1.02] hover:bg-[#211b35]/90 focus-within:ring-2 focus-within:ring-white ${!canManage || bannerUploading ? "pointer-events-none opacity-60" : ""}`} title="Upload business banner">
          <ImagePlus size={15} />
          <span className="text-[10px] font-extrabold">{bannerUploading ? "Uploading…" : draft.bannerUrl ? "Change banner" : "Upload banner"}</span>
          <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" disabled={!canManage || bannerUploading} onChange={(event) => { void uploadBanner(event.target.files?.[0]); event.currentTarget.value = "" }} className="sr-only" />
        </label>
      </div>
      <div className="px-4 pb-5 pt-4 sm:px-6 sm:pb-6 lg:px-7">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex min-w-0 flex-1 items-end gap-4">
            <div className="relative -mt-11 h-[76px] w-[76px] shrink-0 rounded-full border-4 border-white bg-white shadow-md sm:h-[84px] sm:w-[84px]">
              <span className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-gradient-to-br from-[#f3effb] to-[#e7dff4] text-[#75689f]">{draft.logoUrl ? <img src={toPublicUrl(draft.logoUrl)} alt={`${draft.name || "Business"} logo`} className="h-full w-full object-cover" /> : <Building2 size={29} />}</span>
              {canManage && <label title="Upload business logo" className={`absolute bottom-0 right-0 flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border-2 border-white gradient-brand text-white shadow-sm ${logoUploading ? "pointer-events-none opacity-60" : "hover:scale-105"}`}><ImagePlus size={13} /><input type="file" accept="image/png,image/jpeg,image/webp" disabled={logoUploading} onChange={(event) => { void uploadLogo(event.target.files?.[0]); event.currentTarget.value = "" }} className="sr-only" /></label>}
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

    <nav aria-label="Business profile sections" className="mt-4 flex items-center overflow-x-auto rounded-2xl border border-[#e6e8ec] bg-white p-1">
      <BusinessTabButton active={tab === "profile"} onClick={() => setTab("profile")} icon={<Building2 size={14} />}>Profile</BusinessTabButton>
      <BusinessTabButton active={tab === "settings"} onClick={() => setTab("settings")} icon={<Settings2 size={14} />}>Settings</BusinessTabButton>
    </nav>

    {notice && <div role="status" className="mt-4 rounded-xl border border-emerald-100 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">{notice}</div>}{error && <div role="alert" className="mt-4 rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700">{error}</div>}

    {tab === "profile" ? <form onSubmit={saveProfile} className="mt-4 space-y-5">
      <section className="rounded-3xl border border-[#ece7f2] bg-white p-5 sm:p-7">
        <div className="flex items-center gap-2 text-sm font-extrabold text-[#302b4e]"><Building2 size={17} className="text-[#7b6ca8]" /> Business details</div>
        <p className="mt-1 text-xs leading-5 text-[#89839a]">Your profile appears in the Creator Brands directory. The square logo is used as the brand avatar; the banner is the profile cover.</p>
        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <FormInput label="Business name" value={draft.name} onChange={(value) => setField("name", value)} disabled={!canManage} required />
          <div className="min-w-0 md:col-span-2"><div className="mb-1.5 text-[10px] font-extrabold uppercase tracking-wide text-[#746d84]">Categories · choose 2</div><div className="grid gap-3 sm:grid-cols-2"><label className="block min-w-0"><span className="sr-only">First category</span><select value={draft.categories?.[0] || (BUSINESS_CATEGORIES.includes(draft.category as typeof BUSINESS_CATEGORIES[number]) ? draft.category : "")} onChange={(event) => setField("categories", [event.target.value, ...(draft.categories?.slice(1) || [])])} disabled={!canManage} required className="h-10 w-full rounded-xl border border-[#e7e2ef] bg-white px-3 text-xs text-[#302b4e] outline-none focus:border-[#8e80bf] disabled:bg-[#faf9fc]"><option value="" disabled>Select a category</option>{BUSINESS_CATEGORIES.map((category) => <option key={category} value={category} disabled={draft.categories?.[1] === category}>{category}</option>)}</select></label><label className="block min-w-0"><span className="sr-only">Second category</span><select value={draft.categories?.[1] || ""} onChange={(event) => setField("categories", [draft.categories?.[0] || (BUSINESS_CATEGORIES.includes(draft.category as typeof BUSINESS_CATEGORIES[number]) ? draft.category : "Other"), event.target.value])} disabled={!canManage} required className="h-10 w-full rounded-xl border border-[#e7e2ef] bg-white px-3 text-xs text-[#302b4e] outline-none focus:border-[#8e80bf] disabled:bg-[#faf9fc]"><option value="" disabled>Select a second category</option>{BUSINESS_CATEGORIES.map((category) => <option key={category} value={category} disabled={(draft.categories?.[0] || draft.category) === category}>{category}</option>)}</select></label></div><p className="mt-1.5 text-[10px] text-[#89839a]">Choose two distinct categories, like Creator Brands.</p></div>
          <FormInput label="Website" value={draft.website} onChange={(value) => setField("website", value)} disabled={!canManage} placeholder="https://yourbrand.com" />
          <div className="min-w-0"><FormInput label="WeCollab contact email · Free" icon={<Mail size={14} />} type="email" value={draft.contactEmail} onChange={(value) => setField("contactEmail", value)} disabled={!canManage} required /><div className="mt-1.5 flex justify-end"><VisibilityToggle visible={draft.contactEmailVisible !== false} onClick={() => setField("contactEmailVisible", draft.contactEmailVisible === false)} disabled={!canManage} /></div></div>
          <label className="block md:col-span-2"><span className="mb-1.5 block text-[10px] font-extrabold uppercase tracking-wide text-[#746d84]">Description</span><textarea value={draft.description} onChange={(event) => setField("description", event.target.value)} disabled={!canManage} rows={4} placeholder="Tell creators about your business and the partnerships you are looking for." className="w-full resize-y rounded-2xl border border-[#e7e2ef] px-4 py-3 text-sm text-[#302b4e] outline-none focus:border-[#8e80bf] disabled:bg-[#faf9fc]" /></label>
          <FormInput label="Tags (comma separated, up to 5)" value={draft.tags.join(", ")} onChange={(value) => setField("tags", [...new Set(value.split(",").map((tag) => tag.trim()).filter(Boolean))].slice(0, 5))} disabled={!canManage} placeholder="Skincare, Clean beauty" />
          <div className="grid grid-cols-2 gap-3"><FormInput label="City" icon={<MapPin size={14} />} value={draft.city} onChange={(value) => setField("city", value)} disabled={!canManage} /><FormInput label="Country" value={draft.country} onChange={(value) => setField("country", value)} disabled={!canManage} /></div>
        </div>
      </section>

      <section className="rounded-3xl border border-[#ece7f2] bg-white p-5 sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><div className="flex items-center gap-2 text-sm font-extrabold text-[#302b4e]"><UsersRound size={17} className="text-[#7b6ca8]" /> WeCollab contacts</div><p className="mt-1 max-w-2xl text-xs leading-5 text-[#89839a]">The Free address and optional Pro addresses appear in the Creator Brands directory when visible. Hiding an address stops new creators from finding it; existing conversations stay in the inbox. Team email visibility is shared with the Team page.</p></div>{canManage && <button type="button" onClick={() => setField("contacts", [...draft.contacts, { id: `new-${Date.now()}`, name: "", email: "", visible: true }])} className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#e4ddef] px-3 text-xs font-bold text-[#655393] hover:bg-[#faf8ff]"><Plus size={14} /> Add Pro contact</button>}</div>
        <div className="mt-4 space-y-3">
          {draft.contacts.length === 0 && teamContacts.length === 0 && <p className="rounded-2xl border border-dashed border-[#e5dfed] bg-[#fcfbfe] px-4 py-5 text-center text-xs text-[#9690a4]">No additional WeCollab contacts added yet.</p>}
          {draft.contacts.map((contact, index) => <div key={contact.id || index} className="rounded-2xl border border-[#eeeaf5] bg-[#fdfcff] p-4"><div className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]"><FormInput label="Name" value={contact.name} onChange={(value) => updateContact(index, "name", value)} disabled={!canManage} required /><FormInput label="Email" icon={<Mail size={14} />} type="email" value={contact.email} onChange={(value) => updateContact(index, "email", value)} disabled={!canManage} required /><div className="flex items-center gap-2"><span className="rounded-full bg-amber-50 px-2.5 py-1.5 text-[9px] font-bold text-amber-800">PRO</span><VisibilityToggle visible={contact.visible !== false} onClick={() => setField("contacts", draft.contacts.map((item, itemIndex) => itemIndex === index ? { ...item, visible: item.visible === false } : item))} disabled={!canManage} compact /><button type="button" disabled={!canManage} onClick={() => setField("contacts", draft.contacts.filter((_, itemIndex) => itemIndex !== index))} aria-label="Remove contact" title="Remove contact" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#eeeaf5] text-[#a47a8e] hover:bg-red-50 disabled:hidden"><Trash2 size={14} /></button></div></div></div>)}
          {teamContacts.map((member) => <div key={member.userId} className="rounded-2xl border border-[#eeeaf5] bg-[#fdfcff] p-4"><div className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]"><FormInput label="Name · Team account" value={member.name} onChange={() => {}} disabled /><FormInput label="Email · Team account" icon={<Mail size={14} />} type="email" value={member.platformEmail} onChange={() => {}} disabled /><div className="flex items-center justify-end gap-2"><span className="rounded-full bg-amber-50 px-2.5 py-1.5 text-[9px] font-bold text-amber-800">PRO</span><VisibilityToggle visible={member.showEmailToCreators} onClick={() => void setTeamContactVisibility(member.userId, !member.showEmailToCreators)} disabled={!canManage || Boolean(busyId)} compact /></div></div></div>)}
        </div>
      </section>

      {canManage && <div className="flex justify-end"><button type="submit" disabled={saving} className="inline-flex h-11 items-center gap-2 rounded-full gradient-brand px-6 text-sm font-bold text-white shadow-md disabled:opacity-55">{saving ? "Saving…" : <><Save size={15} /> Save business profile</>}</button></div>}
    </form> : <div className="mt-4 space-y-5">
      <section className="rounded-3xl border border-[#ece7f2] bg-white p-5 sm:p-7"><div className="flex items-start justify-between gap-4"><div><div className="flex items-center gap-2 text-sm font-extrabold text-[#302b4e]"><Mail size={17} className="text-[#7b6ca8]" /> Business email addresses</div><p className="mt-1 max-w-2xl text-xs leading-5 text-[#89839a]">The primary address uses your WeCollably username. Additional addresses are shared by this workspace and route replies into its inbox.</p></div></div><div className="mt-4 space-y-2">{overview.mailboxes.map((mailbox) => <div key={mailbox.id} className="flex flex-wrap items-center gap-3 rounded-2xl border border-[#eeeaf5] px-4 py-3"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#f4effb] text-[#6d5da2]"><Mail size={16} /></span><div className="min-w-0 flex-1"><div className="truncate text-sm font-bold text-[#3b3655]">{mailbox.address}</div><div className="mt-0.5 text-[10px] text-[#928ba1]">{mailbox.displayName}{mailbox.isPrimary ? " · Primary platform address" : " · Shared business address"}</div></div>{mailbox.isPrimary ? <span className="rounded-full bg-[#f3effb] px-2.5 py-1 text-[9px] font-bold text-[#6c5d9e]">Primary</span> : canManage && <button type="button" disabled={busyId === mailbox.id} onClick={() => void archiveMailbox(mailbox.id)} className="inline-flex h-8 items-center gap-1 rounded-full px-3 text-[10px] font-bold text-[#8d6677] hover:bg-red-50 disabled:opacity-50"><Trash2 size={12} /> Remove</button>}</div>)}</div>{canManage && <form onSubmit={addMailbox} className="mt-5 rounded-2xl bg-[#faf9fc] p-4"><div className="text-[10px] font-extrabold uppercase tracking-wide text-[#746d84]">Create an additional WeCollably address</div><div className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_auto]"><label><span className="mb-1 block text-[9px] font-bold text-[#8b849a]">Address name</span><div className="flex h-10 items-center overflow-hidden rounded-xl border border-[#e7e2ef] bg-white"><input value={aliasLocalPart} onChange={(event) => setAliasLocalPart(event.target.value)} placeholder="first.business" className="h-full min-w-0 flex-1 px-3 text-xs outline-none" required /><span className="shrink-0 border-l border-[#eeeaf5] bg-[#faf9fc] px-2 text-[10px] text-[#8a8497]">@{overview.mailDomain}</span></div></label><label><span className="mb-1 block text-[9px] font-bold text-[#8b849a]">Display name</span><input value={aliasName} onChange={(event) => setAliasName(event.target.value)} placeholder={overview.workspace.name} className="h-10 w-full rounded-xl border border-[#e7e2ef] bg-white px-3 text-xs outline-none focus:border-[#8e80bf]" /></label><button disabled={busyId === "mailbox"} className="self-end rounded-full gradient-brand px-4 py-2.5 text-xs font-bold text-white disabled:opacity-50">{busyId === "mailbox" ? "Adding…" : "Add address"}</button></div></form>}</section>


    </div>}
    {previewOpen && <BusinessBrandPreviewModal brand={previewBrand} onClose={() => setPreviewOpen(false)} />}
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

function BusinessTabButton({ active, onClick, icon, children }: {
  active: boolean
  onClick: () => void
  icon: React.ReactNode
  children: React.ReactNode
}) {
  return <button type="button" onClick={onClick} className={`flex flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-4 py-2.5 text-xs font-bold transition sm:flex-none ${active ? "bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white shadow-sm" : "text-[#64748b] hover:bg-[#f0f2f6] hover:text-[#2f2b54]"}`}>
    {icon}
    {children}
  </button>
}
