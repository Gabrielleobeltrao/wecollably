import { useEffect, useRef, useState, type FormEvent } from "react"
import { useNavigate } from "react-router-dom"
import { AlertCircle, Camera, Check, LoaderCircle, LogOut, Mail, Save, Settings2, ShieldCheck, UserRound } from "lucide-react"
import AppExperienceSettings from "../../components/AppExperienceSettings"
import ProfilePhotoZoom from "../../components/ProfilePhotoZoom"
import { useBusinessWorkspace } from "../../components/business/BusinessLayout"
import { authClient } from "../../lib/authClient"
import { deleteMyCreatorProfilePhoto, fetchCurrentUser, saveProfile, toPublicUrl, uploadMyCreatorProfilePhoto } from "../../lib/api"
import { normalizeCreatorProfilePhoto } from "../../lib/creatorProfilePhoto"

type AccountData = {
  firstName?: string
  lastName?: string
  email?: string
  recoveryEmail?: string | null
  emailVerified?: boolean
  verificationEmail?: string
  profilePhotoUrl?: string | null
  businessInboxUnreadBadgeScope?: "all" | "primary"
}

type AccountTab = "profile" | "settings"

function workspaceRoleLabel(role: string, roleName?: string) {
  if (role === "owner") return "Owner"
  if (role === "admin") return "Business Admin"
  if (role === "sender") return "Sender"
  if (role === "viewer") return "Viewer"
  return roleName || "Custom role"
}

export default function BusinessAccount() {
  const navigate = useNavigate()
  const { overview, setAccountPhotoUrl, businessInboxUnreadBadgeScope, setBusinessInboxUnreadBadgeScope } = useBusinessWorkspace()
  const photoInput = useRef<HTMLInputElement>(null)
  const [tab, setTab] = useState<AccountTab>("profile")
  const [account, setAccount] = useState<AccountData | null>(null)
  const [firstName, setFirstName] = useState("")
  const [lastName, setLastName] = useState("")
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [savingInboxPreference, setSavingInboxPreference] = useState(false)
  const [photoBusy, setPhotoBusy] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const [notice, setNotice] = useState("")
  const [error, setError] = useState("")

  useEffect(() => {
    let active = true
    fetchCurrentUser({ globalLoading: false, timeoutMs: 15_000 })
      .then((user) => {
        if (!active || !user) return
        setAccount(user)
        setFirstName(String(user.firstName || ""))
        setLastName(String(user.lastName || ""))
        setAccountPhotoUrl(user.profilePhotoUrl || null)
      })
      .catch((cause: any) => { if (active) setError(String(cause?.message || "Could not load your account profile.")) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [setAccountPhotoUrl])

  const fullName = [account?.firstName, account?.lastName].filter(Boolean).join(" ").trim() || "Business team member"
  const photoUrl = account?.profilePhotoUrl ? toPublicUrl(account.profilePhotoUrl) : ""
  const roleName = overview.membership.customRoleName || overview.roles.find((role) => role.id === overview.membership.customRoleId)?.name
  const roleLabel = workspaceRoleLabel(overview.membership.role, roleName)
  const permissions = overview.membership.permissions
  const permissionItems = [
    { key: "canReadInbox", label: "Read assigned inboxes" },
    { key: "canSendEmail", label: "Send and reply to email" },
    { key: "canManageInbox", label: "Organize conversations" },
    { key: "canSearchCreators", label: "Search creators" },
    { key: "canEditBusinessProfile", label: "Edit the Business profile" },
    { key: "canManageTeam", label: "Manage team accounts" },
    { key: "canManageRoles", label: "Manage custom roles" },
    { key: "canViewCampaigns", label: "View campaigns and applicants" },
    { key: "canCreateCampaigns", label: "Create and manage campaigns" },
    { key: "canManageCampaignApplications", label: "Review creator applications" },
    { key: "canManageCreatorVisibility", label: "Manage creator-facing email visibility" },
  ] as const
  const enabledPermissionCount = permissionItems.filter((item) => permissions[item.key]).length
  const assignedMailboxes = overview.mailboxes.flatMap((mailbox) => {
    const mailboxPermission = permissions.mailboxPermissions?.find((item) => item.mailboxId === mailbox.id)
    const hasExplicitMailboxRules = Array.isArray(permissions.mailboxPermissions)
    const inScope = permissions.mailboxIds === null || permissions.mailboxIds.includes(mailbox.id)
    const canRead = permissions.canReadInbox && (hasExplicitMailboxRules ? mailboxPermission?.canReadInbox === true : inScope)
    if (!canRead) return []
    return [{
      ...mailbox,
      canSend: hasExplicitMailboxRules ? mailboxPermission?.canSendEmail === true : permissions.canSendEmail,
      canOrganize: hasExplicitMailboxRules ? mailboxPermission?.canManageInbox === true : permissions.canManageInbox,
    }]
  })
  const accountEmail = String(account?.email || "")
  const platformEmail = String(overview.platformEmail || "")
  const emailsAreSame = accountEmail.toLowerCase() === platformEmail.toLowerCase()
  const initials = `${account?.firstName?.trim()?.[0] || ""}${account?.lastName?.trim()?.[0] || ""}`.toUpperCase() || "W"

  function syncAccount(next: AccountData) {
    setAccount(next)
    try {
      const stored = JSON.parse(localStorage.getItem("user") || "{}")
      const persisted = { ...next }
      delete persisted.recoveryEmail
      delete persisted.verificationEmail
      localStorage.setItem("user", JSON.stringify({ ...stored, ...persisted }))
    } catch { /* The server remains the source of truth if local storage is unavailable. */ }
  }

  async function saveName(event: FormEvent) {
    event.preventDefault()
    if (saving) return
    setSaving(true); setError(""); setNotice("")
    try {
      const updated = await saveProfile({ firstName: firstName.trim(), lastName: lastName.trim() })
      syncAccount({ ...(account || {}), ...updated, firstName: firstName.trim(), lastName: lastName.trim() })
      setNotice("Your account profile has been updated.")
    } catch (cause: any) { setError(String(cause?.message || "Could not update your account profile.")) }
    finally { setSaving(false) }
  }

  async function saveInboxBadgeScope(scope: "all" | "primary") {
    if (savingInboxPreference || scope === businessInboxUnreadBadgeScope) return
    setSavingInboxPreference(true); setError(""); setNotice("")
    try {
      const updated = await saveProfile({ businessInboxUnreadBadgeScope: scope })
      syncAccount({ ...(account || {}), ...updated, businessInboxUnreadBadgeScope: scope })
      setBusinessInboxUnreadBadgeScope(scope)
      setNotice("Inbox notification preference saved.")
    } catch (cause: any) {
      setError(String(cause?.message || "Could not save your inbox notification preference."))
    } finally { setSavingInboxPreference(false) }
  }

  async function uploadPhoto(file?: File) {
    if (!file || photoBusy) return
    setPhotoBusy(true); setError(""); setNotice("")
    try {
      const normalized = await normalizeCreatorProfilePhoto(file)
      const result = await uploadMyCreatorProfilePhoto(normalized)
      const next = { ...(account || {}), profilePhotoUrl: result.photoUrl }
      syncAccount(next)
      setAccountPhotoUrl(result.photoUrl)
      setNotice("Your profile photo has been updated.")
    } catch (cause: any) { setError(String(cause?.message || "Could not upload your profile photo.")) }
    finally {
      setPhotoBusy(false)
      if (photoInput.current) photoInput.current.value = ""
    }
  }

  async function removePhoto() {
    if (!photoUrl || photoBusy) return
    setPhotoBusy(true); setError(""); setNotice("")
    try {
      await deleteMyCreatorProfilePhoto()
      syncAccount({ ...(account || {}), profilePhotoUrl: null })
      setAccountPhotoUrl(null)
      setNotice("Your profile photo has been removed.")
    } catch (cause: any) { setError(String(cause?.message || "Could not remove your profile photo.")) }
    finally { setPhotoBusy(false) }
  }

  async function signOut() {
    if (signingOut) return
    setSigningOut(true); setError("")
    try {
      const { error: signOutError } = await authClient.signOut()
      if (signOutError) throw new Error(signOutError.message || "Sign out failed")
      localStorage.removeItem("user")
      navigate("/business/login", { replace: true })
    } catch (cause: any) {
      setError(String(cause?.message || "We couldn't end your session. Try again."))
      setSigningOut(false)
    }
  }

  return <main className="mx-auto min-h-full max-w-7xl px-4 py-5 sm:px-7 sm:py-8 lg:px-10">
    <section className="relative isolate min-h-[148px] overflow-hidden rounded-3xl border border-[#6f6aa1]/25 bg-gradient-to-r from-[#f7f4ff] via-white to-[#fff4fb] px-4 py-4 shadow-[0_12px_34px_rgba(47,43,84,0.07)] sm:min-h-[164px] sm:px-6 sm:py-5" aria-label="Business account profile">
      <div aria-hidden="true" className="pointer-events-none absolute -right-14 -top-24 h-64 w-64 rounded-full border border-[#8d7bc3]/15" />
      <div aria-hidden="true" className="pointer-events-none absolute -right-4 -top-20 h-52 w-52 rounded-full border border-[#bf2d99]/12" />
      <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-0 w-1.5 gradient-brand" />
      <div className="relative flex min-w-0 flex-wrap items-center justify-between gap-4 sm:gap-6">
        <div className="flex min-w-0 flex-1 items-center gap-3.5 sm:gap-5">
        <div className="relative h-[68px] w-[68px] shrink-0 rounded-[22px] border-[3px] border-white bg-gradient-to-br from-[#fff1cd] via-[#f5d8ee] to-[#c8bcf4] shadow-md sm:h-20 sm:w-20">
          <div className="flex h-full w-full items-center justify-center overflow-hidden rounded-[18px] text-xl font-black text-[#5e51a8] sm:text-2xl">{photoUrl ? <ProfilePhotoZoom src={photoUrl} alt={fullName} className="h-full w-full object-cover" /> : initials}</div>
          <input ref={photoInput} type="file" accept="image/*,.heic,.heif,image/heic,image/heif" className="hidden" onChange={(event) => void uploadPhoto(event.target.files?.[0])} />
          <button type="button" onClick={() => photoInput.current?.click()} disabled={photoBusy || loading} title="Change profile photo" aria-label="Change profile photo" className="absolute -bottom-2 -right-2 inline-flex h-8 w-8 items-center justify-center rounded-full border-[3px] border-white bg-gradient-to-br from-[#2f2b54] to-[#bf2d99] text-white shadow-md disabled:opacity-50">{photoBusy ? <LoaderCircle size={13} className="animate-spin" /> : <Camera size={13} />}</button>
        </div>
        <div className="min-w-0 flex-1 py-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-[9px] font-extrabold uppercase tracking-[.16em] text-[#8a7db5]">Business account</p>
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#e8e2f2] bg-white/85 px-2.5 py-1 text-[9px] font-extrabold uppercase tracking-wide text-[#655393]"><ShieldCheck size={11} />{roleLabel}</span>
          </div>
          <h1 className="mt-1 truncate text-lg font-black tracking-tight text-[#2f2b54] sm:text-2xl">{fullName}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-[10px] font-medium text-[#89839a] sm:text-xs">Member of <strong className="font-semibold text-[#655393]">{overview.workspace.name}</strong>{accountEmail && <><span aria-hidden="true" className="text-[#c5bdd3]">·</span><span className="inline-flex min-w-0 items-center gap-1 truncate"><Mail size={11} className="shrink-0 text-[#8a7db5]" />{accountEmail}</span></>}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="inline-flex h-6 items-center gap-1.5 rounded-full border border-white/90 bg-white/75 px-2.5 text-[9px] font-semibold text-[#746d84]">{overview.membership.role === "owner" ? "Workspace owner" : "Team account"}</span>
            {photoUrl && <button type="button" onClick={() => void removePhoto()} disabled={photoBusy} className="h-7 rounded-full border border-[#e7e2ef] bg-white/70 px-3 text-[9px] font-bold text-[#746d84] hover:bg-white disabled:opacity-50">Remove photo</button>}
          </div>
        </div>
        </div>
        <div className="relative ml-[82px] flex shrink-0 items-center gap-2 rounded-2xl border border-white/90 bg-white/75 px-3 py-2 shadow-sm backdrop-blur sm:ml-0 sm:gap-4 sm:px-4 sm:py-3">
          <div className="min-w-[76px] sm:min-w-[96px]">
            <p className="text-[8px] font-extrabold uppercase tracking-[.13em] text-[#9188a4]">Inbox access</p>
            <p className="mt-1 text-sm font-black tabular-nums text-[#3d365b] sm:text-base">{assignedMailboxes.length} <span className="text-[9px] font-bold text-[#82799a] sm:text-[10px]">{assignedMailboxes.length === 1 ? "mailbox" : "mailboxes"}</span></p>
          </div>
          <span aria-hidden="true" className="h-8 w-px bg-[#e9e4f1]" />
          <div className="min-w-[76px] sm:min-w-[96px]">
            <p className="text-[8px] font-extrabold uppercase tracking-[.13em] text-[#9188a4]">Permissions</p>
            <p className="mt-1 text-sm font-black tabular-nums text-[#3d365b] sm:text-base">{enabledPermissionCount} <span className="text-[9px] font-bold text-[#82799a] sm:text-[10px]">enabled</span></p>
          </div>
        </div>
      </div>
    </section>

    <nav aria-label="Business account sections" className="mt-4 mb-5 flex items-center overflow-x-auto rounded-2xl border border-[#e6e8ec] bg-white p-1">
      <AccountTabButton active={tab === "profile"} onClick={() => setTab("profile")} icon={<UserRound size={14} />}>Profile</AccountTabButton>
      <AccountTabButton active={tab === "settings"} onClick={() => setTab("settings")} icon={<Settings2 size={14} />}>Settings</AccountTabButton>
    </nav>

    {error && <div role="alert" className="mb-4 flex items-start gap-2 rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700"><AlertCircle size={15} className="mt-0.5 shrink-0" /><span>{error}</span></div>}
    {notice && <div role="status" className="mb-4 rounded-xl border border-emerald-100 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">{notice}</div>}

    {tab === "profile" ? <section className="mb-5 rounded-3xl border border-[#ece7f2] bg-white p-4 shadow-sm sm:p-6">
      {loading ? <div role="status" className="flex min-h-40 items-center justify-center text-xs font-semibold text-[#8d849f]"><LoaderCircle size={16} className="mr-2 animate-spin" /> Loading your profile…</div> : <>
        <form onSubmit={(event) => void saveName(event)} className="mt-6 border-t border-[#f0edf5] pt-5">
          <div className="mb-3"><h3 className="text-xs font-extrabold text-[#3b3655]">Personal information</h3><p className="mt-1 text-[10px] leading-4 text-[#9690a4]">This name and photo identify you in the Business workspace.</p></div>
          <div className="grid gap-3 sm:grid-cols-2"><label><span className="mb-1.5 block text-[9px] font-extrabold uppercase tracking-wide text-[#746d84]">First name</span><input required minLength={2} maxLength={80} autoComplete="given-name" value={firstName} onChange={(event) => setFirstName(event.target.value)} className="h-10 w-full rounded-xl border border-[#e7e2ef] px-3 text-sm text-[#302b4e] outline-none focus:border-[#8e80bf]" /></label><label><span className="mb-1.5 block text-[9px] font-extrabold uppercase tracking-wide text-[#746d84]">Last name</span><input required minLength={2} maxLength={80} autoComplete="family-name" value={lastName} onChange={(event) => setLastName(event.target.value)} className="h-10 w-full rounded-xl border border-[#e7e2ef] px-3 text-sm text-[#302b4e] outline-none focus:border-[#8e80bf]" /></label></div>
          <div className="mt-4 flex justify-end"><button type="submit" disabled={saving || loading} className="inline-flex h-9 items-center gap-2 rounded-full gradient-brand px-4 text-xs font-bold text-white disabled:opacity-50">{saving ? <LoaderCircle size={13} className="animate-spin" /> : <Save size={13} />}{saving ? "Saving…" : "Save profile"}</button></div>
        </form>

        <div className="mt-6 grid gap-4 border-t border-[#f0edf5] pt-5 lg:grid-cols-2">
          <section className="rounded-2xl border border-[#eeeaf5] bg-[#fcfbfe] p-4">
            <div className="flex items-center gap-2"><ShieldCheck size={15} className="text-[#7666a6]" /><h3 className="text-xs font-extrabold text-[#3b3655]">Workspace permissions</h3><span className="ml-auto rounded-full bg-[#f2eef9] px-2.5 py-1 text-[9px] font-bold text-[#655393]">View only</span></div>
            <p className="mt-1 text-[10px] leading-4 text-[#9690a4]">Your effective access in this workspace. Workspace owners and admins manage these permissions in Team.</p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {permissionItems.map((item) => {
                const enabled = permissions[item.key]
                return <span key={item.key} className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[9px] font-semibold ${enabled ? "border-emerald-100 bg-emerald-50 text-emerald-800" : "border-[#ebe8f0] bg-white text-[#a29caf]"}`}><span className={`h-1.5 w-1.5 rounded-full ${enabled ? "bg-emerald-500" : "bg-[#c9c5d0]"}`} />{item.label}</span>
              })}
            </div>
          </section>

          <section className="rounded-2xl border border-[#eeeaf5] bg-[#fcfbfe] p-4">
            <div className="flex items-center gap-2"><Mail size={15} className="text-[#7666a6]" /><h3 className="text-xs font-extrabold text-[#3b3655]">Inbox access</h3></div>
            <p className="mt-1 text-[10px] leading-4 text-[#9690a4]">Only the team mailboxes assigned to your role are listed here.</p>
            {assignedMailboxes.length ? <div className="mt-3 space-y-2">{assignedMailboxes.map((mailbox) => <div key={mailbox.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#eeeaf5] bg-white px-3 py-2.5"><span className="min-w-0 break-all text-[10px] font-bold text-[#514a68]">{mailbox.address}</span><span className="flex shrink-0 gap-1">{["Read", ...(mailbox.canSend ? ["Send"] : []), ...(mailbox.canOrganize ? ["Organize"] : [])].map((action) => <span key={action} className="rounded-full bg-[#f3effb] px-2 py-1 text-[8px] font-bold text-[#655393]">{action}</span>)}</span></div>)}</div> : <div className="mt-3 rounded-xl border border-dashed border-[#e7e2ef] bg-white px-3 py-3 text-[10px] leading-4 text-[#89839a]">No inboxes are assigned to your account.</div>}
          </section>
        </div>
      </>}
    </section> : <>
    {!loading && <section className="mb-5 rounded-3xl border border-[#ece7f2] bg-white p-4 shadow-sm sm:p-6">
      <div className="flex items-center gap-2"><Mail size={16} className="text-[#7666a6]" /><h2 className="text-sm font-extrabold text-[#302b4e]">Account access</h2></div>
      <p className="mt-1 text-[10px] leading-5 text-[#9690a4]">Your personal login and the Business mailbox are separate account details. Your workspace role is managed by an owner or admin.</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {accountEmail && <div className="rounded-2xl border border-[#eeeaf5] bg-[#fcfbfe] p-4"><div className="flex items-center justify-between gap-2"><span className="text-[9px] font-extrabold uppercase tracking-wide text-[#82799a]">Account sign-in email</span>{account?.emailVerified ? <span className="inline-flex items-center gap-1 text-[9px] font-bold text-emerald-700"><Check size={11} /> Verified</span> : <span className="text-[9px] font-semibold text-amber-700">Verification pending</span>}</div><div className="mt-2 break-all text-xs font-bold text-[#3b3655]">{accountEmail}</div>{!account?.emailVerified && account?.verificationEmail && <div className="mt-1 text-[9px] text-[#9690a4]">Verification message: {account.verificationEmail}</div>}</div>}
        {platformEmail && <div className="rounded-2xl border border-[#eeeaf5] bg-[#fcfbfe] p-4"><span className="text-[9px] font-extrabold uppercase tracking-wide text-[#82799a]">WeCollably™ address</span><div className="mt-2 break-all text-xs font-bold text-[#3b3655]">{platformEmail}</div><p className="mt-1 text-[9px] leading-4 text-[#9690a4]">{emailsAreSame ? "This address is used for sign-in and your team inbox." : "This address belongs to your workspace inbox. It stays separate from your personal account email."}</p></div>}
        <div className="rounded-2xl border border-[#eeeaf5] bg-[#fcfbfe] p-4"><span className="text-[9px] font-extrabold uppercase tracking-wide text-[#82799a]">Recovery email</span><div className="mt-2 break-all text-xs font-bold text-[#3b3655]">{account?.recoveryEmail || "Not set"}</div><p className="mt-1 text-[9px] leading-4 text-[#9690a4]">Used for account recovery and security messages. It is separate from the WeCollably™ sign-in address.</p></div>
      </div>
      <div className="mt-3 rounded-2xl bg-[#f7f5fa] px-4 py-3 text-[10px] leading-5 text-[#746d84]">Workspace role: <strong className="font-bold text-[#514a68]">{roleLabel}</strong>. This role controls access inside <strong className="font-bold text-[#514a68]">{overview.workspace.name}</strong> and is separate from your personal profile.</div>
    </section>}

    {!loading && <section className="mb-5 rounded-3xl border border-[#ece7f2] bg-white p-4 shadow-sm sm:p-6">
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#f3effb] text-[#7666a6]"><Mail size={16} /></span>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-extrabold text-[#302b4e]">Inbox unread badge</h2>
          <p className="mt-1 text-[11px] leading-5 text-[#89839a]">Choose which unread count appears on the Inbox icon. You can still see each accessible mailbox’s count in the mailbox selector.</p>
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            <button type="button" disabled={savingInboxPreference} onClick={() => void saveInboxBadgeScope("all")} aria-pressed={businessInboxUnreadBadgeScope === "all"} className={`rounded-2xl border p-3 text-left transition disabled:opacity-60 ${businessInboxUnreadBadgeScope === "all" ? "border-[#8d7bc3] bg-[#f7f4fc] ring-1 ring-[#8d7bc3]/20" : "border-[#eeeaf5] bg-white hover:bg-[#fcfbfe]"}`}>
              <span className="flex items-center gap-2 text-xs font-bold text-[#3b3655]"><span className={`h-3.5 w-3.5 rounded-full border-2 ${businessInboxUnreadBadgeScope === "all" ? "border-[#6d5da2] bg-[#6d5da2] shadow-[inset_0_0_0_2px_white]" : "border-[#c9c3d5]"}`} />All accessible inboxes</span>
              <span className="mt-1.5 block pl-[22px] text-[10px] leading-4 text-[#89839a]">Add unread messages from every mailbox you can access.</span>
            </button>
            <button type="button" disabled={savingInboxPreference} onClick={() => void saveInboxBadgeScope("primary")} aria-pressed={businessInboxUnreadBadgeScope === "primary"} className={`rounded-2xl border p-3 text-left transition disabled:opacity-60 ${businessInboxUnreadBadgeScope === "primary" ? "border-[#8d7bc3] bg-[#f7f4fc] ring-1 ring-[#8d7bc3]/20" : "border-[#eeeaf5] bg-white hover:bg-[#fcfbfe]"}`}>
              <span className="flex items-center gap-2 text-xs font-bold text-[#3b3655]"><span className={`h-3.5 w-3.5 rounded-full border-2 ${businessInboxUnreadBadgeScope === "primary" ? "border-[#6d5da2] bg-[#6d5da2] shadow-[inset_0_0_0_2px_white]" : "border-[#c9c3d5]"}`} />Primary inbox only</span>
              <span className="mt-1.5 block pl-[22px] text-[10px] leading-4 text-[#89839a]">Show unread messages only from your own primary mailbox.</span>
            </button>
          </div>
          {savingInboxPreference && <p role="status" className="mt-2 text-[10px] font-semibold text-[#7666a6]">Saving preference…</p>}
        </div>
      </div>
    </section>}

    <div className="mb-5"><AppExperienceSettings /></div>

    <section className="rounded-3xl border border-[#ece7f2] bg-white p-4 shadow-sm sm:p-6"><div className="flex flex-wrap items-center justify-between gap-4"><div><h2 className="text-sm font-extrabold text-[#302b4e]">Sign out</h2><p className="mt-1 text-[10px] leading-5 text-[#9690a4]">End your WeCollably™ session on this browser.</p></div><button type="button" onClick={() => void signOut()} disabled={signingOut} className="inline-flex h-10 items-center gap-2 rounded-full border border-[#e6e8ec] bg-white px-4 text-xs font-bold text-[#746d84] transition hover:border-red-200 hover:bg-red-50 hover:text-red-600 disabled:opacity-50">{signingOut ? <LoaderCircle size={14} className="animate-spin" /> : <LogOut size={14} />}{signingOut ? "Signing out…" : "Sign out"}</button></div></section>
    </>}
  </main>
}

function AccountTabButton({ active, onClick, icon, children }: {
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
