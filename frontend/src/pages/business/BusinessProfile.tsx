import { useEffect, useState, type FormEvent } from "react"
import { Building2, Copy, ImagePlus, Mail, MapPin, Plus, Save, Settings2, Trash2, UsersRound } from "lucide-react"
import { useBusinessWorkspace } from "../../components/business/BusinessLayout"
import {
  createBusinessMailbox,
  deleteBusinessMailbox,
  inviteBusinessMember,
  removeBusinessMember,
  revokeBusinessInvitation,
  updateBusinessMemberRole,
  updateBusinessWorkspace,
  toPublicUrl,
  uploadBusinessWorkspaceLogo,
  uploadBusinessWorkspaceBanner,
  type BusinessRole,
  type BusinessWorkspaceOverview,
} from "../../lib/api"

type ProfileDraft = BusinessWorkspaceOverview["workspace"]
type Tab = "profile" | "settings"
const ROLE_OPTIONS: Array<{ value: Exclude<BusinessRole, "owner">; label: string; description: string }> = [
  { value: "admin", label: "Admin", description: "Manage the profile, addresses and team." },
  { value: "sender", label: "Sender", description: "Read, send and reply to business email." },
  { value: "viewer", label: "Viewer", description: "Read the shared inbox and creator directory." },
]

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
  const [inviteEmail, setInviteEmail] = useState("")
  const [inviteRole, setInviteRole] = useState<Exclude<BusinessRole, "owner">>("sender")
  const [inviteLink, setInviteLink] = useState("")
  const [busyId, setBusyId] = useState("")

  useEffect(() => setDraft(overview.workspace), [overview.workspace])
  const canManage = overview.membership.role === "owner" || overview.membership.role === "admin"

  function setField<K extends keyof ProfileDraft>(key: K, value: ProfileDraft[K]) {
    setDraft((current) => ({ ...current, [key]: value }))
  }

  async function saveProfile(event: FormEvent) {
    event.preventDefault()
    if (!canManage || saving) return
    setSaving(true); setError(""); setNotice("")
    try {
      const fresh = await updateBusinessWorkspace({
        name: draft.name, description: draft.description, category: draft.category, tags: draft.tags,
        website: draft.website, contactEmail: draft.contactEmail, contactPhone: draft.contactPhone,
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

  async function addTeamMember(event: FormEvent) {
    event.preventDefault()
    if (!canManage || busyId) return
    setBusyId("invite"); setError(""); setNotice(""); setInviteLink("")
    try {
      const result = await inviteBusinessMember({ email: inviteEmail.trim(), role: inviteRole })
      await refresh()
      setInviteEmail(""); setInviteLink(result.inviteUrl)
      setNotice(result.emailSent ? "Invitation sent. Share the link with your teammate if needed." : "Invitation created, but the email could not be sent. Copy and share the link below.")
    } catch (cause: any) { setError(String(cause?.message || "Could not invite teammate.")) }
    finally { setBusyId("") }
  }

  async function changeRole(userId: string, role: Exclude<BusinessRole, "owner">) {
    setBusyId(userId); setError("")
    try { await updateBusinessMemberRole(userId, role); await refresh() }
    catch (cause: any) { setError(String(cause?.message || "Could not update role.")) }
    finally { setBusyId("") }
  }

  async function removeMember(userId: string) {
    if (!window.confirm("Remove this teammate from the business workspace?")) return
    setBusyId(userId); setError("")
    try { await removeBusinessMember(userId); await refresh() }
    catch (cause: any) { setError(String(cause?.message || "Could not remove teammate.")) }
    finally { setBusyId("") }
  }

  async function cancelInvite(id: string) {
    setBusyId(id); setError("")
    try { await revokeBusinessInvitation(id); await refresh() }
    catch (cause: any) { setError(String(cause?.message || "Could not cancel invitation.")) }
    finally { setBusyId("") }
  }

  function updateContact(index: number, key: "name" | "title" | "email" | "phone", value: string) {
    const contacts = [...draft.contacts]
    contacts[index] = { ...contacts[index], [key]: value }
    setField("contacts", contacts)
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
                {draft.category && <span className="rounded-full bg-[#f3effb] px-2.5 py-1 text-[9px] font-bold text-[#6f629f]">{draft.category}</span>}
              </div>
            </div>
          </div>
          {draft.website && <a href={draft.website} target="_blank" rel="noreferrer" className="max-w-full truncate rounded-full border border-[#e5e0ef] px-3 py-2 text-[10px] font-bold text-[#655393] hover:bg-[#faf8ff]">{draft.website.replace(/^https?:\/\//, "")}</a>}
        </div>
      </div>
    </section>

    <nav aria-label="Business profile sections" className="mt-4 flex items-center overflow-x-auto rounded-2xl border border-[#e6e8ec] bg-white p-1">
      <BusinessTabButton active={tab === "profile"} onClick={() => setTab("profile")} icon={<Building2 size={14} />}>Profile</BusinessTabButton>
      <BusinessTabButton active={tab === "settings"} onClick={() => setTab("settings")} icon={<Settings2 size={14} />}>Settings</BusinessTabButton>
    </nav>

    {notice && <div role="status" className="mt-4 rounded-xl border border-emerald-100 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">{notice}</div>}{error && <div role="alert" className="mt-4 rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700">{error}</div>}

    {tab === "profile" ? <form onSubmit={saveProfile} className="mt-4 space-y-5">
      <section className="rounded-3xl border border-[#ece7f2] bg-white p-5 sm:p-7"><div className="flex items-center gap-2 text-sm font-extrabold text-[#302b4e]"><Building2 size={17} className="text-[#7b6ca8]" /> Business details</div><p className="mt-1 text-xs leading-5 text-[#89839a]">The square logo appears in the inbox avatar. The wide banner is the business profile cover and can also be used on business cards.</p><div className="mt-5 grid gap-4 md:grid-cols-2"><FormInput label="Business name" value={draft.name} onChange={(value) => setField("name", value)} disabled={!canManage} required /><FormInput label="Category" value={draft.category} onChange={(value) => setField("category", value)} disabled={!canManage} placeholder="Beauty, fashion, food…" /><FormInput label="Website" value={draft.website} onChange={(value) => setField("website", value)} disabled={!canManage} placeholder="https://yourbrand.com" /><label className="block md:col-span-2"><span className="mb-1.5 block text-[10px] font-extrabold uppercase tracking-wide text-[#746d84]">Description</span><textarea value={draft.description} onChange={(event) => setField("description", event.target.value)} disabled={!canManage} rows={4} placeholder="Tell creators about your business and the partnerships you are looking for." className="w-full resize-y rounded-2xl border border-[#e7e2ef] px-4 py-3 text-sm text-[#302b4e] outline-none focus:border-[#8e80bf] disabled:bg-[#faf9fc]" /></label><FormInput label="Tags (comma separated, up to 5)" value={draft.tags.join(", ")} onChange={(value) => setField("tags", [...new Set(value.split(",").map((tag) => tag.trim()).filter(Boolean))].slice(0, 5))} disabled={!canManage} placeholder="Skincare, Clean beauty" /><FormInput label="Business contact email" icon={<Mail size={14} />} type="email" value={draft.contactEmail} onChange={(value) => setField("contactEmail", value)} disabled={!canManage} required /><FormInput label="Business phone" value={draft.contactPhone} onChange={(value) => setField("contactPhone", value)} disabled={!canManage} /><div className="grid grid-cols-2 gap-3"><FormInput label="City" icon={<MapPin size={14} />} value={draft.city} onChange={(value) => setField("city", value)} disabled={!canManage} /><FormInput label="Country" value={draft.country} onChange={(value) => setField("country", value)} disabled={!canManage} /></div></div></section>

      <section className="rounded-3xl border border-[#ece7f2] bg-white p-5 sm:p-7"><div className="flex items-center justify-between gap-3"><div><div className="flex items-center gap-2 text-sm font-extrabold text-[#302b4e]"><UsersRound size={17} className="text-[#7b6ca8]" /> Business contacts</div><p className="mt-1 text-xs text-[#89839a]">Add the people creators can contact about a partnership.</p></div>{canManage && <button type="button" onClick={() => setField("contacts", [...draft.contacts, { id: `new-${Date.now()}`, name: "", title: "", email: "", phone: "" }])} className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#e4ddef] px-3 text-xs font-bold text-[#655393] hover:bg-[#faf8ff]"><Plus size={14} /> Add contact</button>}</div><div className="mt-4 space-y-3">{draft.contacts.length === 0 ? <p className="rounded-2xl border border-dashed border-[#e5dfed] bg-[#fcfbfe] px-4 py-5 text-center text-xs text-[#9690a4]">No business contacts added yet.</p> : draft.contacts.map((contact, index) => <div key={contact.id || index} className="rounded-2xl border border-[#eeeaf5] bg-[#fdfcff] p-4"><div className="grid gap-3 sm:grid-cols-2"><FormInput label="Name" value={contact.name} onChange={(value) => updateContact(index, "name", value)} disabled={!canManage} required /><FormInput label="Title" value={contact.title} onChange={(value) => updateContact(index, "title", value)} disabled={!canManage} placeholder="Partnerships" /><FormInput label="Email" icon={<Mail size={14} />} type="email" value={contact.email} onChange={(value) => updateContact(index, "email", value)} disabled={!canManage} required /><div className="flex items-end gap-2"><FormInput label="Phone" value={contact.phone} onChange={(value) => updateContact(index, "phone", value)} disabled={!canManage} /><button type="button" disabled={!canManage} onClick={() => setField("contacts", draft.contacts.filter((_, itemIndex) => itemIndex !== index))} aria-label="Remove contact" className="mb-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#eeeaf5] text-[#a47a8e] hover:bg-red-50 disabled:hidden"><Trash2 size={15} /></button></div></div></div>)}</div></section>

      {canManage && <div className="flex justify-end"><button type="submit" disabled={saving} className="inline-flex h-11 items-center gap-2 rounded-full gradient-brand px-6 text-sm font-bold text-white shadow-md disabled:opacity-55">{saving ? "Saving…" : <><Save size={15} /> Save business profile</>}</button></div>}
    </form> : <div className="mt-4 space-y-5">
      <section className="rounded-3xl border border-[#ece7f2] bg-white p-5 sm:p-7"><div className="flex items-start justify-between gap-4"><div><div className="flex items-center gap-2 text-sm font-extrabold text-[#302b4e]"><Mail size={17} className="text-[#7b6ca8]" /> Business email addresses</div><p className="mt-1 max-w-2xl text-xs leading-5 text-[#89839a]">The primary address uses your WeCollably username. Additional addresses are shared by this workspace and route replies into its inbox.</p></div></div><div className="mt-4 space-y-2">{overview.mailboxes.map((mailbox) => <div key={mailbox.id} className="flex flex-wrap items-center gap-3 rounded-2xl border border-[#eeeaf5] px-4 py-3"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#f4effb] text-[#6d5da2]"><Mail size={16} /></span><div className="min-w-0 flex-1"><div className="truncate text-sm font-bold text-[#3b3655]">{mailbox.address}</div><div className="mt-0.5 text-[10px] text-[#928ba1]">{mailbox.displayName}{mailbox.isPrimary ? " · Primary platform address" : " · Shared business address"}</div></div>{mailbox.isPrimary ? <span className="rounded-full bg-[#f3effb] px-2.5 py-1 text-[9px] font-bold text-[#6c5d9e]">Primary</span> : canManage && <button type="button" disabled={busyId === mailbox.id} onClick={() => void archiveMailbox(mailbox.id)} className="inline-flex h-8 items-center gap-1 rounded-full px-3 text-[10px] font-bold text-[#8d6677] hover:bg-red-50 disabled:opacity-50"><Trash2 size={12} /> Remove</button>}</div>)}</div>{canManage && <form onSubmit={addMailbox} className="mt-5 rounded-2xl bg-[#faf9fc] p-4"><div className="text-[10px] font-extrabold uppercase tracking-wide text-[#746d84]">Create an additional WeCollably address</div><div className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_auto]"><label><span className="mb-1 block text-[9px] font-bold text-[#8b849a]">Address name</span><div className="flex h-10 items-center overflow-hidden rounded-xl border border-[#e7e2ef] bg-white"><input value={aliasLocalPart} onChange={(event) => setAliasLocalPart(event.target.value)} placeholder="first.business" className="h-full min-w-0 flex-1 px-3 text-xs outline-none" required /><span className="shrink-0 border-l border-[#eeeaf5] bg-[#faf9fc] px-2 text-[10px] text-[#8a8497]">@{overview.mailDomain}</span></div></label><label><span className="mb-1 block text-[9px] font-bold text-[#8b849a]">Display name</span><input value={aliasName} onChange={(event) => setAliasName(event.target.value)} placeholder={overview.workspace.name} className="h-10 w-full rounded-xl border border-[#e7e2ef] bg-white px-3 text-xs outline-none focus:border-[#8e80bf]" /></label><button disabled={busyId === "mailbox"} className="self-end rounded-full gradient-brand px-4 py-2.5 text-xs font-bold text-white disabled:opacity-50">{busyId === "mailbox" ? "Adding…" : "Add address"}</button></div></form>}</section>

      <section className="rounded-3xl border border-[#ece7f2] bg-white p-5 sm:p-7"><div className="flex items-center gap-2 text-sm font-extrabold text-[#302b4e]"><UsersRound size={17} className="text-[#7b6ca8]" /> Team access</div><p className="mt-1 text-xs leading-5 text-[#89839a]">Invite teammates to share the business inbox. Owners and admins manage access; senders can email and reply; viewers can read.</p>{canManage && <form onSubmit={addTeamMember} className="mt-4 grid gap-3 rounded-2xl bg-[#faf9fc] p-4 sm:grid-cols-[1fr_160px_auto]"><label><span className="mb-1 block text-[9px] font-bold text-[#8b849a]">Teammate email</span><input type="email" value={inviteEmail} onChange={(event) => setInviteEmail(event.target.value)} placeholder="teammate@company.com" required className="h-10 w-full rounded-xl border border-[#e7e2ef] bg-white px-3 text-xs outline-none focus:border-[#8e80bf]" /></label><label><span className="mb-1 block text-[9px] font-bold text-[#8b849a]">Role</span><select value={inviteRole} onChange={(event) => setInviteRole(event.target.value as typeof inviteRole)} className="h-10 w-full rounded-xl border border-[#e7e2ef] bg-white px-3 text-xs outline-none"><option value="sender">Sender</option><option value="admin">Admin</option><option value="viewer">Viewer</option></select></label><button disabled={busyId === "invite"} className="self-end rounded-full gradient-brand px-5 py-2.5 text-xs font-bold text-white disabled:opacity-50">{busyId === "invite" ? "Inviting…" : "Invite teammate"}</button></form>}
        {inviteLink && <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-amber-100 bg-amber-50 px-3 py-2.5 text-xs text-amber-900"><span className="min-w-0 flex-1 break-all">{inviteLink}</span><button type="button" onClick={() => void navigator.clipboard?.writeText(inviteLink)} className="inline-flex h-8 items-center gap-1 rounded-full bg-white px-3 font-bold"><Copy size={12} /> Copy invite</button></div>}
        <div className="mt-4 divide-y divide-[#f0edf5]">{overview.team.map((member) => <div key={member.userId} className="flex flex-wrap items-center gap-3 py-3"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#f3effb] text-xs font-black text-[#6d5da2]">{member.name.slice(0, 1).toUpperCase()}</span><div className="min-w-0 flex-1"><div className="truncate text-xs font-bold text-[#3b3655]">{member.name}{member.userId === overview.membership.userId && <span className="ml-2 text-[9px] font-semibold text-[#a19ab4]">You</span>}</div><div className="truncate text-[10px] text-[#9690a4]">{member.email} {member.platformEmail ? `· ${member.platformEmail}` : ""}</div></div>{member.role === "owner" ? <span className="rounded-full bg-[#f3effb] px-3 py-1.5 text-[10px] font-bold capitalize text-[#6d5da2]">Owner</span> : canManage ? <><select aria-label={`Role for ${member.name}`} value={member.role} disabled={busyId === member.userId} onChange={(event) => void changeRole(member.userId, event.target.value as Exclude<BusinessRole, "owner">)} className="h-8 rounded-lg border border-[#e7e2ef] bg-white px-2 text-[10px] font-semibold capitalize">{ROLE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select><button type="button" onClick={() => void removeMember(member.userId)} disabled={busyId === member.userId} aria-label={`Remove ${member.name}`} className="flex h-8 w-8 items-center justify-center rounded-full text-[#a47a8e] hover:bg-red-50 disabled:opacity-50"><Trash2 size={13} /></button></> : <span className="rounded-full bg-[#f8f6fb] px-3 py-1.5 text-[10px] font-bold capitalize text-[#77718f]">{member.role}</span>}</div>)}{overview.invitations.map((invitation) => <div key={invitation.id} className="flex flex-wrap items-center gap-3 py-3"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-50 text-amber-700"><Mail size={15} /></span><div className="min-w-0 flex-1"><div className="truncate text-xs font-bold text-[#3b3655]">{invitation.email}</div><div className="text-[10px] text-[#9690a4]">Invitation pending · {invitation.role}</div></div><span className="rounded-full bg-amber-50 px-3 py-1.5 text-[10px] font-bold text-amber-800">Pending</span>{canManage && <button type="button" onClick={() => void cancelInvite(invitation.id)} disabled={busyId === invitation.id} className="rounded-full px-3 py-1.5 text-[10px] font-bold text-[#8d6677] hover:bg-red-50">Cancel</button>}</div>)}</div>
      </section>
    </div>}
  </section>
}

function FormInput({ label, value, onChange, placeholder = "", disabled = false, required = false, type = "text", icon }: {
  label: string; value: string; onChange: (value: string) => void; placeholder?: string; disabled?: boolean; required?: boolean; type?: string; icon?: React.ReactNode
}) {
  return <label className="block min-w-0"><span className="mb-1.5 block text-[10px] font-extrabold uppercase tracking-wide text-[#746d84]">{label}</span><span className="relative block">{icon && <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[#aaa4b8]">{icon}</span>}<input type={type} value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} disabled={disabled} required={required} className={`h-10 w-full rounded-xl border border-[#e7e2ef] bg-white pr-3 text-xs text-[#302b4e] outline-none focus:border-[#8e80bf] disabled:bg-[#faf9fc] disabled:text-[#77718f] ${icon ? "pl-9" : "pl-3"}`} /></span></label>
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
