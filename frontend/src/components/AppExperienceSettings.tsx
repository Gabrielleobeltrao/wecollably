import { useEffect, useState } from "react"
import { Bell, BellOff, Check, Download, ExternalLink, Heart, LoaderCircle, Mail, Megaphone, MessageCircle, Smartphone, WalletCards, Zap } from "lucide-react"
import { BrandWordmark } from "./BrandIdentity"
import { getUserPushSettings, removeUserPushSubscription, saveUserPushSubscription, updateUserPushPreferences, type UserPushPreferences, type UserPushSettings } from "../lib/api"
import { usePwaInstall } from "./PwaInstallProvider"

function base64UrlToBytes(value: string) {
  const padded = value + "=".repeat((4 - value.length % 4) % 4)
  const binary = atob(padded.replace(/-/g, "+").replace(/_/g, "/"))
  return Uint8Array.from(binary, char => char.charCodeAt(0))
}

function isIos() {
  return /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
}

const preferenceRows: Array<{
  key: keyof UserPushPreferences
  title: string
  description: string
  Icon: typeof Mail
}> = [
  { key: "inbox", title: "Brand inbox messages", description: "A new email or reply from a brand arrives in your inbox.", Icon: Mail },
  { key: "collabs", title: "Collabs and Talent chats", description: "An agent sends an update or your Talent manager or creator messages you.", Icon: MessageCircle },
  { key: "usage", title: "Usage limits", description: "You use 70% or 90% of your email or AI allowance, or reach its limit.", Icon: Zap },
  { key: "billing", title: "Plan and billing", description: "A payment succeeds or needs attention, or your plan is set to end or nearing its end date.", Icon: WalletCards },
  { key: "affiliate", title: "Creator code activity", description: "Someone selects your supporter code. Their name and email are not included; check your Affiliate dashboard for details.", Icon: Heart },
  { key: "productUpdates", title: "WeCollably™ updates", description: "Occasional product announcements sent by the WeCollably™ team.", Icon: Megaphone },
  { key: "talentOfferCreated", title: "New campaigns and PR offers", description: "Your Talent manager adds a paid campaign or PR for you to review.", Icon: WalletCards },
  { key: "talentOfferManagerDecision", title: "Campaign and PR updates", description: "Your Talent manager changes a decision, edits or cancels an offer, or marks a campaign payment as sent.", Icon: Check },
]

export default function AppExperienceSettings() {
  const { isInstalled, installAvailable, install } = usePwaInstall()
  const [settings, setSettings] = useState<UserPushSettings | null>(null)
  const [subscribedThisDevice, setSubscribedThisDevice] = useState(false)
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">("default")
  const [busy, setBusy] = useState(false)
  const [savingPreference, setSavingPreference] = useState<keyof UserPushPreferences | null>(null)
  const [showInstallHelp, setShowInstallHelp] = useState(false)
  const [message, setMessage] = useState("")
  const ios = typeof navigator !== "undefined" && isIos()

  useEffect(() => {
    let cancelled = false
    if (typeof Notification === "undefined") setPermission("unsupported")
    else setPermission(Notification.permission)

    Promise.all([
      getUserPushSettings(),
      "serviceWorker" in navigator ? navigator.serviceWorker.getRegistration().then(registration => registration?.pushManager.getSubscription() || null) : Promise.resolve(null),
    ]).then(([remote, localSubscription]) => {
      if (cancelled) return
      setSettings(remote)
      setSubscribedThisDevice(!!localSubscription)
      if (remote.configured && localSubscription) setMessage("Notifications are enabled on this device.")
    }).catch(error => {
      if (!cancelled) setMessage(error?.message || "Could not load notification settings.")
    })
    return () => { cancelled = true }
  }, [])

  async function enableNotifications() {
    if (!settings?.configured || !settings.publicKey || !("serviceWorker" in navigator) || !("PushManager" in window) || typeof Notification === "undefined") {
      setMessage("Push notifications are not available in this browser or are not configured yet.")
      return
    }
    if (ios && !isInstalled) {
      setShowInstallHelp(true)
      setMessage("On iPhone and iPad, add WeCollably™ to the Home Screen before enabling notifications.")
      return
    }

    setBusy(true)
    setMessage("")
    try {
      const nextPermission = await Notification.requestPermission()
      setPermission(nextPermission)
      if (nextPermission !== "granted") {
        setMessage(nextPermission === "denied" ? "Notifications are blocked in browser settings. Allow them there, then try again." : "Notification permission was not granted.")
        return
      }

      await navigator.serviceWorker.register("/service-worker.js")
      const readyRegistration = await navigator.serviceWorker.ready
      const existing = await readyRegistration.pushManager.getSubscription()
      const subscription = existing || await readyRegistration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: base64UrlToBytes(settings.publicKey) as BufferSource,
      })
      await saveUserPushSubscription(subscription.toJSON())
      setSubscribedThisDevice(true)
      setSettings(await getUserPushSettings())
      setMessage("Notifications are enabled on this device.")
    } catch (error: any) {
      setMessage(error?.message || "Could not enable notifications on this device.")
    } finally {
      setBusy(false)
    }
  }

  async function disableNotifications() {
    if (!("serviceWorker" in navigator)) return
    setBusy(true)
    setMessage("")
    try {
      const registration = await navigator.serviceWorker.ready
      const subscription = await registration.pushManager.getSubscription()
      if (subscription) {
        await removeUserPushSubscription(subscription.endpoint)
        await subscription.unsubscribe()
      }
      setSubscribedThisDevice(false)
      setSettings(await getUserPushSettings())
      setMessage("Notifications are disabled on this device.")
    } catch (error: any) {
      setMessage(error?.message || "Could not disable notifications.")
    } finally {
      setBusy(false)
    }
  }

  async function installApp() {
    const result = await install()
    if (result === "unavailable" || result === "dismissed") setShowInstallHelp(true)
  }

  async function togglePreference(key: keyof UserPushPreferences) {
    if (!settings || !subscribedThisDevice || !settings.subscribed || savingPreference) return
    const next = { ...settings.preferences, [key]: !settings.preferences[key] }
    setSavingPreference(key)
    setMessage("")
    try {
      const preferences = await updateUserPushPreferences(next)
      setSettings({ ...settings, preferences })
    } catch (error: any) {
      setMessage(error?.message || "Could not update this preference.")
    } finally {
      setSavingPreference(null)
    }
  }

  const notificationChoicesAvailable = Boolean(settings?.configured && settings.subscribed && subscribedThisDevice)

  return (
    <section className="rounded-2xl border border-[#e6e8ec] bg-white p-5 lg:p-6">
      <header className="mb-4 flex items-start gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#f0f2f6] text-[#6f6aa1]"><Smartphone size={16} /></span>
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-[#2f2b54]">App & notifications</h2>
          <p className="mt-0.5 text-xs leading-snug text-[#64748b]">Enable notifications on this device, then choose which alerts you want across your devices.</p>
        </div>
      </header>

      <div className="grid gap-3 lg:grid-cols-2">
        <div className="rounded-2xl border border-[#e6e8ec] bg-[#fafbfc] p-4">
          <div className="flex items-start gap-3">
            <Download size={16} className="mt-0.5 shrink-0 text-[#5e51a8]" />
            <div className="min-w-0 flex-1">
              <div className="text-xs font-bold text-[#2f2b54]">Install <BrandWordmark /></div>
              <p className="mt-1 text-[11px] leading-relaxed text-[#64748b]">Open it from your Home Screen or desktop like an app. Your account and data stay in sync with the website.</p>
              {isInstalled ? <div className="mt-3 inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700"><Check size={13} /> App is installed</div> : <button type="button" onClick={() => void installApp()} className="mt-3 inline-flex h-9 items-center gap-2 rounded-xl bg-[#2f2b54] px-3 text-[11px] font-bold text-white hover:bg-[#443e75]">{installAvailable ? "Install app" : ios ? "How to install" : "Installation help"}<ExternalLink size={12} /></button>}
            </div>
          </div>
          {showInstallHelp && !isInstalled && <div className="mt-3 rounded-xl border border-[#e6e8ec] bg-white p-3 text-[11px] leading-relaxed text-[#475569]">
            {ios ? <><strong className="text-[#2f2b54]">On iPhone or iPad:</strong> open WeCollably™ in Safari, tap Share, choose <strong>Add to Home Screen</strong>, then open the new Home Screen icon.</> : <><strong className="text-[#2f2b54]">On desktop or Android:</strong> use your browser’s Install app option or its menu’s <strong>Add to Home Screen</strong> action.</>}
          </div>}
        </div>

        <div className="rounded-2xl border border-[#e6e8ec] bg-[#fafbfc] p-4">
          <div className="flex items-start gap-3">
            {subscribedThisDevice ? <Bell size={16} className="mt-0.5 shrink-0 text-emerald-600" /> : <BellOff size={16} className="mt-0.5 shrink-0 text-[#5e51a8]" />}
            <div className="min-w-0 flex-1">
              <div className="text-xs font-bold text-[#2f2b54]">Push on this device</div>
              <p className="mt-1 text-[11px] leading-relaxed text-[#64748b]">These alerts are separate from email messages and can be changed at any time.</p>
              {!settings?.configured && <p className="mt-2 text-[10px] font-semibold text-amber-700">Push service is waiting for its server keys to be configured.</p>}
              {settings?.configured && <p className="mt-2 text-[10px] text-[#98a2b3]">{settings.deviceCount} {settings.deviceCount === 1 ? "device" : "devices"} enabled on this account{permission === "denied" ? " · blocked in browser settings" : ""}</p>}
              <button type="button" disabled={busy || !settings?.configured || permission === "unsupported" || (ios && !isInstalled)} onClick={() => void (subscribedThisDevice ? disableNotifications() : enableNotifications())} className={`mt-3 inline-flex h-9 items-center gap-2 rounded-xl px-3 text-[11px] font-bold disabled:cursor-not-allowed disabled:opacity-45 ${subscribedThisDevice ? "border border-[#e6e8ec] bg-white text-[#475569] hover:bg-[#f0f2f6]" : "bg-gradient-to-r from-[#f6c744] via-[#ed8d38] to-[#c449a7] text-white hover:opacity-90"}`}>
                {busy ? <LoaderCircle size={13} className="animate-spin" /> : subscribedThisDevice ? <BellOff size={13} /> : <Bell size={13} />}
                {busy ? "Updating…" : subscribedThisDevice ? "Disable on this device" : ios && !isInstalled ? "Install app first" : "Enable notifications"}
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="mt-4 overflow-hidden rounded-2xl border border-[#e6e8ec]">
        <div className="border-b border-[#eef0f3] px-4 py-3">
          <h3 className="text-xs font-bold text-[#2f2b54]">Choose the alerts you want</h3>
          <p className="mt-0.5 text-[10px] leading-relaxed text-[#64748b]">{notificationChoicesAvailable ? "Your choices apply to every device connected to this account." : "Enable notifications on this device above to unlock these choices. They start on by default."}</p>
        </div>
        <div className="divide-y divide-[#eef0f3]">
          {preferenceRows.filter(({ key }) => {
            if (settings?.talentUser) return ["collabs", "productUpdates", "talentOfferCreated", "talentOfferManagerDecision"].includes(key)
            return (key !== "affiliate" || settings?.affiliateAccessEnabled) && (!key.startsWith("talentOffer") || settings?.talentUser)
          }).map(({ key, title: defaultTitle, description: defaultDescription, Icon }) => {
            const title = settings?.talentUser && key === "collabs" ? "Messages from your Talent manager" : defaultTitle
            const description = settings?.talentUser && key === "collabs"
              ? "A new direct chat message from your Talent manager."
              : defaultDescription
            const enabled = settings?.subscribed ? (settings.preferences[key] ?? true) : true
            const saving = savingPreference === key
            return <div key={key} className="flex items-center gap-3 px-4 py-3">
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-[#f7f3ff] text-[#6f6aa1]"><Icon size={15} /></span>
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-bold text-[#2f2b54]">{title}</div>
                <p className="mt-0.5 text-[10px] leading-relaxed text-[#64748b]">{description}</p>
              </div>
              <button type="button" role="switch" aria-checked={enabled} aria-label={`${enabled ? "Turn off" : "Turn on"} ${title}`} disabled={!notificationChoicesAvailable || !!savingPreference} onClick={() => void togglePreference(key)} className={`relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${enabled ? "bg-[#6f5bc4]" : "bg-[#cbd5e1]"}`}>
                <span className={`absolute top-0.5 grid h-5 w-5 place-items-center rounded-full bg-white shadow-sm transition-transform ${enabled ? "translate-x-[22px]" : "translate-x-0.5"}`}>{saving && <LoaderCircle size={11} className="animate-spin text-[#6f5bc1]" />}</span>
              </button>
            </div>
          })}
        </div>
      </div>

      {message && <p role="status" className="mt-3 rounded-xl border border-[#e6e8ec] bg-[#fafbfc] px-3 py-2 text-[11px] text-[#64748b]">{message}</p>}
    </section>
  )
}
