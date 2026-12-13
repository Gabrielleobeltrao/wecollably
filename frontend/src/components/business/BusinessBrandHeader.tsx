import { useEffect, useRef, useState } from "react"
import { Building2, Eye, ImagePlus } from "lucide-react"
import BusinessBrandPreviewModal from "./BusinessBrandPreviewModal"
import BusinessBannerManagerModal from "./BusinessBannerManagerModal"
import { useBusinessWorkspace } from "./BusinessLayout"
import {
  getBusinessTeamContacts,
  toPublicUrl,
  uploadBusinessWorkspaceBanner,
  uploadBusinessWorkspaceCardBanner,
  uploadBusinessWorkspaceLogo,
  type BusinessTeamContact,
  type BusinessWorkspaceOverview,
} from "../../lib/api"

type Props = {
  workspace: BusinessWorkspaceOverview["workspace"]
  platformEmail?: string
}

export default function BusinessBrandHeader({ workspace, platformEmail }: Props) {
  const { overview, refresh } = useBusinessWorkspace()
  const logoInputRef = useRef<HTMLInputElement>(null)
  const [teamContacts, setTeamContacts] = useState<BusinessTeamContact[]>([])
  const [previewOpen, setPreviewOpen] = useState(false)
  const [bannerManagerOpen, setBannerManagerOpen] = useState(false)
  const [logoUploading, setLogoUploading] = useState(false)
  const [profileBannerUploading, setProfileBannerUploading] = useState(false)
  const [cardBannerUploading, setCardBannerUploading] = useState(false)
  const [notice, setNotice] = useState("")
  const [error, setError] = useState("")

  const isAdmin = ["owner", "admin"].includes(overview.membership.role)
  const canEditProfile = isAdmin || overview.membership.permissions.canEditBusinessProfile
  const canManageTeam = isAdmin || overview.membership.permissions.canManageTeam
  const categories = workspace.categories?.length ? workspace.categories : [workspace.category].filter(Boolean)
  const profileBanner = workspace.profileBannerUrl || workspace.bannerUrl

  useEffect(() => {
    if (!canManageTeam) {
      setTeamContacts([])
      return
    }
    let active = true
    getBusinessTeamContacts()
      .then(({ contacts }) => { if (active) setTeamContacts(contacts) })
      .catch(() => { if (active) setTeamContacts([]) })
    return () => { active = false }
  }, [canManageTeam, overview.workspace.id])

  const previewEmailList = [
    ...(workspace.contactEmail && workspace.contactEmailVisible !== false ? [{ email: workspace.contactEmail, pro: false }] : []),
    ...(overview.sharedMailboxEmail ? [{ email: overview.sharedMailboxEmail, pro: false }] : []),
    ...workspace.contacts.filter((contact) => contact.visible !== false).map((contact) => ({
      email: contact.email,
      firstname: contact.name.trim().split(/\s+/)[0] || "",
      pro: true,
    })),
  ]
  const previewEmailSet = new Set(previewEmailList.map((entry) => entry.email.toLowerCase()))
  if (overview.membership.showEmailToCreators && platformEmail && !previewEmailSet.has(platformEmail.toLowerCase())) {
    previewEmailSet.add(platformEmail.toLowerCase())
    previewEmailList.push({ email: platformEmail, firstname: overview.membership.firstName?.trim() || "", pro: true })
  }
  for (const member of teamContacts) {
    if (!member.showEmailToCreators || previewEmailSet.has(member.platformEmail.toLowerCase())) continue
    previewEmailSet.add(member.platformEmail.toLowerCase())
    previewEmailList.push({ email: member.platformEmail, firstname: member.name.trim().split(/\s+/)[0] || "", pro: true })
  }
  const previewBrand = {
    _id: workspace.id,
    name: workspace.name || "Business name",
    description: workspace.description || "",
    tags: [...new Set([...(workspace.categories?.length ? workspace.categories : [workspace.category]), ...workspace.tags].filter(Boolean))],
    emailList: previewEmailList,
    imageUrl: workspace.logoUrl,
    bannerUrl: workspace.cardBannerUrl || workspace.profileBannerUrl || workspace.bannerUrl,
    profileBannerUrl: workspace.profileBannerUrl || workspace.bannerUrl,
    isWeCollabBusinessBrand: true,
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
      await uploadBusinessWorkspaceBanner(file)
      await refresh()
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
      await uploadBusinessWorkspaceCardBanner(file)
      await refresh()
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
      await uploadBusinessWorkspaceLogo(file)
      await refresh()
      setNotice("Business logo uploaded.")
    } catch (cause: any) {
      setError(String(cause?.message || "Could not upload business logo."))
    } finally { setLogoUploading(false) }
  }

  return <>
    <section className="relative overflow-hidden rounded-3xl border border-[#6f6aa1]/35 bg-white shadow-[0_16px_45px_rgba(47,43,84,0.10)]">
      <div className="relative h-32 overflow-hidden bg-gradient-to-r from-[#2f2b54] via-[#6f6aa1] to-[#bf2d99] sm:h-40" style={profileBanner ? { backgroundImage: `linear-gradient(90deg, rgba(31,27,57,.35), rgba(31,27,57,.08)), url("${toPublicUrl(profileBanner)}")`, backgroundPosition: "center", backgroundSize: "cover" } : undefined}>
        {!profileBanner && <><div className="absolute -right-12 -top-24 h-64 w-64 rounded-full border border-white/20" /><div className="absolute right-20 -top-28 h-64 w-64 rounded-full border border-white/15" /><div className="absolute inset-0 bg-gradient-to-r from-[#2f2b54]/35 via-transparent to-[#bf2d99]/25" /></>}
        {canEditProfile && <button type="button" onClick={() => { setError(""); setNotice(""); setBannerManagerOpen(true) }} disabled={profileBannerUploading || cardBannerUploading} className="absolute right-3 top-3 z-10 inline-flex h-10 items-center gap-2 rounded-full border border-white/50 bg-[#211b35]/75 px-3 text-white shadow-md backdrop-blur transition hover:scale-[1.02] hover:bg-[#211b35]/90 disabled:cursor-not-allowed disabled:opacity-60" title="Manage Business banners">
          <ImagePlus size={15} />
          <span className="text-[10px] font-extrabold">{profileBannerUploading || cardBannerUploading ? "Uploading…" : "Manage banners"}</span>
        </button>}
      </div>
      <div className="px-4 pb-5 pt-4 sm:px-6 sm:pb-6 lg:px-7">
        <div className="flex min-h-[76px] flex-wrap items-end justify-between gap-3 sm:min-h-[84px]">
          <div className="flex min-w-0 flex-1 items-end gap-4">
            <div className="relative -mt-11 h-[76px] w-[76px] shrink-0 rounded-full border-4 border-white bg-white shadow-md sm:h-[84px] sm:w-[84px]">
              <span className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-gradient-to-br from-[#f3effb] to-[#e7dff4] text-[#75689f]">{workspace.logoUrl ? <img src={toPublicUrl(workspace.logoUrl)} alt={`${workspace.name || "Business"} logo`} className="h-full w-full object-cover" /> : <Building2 size={29} />}</span>
              {canEditProfile && <button type="button" onClick={() => logoInputRef.current?.click()} disabled={logoUploading} title="Upload business logo" aria-label="Upload business logo" className={`absolute bottom-0 right-0 flex h-7 w-7 items-center justify-center rounded-full border-2 border-white gradient-brand text-white shadow-sm transition ${logoUploading ? "cursor-wait opacity-60" : "hover:scale-105"}`}><ImagePlus size={13} /></button>}
              <input ref={logoInputRef} type="file" accept="image/png,image/jpeg,image/webp" disabled={!canEditProfile || logoUploading} onChange={(event) => { void uploadLogo(event.target.files?.[0]); event.currentTarget.value = "" }} className="sr-only" />
            </div>
            <div className="min-w-0 flex-1 pb-1">
              <div className="text-[9px] font-extrabold uppercase tracking-[.16em] text-[#8a7db5]">Business profile</div>
              <h1 className="mt-1 truncate text-xl font-black tracking-tight text-[#2f2b54] sm:text-2xl">{workspace.name || "Business name"}</h1>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="text-[11px] font-semibold text-[#5e5874] sm:text-xs">{platformEmail || "Platform address is being set up"}</span>
                {categories.map((category) => <span key={category} className="rounded-full bg-[#f3effb] px-2.5 py-1 text-[9px] font-bold text-[#6f629f]">{category}</span>)}
              </div>
            </div>
          </div>
          <div className="flex w-full shrink-0 flex-wrap justify-end gap-2 sm:w-auto">
            <button type="button" onClick={() => setPreviewOpen(true)} className="inline-flex h-9 items-center gap-2 rounded-full border border-[#e5e0ef] bg-white px-4 text-[11px] font-bold text-[#655393] shadow-sm transition hover:border-[#b8acd7] hover:bg-[#faf8ff]"><Eye size={14} />Preview</button>
          </div>
        </div>
      </div>
    </section>
    {notice && <div role="status" className="mt-3 rounded-xl border border-emerald-100 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800">{notice}</div>}
    {error && <div role="alert" className="mt-3 rounded-xl border border-red-100 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-700">{error}</div>}
    {bannerManagerOpen && <BusinessBannerManagerModal
      businessName={workspace.name}
      cardBannerUrl={workspace.cardBannerUrl}
      cardFallbackUrl={workspace.profileBannerUrl || workspace.bannerUrl}
      profileBannerUrl={workspace.profileBannerUrl || workspace.bannerUrl}
      cardUploading={cardBannerUploading}
      profileUploading={profileBannerUploading}
      notice={notice}
      error={error}
      onUploadCard={(file) => void uploadCardBanner(file)}
      onUploadProfile={(file) => void uploadProfileBanner(file)}
      onClose={() => setBannerManagerOpen(false)}
    />}
    {previewOpen && <BusinessBrandPreviewModal brand={previewBrand} onClose={() => setPreviewOpen(false)} />}
  </>
}
