import { useEffect, useRef, useState, type FormEvent } from "react"
import { useNavigate } from "react-router-dom"
import { AlertCircle, Camera, Check, LoaderCircle, LogOut, Mail, Save, ShieldCheck, UserRound } from "lucide-react"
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
  emailVerified?: boolean
  verificationEmail?: string
  profilePhotoUrl?: string | null
}

function workspaceRoleLabel(role: string, roleName?: string) {
  if (role === "owner") return "Owner"
  if (role === "admin") return "Business Admin"
  if (role === "sender") return "Sender"
  if (role === "viewer") return "Viewer"
  return roleName || "Custom role"
}

export default function BusinessAccount() {
  const navigate = useNavigate()
  const { overview, setAccountPhotoUrl } = useBusinessWorkspace()
  const photoInput = useRef<HTMLInputElement>(null)
  const [account, setAccount] = useState<AccountData | null>(null)
  const [firstName, setFirstName] = useState("")
  const [lastName, setLastName] = useState("")
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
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
  const roleName = overview.roles.find((role) => role.id === overview.membership.customRoleId)?.name
  const roleLabel = workspaceRoleLabel(overview.membership.role, roleName)
  const accountEmail = String(account?.email || "")
  const platformEmail = String(overview.platformEmail || "")
  const emailsAreSame = accountEmail.toLowerCase() === platformEmail.toLowerCase()
  const initials = `${account?.firstName?.trim()?.[0] || ""}${account?.lastName?.trim()?.[0] || ""}`.toUpperCase() || "W"

  function syncAccount(next: AccountData) {
    setAccount(next)
    try {
      const stored = JSON.parse(localStorage.getItem("user") || "{}")
      localStorage.setItem("user", JSON.stringify({ ...stored, ...next }))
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

  return <main className="mx-auto max-w-5xl px-4 py-6 sm:px-7 sm:py-9 lg:px-10">
    <header className="mb-6 flex items-start gap-3">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#f3effb] text-[#6d5da2]"><UserRound size={21} /></span>
      <div className="min-w-0 flex-1"><p className="text-[10px] font-extrabold uppercase tracking-[.16em] text-[#8a7db5]">{overview.workspace.name}</p><h1 className="mt-1 text-2xl font-black tracking-tight text-[#2f2b54]">Account profile</h1><p className="mt-1 max-w-2xl text-sm leading-6 text-[#89839a]">Your personal account is a workspace member. These details belong to you; they do not change the Business profile.</p></div>
    </header>

    {error && <div role="alert" className="mb-4 flex items-start gap-2 rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700"><AlertCircle size={15} className="mt-0.5 shrink-0" /><span>{error}</span></div>}
    {notice && <div role="status" className="mb-4 rounded-xl border border-emerald-100 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">{notice}</div>}

    <section className="mb-5 rounded-3xl border border-[#ece7f2] bg-white p-4 shadow-sm sm:p-6">
      {loading ? <div role="status" className="flex min-h-40 items-center justify-center text-xs font-semibold text-[#8d849f]"><LoaderCircle size={16} className="mr-2 animate-spin" /> Loading your profile…</div> : <>
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
          <div className="relative h-24 w-24 shrink-0 rounded-[28px] border-4 border-white bg-gradient-to-br from-[#fff1cd] via-[#f5d8ee] to-[#c8bcf4] shadow-md">
            <div className="flex h-full w-full items-center justify-center overflow-hidden rounded-[23px] text-2xl font-black text-[#5e51a8]">{photoUrl ? <ProfilePhotoZoom src={photoUrl} alt={fullName} className="h-full w-full object-cover" /> : initials}</div>
            <input ref={photoInput} type="file" accept="image/*" className="hidden" onChange={(event) => void uploadPhoto(event.target.files?.[0])} />
            <button type="button" onClick={() => photoInput.current?.click()} disabled={photoBusy} title="Change profile photo" aria-label="Change profile photo" className="absolute -bottom-2 -right-2 inline-flex h-9 w-9 items-center justify-center rounded-full border-[3px] border-white bg-gradient-to-br from-[#2f2b54] to-[#bf2d99] text-white shadow-md disabled:opacity-50">{photoBusy ? <LoaderCircle size={14} className="animate-spin" /> : <Camera size={14} />}</button>
          </div>
          <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h2 className="truncate text-xl font-black text-[#302b4e]">{fullName}</h2><span className="inline-flex items-center gap-1 rounded-full border border-[#e8e2f2] bg-[#f7f4fc] px-2.5 py-1 text-[9px] font-extrabold uppercase tracking-wide text-[#655393]"><ShieldCheck size={11} /> {roleLabel}</span></div><p className="mt-1 text-xs text-[#89839a]">Member of <strong className="font-semibold text-[#655393]">{overview.workspace.name}</strong></p><div className="mt-3 flex flex-wrap gap-2">{photoUrl && <button type="button" onClick={() => void removePhoto()} disabled={photoBusy} className="h-8 rounded-full border border-[#e7e2ef] px-3 text-[10px] font-bold text-[#746d84] hover:bg-[#faf8fd] disabled:opacity-50">Remove photo</button>}<span className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[#f7f5fa] px-3 text-[10px] font-semibold text-[#746d84]">{overview.membership.role === "owner" ? "Workspace owner" : "Personal team account"}</span></div></div>
        </div>

        <form onSubmit={(event) => void saveName(event)} className="mt-6 border-t border-[#f0edf5] pt-5">
          <div className="mb-3"><h3 className="text-xs font-extrabold text-[#3b3655]">Personal information</h3><p className="mt-1 text-[10px] leading-4 text-[#9690a4]">This name and photo identify you in the Business workspace.</p></div>
          <div className="grid gap-3 sm:grid-cols-2"><label><span className="mb-1.5 block text-[9px] font-extrabold uppercase tracking-wide text-[#746d84]">First name</span><input required minLength={2} maxLength={80} autoComplete="given-name" value={firstName} onChange={(event) => setFirstName(event.target.value)} className="h-10 w-full rounded-xl border border-[#e7e2ef] px-3 text-sm text-[#302b4e] outline-none focus:border-[#8e80bf]" /></label><label><span className="mb-1.5 block text-[9px] font-extrabold uppercase tracking-wide text-[#746d84]">Last name</span><input required minLength={2} maxLength={80} autoComplete="family-name" value={lastName} onChange={(event) => setLastName(event.target.value)} className="h-10 w-full rounded-xl border border-[#e7e2ef] px-3 text-sm text-[#302b4e] outline-none focus:border-[#8e80bf]" /></label></div>
          <div className="mt-4 flex justify-end"><button type="submit" disabled={saving || loading} className="inline-flex h-9 items-center gap-2 rounded-full gradient-brand px-4 text-xs font-bold text-white disabled:opacity-50">{saving ? <LoaderCircle size={13} className="animate-spin" /> : <Save size={13} />}{saving ? "Saving…" : "Save profile"}</button></div>
        </form>
      </>}
    </section>

    {!loading && <section className="mb-5 rounded-3xl border border-[#ece7f2] bg-white p-4 shadow-sm sm:p-6">
      <div className="flex items-center gap-2"><Mail size={16} className="text-[#7666a6]" /><h2 className="text-sm font-extrabold text-[#302b4e]">Account access</h2></div>
      <p className="mt-1 text-[10px] leading-5 text-[#9690a4]">Your personal login and the Business mailbox are separate account details. Your workspace role is managed by the owner.</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {accountEmail && <div className="rounded-2xl border border-[#eeeaf5] bg-[#fcfbfe] p-4"><div className="flex items-center justify-between gap-2"><span className="text-[9px] font-extrabold uppercase tracking-wide text-[#82799a]">Account sign-in email</span>{account?.emailVerified ? <span className="inline-flex items-center gap-1 text-[9px] font-bold text-emerald-700"><Check size={11} /> Verified</span> : <span className="text-[9px] font-semibold text-amber-700">Verification pending</span>}</div><div className="mt-2 break-all text-xs font-bold text-[#3b3655]">{accountEmail}</div>{!account?.emailVerified && account?.verificationEmail && <div className="mt-1 text-[9px] text-[#9690a4]">Verification message: {account.verificationEmail}</div>}</div>}
        {platformEmail && <div className="rounded-2xl border border-[#eeeaf5] bg-[#fcfbfe] p-4"><span className="text-[9px] font-extrabold uppercase tracking-wide text-[#82799a]">WeCollably™ address</span><div className="mt-2 break-all text-xs font-bold text-[#3b3655]">{platformEmail}</div><p className="mt-1 text-[9px] leading-4 text-[#9690a4]">{emailsAreSame ? "This address is used for sign-in and your team inbox." : "This address belongs to your workspace inbox. It stays separate from your personal account email."}</p></div>}
      </div>
      <div className="mt-3 rounded-2xl bg-[#f7f5fa] px-4 py-3 text-[10px] leading-5 text-[#746d84]">Workspace role: <strong className="font-bold text-[#514a68]">{roleLabel}</strong>. This role controls access inside <strong className="font-bold text-[#514a68]">{overview.workspace.name}</strong> and is separate from your personal profile.</div>
    </section>}

    <div className="mb-5"><AppExperienceSettings /></div>

    <section className="rounded-3xl border border-[#ece7f2] bg-white p-4 shadow-sm sm:p-6"><div className="flex flex-wrap items-center justify-between gap-4"><div><h2 className="text-sm font-extrabold text-[#302b4e]">Sign out</h2><p className="mt-1 text-[10px] leading-5 text-[#9690a4]">End your WeCollably™ session on this browser.</p></div><button type="button" onClick={() => void signOut()} disabled={signingOut} className="inline-flex h-10 items-center gap-2 rounded-full border border-[#e6e8ec] bg-white px-4 text-xs font-bold text-[#746d84] transition hover:border-red-200 hover:bg-red-50 hover:text-red-600 disabled:opacity-50">{signingOut ? <LoaderCircle size={14} className="animate-spin" /> : <LogOut size={14} />}{signingOut ? "Signing out…" : "Sign out"}</button></div></section>
  </main>
}
