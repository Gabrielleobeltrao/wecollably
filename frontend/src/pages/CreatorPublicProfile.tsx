import { useEffect, useRef, useState, type FormEvent, type RefObject } from "react"
import { Link, useParams } from "react-router-dom"
import {
  ArrowLeft, ArrowUpRight, Camera, Check, CheckCircle2, Copy, Eye,
  ExternalLink, Globe2, Instagram, LoaderCircle, MapPin, Music2,
  Pencil, Sparkles, UserRound, UsersRound, Youtube,
} from "lucide-react"
import ModalShell from "../components/ModalShell"
import Toast from "../components/Toast"
import {
  API_ORIGIN,
  deleteMyCreatorProfilePhoto,
  fetchCurrentUser,
  getPublicCreatorProfile,
  saveProfile,
  uploadMyCreatorProfilePhoto,
  type PublicCreatorProfile,
} from "../lib/api"

type Platform = "instagram" | "tiktok" | "youtube"
type Editor = "identity" | "about" | "socials" | "location" | "visibility" | "photo" | null

type CreatorSocial = {
  handle: string
  followers: number
  avgViews: number
  engagementRate: number
  verified: boolean
}

type CreatorView = {
  slug: string
  published: boolean
  name: string
  firstName: string
  lastName: string
  photoUrl: string | null
  bio: string
  niche: string
  contentStyle: string
  languages: string[]
  location: string
  city: string
  country: string
  socialAccounts: Partial<Record<Platform, CreatorSocial>>
  visibility: {
    showLocation: boolean
    showContentStyle: boolean
    showLanguages: boolean
    showInstagram: boolean
    showTikTok: boolean
    showYouTube: boolean
  }
}

const EMPTY_VISIBILITY: CreatorView["visibility"] = {
  showLocation: false,
  showContentStyle: false,
  showLanguages: false,
  showInstagram: false,
  showTikTok: false,
  showYouTube: false,
}

function assetUrl(path: string | null | undefined) {
  if (!path) return null
  try { return new URL(path, API_ORIGIN).toString() }
  catch { return null }
}

function toCount(value: unknown) {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? Math.floor(number) : 0
}

function fromOwner(user: any): CreatorView {
  const cp = user?.creatorProfile || {}
  const settings = user?.publicProfile || {}
  const rawSocials = user?.socialAccounts || {}
  const socialAccounts: CreatorView["socialAccounts"] = {}
  for (const platform of ["instagram", "tiktok", "youtube"] as const) {
    const account = rawSocials[platform]
    const enabled = platform === "instagram" ? settings.showInstagram : platform === "tiktok" ? settings.showTikTok : settings.showYouTube
    const handle = String(account?.handle || "").trim()
    if (!enabled || !handle) continue
    socialAccounts[platform] = {
      handle,
      followers: toCount(account?.followers),
      avgViews: toCount(account?.avgViews),
      engagementRate: Math.min(100, Math.max(0, Number(account?.engagementRate) || 0)),
      verified: Boolean(account?.platformVerified),
    }
  }
  const firstName = String(user?.firstName || "")
  const lastName = String(user?.lastName || "")
  return {
    slug: String(settings.slug || ""),
    published: Boolean(settings.published),
    name: [firstName, lastName].filter(Boolean).join(" ").trim() || "Your creator profile",
    firstName,
    lastName,
    photoUrl: assetUrl(user?.profilePhotoUrl || (user?.profilePhotoMime ? "/user/me/profile-photo" : null)),
    bio: String(cp.bio || ""),
    niche: String(cp.niche || ""),
    contentStyle: settings.showContentStyle ? String(cp.contentStyle || "") : "",
    languages: settings.showLanguages && Array.isArray(cp.languages) ? cp.languages.map(String) : [],
    location: settings.showLocation ? [user?.city, user?.country].filter(Boolean).join(", ") : "",
    city: String(user?.city || ""),
    country: String(user?.country || ""),
    socialAccounts,
    visibility: {
      ...EMPTY_VISIBILITY,
      ...Object.fromEntries(Object.keys(EMPTY_VISIBILITY).map((key) => [key, Boolean(settings[key])])),
    } as CreatorView["visibility"],
  }
}

function fromPublic(profile: PublicCreatorProfile): CreatorView {
  const socialAccounts: CreatorView["socialAccounts"] = {}
  for (const platform of ["instagram", "tiktok", "youtube"] as const) {
    const account = profile.socialAccounts?.[platform]
    if (account) socialAccounts[platform] = account
  }
  return {
    slug: profile.slug,
    published: true,
    name: profile.name,
    firstName: profile.name,
    lastName: "",
    photoUrl: assetUrl(profile.photoUrl),
    bio: profile.bio,
    niche: profile.niche,
    contentStyle: profile.contentStyle,
    languages: profile.languages || [],
    location: profile.location,
    city: "",
    country: "",
    socialAccounts,
    visibility: { ...EMPTY_VISIBILITY },
  }
}

function compactNumber(value: number) {
  return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(value)
}

function platformLabel(platform: Platform) {
  if (platform === "instagram") return "Instagram"
  if (platform === "tiktok") return "TikTok"
  return "YouTube"
}

function platformIcon(platform: Platform, size = 17) {
  if (platform === "instagram") return <Instagram size={size} />
  if (platform === "tiktok") return <Music2 size={size} />
  return <Youtube size={size} />
}

function platformHref(platform: Platform, handle: string) {
  const clean = handle.replace(/^@/, "").trim()
  if (!clean) return "#"
  if (platform === "instagram") return `https://instagram.com/${encodeURIComponent(clean)}`
  if (platform === "tiktok") return `https://www.tiktok.com/@${encodeURIComponent(clean)}`
  return `https://www.youtube.com/@${encodeURIComponent(clean)}`
}

function EditPin({ label, onClick, className = "" }: { label: string; onClick: () => void; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Edit ${label}`}
      title={`Edit ${label}`}
      className={`absolute right-4 top-4 z-10 inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#e8e4f5] bg-white/95 text-[#5e51a8] shadow-sm transition hover:-translate-y-0.5 hover:bg-[#f5f1ff] ${className}`}
    >
      <Pencil size={14} />
    </button>
  )
}

function CreatorProfileCanvas({
  profile,
  owner,
  onEdit,
}: {
  profile: CreatorView
  owner: boolean
  onEdit: (editor: Exclude<Editor, null>) => void
}) {
  const socials = (["instagram", "tiktok", "youtube"] as const)
    .map((platform) => [platform, profile.socialAccounts[platform]] as const)
    .filter((entry): entry is readonly [Platform, CreatorSocial] => Boolean(entry[1]))
  const aboutIsEmpty = !profile.bio && !profile.niche && !profile.contentStyle && !profile.languages.length

  return (
    <div className="mx-auto w-full max-w-5xl px-4 pb-12 sm:px-7 lg:px-10">
      <section className="relative overflow-hidden rounded-[30px] border border-[#e7e2f1] bg-white shadow-[0_22px_65px_rgba(47,43,84,0.10)]">
        <div className="relative h-36 overflow-hidden bg-gradient-to-br from-[#2f2b54] via-[#55477f] to-[#bf2d99] sm:h-48">
          <div className="absolute -right-12 -top-28 h-72 w-72 rounded-full bg-amber-300/20 blur-3xl" />
          <div className="absolute -bottom-36 left-1/3 h-64 w-64 rounded-full bg-pink-300/20 blur-3xl" />
          <div className="absolute inset-0 opacity-20" style={{ backgroundImage: "radial-gradient(#fff 0.7px, transparent 0.7px)", backgroundSize: "17px 17px" }} />
          {owner && <EditPin label="profile details" onClick={() => onEdit("about")} className="right-5 top-5" />}
        </div>

        <div className="relative px-5 pb-7 sm:px-9 sm:pb-9">
          <div className="-mt-14 flex flex-col gap-4 sm:-mt-[74px] sm:flex-row sm:items-end sm:gap-6">
            <div className="relative h-28 w-28 shrink-0 sm:h-36 sm:w-36">
              <div className="h-full w-full overflow-hidden rounded-[30px] border-[5px] border-white bg-gradient-to-br from-[#fff1cd] via-[#f5d8ee] to-[#c8bcf4] shadow-lg">
                {profile.photoUrl ? (
                  <img src={profile.photoUrl} alt={profile.name} className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-4xl font-black text-[#5e51a8] sm:text-5xl">
                    {profile.name.slice(0, 1).toUpperCase() || <UserRound size={38} />}
                  </div>
                )}
              </div>
              {owner && (
                <button type="button" onClick={() => onEdit("photo")} title="Edit profile photo" aria-label="Edit profile photo" className="absolute -bottom-1 -right-1 inline-flex h-10 w-10 items-center justify-center rounded-full border-4 border-white bg-gradient-to-br from-[#2f2b54] to-[#bf2d99] text-white shadow-md transition hover:scale-105">
                  <Camera size={16} />
                </button>
              )}
            </div>
            <div className="min-w-0 flex-1 pb-1">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="break-words text-2xl font-black tracking-tight text-[#2f2b54] sm:text-4xl">{profile.name}</h1>
                    {profile.published && <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[9px] font-extrabold uppercase tracking-[0.12em] text-emerald-700"><CheckCircle2 size={12} /> Creator profile</span>}
                  </div>
                  {profile.niche && <p className="mt-2 text-sm font-bold text-[#8069ad] sm:text-base">{profile.niche}</p>}
                  {profile.location && <p className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-[#77718f]"><MapPin size={13} /> {profile.location}</p>}
                </div>
                {owner && <button type="button" onClick={() => onEdit("identity")} className="mt-1 hidden shrink-0 items-center gap-1.5 rounded-full border border-[#e8e4f5] bg-white px-3 py-2 text-[10px] font-bold text-[#5e51a8] hover:bg-[#f8f5ff] sm:inline-flex"><Pencil size={12} /> Edit name</button>}
              </div>
            </div>
          </div>

          {owner && <button type="button" onClick={() => onEdit("identity")} className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-[#e8e4f5] bg-white px-3 py-2 text-[10px] font-bold text-[#5e51a8] hover:bg-[#f8f5ff] sm:hidden"><Pencil size={12} /> Edit name</button>}

          <div className="mt-7 grid gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(270px,0.7fr)]">
            <section className="relative min-w-0 rounded-3xl border border-[#eeeaf5] bg-[#fcfbff] p-5 sm:p-6">
              {owner && <EditPin label="about" onClick={() => onEdit("about")} />}
              <div className="flex items-center gap-2 text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#8a7db5]"><Sparkles size={13} /> About</div>
              {profile.bio ? <p className="mt-4 whitespace-pre-wrap text-sm leading-7 text-[#514a6b] sm:text-base">{profile.bio}</p> : <p className="mt-4 text-sm leading-6 text-[#948eaa]">{owner ? "Add a short introduction so brands can understand your voice and the content you create." : "This creator has not added an introduction yet."}</p>}
              {aboutIsEmpty && owner && <button type="button" onClick={() => onEdit("about")} className="mt-4 inline-flex items-center gap-1.5 text-xs font-bold text-[#5e51a8] hover:text-[#bf2d99]">Complete your profile <ArrowUpRight size={13} /></button>}
            </section>

            <section className="relative min-w-0 rounded-3xl border border-[#eeeaf5] bg-white p-5 sm:p-6">
              {owner && <EditPin label="profile visibility" onClick={() => onEdit("visibility")} />}
              <div className="flex items-center gap-2 text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#8a7db5]"><Globe2 size={13} /> Creator details</div>
              <div className="mt-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#fcfbff] px-3 py-2.5">
                  <div className="flex min-w-0 items-center gap-2 text-xs text-[#77718f]"><MapPin size={13} className="shrink-0" /><span className="truncate">{profile.location || (owner ? "Add a public city and country" : "Location not shared")}</span></div>
                  {owner && <button type="button" onClick={() => onEdit("location")} className="shrink-0 text-[10px] font-bold text-[#5e51a8] hover:text-[#bf2d99]">Edit</button>}
                </div>
                {profile.contentStyle && <div><div className="text-[10px] font-bold uppercase tracking-wide text-[#a19ab4]">Content style</div><p className="mt-1 text-sm leading-6 text-[#514a6b]">{profile.contentStyle}</p></div>}
                {profile.languages.length > 0 && <div><div className="text-[10px] font-bold uppercase tracking-wide text-[#a19ab4]">Languages</div><div className="mt-2 flex flex-wrap gap-1.5">{profile.languages.map((language) => <span key={language} className="rounded-full bg-[#f3effb] px-2.5 py-1 text-[10px] font-bold text-[#62558a]">{language}</span>)}</div></div>}
                {owner && <button type="button" onClick={() => onEdit("visibility")} className="inline-flex items-center gap-1.5 text-[10px] font-bold text-[#5e51a8] hover:text-[#bf2d99]"><Eye size={12} /> Choose what is public</button>}
                {!profile.contentStyle && profile.languages.length === 0 && <p className="text-xs leading-5 text-[#948eaa]">Add optional details to help brands understand your audience and content.</p>}
              </div>
            </section>
          </div>

          <section className="relative mt-4 rounded-3xl border border-[#eeeaf5] bg-white p-5 sm:p-6">
            {owner && <EditPin label="social accounts" onClick={() => onEdit("socials")} />}
            <div className="flex flex-wrap items-center justify-between gap-3 pr-10">
              <div>
                <div className="flex items-center gap-2 text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#8a7db5]"><UsersRound size={13} /> Social accounts</div>
                <p className="mt-1 text-xs text-[#9891aa]">Your selected channels and audience details.</p>
              </div>
              {owner && <button type="button" onClick={() => onEdit("socials")} className="inline-flex items-center gap-1.5 rounded-full border border-[#e8e4f5] px-3 py-2 text-[10px] font-bold text-[#5e51a8] hover:bg-[#f8f5ff]"><Pencil size={12} /> Edit accounts</button>}
            </div>
            {socials.length ? (
              <div className="mt-5 grid gap-3 md:grid-cols-3">
                {socials.map(([platform, account]) => (
                  <a key={platform} href={platformHref(platform, account.handle)} target="_blank" rel="noreferrer" className="group flex min-w-0 items-center gap-3 rounded-2xl border border-[#efedf5] bg-[#fdfcff] p-4 transition hover:-translate-y-0.5 hover:border-[#d9d0ef] hover:shadow-md">
                    <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-white ${platform === "instagram" ? "bg-gradient-to-br from-amber-400 via-pink-500 to-purple-600" : platform === "tiktok" ? "bg-[#2f2b54]" : "bg-red-500"}`}>{platformIcon(platform)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="flex min-w-0 items-center gap-1.5 text-xs font-bold text-[#2f2b54]">{platformLabel(platform)} {account.verified && <CheckCircle2 size={12} className="shrink-0 text-emerald-500" />}</span>
                      <span className="mt-1 block truncate text-[11px] text-[#77718f]">@{account.handle.replace(/^@/, "")}</span>
                      {account.followers > 0 && <span className="mt-2 block text-[10px] font-bold text-[#5e51a8]">{compactNumber(account.followers)} followers</span>}
                      {(account.avgViews > 0 || account.engagementRate > 0) && <span className="mt-1 block text-[9px] text-[#817a95]">{account.avgViews > 0 ? `${compactNumber(account.avgViews)} avg views` : ""}{account.avgViews > 0 && account.engagementRate > 0 ? " · " : ""}{account.engagementRate > 0 ? `${account.engagementRate}% engagement` : ""}</span>}
                      {!account.verified && (account.followers > 0 || account.avgViews > 0 || account.engagementRate > 0) && <span className="mt-1 block text-[8px] font-medium text-[#a19ab4]">Self-reported metrics</span>}
                    </span>
                    <ExternalLink size={13} className="shrink-0 text-[#b2abc3] transition group-hover:text-[#5e51a8]" />
                  </a>
                ))}
              </div>
            ) : (
              <div className="mt-4 rounded-2xl border border-dashed border-[#e5e0f0] bg-[#fcfbff] px-4 py-6 text-center">
                <p className="text-xs text-[#948eaa]">{owner ? "Add the channels you want brands to see." : "No social accounts are public yet."}</p>
                {owner && <button type="button" onClick={() => onEdit("socials")} className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#2f2b54] to-[#bf2d99] px-4 py-2 text-[10px] font-bold text-white"><Pencil size={12} /> Add social accounts</button>}
              </div>
            )}
          </section>
        </div>
      </section>

      {owner && <p className="mx-auto mt-4 max-w-2xl text-center text-[10px] leading-5 text-[#9891aa]">This is the same profile visitors see. Use the edit controls to update a section; private account and shipping details are not shown here.</p>}
      {!owner && <div className="mt-7 text-center text-xs text-[#a09ab0]">Creator profile · <Link to="/" className="font-bold text-[#6f62a2] hover:text-[#bf2d99]">WeCollably</Link></div>}
    </div>
  )
}

function ToggleRow({ label, checked, onChange, disabled = false }: { label: string; checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean }) {
  return (
    <label className={`flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-[#eeeaf5] px-3.5 py-3 ${disabled ? "opacity-50" : "hover:bg-[#fcfbff]"}`}>
      <span className="text-xs font-semibold text-[#514a6b]">{label}</span>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} className="h-4 w-4 accent-[#6f62a2]" />
    </label>
  )
}

function EditField({ label, value, onChange, multiline = false, type = "text", placeholder = "" }: {
  label: string; value: string; onChange: (value: string) => void; multiline?: boolean; type?: string; placeholder?: string
}) {
  const cls = "mt-1.5 w-full rounded-xl border border-[#e6e2ef] bg-white px-3.5 text-sm text-[#2f2b54] outline-none transition focus:border-[#8778bb] focus:ring-2 focus:ring-[#8778bb]/10"
  return (
    <label className="block text-[10px] font-extrabold uppercase tracking-wide text-[#77718f]">
      {label}
      {multiline ? <textarea rows={4} value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} className={`${cls} min-h-24 py-3 normal-case tracking-normal`} /> : <input type={type} value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} className={`${cls} h-11 normal-case tracking-normal`} />}
    </label>
  )
}

function EditorContent({
  editor,
  identity,
  setIdentity,
  about,
  setAbout,
  socials,
  setSocials,
  location,
  setLocation,
  visibility,
  setVisibility,
  user,
  photoInput,
  onPhotoFile,
  onRemovePhoto,
  photoBusy,
}: {
  editor: Exclude<Editor, null>
  identity: { firstName: string; lastName: string }
  setIdentity: (value: { firstName: string; lastName: string }) => void
  about: { niche: string; bio: string; contentStyle: string; languages: string }
  setAbout: (value: { niche: string; bio: string; contentStyle: string; languages: string }) => void
  socials: Record<Platform, { handle: string; followers: string; avgViews: string; engagementRate: string }>
  setSocials: (value: Record<Platform, { handle: string; followers: string; avgViews: string; engagementRate: string }>) => void
  location: { city: string; country: string }
  setLocation: (value: { city: string; country: string }) => void
  visibility: CreatorView["visibility"]
  setVisibility: (value: CreatorView["visibility"]) => void
  user: any
  photoInput: RefObject<HTMLInputElement | null>
  onPhotoFile: (file?: File) => void
  onRemovePhoto: () => void
  photoBusy: boolean
}) {
  if (editor === "identity") return <div className="grid gap-4 p-5 sm:grid-cols-2"><EditField label="First name" value={identity.firstName} onChange={(firstName) => setIdentity({ ...identity, firstName })} /><EditField label="Last name" value={identity.lastName} onChange={(lastName) => setIdentity({ ...identity, lastName })} /><p className="text-[10px] leading-5 text-[#9891aa] sm:col-span-2">This is the name shown on your public creator page. Your WeCollably email handle remains unchanged.</p></div>
  if (editor === "about") return <div className="space-y-4 overflow-y-auto p-5"><EditField label="Niche" value={about.niche} onChange={(niche) => setAbout({ ...about, niche })} placeholder="Beauty, fashion, wellness…" /><EditField label="Introduction" value={about.bio} onChange={(bio) => setAbout({ ...about, bio })} multiline placeholder="Tell brands who you are and what you create." /><EditField label="Content style" value={about.contentStyle} onChange={(contentStyle) => setAbout({ ...about, contentStyle })} placeholder="GRWM, product reviews, travel…" /><EditField label="Languages" value={about.languages} onChange={(languages) => setAbout({ ...about, languages })} placeholder="English, Portuguese" /><p className="text-[10px] leading-5 text-[#9891aa]">Use commas between languages. Content style and languages appear publicly only when enabled in Profile visibility.</p></div>
  if (editor === "location") return <div className="grid gap-4 p-5 sm:grid-cols-2"><EditField label="City" value={location.city} onChange={(city) => setLocation({ ...location, city })} /><EditField label="Country" value={location.country} onChange={(country) => setLocation({ ...location, country })} /><p className="text-[10px] leading-5 text-[#9891aa] sm:col-span-2">Only city and country can appear on the public profile. Your street and shipping addresses remain private.</p></div>
  if (editor === "visibility") return (
    <div className="space-y-2 overflow-y-auto p-5">
      <p className="mb-4 text-xs leading-5 text-[#77718f]">Choose which optional information visitors can see. Your private email, birthday, phone number and shipping addresses are never published.</p>
      <ToggleRow label="City and country" checked={visibility.showLocation} onChange={(showLocation) => setVisibility({ ...visibility, showLocation })} disabled={!location.city && !location.country} />
      <ToggleRow label="Content style" checked={visibility.showContentStyle} onChange={(showContentStyle) => setVisibility({ ...visibility, showContentStyle })} disabled={!about.contentStyle} />
      <ToggleRow label="Languages" checked={visibility.showLanguages} onChange={(showLanguages) => setVisibility({ ...visibility, showLanguages })} disabled={!about.languages.trim()} />
      {(["instagram", "tiktok", "youtube"] as const).map((platform) => {
        const visibilityKey = platform === "instagram" ? "showInstagram" : platform === "tiktok" ? "showTikTok" : "showYouTube"
        return <ToggleRow key={platform} label={platformLabel(platform)} checked={visibility[visibilityKey]} onChange={(enabled) => setVisibility({ ...visibility, [visibilityKey]: enabled })} disabled={!socials[platform].handle.trim()} />
      })}
    </div>
  )
  if (editor === "photo") return <div className="space-y-4 p-5"><input ref={photoInput} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(event) => onPhotoFile(event.target.files?.[0])} /><div className="rounded-2xl border border-dashed border-[#ded8eb] bg-[#fcfbff] p-6 text-center"><span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#f1edfa] text-[#6f62a2]"><Camera size={22} /></span><p className="mt-3 text-sm font-bold text-[#2f2b54]">Profile photo</p><p className="mt-1 text-[10px] leading-5 text-[#8b849f]">Upload a JPG, PNG or WebP image up to 5 MB. WeCollably stores an optimized copy.</p><button type="button" disabled={photoBusy} onClick={() => photoInput.current?.click()} className="mt-4 inline-flex h-10 items-center gap-2 rounded-full bg-gradient-to-r from-[#2f2b54] to-[#bf2d99] px-5 text-xs font-bold text-white disabled:opacity-50">{photoBusy ? <LoaderCircle size={14} className="animate-spin" /> : <Camera size={14} />} Choose photo</button></div>{user?.profilePhotoMime && <button type="button" disabled={photoBusy} onClick={onRemovePhoto} className="h-10 rounded-full border border-red-200 px-4 text-xs font-bold text-red-600 hover:bg-red-50 disabled:opacity-50">Remove current photo</button>}</div>

  return <div className="space-y-4 overflow-y-auto p-5"><p className="text-xs leading-5 text-[#77718f]">Add the social profiles and audience numbers you want to display. These values also remain available to your pitch templates.</p>{(["instagram", "tiktok", "youtube"] as const).map((platform) => <div key={platform} className="rounded-2xl border border-[#eeeaf5] p-4"><div className="mb-3 flex items-center gap-2 text-xs font-bold text-[#2f2b54]">{platformIcon(platform, 15)} {platformLabel(platform)}</div><div className="grid gap-3 sm:grid-cols-2"><EditField label="Handle or channel" value={socials[platform].handle} onChange={(handle) => setSocials({ ...socials, [platform]: { ...socials[platform], handle } })} placeholder={platform === "youtube" ? "Your channel" : "@username"} /><EditField label="Followers / subscribers" type="number" value={socials[platform].followers} onChange={(followers) => setSocials({ ...socials, [platform]: { ...socials[platform], followers } })} /><EditField label="Average views" type="number" value={socials[platform].avgViews} onChange={(avgViews) => setSocials({ ...socials, [platform]: { ...socials[platform], avgViews } })} /><EditField label="Engagement rate (%)" type="number" value={socials[platform].engagementRate} onChange={(engagementRate) => setSocials({ ...socials, [platform]: { ...socials[platform], engagementRate } })} /></div></div>)}</div>
}

function EditorModal({
  editor,
  identity,
  setIdentity,
  about,
  setAbout,
  socials,
  setSocials,
  location,
  setLocation,
  visibility,
  setVisibility,
  user,
  photoInput,
  onPhotoFile,
  onRemovePhoto,
  photoBusy,
  saving,
  onClose,
  onSave,
}: {
  editor: Exclude<Editor, null>
  identity: { firstName: string; lastName: string }
  setIdentity: (value: { firstName: string; lastName: string }) => void
  about: { niche: string; bio: string; contentStyle: string; languages: string }
  setAbout: (value: { niche: string; bio: string; contentStyle: string; languages: string }) => void
  socials: Record<Platform, { handle: string; followers: string; avgViews: string; engagementRate: string }>
  setSocials: (value: Record<Platform, { handle: string; followers: string; avgViews: string; engagementRate: string }>) => void
  location: { city: string; country: string }
  setLocation: (value: { city: string; country: string }) => void
  visibility: CreatorView["visibility"]
  setVisibility: (value: CreatorView["visibility"]) => void
  user: any
  photoInput: RefObject<HTMLInputElement | null>
  onPhotoFile: (file?: File) => void
  onRemovePhoto: () => void
  photoBusy: boolean
  saving: boolean
  onClose: () => void
  onSave: (event: FormEvent) => void
}) {
  const titles: Record<Exclude<Editor, null>, { title: string; subtitle: string }> = {
    identity: { title: "Edit creator name", subtitle: "This is the name brands see on your public page." },
    about: { title: "Edit your introduction", subtitle: "Shape the way brands understand your content and audience." },
    socials: { title: "Edit social accounts", subtitle: "Choose your handles and audience details for your profile and pitch templates." },
    location: { title: "Edit public location", subtitle: "Only city and country can be displayed publicly." },
    visibility: { title: "Profile visibility", subtitle: "Choose optional details to show on your public page." },
    photo: { title: "Edit profile photo", subtitle: "Your photo appears on your public creator profile." },
  }
  const config = titles[editor]
  const isPhoto = editor === "photo"
  return (
    <ModalShell title={config.title} subtitle={config.subtitle} size="lg" onClose={onClose} footer={!isPhoto ? <div className="flex justify-end gap-2"><button type="button" onClick={onClose} className="h-10 rounded-full border border-[#e6e8ec] px-4 text-xs font-bold text-[#64748b]">Cancel</button><button type="submit" form="creator-profile-editor" disabled={saving} className="inline-flex h-10 items-center gap-2 rounded-full bg-gradient-to-r from-[#2f2b54] to-[#bf2d99] px-5 text-xs font-bold text-white disabled:opacity-50">{saving ? <LoaderCircle size={13} className="animate-spin" /> : <Check size={13} />} Save changes</button></div> : undefined}>
      {isPhoto ? <EditorContent editor={editor} identity={identity} setIdentity={setIdentity} about={about} setAbout={setAbout} socials={socials} setSocials={setSocials} location={location} setLocation={setLocation} visibility={visibility} setVisibility={setVisibility} user={user} photoInput={photoInput} onPhotoFile={onPhotoFile} onRemovePhoto={onRemovePhoto} photoBusy={photoBusy} /> : <form id="creator-profile-editor" onSubmit={onSave} className="min-h-0 flex-1" onKeyDown={(event) => { if (event.key === "Enter" && editor !== "socials") { const target = event.target as HTMLElement; if (target.tagName !== "TEXTAREA") event.preventDefault() } }}><EditorContent editor={editor} identity={identity} setIdentity={setIdentity} about={about} setAbout={setAbout} socials={socials} setSocials={setSocials} location={location} setLocation={setLocation} visibility={visibility} setVisibility={setVisibility} user={user} photoInput={photoInput} onPhotoFile={onPhotoFile} onRemovePhoto={onRemovePhoto} photoBusy={photoBusy} /></form>}
    </ModalShell>
  )
}

export function CreatorProfileOwnerView({ onBack, onSaved }: { onBack: () => void; onSaved?: (user: any) => void }) {
  const [user, setUser] = useState<any>(null)
  const [profile, setProfile] = useState<CreatorView | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [photoBusy, setPhotoBusy] = useState(false)
  const [editor, setEditor] = useState<Editor>(null)
  const [toast, setToast] = useState<{ type: "success" | "error" | "info"; message: string } | null>(null)
  const [identity, setIdentity] = useState({ firstName: "", lastName: "" })
  const [about, setAbout] = useState({ niche: "", bio: "", contentStyle: "", languages: "" })
  const [location, setLocation] = useState({ city: "", country: "" })
  const [visibility, setVisibility] = useState(EMPTY_VISIBILITY)
  const [socials, setSocials] = useState<Record<Platform, { handle: string; followers: string; avgViews: string; engagementRate: string }>>({
    instagram: { handle: "", followers: "", avgViews: "", engagementRate: "" },
    tiktok: { handle: "", followers: "", avgViews: "", engagementRate: "" },
    youtube: { handle: "", followers: "", avgViews: "", engagementRate: "" },
  })
  const [photoVersion, setPhotoVersion] = useState(Date.now())
  const photoInput = useRef<HTMLInputElement>(null)

  async function load() {
    setLoading(true)
    try {
      const fresh = await fetchCurrentUser({ globalLoading: false, timeoutMs: 15_000 })
      if (!fresh) throw new Error("Could not load your creator profile")
      setUser(fresh)
      setProfile(fromOwner(fresh))
      onSaved?.(fresh)
    } catch (error: any) {
      setToast({ type: "error", message: error?.message || "Could not load your creator profile." })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { void load() }, [])

  function openEditor(kind: Exclude<Editor, null>) {
    if (!user || !profile) return
    const cp = user.creatorProfile || {}
    const raw = user.socialAccounts || {}
    setIdentity({ firstName: String(user.firstName || ""), lastName: String(user.lastName || "") })
    setAbout({ niche: String(cp.niche || ""), bio: String(cp.bio || ""), contentStyle: String(cp.contentStyle || ""), languages: Array.isArray(cp.languages) ? cp.languages.join(", ") : "" })
    setLocation({ city: String(user.city || ""), country: String(user.country || "") })
    setVisibility({
      showLocation: Boolean(user.publicProfile?.showLocation),
      showContentStyle: Boolean(user.publicProfile?.showContentStyle),
      showLanguages: Boolean(user.publicProfile?.showLanguages),
      showInstagram: Boolean(user.publicProfile?.showInstagram),
      showTikTok: Boolean(user.publicProfile?.showTikTok),
      showYouTube: Boolean(user.publicProfile?.showYouTube),
    })
    setSocials({
      instagram: { handle: String(raw.instagram?.handle || ""), followers: String(raw.instagram?.followers || ""), avgViews: String(raw.instagram?.avgViews || ""), engagementRate: String(raw.instagram?.engagementRate || "") },
      tiktok: { handle: String(raw.tiktok?.handle || ""), followers: String(raw.tiktok?.followers || ""), avgViews: String(raw.tiktok?.avgViews || ""), engagementRate: String(raw.tiktok?.engagementRate || "") },
      youtube: { handle: String(raw.youtube?.handle || ""), followers: String(raw.youtube?.followers || ""), avgViews: String(raw.youtube?.avgViews || ""), engagementRate: String(raw.youtube?.engagementRate || "") },
    })
    setEditor(kind)
  }

  async function updateProfile(patch: Record<string, unknown>) {
    setSaving(true)
    try {
      const updated = await saveProfile(patch)
      if (!updated) throw new Error("Profile update did not return the saved account")
      setUser(updated)
      setProfile(fromOwner(updated))
      onSaved?.(updated)
      setEditor(null)
      setToast({ type: "success", message: "Profile updated." })
    } catch (error: any) {
      setToast({ type: "error", message: error?.message || "Could not save profile changes." })
    } finally {
      setSaving(false)
    }
  }

  async function saveEditor(event: FormEvent) {
    event.preventDefault()
    if (!editor) return
    if (editor === "identity") return updateProfile({ firstName: identity.firstName.trim(), lastName: identity.lastName.trim() })
    if (editor === "about") return updateProfile({ creatorProfile: { niche: about.niche.trim(), bio: about.bio.trim(), contentStyle: about.contentStyle.trim(), languages: about.languages.split(",").map((value) => value.trim()).filter(Boolean) } })
    if (editor === "location") return updateProfile({ city: location.city.trim(), country: location.country.trim() })
    if (editor === "visibility") return updateProfile({ publicProfile: visibility })
    if (editor === "socials") return updateProfile({ socialAccounts: socials })
  }

  async function publishToggle() {
    if (!profile) return
    await updateProfile({ publicProfile: { published: !profile.published } })
  }

  async function handlePhotoFile(file?: File) {
    if (!file) return
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 5 * 1024 * 1024) {
      setToast({ type: "error", message: "Choose a JPG, PNG or WebP image up to 5 MB." })
      if (photoInput.current) photoInput.current.value = ""
      return
    }
    setPhotoBusy(true)
    try {
      await uploadMyCreatorProfilePhoto(file)
      const fresh = await fetchCurrentUser({ globalLoading: false })
      if (!fresh) throw new Error("Photo uploaded, but the profile could not refresh.")
      setUser(fresh)
      setProfile(fromOwner(fresh))
      onSaved?.(fresh)
      setPhotoVersion(Date.now())
      setEditor(null)
      setToast({ type: "success", message: "Profile photo updated." })
    } catch (error: any) {
      setToast({ type: "error", message: error?.message || "Could not upload profile photo." })
    } finally {
      setPhotoBusy(false)
      if (photoInput.current) photoInput.current.value = ""
    }
  }

  async function removePhoto() {
    setPhotoBusy(true)
    try {
      await deleteMyCreatorProfilePhoto()
      const fresh = await fetchCurrentUser({ globalLoading: false })
      if (!fresh) throw new Error("Photo removed, but the profile could not refresh.")
      setUser(fresh)
      setProfile(fromOwner(fresh))
      onSaved?.(fresh)
      setPhotoVersion(Date.now())
      setEditor(null)
      setToast({ type: "success", message: "Profile photo removed." })
    } catch (error: any) {
      setToast({ type: "error", message: error?.message || "Could not remove profile photo." })
    } finally {
      setPhotoBusy(false)
    }
  }

  async function copyLink() {
    if (!profile?.slug) return
    const url = `${window.location.origin}/creator/${profile.slug}`
    try {
      await navigator.clipboard.writeText(url)
      setToast({ type: "success", message: "Public profile link copied." })
    } catch {
      setToast({ type: "error", message: "Could not copy the link. Copy it from the address bar instead." })
    }
  }

  const publicLink = profile?.slug ? `${window.location.origin}/creator/${profile.slug}` : ""
  const photoUrl = profile?.photoUrl ? `${profile.photoUrl}${profile.photoUrl.includes("?") ? "&" : "?"}refresh=${photoVersion}` : null

  return (
    <main className="min-h-[calc(100dvh-20px)] bg-[#f7f6fb] pb-10">
      <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-3 px-4 pb-5 pt-6 sm:px-7 lg:px-10">
        <div className="flex items-center gap-3">
          <button type="button" onClick={onBack} className="inline-flex h-10 items-center gap-2 rounded-full border border-[#e8e4f1] bg-white px-4 text-xs font-bold text-[#5a5374] shadow-sm hover:bg-[#fbfaff]"><ArrowLeft size={14} /> Account</button>
          <div className="hidden sm:block"><div className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#a09ab0]">Creator profile</div><div className="mt-0.5 text-xs font-semibold text-[#5c5574]">Public view and editing</div></div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-[10px] font-extrabold ${profile?.published ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>
            {profile?.published ? <><CheckCircle2 size={13} /> Published</> : <><Eye size={13} /> Private preview</>}
          </span>
          <button type="button" onClick={() => void copyLink()} disabled={!profile?.published || !profile?.slug} className="inline-flex h-10 items-center gap-1.5 rounded-full border border-[#e5e0ef] bg-white px-3.5 text-[10px] font-bold text-[#5e51a8] hover:bg-[#f8f5ff] disabled:cursor-not-allowed disabled:opacity-40"><Copy size={13} /> Copy link</button>
          {profile?.published && publicLink && <a href={publicLink} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center gap-1.5 rounded-full border border-[#e5e0ef] bg-white px-3.5 text-[10px] font-bold text-[#5e51a8] hover:bg-[#f8f5ff]"><ExternalLink size={13} /> Open public page</a>}
          <button type="button" onClick={() => void publishToggle()} disabled={saving || loading || !String(user?.firstName || user?.lastName || "").trim()} className={`inline-flex h-10 items-center gap-1.5 rounded-full px-4 text-[10px] font-extrabold text-white shadow-sm disabled:cursor-not-allowed disabled:opacity-50 ${profile?.published ? "bg-[#5e5874] hover:bg-[#4e4963]" : "bg-gradient-to-r from-[#2f2b54] to-[#bf2d99] hover:opacity-90"}`}>
            {saving ? <LoaderCircle size={13} className="animate-spin" /> : profile?.published ? <Eye size={13} /> : <Globe2 size={13} />}
            {profile?.published ? "Unpublish" : "Publish profile"}
          </button>
        </div>
      </div>

      {loading || !profile ? (
        <div className="mx-auto max-w-5xl px-4 sm:px-7 lg:px-10"><div className="rounded-3xl border border-[#e7e2f1] bg-white p-10 text-center text-sm text-[#716a88]"><LoaderCircle size={19} className="mx-auto mb-3 animate-spin text-[#6f62a2]" />Loading your profile…</div></div>
      ) : (
        <CreatorProfileCanvas
          profile={{ ...profile, photoUrl }}
          owner
          onEdit={(kind) => openEditor(kind)}
        />
      )}

      {editor && (
        <EditorModal
          editor={editor}
          identity={identity} setIdentity={setIdentity}
          about={about} setAbout={setAbout}
          socials={socials} setSocials={setSocials}
          location={location} setLocation={setLocation}
          visibility={visibility} setVisibility={setVisibility}
          user={user}
          photoInput={photoInput}
          onPhotoFile={(file) => void handlePhotoFile(file)}
          onRemovePhoto={() => void removePhoto()}
          photoBusy={photoBusy}
          saving={saving}
          onClose={() => !saving && !photoBusy && setEditor(null)}
          onSave={(event) => void saveEditor(event)}
        />
      )}
      {toast && <Toast open type={toast.type} message={toast.message} onClose={() => setToast(null)} />}
    </main>
  )
}

export default function PublicCreatorProfilePage() {
  const { slug = "" } = useParams()
  const [profile, setProfile] = useState<CreatorView | null>(null)
  const [loading, setLoading] = useState(true)
  const [missing, setMissing] = useState(false)

  useEffect(() => {
    let active = true
    setLoading(true)
    setMissing(false)
    getPublicCreatorProfile(slug)
      .then((data) => { if (active) setProfile(fromPublic(data)) })
      .catch(() => { if (active) setMissing(true) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [slug])

  return (
    <main className="min-h-screen bg-[#f7f6fb] py-8 sm:py-12">
      {loading ? <div className="mx-auto max-w-5xl px-4 sm:px-7"><div className="rounded-3xl border border-[#e7e2f1] bg-white p-10 text-center text-sm text-[#716a88]"><LoaderCircle size={19} className="mx-auto mb-3 animate-spin text-[#6f62a2]" />Loading creator profile…</div></div>
        : missing || !profile ? <div className="mx-auto max-w-lg px-4 text-center"><div className="rounded-[28px] border border-[#e7e2f1] bg-white px-7 py-10 shadow-sm"><span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#f3effb] text-[#7163a3]"><UserRound size={25} /></span><h1 className="mt-4 text-xl font-bold text-[#2f2b54]">Profile unavailable</h1><p className="mt-2 text-sm leading-6 text-[#77718f]">This creator page may be private or the link may no longer be active.</p><Link to="/" className="mt-5 inline-flex h-10 items-center rounded-full bg-gradient-to-r from-[#2f2b54] to-[#bf2d99] px-5 text-xs font-bold text-white">Explore WeCollably</Link></div></div>
        : <CreatorProfileCanvas profile={profile} owner={false} onEdit={() => {}} />}
    </main>
  )
}
