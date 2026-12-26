import { useEffect, useState, type FormEvent } from "react"
import BusinessSelect from "../../components/business/BusinessSelect"
import Portal from "../../components/Portal"
import { Building2, Eye, EyeOff, Mail, MapPin, Plus, Save, Trash2, UsersRound } from "lucide-react"
import { useBusinessWorkspace } from "../../components/business/BusinessLayout"
import { useBusinessBrandHeaderDraft } from "../../components/business/BusinessBrandSections"
import { BRAND_DESCRIPTION_MAX_LENGTH } from "../../lib/brandDescription"
import {
  updateBusinessWorkspace,
  BUSINESS_CATEGORIES,
  updateBusinessMemberCreatorVisibility,
  getBusinessTeamContacts,
  type BusinessTeamContact,
  type BusinessWorkspaceOverview,
} from "../../lib/api"

type ProfileDraft = BusinessWorkspaceOverview["workspace"]
export default function BusinessProfile() {
  const { overview, refresh, setOverview } = useBusinessWorkspace()
  const registerHeaderDraft = useBusinessBrandHeaderDraft()
  const [draft, setDraft] = useState<ProfileDraft>(overview.workspace)
  const [saving, setSaving] = useState(false)
  const [directorySaving, setDirectorySaving] = useState(false)
  const [notice, setNotice] = useState("")
  const [error, setError] = useState("")
  const [busyId, setBusyId] = useState("")
  const [teamContacts, setTeamContacts] = useState<BusinessTeamContact[]>([])
  const [addContactOpen, setAddContactOpen] = useState(false)

  const isAdmin = overview.membership.role === "owner" || overview.membership.role === "admin"
  const canEditProfile = isAdmin || overview.membership.permissions.canEditBusinessProfile
  const canManageTeam = isAdmin || overview.membership.permissions.canManageTeam
  const canManageCreatorVisibility = isAdmin || overview.membership.permissions.canManageCreatorVisibility
  const sharedWorkspaceMailbox = overview.mailboxes.find((mailbox) => mailbox.mailboxType === "workspace" && mailbox.isActive)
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
  useEffect(() => {
    registerHeaderDraft(draft)
  }, [registerHeaderDraft, draft])
  useEffect(() => () => registerHeaderDraft(null), [registerHeaderDraft])

  useEffect(() => {
    setDraft((current) => ({
      ...current,
      logoUrl: overview.workspace.logoUrl,
      bannerUrl: overview.workspace.bannerUrl,
      profileBannerUrl: overview.workspace.profileBannerUrl,
      cardBannerUrl: overview.workspace.cardBannerUrl,
    }))
  }, [overview.workspace.logoUrl, overview.workspace.bannerUrl, overview.workspace.profileBannerUrl, overview.workspace.cardBannerUrl])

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
    const primaryCategory = draft.categories?.[0] || draft.category
    if (!BUSINESS_CATEGORIES.includes(primaryCategory as typeof BUSINESS_CATEGORIES[number])) {
      setError("Choose a primary Business category before saving.")
      return
    }
    if (draft.description.trim().length > BRAND_DESCRIPTION_MAX_LENGTH) {
      setError(`Description must be ${BRAND_DESCRIPTION_MAX_LENGTH} characters or fewer.`)
      return
    }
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

  if (!canEditProfile) return null

  return <section className="min-h-full">
    <section className="flex flex-wrap items-center gap-4 rounded-3xl border border-[#ece7f2] bg-white p-4 shadow-sm sm:px-5">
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
      <section id="business-details" className="scroll-mt-6 rounded-3xl border border-[#ece7f2] bg-white p-5 sm:p-7">
        <div><div className="flex items-center gap-2 text-sm font-extrabold text-[#302b4e]"><Building2 size={17} className="text-[#7b6ca8]" /> Business details</div><p className="mt-1 text-xs leading-5 text-[#89839a]">Your profile appears in the Creator Brands directory. The square logo is used as the brand avatar; the banner is the profile cover.</p></div>
        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <FormInput label="Business name" value={draft.name} onChange={(value) => setField("name", value)} disabled={!canEditProfile} required />
          <div className="min-w-0 md:col-span-2">
            <div className="mb-1.5 text-[10px] font-extrabold uppercase tracking-wide text-[#746d84]">Categories</div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block min-w-0">
                <span className="sr-only">Required category</span>
                <BusinessSelect
                  value={draft.categories?.[0] || (BUSINESS_CATEGORIES.includes(draft.category as typeof BUSINESS_CATEGORIES[number]) ? draft.category : "")}
                  onChange={(event) => {
                    const first = event.target.value
                    const second = draft.categories?.[1]
                    setField("categories", second && second !== first ? [first, second] : [first])
                  }}
                  disabled={!canEditProfile}
                  required
                  className="h-10 w-full rounded-xl border border-[#e7e2ef] bg-white px-3 text-xs text-[#302b4e] outline-none focus:border-[#8e80bf] disabled:bg-[#faf9fc]"
                >
                  <option value="" disabled>Select a category</option>
                  {BUSINESS_CATEGORIES.map((category) => <option key={category} value={category} disabled={draft.categories?.[1] === category}>{category}</option>)}
                </BusinessSelect>
              </label>
              <label className="block min-w-0">
                <span className="sr-only">Optional second category</span>
                <BusinessSelect
                  value={draft.categories?.[1] || ""}
                  onChange={(event) => {
                    const first = draft.categories?.[0] || (BUSINESS_CATEGORIES.includes(draft.category as typeof BUSINESS_CATEGORIES[number]) ? draft.category : "")
                    setField("categories", event.target.value && first ? [first, event.target.value] : first ? [first] : [])
                  }}
                  disabled={!canEditProfile}
                  className="h-10 w-full rounded-xl border border-[#e7e2ef] bg-white px-3 text-xs text-[#302b4e] outline-none focus:border-[#8e80bf] disabled:bg-[#faf9fc]"
                >
                  <option value="">No second category · optional</option>
                  {BUSINESS_CATEGORIES.map((category) => <option key={category} value={category} disabled={(draft.categories?.[0] || draft.category) === category}>{category}</option>)}
                </BusinessSelect>
              </label>
            </div>
            <p className="mt-1.5 text-[10px] text-[#89839a]">Choose one category; a second distinct category is optional.</p>
          </div>
          <FormInput label="Website" value={draft.website} onChange={(value) => setField("website", value)} disabled={!canEditProfile} placeholder="https://yourbrand.com" />
          <div className="min-w-0"><FormInput label="Business contact email · Pro" icon={<Mail size={14} />} type="email" value={draft.contactEmail} onChange={(value) => setField("contactEmail", value)} disabled={!canEditProfile} required /><div className="mt-1.5 flex justify-end"><VisibilityToggle visible={draft.contactEmailVisible !== false} onClick={() => setField("contactEmailVisible", draft.contactEmailVisible === false)} disabled={!canEditProfile} /></div></div>
          <label className="block md:col-span-2"><span className="mb-1.5 block text-[10px] font-extrabold uppercase tracking-wide text-[#746d84]">Description</span><textarea value={draft.description} onChange={(event) => setField("description", event.target.value)} disabled={!canEditProfile} maxLength={BRAND_DESCRIPTION_MAX_LENGTH} rows={4} placeholder="Tell creators about your business and the partnerships you are looking for." className="w-full resize-y rounded-2xl border border-[#e7e2ef] px-4 py-3 text-sm text-[#302b4e] outline-none focus:border-[#8e80bf] disabled:bg-[#faf9fc]" /><span className="mt-1.5 flex justify-between gap-3 text-[10px] text-[#89839a]"><span>Maximum {BRAND_DESCRIPTION_MAX_LENGTH} characters · about two short paragraphs.</span><span className="shrink-0">{draft.description.length}/{BRAND_DESCRIPTION_MAX_LENGTH}</span></span></label>
          <FormInput label="Tags (comma separated, up to 5)" value={draft.tags.join(", ")} onChange={(value) => setField("tags", [...new Set(value.split(",").map((tag) => tag.trim()).filter(Boolean))].slice(0, 5))} disabled={!canEditProfile} placeholder="Skincare, Clean beauty" />
          <div className="grid grid-cols-2 gap-3"><FormInput label="City" icon={<MapPin size={14} />} value={draft.city} onChange={(value) => setField("city", value)} disabled={!canEditProfile} /><FormInput label="Country" value={draft.country} onChange={(value) => setField("country", value)} disabled={!canEditProfile} /></div>
        </div>
      </section>

      <section className="rounded-3xl border border-[#ece7f2] bg-white p-5 sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><div className="flex items-center gap-2 text-sm font-extrabold text-[#302b4e]"><UsersRound size={17} className="text-[#7b6ca8]" /> WeCollab contacts</div><p className="mt-1 max-w-2xl text-xs leading-5 text-[#89839a]">Only the shared Business address is a Free contact. All other addresses, including team account emails and additional contacts, are Pro.</p></div>{canEditProfile && <button type="button" onClick={() => setAddContactOpen(true)} className="inline-flex h-9 items-center gap-1.5 rounded-full gradient-brand px-4 text-xs font-bold text-white shadow-sm hover:opacity-90"><Plus size={14} /> Add contact</button>}</div>
        <div className="mt-4 space-y-3">
          {sharedWorkspaceMailbox && <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#dcd2ec] bg-gradient-to-r from-[#faf8fd] to-[#f5f1fb] p-4"><div className="flex min-w-0 items-center gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white text-[#715d9b] shadow-sm"><Mail size={17} /></span><div className="min-w-0"><div className="text-[9px] font-extrabold uppercase tracking-wide text-[#89839a]">Business Contact</div><div className="mt-1 text-xs font-bold text-[#3b3655]">WeCollab Business Email</div><div className="mt-0.5 break-all text-[10px] text-[#6b6478]">{sharedWorkspaceMailbox.address}</div></div></div><div className="flex shrink-0 items-center gap-2"><span className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#ded8e8] bg-[#f4f2f7] text-[#aaa4b2]" title="Always visible" aria-label="Always visible"><Eye size={14} /></span><span className="rounded-full bg-[#e9e2f4] px-3 py-1.5 text-[9px] font-extrabold tracking-wide text-[#655393]">FREE</span></div></div>}
          {!canManageTeam && canManageCreatorVisibility && overview.platformEmail && <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#e8e2f2] bg-[#faf8fd] p-4"><div className="min-w-0"><div className="text-xs font-bold text-[#3b3655]">Your team email</div><div className="mt-1 break-all text-[11px] text-[#77718f]">{overview.platformEmail}</div><p className="mt-1 text-[10px] leading-4 text-[#9690a4]">Choose whether creators can find this address on the Business brand. Existing conversations stay in the inbox if you hide it.</p></div><VisibilityToggle visible={overview.membership.showEmailToCreators === true} onClick={() => void setTeamContactVisibility(overview.membership.userId, !overview.membership.showEmailToCreators)} disabled={Boolean(busyId)} /></div>}
          {draft.contacts.length === 0 && teamContacts.length === 0 && !sharedWorkspaceMailbox && <p className="rounded-2xl border border-dashed border-[#e5dfed] bg-[#fcfbfe] px-4 py-5 text-center text-xs text-[#9690a4]">No additional WeCollab contacts added yet.</p>}
          {draft.contacts.map((contact, index) => <div key={contact.id || index} className="rounded-2xl border border-[#eeeaf5] bg-[#fdfcff] p-4"><div className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]"><FormInput label="Name" value={contact.name} onChange={(value) => updateContact(index, "name", value)} disabled={!canEditProfile} required /><FormInput label="Email" icon={<Mail size={14} />} type="email" value={contact.email} onChange={(value) => updateContact(index, "email", value)} disabled={!canEditProfile} required /><div className="flex items-center gap-2"><span className="rounded-full bg-amber-50 px-2.5 py-1.5 text-[9px] font-bold text-amber-800">PRO</span><VisibilityToggle visible={contact.visible !== false} onClick={() => setField("contacts", draft.contacts.map((item, itemIndex) => itemIndex === index ? { ...item, visible: item.visible === false } : item))} disabled={!canEditProfile} compact /><button type="button" disabled={!canEditProfile} onClick={() => setField("contacts", draft.contacts.filter((_, itemIndex) => itemIndex !== index))} aria-label="Remove contact" title="Remove contact" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#eeeaf5] text-[#a47a8e] hover:bg-red-50 disabled:hidden"><Trash2 size={14} /></button></div></div></div>)}
          {teamContacts.map((member) => <div key={member.userId} className="rounded-2xl border border-[#eeeaf5] bg-[#fdfcff] p-4"><div className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]"><FormInput label="Name · Team account" value={member.name} onChange={() => {}} disabled /><FormInput label="Email · Team account" icon={<Mail size={14} />} type="email" value={member.platformEmail} onChange={() => {}} disabled /><div className="flex items-center justify-end gap-2"><span className="rounded-full bg-amber-50 px-2.5 py-1.5 text-[9px] font-bold text-amber-800">PRO</span><VisibilityToggle visible={member.showEmailToCreators} onClick={() => void setTeamContactVisibility(member.userId, !member.showEmailToCreators)} disabled={!(canManageTeam && canManageCreatorVisibility) || Boolean(busyId)} compact /></div></div></div>)}
        </div>
      </section>

      {canEditProfile && <div className="flex justify-end"><button type="submit" disabled={saving} className="inline-flex h-11 items-center gap-2 rounded-full gradient-brand px-6 text-sm font-bold text-white shadow-md disabled:opacity-55">{saving ? "Saving…" : <><Save size={15} /> Save business profile</>}</button></div>}
    </form>
    {addContactOpen && <AddContactDialog onClose={() => setAddContactOpen(false)} onAdd={(name, email) => { setField("contacts", [...draft.contacts, { id: `new-${Date.now()}`, name, email, visible: true }]); setNotice("Contact added to the profile. Save the Business profile to publish it."); setError(""); setAddContactOpen(false) }} />}
  </section>
}

function AddContactDialog({ onClose, onAdd }: { onClose: () => void; onAdd: (name: string, email: string) => void }) {
  const [name, setName] = useState("")
  const [email, setEmail] = useState("")
  return <Portal><div className="fixed inset-0 z-[1400] flex items-center justify-center bg-[#211b2b]/45 p-4 backdrop-blur-[2px]" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
    <section role="dialog" aria-modal="true" aria-labelledby="business-add-contact-title" className="w-full max-w-md overflow-hidden rounded-3xl border border-[#e8e2ee] bg-white shadow-2xl">
      <header className="flex items-start justify-between gap-3 border-b border-[#f0edf4] px-5 py-4"><div><div className="flex items-center gap-2"><span className="grid h-8 w-8 place-items-center rounded-xl bg-[#f2edfa] text-[#715d9b]"><Mail size={15} /></span><h2 id="business-add-contact-title" className="text-sm font-extrabold text-[#302b4e]">Add a Business contact</h2></div><p className="mt-2 text-[10px] leading-4 text-[#89839a]">Add another public contact address for creators. The permanent Business contact stays first and always visible.</p></div><button type="button" onClick={onClose} aria-label="Close" className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-[#e7e1ec] text-[#766d83] hover:bg-[#faf8fc]"><span aria-hidden="true">×</span></button></header>
      <form onSubmit={(event) => { event.preventDefault(); if (name.trim() && email.trim()) onAdd(name.trim(), email.trim().toLowerCase()) }} className="space-y-4 p-5">
        <FormInput label="Contact name" value={name} onChange={setName} placeholder="Partnerships team" required />
        <FormInput label="Email address" icon={<Mail size={14} />} type="email" value={email} onChange={setEmail} placeholder="partnerships@example.com" required />
        <div className="rounded-xl border border-[#f0e7d8] bg-[#fffaf2] px-3 py-2.5 text-[10px] leading-4 text-[#80673d]"><strong className="mr-1">Pro contact</strong>All additional addresses are Pro. Only the permanent shared Business address is Free.</div>
        <div className="flex justify-end gap-2 border-t border-[#f0edf4] pt-4"><button type="button" onClick={onClose} className="h-9 rounded-full border border-[#e5dfec] px-4 text-[10px] font-bold text-[#665d74]">Cancel</button><button disabled={!name.trim() || !email.trim()} className="inline-flex h-9 items-center gap-2 rounded-full gradient-brand px-4 text-[10px] font-bold text-white disabled:opacity-50"><Plus size={13} /> Add to contacts</button></div>
      </form>
    </section>
  </div></Portal>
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
