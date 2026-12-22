import { useCallback, useEffect, useRef, useState } from "react"
import { useNavigate, useSearchParams } from "react-router-dom"
import {
  Megaphone, Mail, Plus, Send, Clock, CheckCircle2, X, Trash2, Edit3,
  Play, Pause, RefreshCw, Users, AlertCircle, Calendar, ChevronDown,
  MousePointerClick, ExternalLink, BarChart3, Globe, RotateCcw,
  Inbox as InboxIcon, Archive, ArrowLeft, Settings2, Paperclip,
  Filter as FilterIcon, Search, Bell,
  ChevronRight, Smartphone, Gift, MailPlus,
} from "lucide-react"
import Portal from "../components/Portal"
import ModalShell from "../components/ModalShell"
import AccountMultiSelect from "../components/admin/AccountMultiSelect"
import SimpleEmailEditor from "../components/SimpleEmailEditor"
import EmailHtmlPreview, { plainTextToEmailHtml } from "../components/EmailHtmlPreview"
import { scrollElementToTopOfContainer } from "../lib/scrollToLatestMessage"
import { prepareEmailHtmlForExternalLinks } from "../lib/emailHtmlLinks"
import Toast from "../components/Toast"
import {
  isAdmin,
  listMarketingCampaigns, createMarketingCampaign, updateMarketingCampaign,
  sendMarketingCampaign, deleteMarketingCampaign, cancelMarketingCampaign, restoreMarketingCampaign, previewMarketingRecipients,
  getMarketingCampaign, getEmailTrigger,
  listEmailTriggers, createEmailTrigger, updateEmailTrigger,
  deleteEmailTrigger, runEmailTrigger,
  listMarketingTemplates, createMarketingTemplate, updateMarketingTemplate, deleteMarketingTemplate,
  aiGenerateMarketingTemplate,
  listMarketingSendsLog, getMarketingStats,
  listCampaignSends, listTriggerSends,
  listAdminEmailMailboxes, createAdminEmailMailbox, archiveAdminEmailMailbox,
  restoreAdminEmailMailbox, deleteAdminEmailMailbox,
  listAdminEmailMessages, getAdminEmailThread, sendAdminEmailMessage,
  listAdminEmailForms,
  listAdminUsers,
  downloadAdminEmailAttachment,
  getAdminPushOverview, sendAdminPushNotification, getAdminNotificationAudit,
  listScheduledPushAlerts, createScheduledPushAlert, cancelScheduledPushAlert, previewScheduledPushAudience,
  getAdminSystemPopups, setAdminSystemPopupEnabled,
  type MarketingCampaign, type EmailTrigger, type MarketingRecipientFilter, type EmailTriggerCondition,
  type MarketingCampaignDispatchResult,
  type MarketingTemplate, type MarketingCampaignDetail, type EmailTriggerDetail, type MarketingSendRow,
  type MarketingSendLogRow, type MarketingSendsLogFilter,
  type MarketingDetailSendsResponse,
  type MarketingPreviewRecipient,
  type MarketingStatsResponse,
  type PlanName,
  type AdminEmailMailbox, type AdminEmailMessage, type AdminEmailMessageFilters,
  type EmailForm,
  type AdminUserRow,
  type AdminPushOverview, type AdminScheduledPushAlert, type AdminScheduledPushAudience, type AdminScheduledPushAudiencePreview, type AdminSystemPopupsOverview,
  type AdminNotificationAuditEvent, type AdminNotificationAuditResponse, type AdminNotificationWindow,
} from "../lib/api"
import { Eye, FileCode, FileText, Sparkles, Type } from "lucide-react"
import EmailFormsPage from "./EmailFormsPage"

const PLAN_OPTIONS: PlanName[] = ["free", "pro", "plus", "max"]

function campaignDispatchFeedback(result: MarketingCampaignDispatchResult) {
  const skippedOptOut = result.skippedOptOut || 0
  const skippedAlreadySent = result.skippedAlreadySent || 0
  const skippedNotYet = result.skippedNotYet || 0
  if (result.failed > 0) {
    const detail = result.errors?.[0] ? ` ${result.errors[0]}` : " Check the campaign send log for the provider error."
    return { type: "error" as const, message: `${result.sent} sent, ${result.failed} failed.${detail}` }
  }
  if (result.sent > 0) {
    return { type: "success" as const, message: `${result.sent} email${result.sent === 1 ? "" : "s"} sent${skippedOptOut || skippedAlreadySent ? ` · ${skippedOptOut} opted out · ${skippedAlreadySent} already sent` : ""}.` }
  }
  if (skippedOptOut > 0) {
    return { type: "error" as const, message: `No email sent: ${skippedOptOut} selected account${skippedOptOut === 1 ? " has" : "s have"} opted out of marketing emails.` }
  }
  if (skippedAlreadySent > 0) {
    return { type: "info" as const, message: `No email sent: ${skippedAlreadySent} selected account${skippedAlreadySent === 1 ? " was" : "s were"} already accepted by the email provider for this broadcast.` }
  }
  if (skippedNotYet > 0) {
    return { type: "info" as const, message: "No email sent yet: this broadcast is waiting for the selected recipient's scheduled local time." }
  }
  return { type: "error" as const, message: "No email was sent. The audience preview matched no eligible accounts." }
}

type Tab = "campaigns" | "triggers" | "templates" | "analytics" | "senders" | "forms"

function emailHtmlToPlainText(html: string) {
  if (!html.trim()) return ""
  const documentHtml = html.replace(/<\/(?:p|div|li|h[1-6]|tr|section|article)>/gi, "$&<br>")
  const parsed = new DOMParser().parseFromString(documentHtml, "text/html")
  parsed.querySelectorAll("script, style, head").forEach(node => node.remove())
  return (parsed.body.innerText || parsed.body.textContent || "")
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}

function plainTextToEmailBody(text: string) {
  const escaped = text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#39;")
  return `<p style="margin:0;white-space:pre-wrap">${escaped.replace(/\n/g, "<br/>")}</p>`
}

const EMAIL_CENTER_TABS: Array<{ id: Tab; label: string; icon: React.ReactNode }> = [
  { id: "analytics", label: "Analytics", icon: <BarChart3 size={14} /> },
  { id: "campaigns", label: "Broadcasts", icon: <Megaphone size={14} /> },
  { id: "triggers", label: "Automations", icon: <AlertCircle size={14} /> },
  { id: "templates", label: "Templates", icon: <FileCode size={14} /> },
  { id: "forms", label: "Forms", icon: <FileText size={14} /> },
  { id: "senders", label: "Senders", icon: <Settings2 size={14} /> },
]

function isEmailCenterTab(value: string | null): value is Tab {
  return value === "analytics" || value === "campaigns" || value === "triggers" || value === "templates" || value === "senders" || value === "forms"
}

export default function AdmMarketing({ inboxOnly = false }: { inboxOnly?: boolean }) {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const notificationMailbox = searchParams.get("mailbox") || ""
  const notificationThreadId = searchParams.get("thread") || ""
  const notificationContactEmail = searchParams.get("contact") || ""
  const requestedTab = searchParams.get("tab")
  const [tab, setTab] = useState<Tab>(() => isEmailCenterTab(requestedTab) ? requestedTab : "analytics")
  const [campaigns, setCampaigns] = useState<MarketingCampaign[]>([])
  const [triggers, setTriggers] = useState<EmailTrigger[]>([])
  const [templates, setTemplates] = useState<MarketingTemplate[]>([])
  const [mailboxes, setMailboxes] = useState<AdminEmailMailbox[]>([])
  const [mailDomain, setMailDomain] = useState("")
  const [loading, setLoading] = useState(true)
  const [toast, setToast] = useState<{ type: "success" | "error" | "info"; message: string } | null>(null)
  const [editingCampaign, setEditingCampaign] = useState<MarketingCampaign | null>(null)
  const [campaignModalOpen, setCampaignModalOpen] = useState(false)
  const [editingTrigger, setEditingTrigger] = useState<EmailTrigger | null>(null)
  const [triggerModalOpen, setTriggerModalOpen] = useState(false)
  const [editingTemplate, setEditingTemplate] = useState<MarketingTemplate | null>(null)
  const [templateModalOpen, setTemplateModalOpen] = useState(false)
  const [detailCampaignId, setDetailCampaignId] = useState<string | null>(null)
  const [detailTriggerId, setDetailTriggerId] = useState<string | null>(null)
  const [logOpen, setLogOpen] = useState(false)
  // Confirm dialog — centralizado pra Toast estilo, em vez de window.confirm().
  // null = fechado; objeto = aberto com config. onConfirm é async.
  const [confirmDlg, setConfirmDlg] = useState<ConfirmDialogProps | null>(null)

  async function refresh() {
    setLoading(true)
    try {
      const [c, t, tmpl] = await Promise.all([
        listMarketingCampaigns(),
        listEmailTriggers(),
        listMarketingTemplates(),
      ])
      setCampaigns(c)
      setTriggers(t)
      setTemplates(tmpl)
      try {
        const inboxData = await listAdminEmailMailboxes()
        setMailboxes(inboxData.mailboxes)
        setMailDomain(inboxData.domain)
      } catch (mailboxError: any) {
        setToast({ type: "error", message: mailboxError?.message || "Failed to load company email addresses" })
      }
    } catch (e: any) {
      setToast({ type: "error", message: e?.message || "Failed to load" })
    } finally {
      setLoading(false)
    }
  }

  const refreshInboxMailboxes = useCallback(async () => {
    try {
      const inboxData = await listAdminEmailMailboxes()
      setMailboxes(inboxData.mailboxes)
      setMailDomain(inboxData.domain)
      const unreadCount = inboxData.mailboxes.reduce((total, mailbox) => total + (mailbox.unreadCount || 0), 0)
      window.dispatchEvent(new CustomEvent("admin-inbox-unread-count", { detail: unreadCount }))
    } catch {
      // Keep the current unread counters through temporary network errors.
    }
  }, [])

  useEffect(() => {
    if (!isAdmin()) {
      navigate("/HomeCreator", { replace: true })
      return
    }
    if (inboxOnly) {
      void refreshInboxMailboxes()
      return
    }
    void refresh()
  }, [inboxOnly, navigate, refreshInboxMailboxes])

  useEffect(() => {
    if (isEmailCenterTab(requestedTab)) setTab(requestedTab)
  }, [requestedTab])

  // Inbox notifications created before it became a dedicated page can still
  // point at the old Email Center URL. Preserve their mailbox/thread query.
  useEffect(() => {
    if (inboxOnly || !notificationMailbox) return
    const query = searchParams.toString()
    navigate(`/adm/inbox${query ? `?${query}` : ""}`, { replace: true })
  }, [inboxOnly, navigate, notificationMailbox, searchParams])

  function openNewCampaign() {
    setEditingCampaign(null)
    setCampaignModalOpen(true)
  }
  function openEditCampaign(c: MarketingCampaign) {
    setEditingCampaign(c)
    setCampaignModalOpen(true)
  }
  function openNewTrigger() {
    setEditingTrigger(null)
    setTriggerModalOpen(true)
  }
  function openEditTrigger(t: EmailTrigger) {
    setEditingTrigger(t)
    setTriggerModalOpen(true)
  }
  function openNewTemplate() {
    setEditingTemplate(null)
    setTemplateModalOpen(true)
  }
  function openEditTemplate(t: MarketingTemplate) {
    setEditingTemplate(t)
    setTemplateModalOpen(true)
  }
  // Wrapper que serve como Promise pra try/catch dos handlers. Resolve uma vez
  // só quando o user clica Confirm ou fecha. Centraliza a abertura do diálogo.
  function askConfirm(opts: Omit<ConfirmDialogProps, "onConfirm" | "onClose">): Promise<boolean> {
    return new Promise((resolve) => {
      setConfirmDlg({
        ...opts,
        onConfirm: async () => { setConfirmDlg(null); resolve(true) },
        onClose:   ()      => { setConfirmDlg(null); resolve(false) },
      })
    })
  }

  async function handleDeleteTemplate(id: string, name?: string) {
    const ok = await askConfirm({
      tone: "danger",
      icon: "trash",
      title: "Delete template?",
      message: name
        ? <>The template <strong className="text-[#2f2b54]">{name}</strong> will be permanently removed. Broadcasts and triggers that already used it keep their copy of the HTML.</>
        : "This template will be permanently removed.",
      confirmLabel: "Delete",
    })
    if (!ok) return
    try {
      await deleteMarketingTemplate(id)
      setToast({ type: "success", message: "Deleted" })
      refresh()
    } catch (e: any) {
      setToast({ type: "error", message: e?.message || "Failed" })
    }
  }

  async function handleDeleteAdminMailbox(mailbox: AdminEmailMailbox) {
    const ok = await askConfirm({
      tone: "danger",
      icon: "trash",
      title: "Delete sender address?",
      message: <>
        <strong className="text-[#2f2b54]">{mailbox.address}</strong> will be permanently removed from Email Center. Addresses with email history or marketing references must stay archived so their records remain available.
      </>,
      confirmLabel: "Delete address",
    })
    if (!ok) return
    try {
      await deleteAdminEmailMailbox(mailbox.id)
      setToast({ type: "success", message: "Sender address deleted" })
      refresh()
    } catch (e: any) {
      const messages: Record<string, string> = {
        sender_must_be_archived_first: "Archive this address before deleting it.",
        sender_has_email_history_archive_to_keep_it: "This address has email history. Keep it archived so those messages remain accessible.",
        sender_still_used_by_marketing: "This address is referenced by a campaign, automation, or send history. Keep it archived.",
      }
      setToast({ type: "error", message: messages[e?.message] || e?.message || "Failed to delete sender address" })
    }
  }

  async function handleDeleteCampaign(c: MarketingCampaign) {
    const isSent = c.status === "sent"
    const ok = await askConfirm({
      tone: "danger",
      icon: "trash",
      title: isSent ? "Delete sent campaign?" : "Delete campaign?",
      message: isSent ? (
        <>
          <strong className="text-[#2f2b54]">{c.name}</strong> will be permanently removed.{" "}
          <span className="text-red-600 font-semibold">All send, open and click history for this campaign will also be deleted.</span> This can't be undone.
        </>
      ) : c.status === "canceled" ? (
        <><strong className="text-[#2f2b54]">{c.name}</strong> is already canceled — this removes it from the list entirely.</>
      ) : (
        <><strong className="text-[#2f2b54]">{c.name}</strong> will be permanently removed.</>
      ),
      confirmLabel: "Delete permanently",
    })
    if (!ok) return
    try {
      await deleteMarketingCampaign(c.id)
      setToast({ type: "success", message: "Deleted" })
      refresh()
    } catch (e: any) {
      setToast({ type: "error", message: e?.message || "Failed" })
    }
  }

  async function handleRestoreCampaign(c: MarketingCampaign) {
    const ok = await askConfirm({
      tone: "primary",
      icon: "alert",
      title: "Restore campaign?",
      message: <><strong className="text-[#2f2b54]">{c.name}</strong> will go back to <em>draft</em> — or <em>scheduled</em> if it had a future date. You can edit it before sending.</>,
      confirmLabel: "Restore",
    })
    if (!ok) return
    try {
      await restoreMarketingCampaign(c.id)
      setToast({ type: "success", message: "Restored" })
      refresh()
    } catch (e: any) {
      setToast({ type: "error", message: e?.message || "Failed" })
    }
  }
  async function handleCancelCampaign(c: MarketingCampaign) {
    const ok = await askConfirm({
      tone: "warning",
      icon: "pause",
      title: "Cancel campaign?",
      message: <><strong className="text-[#2f2b54]">{c.name}</strong> won't be sent — but stays in the list as <em>canceled</em> for history. You can delete it for good anytime.</>,
      confirmLabel: "Cancel campaign",
      cancelLabel: "Keep it",
    })
    if (!ok) return
    try {
      await cancelMarketingCampaign(c.id)
      setToast({ type: "success", message: "Canceled" })
      refresh()
    } catch (e: any) {
      setToast({ type: "error", message: e?.message || "Failed" })
    }
  }

  async function handleSendNow(id: string) {
    const c = campaigns.find(x => x.id === id)
    const ok = await askConfirm({
      tone: "primary",
      icon: "send",
      title: "Send now?",
      message: c
        ? c.status === "sent"
          ? <>Retry failed deliveries for <strong className="text-[#2f2b54]">{c.name}</strong>. Recipients already accepted by the provider will be skipped.</>
          : <>Dispatch <strong className="text-[#2f2b54]">{c.name}</strong> right now to all matching recipients. Opt-outs and previously-sent users are automatically skipped.</>
        : "Dispatch this broadcast immediately to all matching recipients.",
      confirmLabel: "Send now",
    })
    if (!ok) return
    try {
      const outcome = await sendMarketingCampaign(id)
      if (outcome.dispatch) {
        setToast(campaignDispatchFeedback(outcome.dispatch))
        refresh()
      } else {
        setToast({ type: "info", message: "Broadcast dispatching in the background; stats will update when it finishes." })
        setTimeout(refresh, 2500)
      }
    } catch (e: any) {
      setToast({ type: "error", message: e?.message || "Failed" })
    }
  }

  async function handleDeleteTrigger(id: string, name?: string) {
    const ok = await askConfirm({
      tone: "danger",
      icon: "trash",
      title: "Delete trigger?",
      message: name
        ? <><strong className="text-[#2f2b54]">{name}</strong> and all its send history will be permanently removed. This can't be undone.</>
        : "This trigger and all its send history will be permanently removed.",
      confirmLabel: "Delete",
    })
    if (!ok) return
    try {
      await deleteEmailTrigger(id)
      setToast({ type: "success", message: "Deleted" })
      refresh()
    } catch (e: any) {
      setToast({ type: "error", message: e?.message || "Failed" })
    }
  }
  async function handleToggleTrigger(t: EmailTrigger) {
    try {
      await updateEmailTrigger(t.id, { isActive: !t.isActive })
      refresh()
    } catch (e: any) {
      setToast({ type: "error", message: e?.message || "Failed" })
    }
  }
  async function handleRunTrigger(id: string, name?: string) {
    const ok = await askConfirm({
      tone: "primary",
      icon: "send",
      title: "Run trigger now?",
      message: name
        ? <>Fire <strong className="text-[#2f2b54]">{name}</strong> against all matching users right now. Users who already received it are automatically skipped.</>
        : "Fire this trigger against all matching users right now. Users who already received it are automatically skipped.",
      confirmLabel: "Run now",
    })
    if (!ok) return
    try {
      const r = await runEmailTrigger(id)
      setToast({ type: "success", message: `Sent ${r.sent}, skipped ${r.skipped}, failed ${r.failed}` })
      refresh()
    } catch (e: any) {
      setToast({ type: "error", message: e?.message || "Failed" })
    }
  }

  if (inboxOnly) {
    return (
      <main className="flex h-full min-h-0 w-full flex-col overflow-hidden">
        <Toast open={!!toast} type={toast?.type} message={toast?.message || ""} onClose={() => setToast(null)} />
        <CompanyInboxTab
          mailboxes={mailboxes}
          onMailboxRefresh={refreshInboxMailboxes}
          initialMailboxLocalPart={notificationMailbox}
          initialThreadId={notificationThreadId}
          initialThreadContactEmail={notificationContactEmail}
          onManageSenders={() => navigate("/adm/marketing?tab=senders")}
          onError={(msg) => setToast({ type: "error", message: msg })}
          onSuccess={(msg) => setToast({ type: "success", message: msg })}
        />
      </main>
    )
  }

  return (
    <main className="flex w-full flex-col px-4 pb-10 lg:px-10">
      <Toast open={!!toast} type={toast?.type} message={toast?.message || ""} onClose={() => setToast(null)} />

      <div className="w-full py-8">
        <header className="flex min-h-[64px] shrink-0 items-start justify-between gap-3 mb-6">
          <div className="min-w-0 flex-1">
            <h1 className="text-xl sm:text-2xl font-bold text-[#2f2b54] flex items-center gap-2.5">
              <Mail size={20} className="text-[#5e51a8] shrink-0 sm:hidden" />
              <Mail size={22} className="text-[#5e51a8] shrink-0 hidden sm:inline" />
              Email Center
            </h1>
            <p className="mt-1 min-h-8 line-clamp-2 text-xs text-[#64748b]">
              {tab === "senders" ? "Manage the addresses used by the inbox, broadcasts, and automations."
                : tab === "analytics" ? "Delivery and engagement across broadcasts and automations."
                : "Manage broadcasts, automations, and reusable email content."}
            </p>
          </div>
          {/* Refresh: ícone-only em mobile (compacto), com label em desktop.
              Mantém posição visível no topo direito em todos os tamanhos. */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={refresh}
              disabled={loading}
              title="Refresh"
              className="inline-flex items-center justify-center gap-1.5 h-10 w-10 sm:w-auto sm:px-4 rounded-full border border-[#e6e8ec] bg-white text-xs font-bold text-[#64748b] hover:border-[#5e51a8]/40 hover:text-[#5e51a8] transition disabled:opacity-50"
            >
              <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
          </div>
        </header>

        <nav aria-label="Email Center sections" className="mb-5 shrink-0 -mx-4 overflow-x-auto px-4 lg:mx-0 lg:px-0">
          <div className="inline-flex min-w-max items-center gap-1 rounded-2xl border border-[#e6e8ec] bg-white p-1.5 shadow-sm">
            {EMAIL_CENTER_TABS.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={tab === item.id}
                onClick={() => setTab(item.id)}
                className={`inline-flex h-9 items-center gap-2 rounded-xl px-3.5 text-xs font-bold transition ${tab === item.id ? "bg-[#2f2b54] text-white shadow-sm" : "text-[#64748b] hover:bg-[#f7f3ff] hover:text-[#5e51a8]"}`}
              >
                {item.icon}{item.label}
              </button>
            ))}
          </div>
        </nav>

        {tab === "analytics" && (
          <OverviewTab
            campaigns={campaigns}
            triggers={triggers}
            templates={templates}
            loading={loading}
            onGoTo={(t) => setTab(t)}
            onViewCampaignDetail={(id) => setDetailCampaignId(id)}
            onViewTriggerDetail={(id) => setDetailTriggerId(id)}
            onOpenLog={() => setLogOpen(true)}
          />
        )}

        {tab === "campaigns" && (
          <CampaignsTab
            campaigns={campaigns}
            loading={loading}
            onNew={openNewCampaign}
            onEdit={openEditCampaign}
            onDelete={handleDeleteCampaign}
            onCancel={handleCancelCampaign}
            onRestore={handleRestoreCampaign}
            onSendNow={handleSendNow}
            onViewDetail={(id) => setDetailCampaignId(id)}
          />
        )}

        {tab === "triggers" && (
          <TriggersTab
            triggers={triggers}
            loading={loading}
            onNew={openNewTrigger}
            onEdit={openEditTrigger}
            onDelete={handleDeleteTrigger}
            onToggle={handleToggleTrigger}
            onRun={handleRunTrigger}
            onViewDetail={(id) => setDetailTriggerId(id)}
          />
        )}

        {tab === "templates" && (
          <TemplatesTab
            templates={templates}
            loading={loading}
            onNew={openNewTemplate}
            onEdit={openEditTemplate}
            onDelete={handleDeleteTemplate}
          />
        )}

        {tab === "senders" && (
          <SenderSettingsTab
            mailboxes={mailboxes}
            domain={mailDomain}
            onDelete={handleDeleteAdminMailbox}
            onReload={async () => {
              const next = await listAdminEmailMailboxes()
              setMailboxes(next.mailboxes)
              setMailDomain(next.domain)
            }}
            onError={(msg) => setToast({ type: "error", message: msg })}
            onSuccess={(msg) => setToast({ type: "success", message: msg })}
          />
        )}

        {tab === "forms" && <EmailFormsPage scope="admin" />}

      </div>

      {campaignModalOpen && (
        <CampaignModal
          campaign={editingCampaign}
          templates={templates}
          mailboxes={mailboxes}
          onClose={() => setCampaignModalOpen(false)}
          onSaved={() => { setCampaignModalOpen(false); refresh() }}
          onError={(msg) => setToast({ type: "error", message: msg })}
          onFeedback={(type, message) => setToast({ type, message })}
        />
      )}

      {triggerModalOpen && (
        <TriggerModal
          trigger={editingTrigger}
          templates={templates}
          mailboxes={mailboxes}
          onClose={() => setTriggerModalOpen(false)}
          onSaved={() => { setTriggerModalOpen(false); refresh() }}
          onError={(msg) => setToast({ type: "error", message: msg })}
        />
      )}

      {templateModalOpen && (
        <TemplateModal
          template={editingTemplate}
          onClose={() => setTemplateModalOpen(false)}
          onSaved={() => { setTemplateModalOpen(false); refresh() }}
          onError={(msg) => setToast({ type: "error", message: msg })}
        />
      )}

      {detailCampaignId && (
        <CampaignDetailModal
          campaignId={detailCampaignId}
          onClose={() => setDetailCampaignId(null)}
          onError={(msg) => setToast({ type: "error", message: msg })}
        />
      )}

      {detailTriggerId && (
        <TriggerDetailModal
          triggerId={detailTriggerId}
          onClose={() => setDetailTriggerId(null)}
          onError={(msg) => setToast({ type: "error", message: msg })}
        />
      )}

      {logOpen && (
        <MarketingLogModal
          onClose={() => setLogOpen(false)}
          onViewCampaign={(id) => { setLogOpen(false); setDetailCampaignId(id) }}
          onViewTrigger={(id) => { setLogOpen(false); setDetailTriggerId(id) }}
          onError={(msg) => setToast({ type: "error", message: msg })}
        />
      )}

      {confirmDlg && <ConfirmDialog {...confirmDlg} />}
    </main>
  )
}

// ============================================================
// CAMPAIGNS TAB
// ============================================================
// ============================================================
// OVERVIEW TAB — dashboard agregado de todo email marketing.
// Computa stats a partir das listas já carregadas (sem novo endpoint).
// ============================================================
function OverviewTab({ campaigns, triggers, templates, loading, onGoTo, onViewCampaignDetail, onViewTriggerDetail, onOpenLog }: {
  campaigns: MarketingCampaign[]
  triggers: EmailTrigger[]
  templates: MarketingTemplate[]
  loading: boolean
  onGoTo: (t: Tab) => void
  onViewCampaignDetail: (id: string) => void
  onViewTriggerDetail: (id: string) => void
  onOpenLog: () => void
}) {
  // ===== Filtros do nível da página (afetam KPIs, Insights e Latest activity).
  // Lifting state cá no topo permite ter UMA request agregada (`stats`) que
  // alimenta vários blocos sem refetch redundante.
  // Date range: ISO "YYYY-MM-DD" strings (sem tempo, comparado em UTC). Default
  // = últimos 30 dias. Year quick-buttons setam YYYY-01-01 → YYYY-12-31. =====
  const [since, setSince]   = useState<string>(dateNDaysAgoISO(30))
  const [until, setUntil]   = useState<string>(todayISO())
  const [dateWindow, setDateWindow] = useState<"24h" | "today" | null>(null)
  const [source, setSource] = useState<"all" | "campaign" | "trigger">("all")
  const [stats, setStats]         = useState<MarketingStatsResponse | null>(null)
  const [statsInitial, setStatsInitial] = useState(true)
  const [statsRefreshing, setStatsRefreshing] = useState(false)
  const [statsErr, setStatsErr]   = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    setStatsErr(null)
    if (stats) setStatsRefreshing(true)
    getMarketingStats({ window: dateWindow || undefined, since: dateWindow ? undefined : since, until: dateWindow ? undefined : until, source: source === "all" ? undefined : source })
      .then((d) => { if (alive) setStats(d) })
      .catch((e) => alive && setStatsErr(e?.message || "Failed to load stats"))
      .finally(() => {
        if (!alive) return
        setStatsInitial(false)
        setStatsRefreshing(false)
      })
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [since, until, source, dateWindow])

  // Anos pra quick filter — atual + 2 anteriores (suficiente pra maioria;
  // user pode usar custom date pra ir mais longe). NÃO mostra ano sem dados
  // porque é só atalho UX, não restrição de data.
  const yearNow   = new Date().getUTCFullYear()
  const yearItems = [yearNow, yearNow - 1, yearNow - 2]

  // Stats agregadas pelos dados das listas — usadas só nos NavCards (Jump-to),
  // que mostram CONTAGENS ABSOLUTAS (não filtradas por tempo).
  const broadcasts = {
    total:    campaigns.length,
    active:   campaigns.filter(c => c.status === "scheduled" || c.status === "sending").length,
    drafts:   campaigns.filter(c => c.status === "draft").length,
  }
  const trigStats = {
    total:    triggers.length,
    active:   triggers.filter(t => t.isActive).length,
  }

  // KPI values vêm de `stats.totals` (já agregado e filtrado pelo backend).
  // Quando stats ainda não chegou na primeira render, mostra 0 (não pisca).
  const kpiTotals = stats?.totals || { sent: 0, resendSent: 0, internalSent: 0, opened: 0, clicked: 0, bounced: 0, unsub: 0, openRate: 0, clickRate: 0 }

  // Próximas 3 scheduled (asc por scheduledAt; user_local: usa scheduledLocalDate como proxy)
  const upcoming = campaigns
    .filter(c => c.status === "scheduled")
    .sort((a, b) => {
      const ta = a.scheduledAt ? new Date(a.scheduledAt).getTime() : (a.scheduledLocalDate ? new Date(a.scheduledLocalDate).getTime() : Infinity)
      const tb = b.scheduledAt ? new Date(b.scheduledAt).getTime() : (b.scheduledLocalDate ? new Date(b.scheduledLocalDate).getTime() : Infinity)
      return ta - tb
    })
    .slice(0, 3)

  // 3 triggers que mais dispararam (sorted por lastRunAt desc, filtrando os q nunca rodaram)
  const recentTriggers = triggers
    .filter(t => t.stats?.lastRunAt)
    .sort((a, b) => new Date(b.stats!.lastRunAt!).getTime() - new Date(a.stats!.lastRunAt!).getTime())
    .slice(0, 3)

  if (loading && campaigns.length === 0 && triggers.length === 0) {
    return <p className="text-sm text-[#64748b] py-10 text-center">Loading…</p>
  }

  return (
    <div className="flex flex-col gap-6">
      {/* ===== Filtros do nível da página =====
            Combina 3 quick-presets (dias, anos, all-time) + custom range + source.
            Active state é derivado comparando since/until com o que cada quick gera. */}
      {/* ===== Filtros do nível da página =====
            Mobile: 2 linhas — (1) scroll horizontal de chips de quick presets,
            (2) datas + source na mesma linha. Sem labels nem separadores.
            Desktop (lg+): tudo numa linha à direita com separadores. */}
      <section className="flex flex-col lg:flex-row lg:items-center lg:justify-end gap-2">
        {/* Linha 1 (mobile) / parte central da linha (desktop): chips de presets
            em scroll horizontal. `-mx-4 px-4` desktop reverte pra não ter margem
            negativa. Em mobile a margem negativa "fura" o padding do container
            pra os chips poderem encostar nas bordas durante o scroll. */}
        <div className="flex items-center gap-1.5 overflow-x-auto -mx-4 px-4 lg:m-0 lg:p-0 lg:overflow-visible">
          {statsRefreshing && (
            <RefreshCw size={11} className="animate-spin text-[#5e51a8] shrink-0 mr-1" />
          )}
          {(["24h", "today"] as const).map((windowKey) => <button key={windowKey} title={windowKey === "today" ? "Calendar day in America/New_York" : "Rolling 24-hour window"} onClick={() => setDateWindow(windowKey)} className={`shrink-0 px-3 h-7 rounded-full text-[10px] font-bold transition ${dateWindow === windowKey ? "bg-[#2f2b54] text-white" : "bg-white border border-[#e6e8ec] text-[#64748b] hover:text-[#2f2b54]"}`}>{windowKey === "24h" ? "24h" : "Today · NY"}</button>)}
          {[7, 30, 90].map((n) => {
            const presetSince = dateNDaysAgoISO(n)
            const presetUntil = todayISO()
            const active = !dateWindow && since === presetSince && until === presetUntil
            return (
              <button
                key={n}
                onClick={() => { setDateWindow(null); setSince(presetSince); setUntil(presetUntil) }}
                className={`shrink-0 px-3 h-7 rounded-full text-[10px] font-bold transition ${
                  active
                    ? "bg-[#2f2b54] text-white"
                    : "bg-white border border-[#e6e8ec] text-[#64748b] hover:text-[#2f2b54]"
                }`}
              >
                {n}d
              </button>
            )
          })}
          <span className="shrink-0 w-px h-5 bg-[#e6e8ec] mx-1" />
          {yearItems.map((y) => {
            const yStart = `${y}-01-01`
            const yEnd   = y === yearNow ? todayISO() : `${y}-12-31`
            const active = !dateWindow && since === yStart && until === yEnd
            return (
              <button
                key={y}
                onClick={() => { setDateWindow(null); setSince(yStart); setUntil(yEnd) }}
                className={`shrink-0 px-3 h-7 rounded-full text-[10px] font-bold transition ${
                  active
                    ? "bg-[#2f2b54] text-white"
                    : "bg-white border border-[#e6e8ec] text-[#64748b] hover:text-[#2f2b54]"
                }`}
              >
                {y}
              </button>
            )
          })}
        </div>

        <span className="hidden lg:inline-block w-px h-5 bg-[#e6e8ec] mx-1" />

        {/* Linha 2 (mobile): inputs de data + source. Em desktop entra na mesma linha. */}
        <div className="flex items-center gap-1.5">
          <input
            type="date"
            value={since}
            max={until}
            onChange={(e) => { setDateWindow(null); setSince(e.target.value) }}
            className="flex-1 lg:flex-initial lg:w-[148px] min-w-0 h-8 px-2.5 rounded-full border border-[#e6e8ec] bg-white text-[11px] font-semibold text-[#2f2b54] focus:outline-none focus:border-[#5e51a8] transition"
            title="From date"
          />
          <span className="text-[10px] text-[#98a2b3] shrink-0">→</span>
          <input
            type="date"
            value={until}
            min={since}
            max={todayISO()}
            onChange={(e) => { setDateWindow(null); setUntil(e.target.value) }}
            className="flex-1 lg:flex-initial lg:w-[148px] min-w-0 h-8 px-2.5 rounded-full border border-[#e6e8ec] bg-white text-[11px] font-semibold text-[#2f2b54] focus:outline-none focus:border-[#5e51a8] transition"
            title="To date"
          />
          <span className="hidden lg:inline-block w-px h-5 bg-[#e6e8ec] mx-1" />
          {/* Source filter compacto: dropdown em mobile (eats menos espaço),
              pill em desktop. */}
          <select
            value={source}
            onChange={(e) => setSource(e.target.value as any)}
            className="lg:hidden shrink-0 h-8 px-2.5 pr-7 rounded-full border border-[#e6e8ec] bg-white text-[11px] font-bold text-[#2f2b54] focus:outline-none focus:border-[#5e51a8] transition appearance-none bg-no-repeat bg-[right_0.5rem_center]"
            style={{ backgroundImage: `url("data:image/svg+xml;charset=utf-8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='10' viewBox='0 0 24 24' fill='none' stroke='%2364748b' stroke-width='3' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E")` }}
          >
            <option value="all">All</option>
            <option value="campaign">Broadcasts</option>
            <option value="trigger">Triggers</option>
          </select>
          <div className="hidden lg:flex">
            <FilterPill options={[
              { v: "all",      l: "all" },
              { v: "campaign", l: "broadcasts" },
              { v: "trigger",  l: "triggers" },
            ]} value={source} onChange={(v) => setSource(v as any)} />
          </div>
        </div>
      </section>

      {/* ===== KPIs filtrados pelo range/source — dados de stats.totals ===== */}
      <section>
        <h2 className="text-[10px] font-bold uppercase tracking-wider text-[#98a2b3] mb-2">
          Performance — {formatRangeLabel(since, until)} {source !== "all" && `· ${source === "campaign" ? "broadcasts" : "triggers"} only`}
        </h2>
        <div className={`grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3 transition-opacity duration-200 ${statsRefreshing ? "opacity-60" : "opacity-100"}`}>
          <KpiCard label="Email deliveries" value={kpiTotals.sent} icon={<Send size={14} />} tone="emerald" />
          <KpiCard label="Sent via Resend" value={kpiTotals.resendSent} icon={<Send size={14} />} tone="purple" />
          <KpiCard label="Internal inbox" value={kpiTotals.internalSent} sub="No Resend usage" icon={<InboxIcon size={14} />} tone="emerald" />
          <KpiCard label="Opened" value={kpiTotals.opened} sub={kpiTotals.resendSent ? `${kpiTotals.openRate}% of Resend sends` : undefined} icon={<Eye size={14} />} tone="purple" />
          <KpiCard label="Clicked" value={kpiTotals.clicked} sub={kpiTotals.sent ? `${kpiTotals.clickRate}% rate` : undefined} icon={<MousePointerClick size={14} />} tone="pink" />
          <KpiCard label="Bounced" value={kpiTotals.bounced} icon={<AlertCircle size={14} />} tone="red" />
        </div>
      </section>

      {/* ===== Cards de navegação ===== */}
      <section>
        <h2 className="text-[10px] font-bold uppercase tracking-wider text-[#98a2b3] mb-2">Jump to</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <NavCard
            title="Broadcasts"
            description="Manual newsletters, announcements, one-off blasts."
            icon={<Megaphone size={20} className="text-[#5e51a8]" />}
            primary={broadcasts.total}
            primaryLabel="total"
            secondary={broadcasts.active}
            secondaryLabel="active"
            secondaryTone={broadcasts.active > 0 ? "emerald" : "muted"}
            onClick={() => onGoTo("campaigns")}
          />
          <NavCard
            title="Triggers"
            description="Automated emails based on user behavior."
            icon={<AlertCircle size={20} className="text-[#5e51a8]" />}
            primary={trigStats.total}
            primaryLabel="total"
            secondary={trigStats.active}
            secondaryLabel="active"
            secondaryTone={trigStats.active > 0 ? "emerald" : "muted"}
            onClick={() => onGoTo("triggers")}
          />
          <NavCard
            title="Templates"
            description="Reusable subject + body for broadcasts and triggers."
            icon={<FileCode size={20} className="text-[#5e51a8]" />}
            primary={templates.length}
            primaryLabel="total"
            onClick={() => onGoTo("templates")}
          />
        </div>
      </section>

      {/* ===== Insights — charts. Compartilha o `stats` carregado no topo
                (uma única request) e respeita o filtro de página. =====            */}
      <StatsBlock
        rangeLabel={formatRangeLabel(since, until)}
        stats={stats}
        initialLoading={statsInitial}
        refreshing={statsRefreshing}
        err={statsErr}
      />

      {/* ===== Latest activity (bloco grande) — últimos disparos com source +
                recipient + eventos. Aceita filtro de source pra refletir o
                escopo da página. Range não se aplica (é "latest"). */}
      <LatestActivityBlock
        source={source}
        onOpenLog={onOpenLog}
        onViewCampaign={onViewCampaignDetail}
        onViewTrigger={onViewTriggerDetail}
      />

      {/* ===== Top performers — rank por open rate, computado client-side =====
                Mostra os 5 melhores broadcasts + 5 melhores triggers em side-by-side. */}
      <TopPerformersBlock
        campaigns={campaigns}
        triggers={triggers}
        onViewCampaign={onViewCampaignDetail}
        onViewTrigger={onViewTriggerDetail}
      />

      {/* ===== Upcoming + Recent fired triggers (mantido por contexto rápido) ===== */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl border border-[#e6e8ec] bg-white overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[#f0f2f6] text-[10px] font-bold uppercase tracking-wider text-[#98a2b3] flex items-center gap-1.5">
            <Calendar size={11} /> Upcoming broadcasts
          </div>
          {upcoming.length === 0 ? (
            <p className="text-xs text-[#98a2b3] italic px-4 py-4 text-center">No broadcasts scheduled.</p>
          ) : (
            <ul className="divide-y divide-[#f0f2f6]">
              {upcoming.map(c => (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => onViewCampaignDetail(c.id)}
                    className="w-full text-left px-4 py-2.5 hover:bg-[#fafbfc] transition"
                  >
                    <div className="text-xs font-bold text-[#2f2b54] truncate">{c.name}</div>
                    <div className="text-[10px] text-amber-600 mt-0.5">{formatSchedule(c)}</div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-2xl border border-[#e6e8ec] bg-white overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[#f0f2f6] text-[10px] font-bold uppercase tracking-wider text-[#98a2b3] flex items-center gap-1.5">
            <AlertCircle size={11} /> Recently fired triggers
          </div>
          {recentTriggers.length === 0 ? (
            <p className="text-xs text-[#98a2b3] italic px-4 py-4 text-center">No triggers have fired yet.</p>
          ) : (
            <ul className="divide-y divide-[#f0f2f6]">
              {recentTriggers.map(t => (
                <li key={t.id}>
                  <button
                    type="button"
                    onClick={() => onViewTriggerDetail(t.id)}
                    className="w-full text-left px-4 py-2.5 hover:bg-[#fafbfc] transition"
                  >
                    <div className="text-xs font-bold text-[#2f2b54] truncate">{t.name}</div>
                    <div className="text-[10px] text-[#98a2b3] mt-0.5">
                      {t.stats?.totalSent || 0} sent · last run {t.stats?.lastRunAt ? new Date(t.stats.lastRunAt).toLocaleString() : "—"}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  )
}

// ============================================================
// LATEST ACTIVITY BLOCK — 10 sends mais recentes (broadcasts + triggers).
// "View full log" abre modal com paginação. Carrega sob demanda.
// ============================================================
function LatestActivityBlock({ source, onOpenLog, onViewCampaign, onViewTrigger }: {
  source: "all" | "campaign" | "trigger"
  onOpenLog: () => void
  onViewCampaign: (id: string) => void
  onViewTrigger: (id: string) => void
}) {
  const [items, setItems] = useState<MarketingSendLogRow[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  // Refetch quando o filtro de source mudar. Mantém items anteriores visíveis
  // pra não dar flash — mesmo padrão stale-while-revalidate dos outros blocos.
  useEffect(() => {
    let alive = true
    if (items.length > 0) setRefreshing(true)
    listMarketingSendsLog({ limit: 10, source: source === "all" ? undefined : source })
      .then((r) => { if (alive) setItems(r.data) })
      .catch((e) => alive && setErr(e?.message || "Failed to load activity"))
      .finally(() => {
        if (!alive) return
        setLoading(false)
        setRefreshing(false)
      })
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source])

  return (
    <section>
      <div className="flex items-center justify-between mb-2">
        <h2 className="text-[10px] font-bold uppercase tracking-wider text-[#98a2b3] inline-flex items-center gap-1.5">
          Latest activity
          {refreshing && <RefreshCw size={10} className="animate-spin text-[#5e51a8]" />}
        </h2>
        <button
          type="button"
          onClick={onOpenLog}
          className="inline-flex items-center gap-1 text-[11px] font-bold text-[#5e51a8] hover:text-[#bf2d99] transition"
        >
          <FileCode size={11} /> View full log
        </button>
      </div>
      <div className={`rounded-2xl border border-[#e6e8ec] bg-white overflow-hidden transition-opacity duration-200 ${refreshing ? "opacity-60" : "opacity-100"}`}>
        {loading ? (
          <p className="text-xs text-[#64748b] px-4 py-6 text-center">Loading…</p>
        ) : err ? (
          <p className="text-xs text-red-600 px-4 py-6 text-center">{err}</p>
        ) : items.length === 0 ? (
          <p className="text-xs text-[#98a2b3] italic px-4 py-6 text-center">No emails dispatched yet.</p>
        ) : (
          <ul className="divide-y divide-[#f0f2f6]">
            {items.map((it) => (
              <SendLogRow
                key={it.id}
                row={it}
                onViewSource={() => {
                  if (!it.source) return
                  if (it.source.type === "campaign") onViewCampaign(it.source.id)
                  else onViewTrigger(it.source.id)
                }}
              />
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}

/** Linha de send com source + recipient + status events. Compartilhado entre
 *  o block "Latest activity" e o LogModal pra consistência visual. */
// ============================================================
// STATS BLOCK — bloco "Insights" do dashboard:
//   filtros (range de dias + source) → 4 charts SVG puros
//   (sem dependência externa, mantém bundle leve e visual on-brand).
// ============================================================
function StatsBlock({ rangeLabel, stats, initialLoading, refreshing, err }: {
  rangeLabel: string
  stats: MarketingStatsResponse | null
  initialLoading: boolean
  refreshing: boolean
  err: string | null
}) {
  const data = stats
  return (
    <section>
      <h2 className="text-[10px] font-bold uppercase tracking-wider text-[#98a2b3] mb-2">Insights</h2>

      {initialLoading ? (
        <div className="rounded-2xl border border-[#e6e8ec] bg-white p-10 text-center text-sm text-[#64748b]">Loading…</div>
      ) : err ? (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-center text-sm text-red-700">{err}</div>
      ) : !data ? null : data.totals.sent === 0 ? (
        <div className="rounded-2xl border border-[#e6e8ec] bg-white p-10 text-center text-sm text-[#98a2b3] italic">
          No emails dispatched in this range.
        </div>
      ) : (
        // Grid mantém o mesmo conteúdo durante refetch — só fica levemente dimmed
        // pra dar feedback visual sem unmount/remount dos charts (anti-piscada).
        <div className={`grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4 transition-opacity duration-200 ${refreshing ? "opacity-60" : "opacity-100"}`}>
          {/* Time series — volume includes both channels; opens exist only for Resend sends. */}
          <div className="rounded-2xl border border-[#e6e8ec] bg-white p-4 lg:col-span-2 xl:col-span-3">
            <ChartHeader title={`Emails per day — ${rangeLabel}`} hint={`${data.totals.resendSent} via Resend · ${data.totals.internalSent} internal · ${data.totals.opened} opened · ${data.totals.clicked} clicked`} />
            <TimeseriesChart data={data.timeseries} />
            <ChartLegend items={[
              { color: "#cbd5e1", label: "Deliveries" },
              { color: "#5e51a8", label: "Opened (Resend)" },
              { color: "#bf2d99", label: "Clicked" },
            ]} />
          </div>

          {/* By source — donut showing campaign vs trigger volume */}
          <div className="rounded-2xl border border-[#e6e8ec] bg-white p-4">
            <ChartHeader title="Broadcasts vs Triggers" hint="Share of dispatched volume" />
            <DonutChart
              segments={[
                { label: "Broadcasts", value: data.bySource.campaign.sent, color: "#5e51a8" },
                { label: "Triggers",   value: data.bySource.trigger.sent,  color: "#e87428" },
              ]}
            />
          </div>

          {/* By hour — hour-of-day distribution */}
          <div className="rounded-2xl border border-[#e6e8ec] bg-white p-4">
            <ChartHeader title="Sends by hour of day" hint="UTC — when emails leave the server" />
            <HourBarChart data={data.byHour} />
          </div>

          {/* By plan — small horizontal bars per plan */}
          <div className="rounded-2xl border border-[#e6e8ec] bg-white p-4">
            <ChartHeader title="Sends by plan" hint="Audience breakdown" />
            <HorizontalBarChart
              data={data.byPlan.map(p => ({ label: p.plan || "unknown", value: p.sent }))}
              accent="#5e51a8"
            />
          </div>

          {/* Engagement by plan — 2 barras por plano (open rate / click rate)
              dá perspectiva de QUALIDADE complementar ao volume da esquerda. */}
          <div className="rounded-2xl border border-[#e6e8ec] bg-white p-4">
            <ChartHeader title="Engagement by plan" hint="Opens use Resend sends; clicks include both channels" />
            {data.byPlan.length === 0 ? (
              <p className="text-xs text-[#98a2b3] italic py-4 text-center">No data.</p>
            ) : (
              <PlanEngagementChart data={data.byPlan} />
            )}
          </div>

          {/* Top URLs — most clicked links (full row) */}
          <div className="rounded-2xl border border-[#e6e8ec] bg-white p-4 lg:col-span-2 xl:col-span-3">
            <ChartHeader title="Top clicked URLs" hint="Top 10 in the selected window" />
            {data.topUrls.length === 0 ? (
              <p className="text-xs text-[#98a2b3] italic py-4 text-center">No clicks recorded yet in this window.</p>
            ) : (
              <HorizontalBarChart
                data={data.topUrls.map(u => ({ label: u.url, value: u.clicks }))}
                accent="#bf2d99"
                showAsUrl
              />
            )}
          </div>
        </div>
      )}
    </section>
  )
}

function FilterPill<T>({ label, options, value, onChange }: {
  label?: string
  options: Array<{ v: T; l: string }>
  value: T
  onChange: (v: T) => void
}) {
  return (
    <div className="flex items-center gap-1 bg-[#f0f2f6] p-0.5 rounded-full">
      {label && (
        <span className="text-[10px] font-bold uppercase tracking-wider text-[#98a2b3] pl-2 pr-1">{label}</span>
      )}
      {options.map((o) => (
        <button
          key={String(o.v)}
          onClick={() => onChange(o.v)}
          className={`px-2.5 h-6 rounded-full text-[10px] font-bold transition ${
            value === o.v ? "bg-white text-[#2f2b54] shadow-sm" : "text-[#64748b] hover:text-[#2f2b54]"
          }`}
        >
          {o.l}
        </button>
      ))}
    </div>
  )
}

function ChartHeader({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="mb-3">
      <div className="text-[11px] font-bold text-[#2f2b54]">{title}</div>
      {hint && <div className="text-[10px] text-[#98a2b3]">{hint}</div>}
    </div>
  )
}

function ChartLegend({ items }: { items: Array<{ color: string; label: string }> }) {
  return (
    <div className="mt-2 flex items-center gap-3 text-[10px] text-[#64748b]">
      {items.map((it) => (
        <span key={it.label} className="inline-flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: it.color }} /> {it.label}
        </span>
      ))}
    </div>
  )
}

// ===== SVG charts =====

/** Bar chart agrupado por dia — 3 bars/dia (sent/opened/clicked). */
function TimeseriesChart({ data }: { data: MarketingStatsResponse["timeseries"] }) {
  const W = 760, H = 180, P = { top: 10, right: 8, bottom: 24, left: 32 }
  const max = Math.max(1, ...data.map(d => d.sent))
  const innerW = W - P.left - P.right
  const innerH = H - P.top - P.bottom
  const slot = innerW / Math.max(1, data.length)
  const barW = Math.max(2, slot / 4)

  // 4 ticks no eixo Y
  const ticks = [0, 0.25, 0.5, 0.75, 1].map(t => Math.round(max * t))

  // Labels do eixo X: mostra a cada N dias pra não poluir
  const labelEvery = data.length > 60 ? 14 : data.length > 30 ? 7 : 3

  return (
    <div className="w-full overflow-x-auto">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-44 min-w-[480px]">
        {/* Grid lines + Y ticks */}
        {ticks.map((t, i) => {
          const y = P.top + innerH - (innerH * (t / max))
          return (
            <g key={i}>
              <line x1={P.left} x2={W - P.right} y1={y} y2={y} stroke="#f0f2f6" strokeWidth="1" />
              <text x={P.left - 6} y={y + 3} textAnchor="end" fontSize="9" fill="#98a2b3">{t}</text>
            </g>
          )
        })}
        {/* Bars */}
        {data.map((d, i) => {
          const x0 = P.left + slot * i + (slot - barW * 3 - 4) / 2
          const sentH    = innerH * (d.sent    / max)
          const openedH  = innerH * (d.opened  / max)
          const clickedH = innerH * (d.clicked / max)
          return (
            <g key={d.date}>
              <rect x={x0}              y={P.top + innerH - sentH}    width={barW} height={sentH}    fill="#cbd5e1" rx="1.5" />
              <rect x={x0 + barW + 2}   y={P.top + innerH - openedH}  width={barW} height={openedH}  fill="#5e51a8" rx="1.5" />
              <rect x={x0 + barW * 2 + 4} y={P.top + innerH - clickedH} width={barW} height={clickedH} fill="#bf2d99" rx="1.5" />
              {(i % labelEvery === 0 || i === data.length - 1) && (
                <text x={x0 + (barW * 3 + 4) / 2} y={H - 8} textAnchor="middle" fontSize="9" fill="#98a2b3">
                  {d.date.slice(5)}
                </text>
              )}
              {/* Hover-friendly invisible target */}
              <rect x={P.left + slot * i} y={P.top} width={slot} height={innerH} fill="transparent">
                <title>{`${d.date}\nSent: ${d.sent} · Opened: ${d.opened} · Clicked: ${d.clicked}`}</title>
              </rect>
            </g>
          )
        })}
      </svg>
    </div>
  )
}

/** Donut chart simples — proporcional aos values. Stack em mobile. */
function DonutChart({ segments }: { segments: Array<{ label: string; value: number; color: string }> }) {
  const total = segments.reduce((a, s) => a + s.value, 0)
  if (total === 0) return <p className="text-xs text-[#98a2b3] italic py-6 text-center">No data.</p>

  const size = 140
  const center = size / 2
  const r = 56
  const ringW = 22
  let cumAngle = -Math.PI / 2

  return (
    // Stack vertical em mobile (chart em cima, legenda embaixo) pra não espremer.
    <div className="flex flex-col sm:flex-row items-center gap-3 sm:gap-4">
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} className="shrink-0">
        {segments.filter(s => s.value > 0).map((s, i) => {
          const frac = s.value / total
          const angle = frac * Math.PI * 2
          const a0 = cumAngle
          const a1 = cumAngle + angle
          cumAngle = a1
          const large = angle > Math.PI ? 1 : 0
          const x0 = center + r * Math.cos(a0)
          const y0 = center + r * Math.sin(a0)
          const x1 = center + r * Math.cos(a1)
          const y1 = center + r * Math.sin(a1)
          return (
            <path
              key={i}
              d={`M ${x0} ${y0} A ${r} ${r} 0 ${large} 1 ${x1} ${y1}`}
              fill="none"
              stroke={s.color}
              strokeWidth={ringW}
              strokeLinecap="butt"
            />
          )
        })}
        <text x={center} y={center - 4} textAnchor="middle" fontSize="22" fontWeight="700" fill="#2f2b54">{total}</text>
        <text x={center} y={center + 14} textAnchor="middle" fontSize="9" fill="#98a2b3">total sent</text>
      </svg>
      <ul className="flex flex-col gap-2 text-xs w-full sm:flex-1 sm:min-w-0">
        {segments.map((s) => {
          const pct = total ? Math.round((s.value / total) * 100) : 0
          return (
            <li key={s.label} className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: s.color }} />
              <span className="text-[#64748b] truncate">{s.label}</span>
              <span className="ml-auto text-[#2f2b54] font-semibold tabular-nums">{s.value}</span>
              <span className="text-[10px] text-[#98a2b3] tabular-nums w-9 text-right">{pct}%</span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/** Bar chart de 24 horas — sent (cinza) overlaid com opened (lavanda). */
function HourBarChart({ data }: { data: MarketingStatsResponse["byHour"] }) {
  const W = 360, H = 160, P = { top: 8, right: 4, bottom: 18, left: 22 }
  const max = Math.max(1, ...data.map(d => d.sent))
  const innerW = W - P.left - P.right
  const innerH = H - P.top - P.bottom
  const slot = innerW / 24
  const barW = Math.max(3, slot - 2)

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-40">
      {[0, 0.5, 1].map((t, i) => {
        const y = P.top + innerH - (innerH * t)
        return <line key={i} x1={P.left} x2={W - P.right} y1={y} y2={y} stroke="#f0f2f6" strokeWidth="1" />
      })}
      {data.map((d) => {
        const x = P.left + slot * d.hour + (slot - barW) / 2
        const sentH   = innerH * (d.sent   / max)
        const openedH = innerH * (d.opened / max)
        return (
          <g key={d.hour}>
            <rect x={x} y={P.top + innerH - sentH}   width={barW} height={sentH}   fill="#cbd5e1" rx="1" />
            <rect x={x} y={P.top + innerH - openedH} width={barW} height={openedH} fill="#5e51a8" rx="1" />
            {(d.hour % 4 === 0) && (
              <text x={x + barW / 2} y={H - 4} textAnchor="middle" fontSize="9" fill="#98a2b3">
                {String(d.hour).padStart(2, "0")}h
              </text>
            )}
            <rect x={P.left + slot * d.hour} y={P.top} width={slot} height={innerH} fill="transparent">
              <title>{`${String(d.hour).padStart(2, "0")}:00\nSent: ${d.sent} · Opened: ${d.opened}`}</title>
            </rect>
          </g>
        )
      })}
    </svg>
  )
}

/** Engagement chart — pra cada plano, 2 barras lado a lado:
 *  open rate (lavanda) e click rate (rosa). Os pcts são relativos ao TOTAL
 *  enviado pra aquele plano (não cross-plan), assim você compara qualidade
 *  de engajamento entre audiências independente do volume bruto. */
function PlanEngagementChart({ data }: { data: MarketingStatsResponse["byPlan"] }) {
  // Filtra planos sem sends (rate seria N/A, sem informação útil)
  const rows = data.filter(p => p.sent > 0)
  if (rows.length === 0) {
    return <p className="text-xs text-[#98a2b3] italic py-4 text-center">No engagement data.</p>
  }
  return (
    <ul className="flex flex-col gap-3">
      {rows.map((p) => {
        const resendSent = p.resendSent ?? p.sent
        const openRate  = resendSent ? Math.round((p.opened / resendSent) * 100) : 0
        const clickRate = Math.round((p.clicked / p.sent) * 100)
        return (
          <li key={p.plan} className="text-xs">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[#2f2b54] font-semibold uppercase tracking-wider text-[10px]">{p.plan || "unknown"}</span>
              <span className="text-[10px] text-[#98a2b3]">{p.sent} deliveries · {resendSent} via Resend</span>
            </div>
            <div className="flex flex-col gap-1">
              {/* Open rate */}
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-sm bg-[#5e51a8] shrink-0" />
                <div className="flex-1 h-3 bg-[#f0f2f6] rounded-full overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#5e51a8] transition-all"
                    style={{ width: `${Math.max(2, openRate)}%` }}
                  />
                </div>
                <span className="text-[10px] font-bold text-[#5e51a8] tabular-nums w-10 text-right">{openRate}%</span>
              </div>
              {/* Click rate */}
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-sm bg-[#bf2d99] shrink-0" />
                <div className="flex-1 h-3 bg-[#f0f2f6] rounded-full overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#bf2d99] transition-all"
                    style={{ width: `${Math.max(2, clickRate)}%` }}
                  />
                </div>
                <span className="text-[10px] font-bold text-[#bf2d99] tabular-nums w-10 text-right">{clickRate}%</span>
              </div>
            </div>
          </li>
        )
      })}
      <li className="flex items-center gap-3 text-[10px] text-[#64748b] pt-2 border-t border-[#f0f2f6]">
        <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-sm bg-[#5e51a8]" /> Open rate</span>
        <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-sm bg-[#bf2d99]" /> Click rate</span>
      </li>
    </ul>
  )
}

/** Horizontal bars — usado pra byPlan e topUrls.
 *  Mobile: label em cima, bar+count embaixo (espaço maior pra textos longos).
 *  Desktop: tudo numa linha com label fixed-width. */
function HorizontalBarChart({ data, accent, showAsUrl }: {
  data: Array<{ label: string; value: number }>
  accent: string
  showAsUrl?: boolean
}) {
  const max = Math.max(1, ...data.map(d => d.value))
  return (
    <ul className="flex flex-col gap-2.5 sm:gap-2">
      {data.map((d, i) => {
        const pct = (d.value / max) * 100
        const labelEl = showAsUrl ? (
          <a
            href={d.label}
            target="_blank"
            rel="noopener noreferrer"
            title={d.label}
            className="text-[#5e51a8] hover:text-[#bf2d99] font-mono text-[10px] truncate block sm:w-[180px] lg:w-[220px] sm:shrink-0"
          >
            {d.label.replace(/^https?:\/\//, "")}
          </a>
        ) : (
          <span className="text-[#2f2b54] font-semibold truncate block sm:w-[100px] sm:shrink-0">{d.label}</span>
        )
        return (
          <li key={`${d.label}-${i}`} className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2 text-xs">
            {labelEl}
            <div className="flex items-center gap-2 sm:flex-1">
              <div className="flex-1 h-5 bg-[#f0f2f6] rounded-full overflow-hidden">
                <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, backgroundColor: accent }} />
              </div>
              <span className="text-[#2f2b54] font-semibold tabular-nums w-10 text-right shrink-0">{d.value}</span>
            </div>
          </li>
        )
      })}
    </ul>
  )
}

function SendLogRow({ row, onViewSource }: { row: MarketingSendLogRow; onViewSource: () => void }) {
  return (
    <li className="px-4 py-2.5 hover:bg-[#fafbfc] transition">
      {/* Layout em 2 linhas:
          Linha 1 (sempre): source pill + recipient. Badges aparecem nessa linha
          em desktop (sm+); em mobile vão pra linha 2 pra evitar overflow.
          Linha 2: badges (em mobile) + timestamp (sempre). */}
      <div className="flex items-center gap-2 text-xs">
        {row.source ? (
          <button
            type="button"
            onClick={onViewSource}
            title={`Open ${row.source.type} detail`}
            className={`inline-flex items-center gap-1 shrink-0 px-2 h-6 rounded-full text-[10px] font-bold transition ${
              row.source.type === "campaign"
                ? "bg-[#f7f3ff] text-[#5e51a8] hover:bg-[#e9e3ff]"
                : "bg-amber-50 text-amber-700 hover:bg-amber-100"
            }`}
          >
            {row.source.type === "campaign" ? <Megaphone size={10} /> : <AlertCircle size={10} />}
            <span className="truncate max-w-[120px] sm:max-w-[160px]">{row.source.name}</span>
          </button>
        ) : (
          <span className="text-[10px] text-[#98a2b3] shrink-0">unknown</span>
        )}

        <div className="flex-1 min-w-0">
          <div className="font-semibold text-[#2f2b54] truncate">
            {row.userName ? <>{row.userName} <span className="text-[#98a2b3] font-normal">· {row.email}</span></> : row.email}
          </div>
          {row.recipientType === "wecollab_inbox" && <div className="mt-0.5 text-[9px] font-bold uppercase tracking-wide text-[#5e51a8]">WeCollab inbox · internal delivery</div>}
        </div>

        {/* Badges visíveis na linha 1 só em desktop (≥ sm) */}
        <div className="hidden sm:flex items-center gap-1 shrink-0">
          <SendStatusBadges row={row} />
        </div>

        <span className="text-[10px] text-[#98a2b3] tabular-nums shrink-0">
          {formatSendDate(row.sentAt)}
        </span>
      </div>
      {/* Linha 2 (só mobile): badges quando existem */}
      {hasAnyBadge(row) && (
        <div className="sm:hidden flex items-center gap-1 flex-wrap mt-1.5">
          <SendStatusBadges row={row} />
        </div>
      )}
    </li>
  )
}

/** Componente de badges compartilhado pra reuso entre desktop/mobile layouts. */
function SendStatusBadges({ row }: { row: MarketingSendLogRow | MarketingSendRow }) {
  return (
    <>
      {row.firstOpenAt && <span className="text-[9px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-1.5 py-0.5 uppercase">opened</span>}
      {(row.firstClickAt || (row.clickCount ?? 0) > 0) && (
        <span className="text-[9px] font-bold text-[#bf2d99] bg-pink-50 border border-pink-200 rounded px-1.5 py-0.5 uppercase inline-flex items-center gap-0.5">
          <MousePointerClick size={9} /> {row.clickCount || 1}
        </span>
      )}
      {row.bouncedAt && <span className="text-[9px] font-bold text-red-700 bg-red-50 border border-red-200 rounded px-1.5 py-0.5 uppercase">bounced</span>}
      {row.unsubscribedAt && <span className="text-[9px] font-bold text-amber-700 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5 uppercase">unsub</span>}
      {row.error && <span className="text-[9px] font-bold text-red-700 bg-red-50 border border-red-200 rounded px-1.5 py-0.5 uppercase">err</span>}
    </>
  )
}

function hasAnyBadge(row: MarketingSendLogRow | MarketingSendRow): boolean {
  return !!(row.firstOpenAt || row.firstClickAt || (row.clickCount ?? 0) > 0 || row.bouncedAt || row.unsubscribedAt || row.error)
}

/** Mobile-friendly date: só hora se for hoje, "MMM dd" se for ano corrente,
 *  "MMM dd yyyy" se for outro ano. Reduz quebra de linha em rows estreitos. */
function formatSendDate(iso: string): string {
  const d = new Date(iso)
  const n = new Date()
  if (d.toDateString() === n.toDateString()) {
    return d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })
  }
  const sameYear = d.getFullYear() === n.getFullYear()
  return d.toLocaleDateString(undefined, sameYear ? { month: "short", day: "numeric" } : { month: "short", day: "numeric", year: "2-digit" })
}

// ============================================================
// TOP PERFORMERS — broadcasts + triggers ranqueados por open rate.
// Computado client-side a partir das listas já carregadas (sem novo endpoint).
// ============================================================
function TopPerformersBlock({ campaigns, triggers, onViewCampaign, onViewTrigger }: {
  campaigns: MarketingCampaign[]
  triggers: EmailTrigger[]
  onViewCampaign: (id: string) => void
  onViewTrigger: (id: string) => void
}) {
  const topCampaigns = [...campaigns]
    .filter(c => (c.stats?.sent || 0) > 0)
    .map(c => {
      const sent   = c.stats?.sent || 0
      const resendSent = c.stats?.resendSent ?? sent
      const opened = c.stats?.opened || 0
      const clicked = c.stats?.clicked || 0
      return { c, sent, resendSent, opened, clicked, openRate: resendSent ? (opened / resendSent) * 100 : 0 }
    })
    .sort((a, b) => b.openRate - a.openRate)
    .slice(0, 5)

  const topTriggers = [...triggers]
    .filter(t => (t.stats?.totalSent || 0) > 0)
    .map(t => {
      const sent   = t.stats?.totalSent    || 0
      const opened = t.stats?.totalOpened  || 0
      const clicked = t.stats?.totalClicked || 0
      return { t, sent, opened, clicked, openRate: sent ? (opened / sent) * 100 : 0 }
    })
    .sort((a, b) => b.openRate - a.openRate)
    .slice(0, 5)

  if (topCampaigns.length === 0 && topTriggers.length === 0) return null

  return (
    <section>
      <h2 className="text-[10px] font-bold uppercase tracking-wider text-[#98a2b3] mb-2">Top performers</h2>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl border border-[#e6e8ec] bg-white overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[#f0f2f6] text-[10px] font-bold uppercase tracking-wider text-[#98a2b3] flex items-center gap-1.5">
            <Megaphone size={11} /> Broadcasts by open rate
          </div>
          {topCampaigns.length === 0 ? (
            <p className="text-xs text-[#98a2b3] italic px-4 py-4 text-center">No data yet.</p>
          ) : (
            <ul className="divide-y divide-[#f0f2f6]">
              {topCampaigns.map(({ c, sent, resendSent, opened, clicked, openRate }) => (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => onViewCampaign(c.id)}
                    className="w-full text-left px-4 py-2.5 hover:bg-[#fafbfc] transition flex items-center gap-3"
                  >
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-bold text-[#2f2b54] truncate">{c.name}</div>
                      <div className="text-[10px] text-[#98a2b3]">
                        {sent} deliveries · {resendSent} via Resend · {opened} opened · {clicked} clicked
                      </div>
                    </div>
                    <span className="shrink-0 text-sm font-bold text-[#5e51a8] tabular-nums">
                      {Math.round(openRate)}<span className="text-[10px] text-[#98a2b3] ml-0.5">%</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-2xl border border-[#e6e8ec] bg-white overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[#f0f2f6] text-[10px] font-bold uppercase tracking-wider text-[#98a2b3] flex items-center gap-1.5">
            <AlertCircle size={11} /> Triggers by open rate
          </div>
          {topTriggers.length === 0 ? (
            <p className="text-xs text-[#98a2b3] italic px-4 py-4 text-center">No data yet.</p>
          ) : (
            <ul className="divide-y divide-[#f0f2f6]">
              {topTriggers.map(({ t, sent, opened, clicked, openRate }) => (
                <li key={t.id}>
                  <button
                    type="button"
                    onClick={() => onViewTrigger(t.id)}
                    className="w-full text-left px-4 py-2.5 hover:bg-[#fafbfc] transition flex items-center gap-3"
                  >
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-bold text-[#2f2b54] truncate">{t.name}</div>
                      <div className="text-[10px] text-[#98a2b3]">
                        {sent} sent · {opened} opened · {clicked} clicked
                      </div>
                    </div>
                    <span className="shrink-0 text-sm font-bold text-[#5e51a8] tabular-nums">
                      {Math.round(openRate)}<span className="text-[10px] text-[#98a2b3] ml-0.5">%</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  )
}

// ============================================================
// MARKETING LOG MODAL — log paginado e filtrável de TODOS os sends.
// Acessível pelo "View full log" no overview. Filtros: source + status.
// ============================================================
function MarketingLogModal({ onClose, onViewCampaign, onViewTrigger, onError }: {
  onClose: () => void
  onViewCampaign: (id: string) => void
  onViewTrigger: (id: string) => void
  onError: (msg: string) => void
}) {
  const [filter, setFilter] = useState<MarketingSendsLogFilter>({ limit: 50 })
  const [items, setItems] = useState<MarketingSendLogRow[]>([])
  const [total, setTotal] = useState<number | undefined>(undefined)
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)

  // Carrega da página 0 sempre que filtro mudar
  useEffect(() => {
    let alive = true
    setLoading(true)
    listMarketingSendsLog({ ...filter, skip: 0 })
      .then((r) => {
        if (!alive) return
        setItems(r.data); setTotal(r.total); setHasMore(r.hasMore)
      })
      .catch((e) => onError(e?.message || "Failed to load log"))
      .finally(() => alive && setLoading(false))
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter.status, filter.source])

  async function loadMore() {
    if (loadingMore || !hasMore) return
    setLoadingMore(true)
    try {
      const r = await listMarketingSendsLog({ ...filter, skip: items.length })
      setItems((prev) => [...prev, ...r.data])
      setHasMore(r.hasMore)
    } catch (e: any) {
      onError(e?.message || "Failed to load more")
    } finally {
      setLoadingMore(false)
    }
  }

  function handleViewSource(it: MarketingSendLogRow) {
    if (!it.source) return
    onClose()
    if (it.source.type === "campaign") onViewCampaign(it.source.id)
    else onViewTrigger(it.source.id)
  }

  return (
    <Portal>
      <div className="fixed inset-0 z-[1000] bg-black/40 sm:backdrop-blur-sm flex items-center justify-center p-0 sm:p-4" onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
        <div className="w-full max-w-5xl h-full sm:h-auto sm:max-h-[90vh] flex flex-col rounded-none sm:rounded-3xl bg-white shadow-2xl overflow-hidden">
          <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-[#e6e8ec]">
            <div className="min-w-0">
              <h2 className="text-base font-bold text-[#2f2b54] inline-flex items-center gap-2">
                <FileCode size={16} className="text-[#5e51a8]" /> Marketing log
              </h2>
              <p className="text-[11px] text-[#64748b] mt-0.5">
                Every dispatched email — broadcasts and triggers. {total != null ? `${total} total.` : ""}
              </p>
            </div>
            <button onClick={onClose} className="w-9 h-9 rounded-full hover:bg-[#f0f2f6] flex items-center justify-center text-[#64748b]">
              <X size={18} />
            </button>
          </div>

          {/* Filtros — stack vertical em mobile (Source numa linha, Status na
              outra) pra evitar quebra random no meio das opções. */}
          <div className="shrink-0 px-5 py-3 border-b border-[#f0f2f6] flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 sm:flex-wrap bg-[#fafbfc]">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#98a2b3] mr-1">Source:</span>
              {(["all", "campaign", "trigger"] as const).map((k) => (
                <button
                  key={k}
                  onClick={() => setFilter((f) => ({ ...f, source: k === "all" ? undefined : k }))}
                  className={`px-2.5 h-6 rounded-full text-[10px] font-bold transition ${
                    (filter.source ?? "all") === k
                      ? "bg-[#2f2b54] text-white"
                      : "bg-white border border-[#e6e8ec] text-[#64748b] hover:text-[#2f2b54]"
                  }`}
                >
                  {k}
                </button>
              ))}
            </div>
            <span className="hidden sm:inline-block w-px h-4 bg-[#e6e8ec]" />
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#98a2b3] mr-1">Status:</span>
              {(["all", "opened", "clicked", "bounced", "unsub", "error"] as const).map((k) => (
                <button
                  key={k}
                  onClick={() => setFilter((f) => ({ ...f, status: k === "all" ? undefined : k as any }))}
                  className={`px-2.5 h-6 rounded-full text-[10px] font-bold transition ${
                    (filter.status ?? "all") === k
                      ? "bg-[#2f2b54] text-white"
                      : "bg-white border border-[#e6e8ec] text-[#64748b] hover:text-[#2f2b54]"
                  }`}
                >
                  {k}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
            {loading ? (
              <p className="text-sm text-[#64748b] px-5 py-10 text-center">Loading…</p>
            ) : items.length === 0 ? (
              <p className="text-sm text-[#98a2b3] italic px-5 py-10 text-center">No sends match these filters.</p>
            ) : (
              <ul className="divide-y divide-[#f0f2f6]">
                {items.map((it) => (
                  <SendLogRow key={it.id} row={it} onViewSource={() => handleViewSource(it)} />
                ))}
              </ul>
            )}
          </div>

          {hasMore && (
            <div className="shrink-0 px-5 py-3 border-t border-[#e6e8ec] flex items-center justify-center bg-[#fafbfc]">
              <button
                onClick={loadMore}
                disabled={loadingMore}
                className="inline-flex items-center gap-2 px-4 h-9 rounded-full bg-white border border-[#e6e8ec] text-xs font-bold text-[#5e51a8] hover:border-[#5e51a8]/40 disabled:opacity-50 transition"
              >
                {loadingMore ? <><RefreshCw size={12} className="animate-spin" /> Loading…</> : "Load more"}
              </button>
            </div>
          )}
        </div>
      </div>
    </Portal>
  )
}

function KpiCard({ label, value, sub, icon, tone }: {
  label: string
  value: number
  sub?: string
  icon?: React.ReactNode
  tone: "emerald" | "purple" | "pink" | "red" | "amber"
}) {
  const t = tone === "emerald" ? "text-emerald-700 bg-emerald-50 border-emerald-200"
        : tone === "purple"  ? "text-[#5e51a8] bg-[#f7f3ff] border-[#e9e3ff]"
        : tone === "pink"    ? "text-[#bf2d99] bg-pink-50 border-pink-200"
        : tone === "red"     ? "text-red-700 bg-red-50 border-red-200"
        : "text-amber-700 bg-amber-50 border-amber-200"
  return (
    <div className="rounded-2xl border border-[#e6e8ec] bg-white px-4 py-3 flex items-start gap-3">
      {icon && (
        <div className={`w-9 h-9 rounded-xl border ${t} flex items-center justify-center shrink-0`}>
          {icon}
        </div>
      )}
      <div className="min-w-0">
        <div className="text-[10px] font-bold uppercase tracking-wider text-[#98a2b3]">{label}</div>
        <div className="text-2xl font-bold tabular-nums text-[#2f2b54] leading-tight">{value}</div>
        {sub && <div className="text-[10px] text-[#98a2b3] mt-0.5">{sub}</div>}
      </div>
    </div>
  )
}

function NavCard({ title, description, icon, primary, primaryLabel, secondary, secondaryLabel, secondaryTone, onClick }: {
  title: string
  description: string
  icon: React.ReactNode
  primary: number
  primaryLabel: string
  secondary?: number
  secondaryLabel?: string
  secondaryTone?: "emerald" | "muted"
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group text-left rounded-2xl border border-[#e6e8ec] bg-white px-5 py-4 hover:border-[#5e51a8]/40 hover:shadow-md transition flex flex-col gap-3 overflow-hidden"
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <div className="w-10 h-10 rounded-2xl bg-[#f7f3ff] flex items-center justify-center shrink-0">
          {icon}
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-sm font-bold text-[#2f2b54] truncate">{title}</div>
          {/* line-clamp-2 deixa wrap em 2 linhas em vez de ellipsis cortando mid-word */}
          <div className="text-[11px] text-[#64748b] leading-snug line-clamp-2">{description}</div>
        </div>
        <ChevronDown size={14} className="shrink-0 mt-1 text-[#98a2b3] -rotate-90 group-hover:text-[#5e51a8] transition" />
      </div>
      <div className="flex items-baseline gap-3 text-xs flex-wrap">
        <span>
          <span className="text-2xl font-bold text-[#2f2b54] tabular-nums">{primary}</span>{" "}
          <span className="text-[10px] text-[#98a2b3] uppercase tracking-wider">{primaryLabel}</span>
        </span>
        {secondary !== undefined && (
          <span className={secondaryTone === "emerald" ? "text-emerald-700" : "text-[#98a2b3]"}>
            <span className="text-base font-bold tabular-nums">{secondary}</span>{" "}
            <span className="text-[10px] uppercase tracking-wider">{secondaryLabel}</span>
          </span>
        )}
      </div>
    </button>
  )
}

function CampaignsTab({ campaigns, loading, onNew, onEdit, onDelete, onCancel, onRestore, onSendNow, onViewDetail }: {
  campaigns: MarketingCampaign[]
  loading: boolean
  onNew: () => void
  onEdit: (c: MarketingCampaign) => void
  onDelete: (c: MarketingCampaign) => void
  onCancel: (c: MarketingCampaign) => void
  onRestore: (c: MarketingCampaign) => void
  onSendNow: (id: string) => void
  onViewDetail: (id: string) => void
}) {
  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <p className="text-sm text-[#64748b]">{campaigns.length} broadcast{campaigns.length === 1 ? "" : "s"}</p>
        <button
          onClick={onNew}
          className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white text-xs font-bold hover:opacity-90 transition"
        >
          <Plus size={13} /> New broadcast
        </button>
      </div>
      {loading && campaigns.length === 0 ? (
        <p className="text-sm text-[#64748b] py-10 text-center">Loading…</p>
      ) : campaigns.length === 0 ? (
        <div className="border-2 border-dashed border-[#e6e8ec] rounded-3xl p-10 text-center">
          <Mail size={28} className="text-[#98a2b3] mx-auto mb-2" />
          <p className="text-sm text-[#64748b]">No broadcasts yet. Click "New broadcast" to create one.</p>
        </div>
      ) : (
        <ul className="rounded-2xl border border-[#e6e8ec] bg-white divide-y divide-[#f0f2f6]">
          {campaigns.map(c => {
            const editable    = c.status === "draft" || c.status === "scheduled"
            const cancelable  = c.status === "draft" || c.status === "scheduled"
            const retryable   = c.status === "sent" && (c.stats?.failed || 0) > 0
            const deletable   = c.status !== "sending"
            return (
              <li key={c.id} className="px-4 py-3">
                {/* ===== Mobile: card vertical com tudo visível =====
                    Stack: badge → name+subject → meta (date/stats) → actions row.
                    `lg:hidden` switcha pra layout horizontal em desktop. */}
                <div className="lg:hidden flex flex-col gap-2">
                  <div className="flex items-center gap-2">
                    <StatusBadge status={c.status} />
                    {c.status === "scheduled" && (
                      <span className="text-[10px] text-amber-600 inline-flex items-center gap-1 truncate">
                        <Calendar size={10} className="shrink-0" />
                        <span className="truncate">{formatSchedule(c)}</span>
                      </span>
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-[#2f2b54] truncate">{c.name}</div>
                    <div className="text-[11px] text-[#64748b] truncate">{c.subject}</div>
                  </div>
                  {(c.status === "sent" || c.status === "sending") && (
                    <div className="text-[11px] text-[#98a2b3]">
                      <span className="text-[#2f2b54] font-semibold">{c.stats?.sent || 0}</span> sent
                      <span className="mx-1 text-[#cbd5e1]">·</span>
                      <span className="text-[#2f2b54] font-semibold">{c.stats?.opened || 0}</span> opened
                      <span className="mx-1 text-[#cbd5e1]">·</span>
                      <span className="text-[#2f2b54] font-semibold">{c.stats?.clicked || 0}</span> clicked
                    </div>
                  )}
                  {/* Action row — full-width buttons com label visível em mobile */}
                  <div className="flex items-center gap-1.5 flex-wrap pt-1">
                    <CardActionBtn onClick={() => onViewDetail(c.id)} icon={<BarChart3 size={12} />} label="Detail" tone="purple" />
                    {c.status === "canceled" && (
                      <CardActionBtn onClick={() => onRestore(c)} icon={<RotateCcw size={12} />} label="Restore" tone="emerald" />
                    )}
                    {cancelable && (
                      <CardActionBtn onClick={() => onCancel(c)} icon={<Pause size={12} />} label="Cancel" tone="muted" />
                    )}
                    {editable && (
                      <>
                        <CardActionBtn onClick={() => onSendNow(c.id)} icon={<Send size={12} />} label="Send" tone="emerald" />
                        <CardActionBtn onClick={() => onEdit(c)} icon={<Edit3 size={12} />} label="Edit" tone="muted" />
                      </>
                    )}
                    {retryable && <CardActionBtn onClick={() => onSendNow(c.id)} icon={<RotateCcw size={12} />} label="Retry failed" tone="emerald" />}
                    {deletable && (
                      <CardActionBtn onClick={() => onDelete(c)} icon={<Trash2 size={12} />} label="Delete" tone="red" />
                    )}
                  </div>
                </div>

                {/* ===== Desktop (lg+): layout horizontal original ===== */}
                <div className="hidden lg:flex items-center gap-3 flex-nowrap">
                  <div className="w-[112px] shrink-0">
                    <StatusBadge status={c.status} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-bold text-[#2f2b54] truncate">{c.name}</div>
                    <div className="text-[11px] text-[#64748b] truncate">{c.subject}</div>
                  </div>
                  <CampaignMetaCol c={c} />
                  <div className="grid grid-cols-[78px_82px_90px_60px_36px] gap-1 items-center shrink-0">
                    <RowActionBtn onClick={() => onViewDetail(c.id)} icon={<BarChart3 size={11} />} label="Detail" tone="purple" />
                    {c.status === "canceled"
                      ? <RowActionBtn onClick={() => onRestore(c)} icon={<RotateCcw size={11} />} label="Restore" tone="emerald" />
                      : cancelable
                        ? <RowActionBtn onClick={() => onCancel(c)} icon={<Pause size={11} />} label="Cancel" tone="muted" />
                        : <Slot />}
                    {editable
                      ? <RowActionBtn onClick={() => onSendNow(c.id)} icon={<Send size={11} />} label="Send now" tone="emerald" />
                      : retryable
                        ? <RowActionBtn onClick={() => onSendNow(c.id)} icon={<RotateCcw size={11} />} label="Retry failed" tone="emerald" />
                        : <Slot />}
                    {editable
                      ? <RowActionBtn onClick={() => onEdit(c)} icon={<Edit3 size={11} />} label="Edit" tone="muted" />
                      : <Slot />}
                    {deletable
                      ? <RowActionBtn onClick={() => onDelete(c)} icon={<Trash2 size={11} />} tone="red" />
                      : <Slot />}
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

/** Placeholder transparente pra slot vazio no grid de ações. Mantém o
 *  alinhamento por coluna sem renderizar nada visível. h-8 igual ao botão. */
function Slot() {
  return <div className="h-8" aria-hidden />
}

/** Coluna meta à direita do conteúdo, antes dos botões. Renderiza info
 *  relevante por status — schedule date pra "scheduled", stats summary pra
 *  "sent"/"sending", nada pros outros. Largura fixa = alinhamento entre rows. */
function CampaignMetaCol({ c }: { c: MarketingCampaign }) {
  let content: React.ReactNode = null
  if (c.status === "scheduled") {
    content = (
      <div className="inline-flex items-center gap-1 text-amber-600">
        <Calendar size={11} className="shrink-0" />
        <span className="truncate" title={formatSchedule(c)}>{formatSchedule(c)}</span>
      </div>
    )
  } else if (c.status === "sent" || c.status === "sending") {
    content = (
      <div className="text-[#98a2b3]">
        <span className="text-[#2f2b54] font-semibold">{c.stats?.sent || 0}</span> sent
        <span className="mx-1 text-[#cbd5e1]">·</span>
        <span className="text-[#2f2b54] font-semibold">{c.stats?.opened || 0}</span> op
        <span className="mx-1 text-[#cbd5e1]">·</span>
        <span className="text-[#2f2b54] font-semibold">{c.stats?.clicked || 0}</span> cl
      </div>
    )
  }
  // Sempre renderiza o container pra manter coluna estável (mesmo vazia)
  return (
    <div className="hidden lg:block shrink-0 w-[220px] text-[11px] text-right">
      {content}
    </div>
  )
}

/** Botão de ação compacto usado em rows de campaigns/triggers. Visual unificado
 *  (mesmo tamanho, mesmo padding, mesma altura) — só varia a cor. */
/** Botão de ação pra layout de CARD (mobile). Sempre com label visível,
 *  borda, padding maior pra ser tap-friendly em telas pequenas. */
function CardActionBtn({ onClick, icon, label, tone }: {
  onClick: () => void
  icon: React.ReactNode
  label: string
  tone: "purple" | "emerald" | "muted" | "red"
}) {
  const cls = tone === "purple"   ? "border-[#e9e3ff] text-[#5e51a8] hover:bg-[#f7f3ff]"
            : tone === "emerald"  ? "border-emerald-200 text-emerald-700 hover:bg-emerald-50"
            : tone === "red"      ? "border-red-200 text-red-600 hover:bg-red-50"
            : "border-[#e6e8ec] text-[#64748b] hover:bg-[#f0f2f6]"
  return (
    <button
      onClick={onClick}
      className={`inline-flex items-center gap-1 h-8 px-3 rounded-full border bg-white text-[11px] font-bold transition ${cls}`}
    >
      {icon}<span>{label}</span>
    </button>
  )
}

function RowActionBtn({ onClick, icon, label, tone }: {
  onClick: () => void
  icon: React.ReactNode
  label?: string
  tone: "purple" | "emerald" | "muted" | "red"
}) {
  const cls = tone === "purple"   ? "text-[#5e51a8] hover:text-[#bf2d99]"
            : tone === "emerald"  ? "text-emerald-700 hover:opacity-80"
            : tone === "red"      ? "text-red-600 hover:opacity-80"
            : "text-[#64748b] hover:text-[#2f2b54]"
  return (
    <button
      onClick={onClick}
      title={label}
      // Mobile: padding apertado + label escondida (só ícone). Desktop: padding
      // normal + label visível. Reduz drasticamente a largura na hora estreita.
      className={`inline-flex items-center justify-center gap-1 h-8 px-1.5 sm:px-2.5 rounded-full text-[11px] font-bold transition ${cls}`}
    >
      {icon}{label ? <span className="hidden sm:inline">{label}</span> : null}
    </button>
  )
}

function StatusBadge({ status }: { status: MarketingCampaign["status"] }) {
  const map: Record<typeof status, { color: string; label: string; icon: any }> = {
    draft:    { color: "bg-[#f0f2f6] text-[#64748b]",          label: "Draft",     icon: Edit3 },
    scheduled:{ color: "bg-amber-50 text-amber-700 border border-amber-200", label: "Scheduled", icon: Clock },
    sending:  { color: "bg-blue-50 text-blue-700 border border-blue-200",    label: "Sending",   icon: RefreshCw },
    sent:     { color: "bg-emerald-50 text-emerald-700 border border-emerald-200", label: "Sent", icon: CheckCircle2 },
    canceled: { color: "bg-red-50 text-red-700 border border-red-200",       label: "Canceled",  icon: X },
  } as any
  const { color, label, icon: Icon } = map[status]
  return (
    <span className={`inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full ${color}`}>
      <Icon size={9} className={status === "sending" ? "animate-spin" : ""} /> {label}
    </span>
  )
}

// ============================================================
// TRIGGERS TAB
// ============================================================
function TriggersTab({ triggers, loading, onNew, onEdit, onDelete, onToggle, onRun, onViewDetail }: {
  triggers: EmailTrigger[]
  loading: boolean
  onNew: () => void
  onEdit: (t: EmailTrigger) => void
  onDelete: (id: string, name?: string) => void
  onToggle: (t: EmailTrigger) => void
  onRun: (id: string, name?: string) => void
  onViewDetail: (id: string) => void
}) {
  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <p className="text-sm text-[#64748b]">{triggers.length} trigger{triggers.length === 1 ? "" : "s"}</p>
        <button
          onClick={onNew}
          className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white text-xs font-bold hover:opacity-90 transition"
        >
          <Plus size={13} /> New trigger
        </button>
      </div>
      {loading && triggers.length === 0 ? (
        <p className="text-sm text-[#64748b] py-10 text-center">Loading…</p>
      ) : triggers.length === 0 ? (
        <div className="border-2 border-dashed border-[#e6e8ec] rounded-3xl p-10 text-center">
          <AlertCircle size={28} className="text-[#98a2b3] mx-auto mb-2" />
          <p className="text-sm text-[#64748b]">No triggers yet. Triggers run automatically every 15 min for users that match the condition.</p>
        </div>
      ) : (
        <ul className="rounded-2xl border border-[#e6e8ec] bg-white divide-y divide-[#f0f2f6]">
          {triggers.map(t => (
            <li key={t.id} className="px-4 py-3">
              {/* ===== Mobile: card vertical ===== */}
              <div className="lg:hidden flex flex-col gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className={`inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full ${
                    t.isActive ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-[#f0f2f6] text-[#64748b]"
                  }`}>
                    {t.isActive ? <Play size={9} /> : <Pause size={9} />}
                    {t.isActive ? "Active" : "Paused"}
                  </span>
                  {t.isSystem && (
                    <span className="inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-[#f7f3ff] text-[#5e51a8] border border-[#e9e3ff]">
                      System
                    </span>
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[#2f2b54] truncate">{t.name}</div>
                  <div className="text-[11px] text-[#64748b] truncate">{t.subject}</div>
                  <div className="text-[10px] text-[#98a2b3] mt-0.5">
                    {conditionLabel(t.condition)}
                    {t.sendAtHour !== null && ` · ${String(t.sendAtHour).padStart(2, "0")}:00 ${t.sendAtMode === "user_local" ? "user local" : "server time"}`}
                  </div>
                </div>
                <div className="text-[11px] text-[#98a2b3]">
                  <span className="text-[#2f2b54] font-semibold">{t.stats.totalSent || 0}</span> sent total
                  {t.stats.lastRunAt && <span className="block text-[10px] mt-0.5">last run {new Date(t.stats.lastRunAt).toLocaleString()}</span>}
                </div>
                {/* Action row mobile */}
                <div className="flex items-center gap-1.5 flex-wrap pt-1">
                  <CardActionBtn onClick={() => onViewDetail(t.id)} icon={<BarChart3 size={12} />} label="Detail" tone="purple" />
                  {!t.isSystem && (
                    <CardActionBtn
                      onClick={() => onToggle(t)}
                      icon={t.isActive ? <Pause size={12} /> : <Play size={12} />}
                      label={t.isActive ? "Pause" : "Activate"}
                      tone="purple"
                    />
                  )}
                  {!t.isSystem && (
                    <CardActionBtn onClick={() => onRun(t.id, t.name)} icon={<Send size={12} />} label="Run" tone="emerald" />
                  )}
                  <CardActionBtn onClick={() => onEdit(t)} icon={<Edit3 size={12} />} label="Edit" tone="muted" />
                  {!t.isSystem && (
                    <CardActionBtn onClick={() => onDelete(t.id, t.name)} icon={<Trash2 size={12} />} label="Delete" tone="red" />
                  )}
                </div>
              </div>

              {/* ===== Desktop (lg+) ===== */}
              <div className="hidden lg:flex items-center gap-3 flex-nowrap">
                <div className="w-[112px] shrink-0 flex flex-col gap-1">
                  <span className={`inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full ${
                    t.isActive ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-[#f0f2f6] text-[#64748b]"
                  }`}>
                    {t.isActive ? <Play size={9} /> : <Pause size={9} />}
                    {t.isActive ? "Active" : "Paused"}
                  </span>
                  {t.isSystem && (
                    <span className="inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-[#f7f3ff] text-[#5e51a8] border border-[#e9e3ff]">
                      System
                    </span>
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-bold text-[#2f2b54] truncate">{t.name}</div>
                  <div className="text-[11px] text-[#64748b] truncate">{t.subject}</div>
                  <div className="text-[10px] text-[#98a2b3] mt-0.5 truncate">
                    {conditionLabel(t.condition)}
                    {t.sendAtHour !== null && ` · ${String(t.sendAtHour).padStart(2, "0")}:00 ${t.sendAtMode === "user_local" ? "user local" : "server time"}`}
                  </div>
                </div>
                <div className="shrink-0 w-[220px] text-[11px] text-right text-[#98a2b3]">
                  <div>
                    <span className="text-[#2f2b54] font-semibold">{t.stats.totalSent || 0}</span> sent total
                  </div>
                  {t.stats.lastRunAt && (
                    <div className="text-[10px]">last run {new Date(t.stats.lastRunAt).toLocaleString()}</div>
                  )}
                </div>
                <div className="grid grid-cols-[78px_82px_90px_60px_36px] gap-1 items-center shrink-0">
                  <RowActionBtn onClick={() => onViewDetail(t.id)} icon={<BarChart3 size={11} />} label="Detail" tone="purple" />
                  {t.isSystem
                    ? <Slot />
                    : <RowActionBtn
                        onClick={() => onToggle(t)}
                        icon={t.isActive ? <Pause size={11} /> : <Play size={11} />}
                        label={t.isActive ? "Pause" : "Activate"}
                        tone="purple"
                      />}
                  {t.isSystem
                    ? <Slot />
                    : <RowActionBtn onClick={() => onRun(t.id, t.name)} icon={<Send size={11} />} label="Run" tone="emerald" />}
                  <RowActionBtn onClick={() => onEdit(t)} icon={<Edit3 size={11} />} label="Edit" tone="muted" />
                  {t.isSystem
                    ? <Slot />
                    : <RowActionBtn onClick={() => onDelete(t.id, t.name)} icon={<Trash2 size={11} />} tone="red" />}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function conditionLabel(c: EmailTriggerCondition): string {
  const days = c.daysAfter || 1
  switch (c.type) {
    case "signup_no_send":         return `${days}d after signup, no email sent`
    case "signup_no_verify":       return `${days}d after signup, email not verified`
    case "verify_no_send":         return `${days}d after verify, no email sent`
    case "signup_no_template":     return `${days}d after signup, no template created`
    case "first_reply_received":   return days === 0 ? "first reply received" : `${days}d after first reply`
    case "quota_near_limit":       return `quota reached ${c.quotaPercent || 80}% of plan limit`
    case "system_email_verify":    return "Sent on signup — verify email link"
    case "system_password_reset":  return "Sent on password reset request"
    default:                       return c.type
  }
}

// ============================================================
// CAMPAIGN MODAL
// ============================================================
function CampaignModal({ campaign, templates, mailboxes, onClose, onSaved, onError, onFeedback }: {
  campaign: MarketingCampaign | null
  templates: MarketingTemplate[]
  mailboxes: AdminEmailMailbox[]
  onClose: () => void
  onSaved: () => void
  onError: (msg: string) => void
  onFeedback: (type: "success" | "error" | "info", message: string) => void
}) {
  const readOnly = !!campaign && (campaign.status === "sent" || campaign.status === "sending" || campaign.status === "canceled")
  const [name, setName] = useState(campaign?.name || "")
  const [subject, setSubject] = useState(campaign?.subject || "")
  const [html, setHtml] = useState(campaign?.html || "")
  const [senderAddress, setSenderAddress] = useState(campaign?.senderAddress || mailboxes.find(m => m.protected)?.address || "")
  const [filter, setFilter] = useState<MarketingRecipientFilter>(campaign?.filter || {})
  const [includeWeCollabInbox, setIncludeWeCollabInbox] = useState(campaign?.includeWeCollabInbox || false)
  const [excludedUserIds, setExcludedUserIds] = useState<string[]>(campaign?.excludedUserIds || [])
  // Delivery mode: "absolute" (scheduledAt UTC) ou "user_local" (date+hour
  // interpretados no TZ de cada user). Default herda da campanha existente,
  // ou "absolute" pra nova.
  const [deliveryMode, setDeliveryMode] = useState<"absolute" | "user_local">(campaign?.deliveryMode || "absolute")
  // Schedule é guardado em 2 partes pra dar pra estilizar cada uma (date input
  // estilizado + MktSelect de hora). Significado depende do deliveryMode:
  //   absolute   → hora local do BROWSER do admin (vira UTC no save)
  //   user_local → hora local de cada USUÁRIO (sem conversão TZ)
  const initialDate = campaign?.scheduledLocalDate
    || (campaign?.scheduledAt ? splitScheduled(campaign.scheduledAt).date : "")
  const initialHour = campaign?.scheduledLocalHour
    ?? (campaign?.scheduledAt ? splitScheduled(campaign.scheduledAt).hour : 9)
  const initialDateTime = campaign?.scheduledAt
    ? dateTimeLocalInput(new Date(campaign.scheduledAt))
    : ""
  const [scheduledDate, setScheduledDate] = useState<string>(initialDate)
  const [scheduledHour, setScheduledHour] = useState<number>(initialHour)
  const [scheduledDateTime, setScheduledDateTime] = useState<string>(initialDateTime)
  const [schedulePreset, setSchedulePreset] = useState<"none" | "now" | "15m" | "30m" | "custom">(initialDateTime ? "custom" : "none")
  // Boolean derivado pra UI: tem schedule ativo?
  const scheduledAt = deliveryMode === "absolute"
    ? (scheduledDateTime ? new Date(scheduledDateTime).toISOString() : "")
    : (scheduledDate ? combineScheduled(scheduledDate, scheduledHour) : "")
  const hasSchedule = deliveryMode === "absolute" ? !!scheduledDateTime : !!scheduledDate
  const [preview, setPreview] = useState<{
    total: number
    optOut: number
    excluded: number
    effective: number
    accountEmailRecipients: number
    wecollabInboxRecipients: number
    deliveryTotal: number
    page: number
    pageSize: number
    listedTotal: number
    totalPages: number
    recipients: MarketingPreviewRecipient[]
  } | null>(null)
  const [previewing, setPreviewing] = useState(false)
  const [previewPage, setPreviewPage] = useState(1)
  const [previewSearch, setPreviewSearch] = useState("")
  const previewRequestId = useRef(0)
  const [manualEmailsInvalid, setManualEmailsInvalid] = useState(false)
  const [saving, setSaving] = useState(false)
  const hasManualRecipients = (filter.emails?.length || 0) > 0
  const needsManualPreview = hasManualRecipients && !preview

  function chooseDeliveryMode(mode: "absolute" | "user_local") {
    if (mode === "user_local" && !scheduledDate && scheduledDateTime) {
      const date = new Date(scheduledDateTime)
      const parts = splitScheduled(date.toISOString())
      setScheduledDate(parts.date)
      setScheduledHour(parts.hour)
    } else if (mode === "absolute" && !scheduledDateTime && scheduledDate) {
      const localDateTime = `${scheduledDate}T${String(scheduledHour).padStart(2, "0")}:00`
      setScheduledDateTime(localDateTime)
      setSchedulePreset("custom")
    }
    setDeliveryMode(mode)
  }

  function chooseRelativeSchedule(preset: "now" | "15m" | "30m") {
    // A one-minute buffer keeps the Now preset valid while the admin reviews
    // the form; the campaign scheduler dispatches it on its next run.
    const minutes = preset === "now" ? 1 : preset === "15m" ? 15 : 30
    const date = new Date(Date.now() + minutes * 60_000)
    const local = dateTimeLocalInput(date)
    setScheduledDateTime(local)
    const [day, time] = local.split("T")
    setScheduledDate(day)
    setScheduledHour(Number(time.slice(0, 2)))
    setSchedulePreset(preset)
  }

  useEffect(() => {
    if (!senderAddress) {
      const fallback = mailboxes.find(m => m.protected)?.address || mailboxes.find(m => m.isActive)?.address
      if (fallback) setSenderAddress(fallback)
    }
  }, [mailboxes, senderAddress])

  async function runPreview(options: { page?: number; search?: string; excludedUserIds?: string[]; quiet?: boolean } = {}) {
    if (manualEmailsInvalid) return
    const requestId = ++previewRequestId.current
    const page = Math.max(1, options.page ?? previewPage)
    const search = options.search ?? previewSearch
    const excluded = options.excludedUserIds ?? excludedUserIds
    const quiet = options.quiet === true
    setPreviewPage(page)
    setPreviewing(true)
    try {
      const r = await previewMarketingRecipients(filter, {
        includeWeCollabInbox,
        excludedUserIds: excluded,
        page,
        search,
      })
      if (requestId === previewRequestId.current) {
        const selectedIds = new Set(excluded)
        setPreview({
          ...r,
          recipients: (Array.isArray(r.recipients) ? r.recipients : []).map((recipient) => ({
            ...recipient,
            // Keep the editor's current selection authoritative. This also
            // prevents a stale preview response from visually re-including a row.
            excluded: selectedIds.has(recipient.userId),
          })),
        })
      }
    } catch (e: any) {
      if (requestId === previewRequestId.current) {
        if (quiet) onFeedback("info", "The recipient selection remains in the editor. Preview totals could not refresh; save the broadcast to keep this change.")
        else onError(e?.message || "Preview failed")
      }
    } finally {
      if (requestId === previewRequestId.current) setPreviewing(false)
    }
  }

  function invalidatePreview() {
    previewRequestId.current++
    setPreview(null)
    setPreviewPage(1)
    setPreviewing(false)
  }

  function toggleRecipientExcluded(recipient: MarketingPreviewRecipient) {
    if (readOnly || recipient.optedOut) return
    const wasExcluded = excludedUserIds.includes(recipient.userId)
    const nowExcluded = !wasExcluded
    const next = wasExcluded
      ? excludedUserIds.filter((id) => id !== recipient.userId)
      : [...excludedUserIds, recipient.userId]
    setExcludedUserIds(next)
    // Update the row immediately so an unavailable preview endpoint does not
    // make the exclusion appear to have failed. The selected IDs are also sent
    // with the campaign when it is saved.
    setPreview((current) => {
      if (!current) return current
      const recipientDelta = nowExcluded ? -1 : 1
      const inboxDelta = recipient.platformEmail ? recipientDelta : 0
      const effective = Math.max(0, current.effective + recipientDelta)
      const wecollabInboxRecipients = Math.max(0, current.wecollabInboxRecipients + inboxDelta)
      return {
        ...current,
        excluded: Math.max(0, current.excluded + (nowExcluded ? 1 : -1)),
        effective,
        accountEmailRecipients: Math.max(0, current.accountEmailRecipients + recipientDelta),
        wecollabInboxRecipients,
        deliveryTotal: effective + wecollabInboxRecipients,
        recipients: current.recipients.map((row) => row.userId === recipient.userId
          ? { ...row, excluded: nowExcluded }
          : row),
      }
    })
    void runPreview({ page: preview?.page ?? previewPage, excludedUserIds: next, quiet: true })
  }

  async function save(opts: { sendNow?: boolean } = {}) {
    if (manualEmailsInvalid) {
      onError("Fix the invalid recipient email addresses before saving.")
      return
    }
    if (opts.sendNow && hasManualRecipients && !preview) {
      onError("Count and review the specific recipients before sending this test broadcast.")
      return
    }
    if (opts.sendNow && hasManualRecipients && preview?.effective === 0) {
      onError(preview.optOut > 0 || preview.excluded > 0
        ? "No email sent: every matching account is opted out or manually excluded."
        : "No email sent: the selected address does not match an existing account or the other active filters.")
      return
    }
    if (!opts.sendNow && deliveryMode === "absolute" && schedulePreset === "custom" && scheduledDateTime && new Date(scheduledDateTime).getTime() <= Date.now()) {
      onError("Choose a future date and time, or use one of the quick schedule options.")
      return
    }
    if (!name.trim() || !subject.trim() || !html.trim()) {
      onError("Name, subject and body are all required.")
      return
    }
    setSaving(true)
    try {
      // Payload depende do mode:
      //   absolute   → scheduledAt (ISO UTC)
      //   user_local → scheduledLocalDate + scheduledLocalHour (sem conversão TZ)
      const payload: any = {
        name: name.trim(),
        subject: subject.trim(),
        html,
        senderAddress,
        filter,
        includeWeCollabInbox,
        excludedUserIds,
        deliveryMode,
        sendNow: opts.sendNow,
      }
      if (deliveryMode === "absolute") {
        payload.scheduledAt = scheduledAt ? new Date(scheduledAt).toISOString() : null
        payload.scheduledLocalDate = null
        payload.scheduledLocalHour = null
      } else {
        payload.scheduledAt = null
        payload.scheduledLocalDate = scheduledDate || null
        payload.scheduledLocalHour = scheduledDate ? scheduledHour : null
      }
      if (campaign) {
        await updateMarketingCampaign(campaign.id, payload)
        if (opts.sendNow) {
          const outcome = await sendMarketingCampaign(campaign.id)
          if (outcome.dispatch) {
            const feedback = campaignDispatchFeedback(outcome.dispatch)
            onFeedback(feedback.type, feedback.message)
          } else {
            onFeedback("info", "Broadcast dispatching in the background; stats will update when it finishes.")
          }
        }
      } else {
        const created = await createMarketingCampaign(payload)
        if (opts.sendNow) {
          if (created.dispatch) {
            const feedback = campaignDispatchFeedback(created.dispatch)
            onFeedback(feedback.type, feedback.message)
          } else if (created.dispatchError) {
            onFeedback("error", `Campaign saved, but sending could not start: ${created.dispatchError}`)
          } else if (created.dispatching) {
            onFeedback("info", "Broadcast dispatching in the background; stats will update when it finishes.")
          }
        }
      }
      onSaved()
    } catch (e: any) {
      onError(e?.message || "Save failed")
      setSaving(false)
    }
  }

  return (
    <Portal>
      <div className="fixed inset-0 z-[1000] bg-black/40 sm:backdrop-blur-sm flex items-center justify-center p-0 sm:p-4" onClick={(e) => { if (e.target === e.currentTarget && !saving) onClose() }}>
        <div className="w-full max-w-3xl h-full sm:h-auto sm:max-h-[90vh] flex flex-col rounded-none sm:rounded-3xl bg-white shadow-2xl overflow-hidden">
          <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-[#e6e8ec]">
            <h2 className="text-base font-bold text-[#2f2b54]">{campaign ? (readOnly ? "View broadcast" : "Edit broadcast") : "New broadcast"}</h2>
            <button onClick={onClose} disabled={saving} className="w-9 h-9 rounded-full hover:bg-[#f0f2f6] flex items-center justify-center text-[#64748b] disabled:opacity-50">
              <X size={18} />
            </button>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-5 flex flex-col gap-4 [&>*]:shrink-0">
            {!readOnly && templates.length > 0 && (
              <UseTemplatePicker
                templates={templates}
                onPick={(t) => { setSubject(t.subject); setHtml(t.html) }}
              />
            )}
            <Field label="Internal name">
              <input value={name} onChange={(e) => setName(e.target.value)} disabled={readOnly} placeholder="e.g. Q3 newsletter" className={inputCls(readOnly)} />
            </Field>
            <Field label="Email subject">
              <input value={subject} onChange={(e) => setSubject(e.target.value)} disabled={readOnly} placeholder="What recipients see in their inbox" className={inputCls(readOnly)} />
            </Field>
            <Field label="Send from">
              <select value={senderAddress} onChange={(e) => setSenderAddress(e.target.value)} disabled={readOnly} className={inputCls(readOnly)}>
                {senderAddress && !mailboxes.some(m => m.address === senderAddress) && <option value={senderAddress} disabled>{senderAddress} (archived)</option>}
                {mailboxes.filter(m => m.isActive).map((m) => (
                  <option key={m.id} value={m.address}>{m.protected ? "No reply (send-only)" : m.displayName} · {m.address}</option>
                ))}
              </select>
              <p className="mt-1 text-[11px] text-[#98a2b3]">Replies to no-reply are not collected. Other addresses use their own company inbox.</p>
            </Field>
            <Field label="Body">
              {readOnly
                ? <iframe title="Email body preview" sandbox="allow-popups allow-popups-to-escape-sandbox" srcDoc={prepareEmailHtmlForExternalLinks(html)} className="block min-h-[360px] w-full rounded-2xl border border-[#e6e8ec] bg-white" />
                : <SimpleEmailEditor value={html} subject={subject} onChange={setHtml} />}
            </Field>

            <FilterEditor
              filter={filter}
              onChange={(next) => { setFilter(next); setPreviewSearch(""); invalidatePreview() }}
              disabled={readOnly}
              showSpecificRecipients
              onManualEmailsValidityChange={setManualEmailsInvalid}
            />

            <label className={`flex cursor-pointer items-start gap-3 rounded-2xl border p-4 transition ${includeWeCollabInbox ? "border-[#8b7aca] bg-[#f8f5ff]" : "border-[#e6e8ec] bg-white hover:border-[#cfc6e5]"} ${readOnly ? "cursor-default opacity-80" : ""}`}>
              <input
                type="checkbox"
                checked={includeWeCollabInbox}
                disabled={readOnly}
                onChange={(event) => { setIncludeWeCollabInbox(event.target.checked); invalidatePreview() }}
                className="mt-0.5 h-4 w-4 shrink-0 accent-[#5e51a8]"
              />
              <span className="min-w-0">
                <span className="flex flex-wrap items-center gap-2 text-xs font-bold text-[#2f2b54]">
                  <InboxIcon size={14} className="text-[#5e51a8]" /> Also send a copy to the Creator's WeCollab inbox
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-emerald-700">Internal · no Resend</span>
                </span>
                <span className="mt-1 block text-[11px] leading-relaxed text-[#64748b]">
                  The account email still receives its regular copy. This adds a separate message in the Creator's WeCollab Inbox, is logged as a second delivery, and applies the same marketing opt-out. Only Creators with a WeCollab address receive it.
                </span>
              </span>
            </label>

            <div className="rounded-2xl border border-[#e6e8ec] bg-[#fafbfc] p-4 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#2f2b54] uppercase tracking-wide flex items-center gap-1.5"><Users size={12} /> Preview recipients</span>
                <button type="button" onClick={() => runPreview()} disabled={previewing || manualEmailsInvalid} className="text-[11px] font-bold text-[#5e51a8] hover:text-[#bf2d99] disabled:opacity-40">
                  {previewing ? "Loading recipients…" : "Preview recipients"}
                </button>
              </div>
              {preview ? (
                <>
                  <p className="text-xs text-[#64748b]">
                    <strong className="text-[#2f2b54]">{includeWeCollabInbox ? preview.deliveryTotal : preview.effective}</strong> {includeWeCollabInbox ? "email deliveries" : "eligible recipients"}
                    <span className="text-[#cbd5e1]"> · </span>{hasManualRecipients ? `${preview.total} of ${filter.emails?.length || 0} target addresses match` : `${preview.total} accounts match`}
                    <span className="text-[#cbd5e1]"> · </span>{preview.optOut} opted out
                    {preview.excluded > 0 && <><span className="text-[#cbd5e1]"> · </span>{preview.excluded} manually excluded</>}
                  </p>
                  {includeWeCollabInbox && <p className="text-[10px] font-semibold text-[#746d84]">{preview.accountEmailRecipients} account emails + {preview.wecollabInboxRecipients} WeCollab inbox copies</p>}
                  <div className="mt-2 rounded-xl border border-[#e6e8ec] bg-white p-3">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-[9px] font-bold uppercase tracking-wide text-[#98a2b3]">Recipient preview</div>
                        <div className="mt-0.5 text-[10px] text-[#64748b]">Turn a recipient off here; their address will be crossed out and excluded from this broadcast.</div>
                      </div>
                    </div>
                    <div className="mb-2 flex gap-2">
                      <div className="relative min-w-0 flex-1">
                        <Search size={13} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#98a2b3]" />
                        <input
                          value={previewSearch}
                          onChange={(event) => setPreviewSearch(event.target.value)}
                          onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); runPreview({ page: 1 }) } }}
                          placeholder="Find by name or email"
                          className="h-9 w-full rounded-xl border border-[#e6e8ec] bg-white pl-9 pr-3 text-xs text-[#2f2b54] outline-none focus:border-[#8b7aca]"
                        />
                      </div>
                      <button type="button" onClick={() => runPreview({ page: 1 })} disabled={previewing || manualEmailsInvalid} className="h-9 shrink-0 rounded-xl border border-[#e6e8ec] px-3 text-[10px] font-bold text-[#5e51a8] hover:border-[#8b7aca] disabled:opacity-40">
                        Search
                      </button>
                    </div>
                    <div className="mb-2 flex items-center justify-between text-[9px] text-[#98a2b3]">
                      <span>{preview.listedTotal ? `Showing ${(preview.page - 1) * preview.pageSize + 1}–${Math.min(preview.page * preview.pageSize, preview.listedTotal)} of ${preview.listedTotal}` : "No matching recipients"}{previewSearch.trim() ? " · search results" : ""}</span>
                      {preview.totalPages > 1 && <span>Page {preview.page} of {preview.totalPages}</span>}
                    </div>
                    {preview.recipients.length > 0 ? (
                      <ul className="max-h-72 overflow-y-auto rounded-lg border border-[#f0f2f6] divide-y divide-[#f0f2f6]">
                        {preview.recipients.map((recipient) => {
                          const isExcluded = excludedUserIds.includes(recipient.userId)
                          const unavailable = isExcluded || recipient.optedOut
                          return (
                            <li key={recipient.userId} className={`flex min-w-0 items-center gap-2.5 px-2.5 py-2 text-[10px] transition ${unavailable ? "bg-[#fafbfc]" : "bg-white"}`}>
                              <div className="min-w-0 flex-1">
                                <div className={`break-words font-semibold ${unavailable ? "text-[#98a2b3] line-through" : "text-[#2f2b54]"}`}>
                                  {recipient.name} <span className="font-normal">· {recipient.email}</span>
                                </div>
                                {recipient.platformEmail && <div className={`mt-0.5 break-all text-[9px] font-medium ${unavailable ? "text-[#b5b8c3] line-through" : "text-[#5e51a8]"}`}>+ WeCollab inbox · {recipient.platformEmail}</div>}
                              </div>
                              <span className="shrink-0 rounded-full bg-[#f7f3ff] px-2 py-0.5 font-bold uppercase text-[#5e51a8]">{recipient.plan}</span>
                              {recipient.optedOut ? (
                                <span className="shrink-0 rounded-full bg-amber-50 px-2 py-1 text-[9px] font-bold text-amber-700">Opted out</span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => toggleRecipientExcluded(recipient)}
                                  disabled={readOnly}
                                  aria-pressed={!isExcluded}
                                  aria-label={isExcluded ? `Include ${recipient.name}` : `Exclude ${recipient.name}`}
                                  title={isExcluded ? "Include this recipient in the broadcast" : "Remove this recipient from the broadcast"}
                                  className={`shrink-0 rounded-full border px-3 py-1.5 text-[9px] font-bold transition disabled:cursor-not-allowed disabled:opacity-50 ${isExcluded ? "border-[#e6e8ec] bg-white text-[#64748b] hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700" : "border-red-200 bg-red-50 text-red-700 hover:border-red-300 hover:bg-red-100"}`}
                                >
                                  {isExcluded ? "Include" : "Exclude"}
                                </button>
                              )}
                            </li>
                          )
                        })}
                      </ul>
                    ) : (
                      <p className="rounded-lg border border-dashed border-[#e6e8ec] px-3 py-5 text-center text-xs text-[#98a2b3]">No accounts match this search and audience filter.</p>
                    )}
                    {preview.totalPages > 1 && <div className="mt-2 flex items-center justify-between">
                      <button type="button" onClick={() => runPreview({ page: preview.page - 1 })} disabled={previewing || preview.page <= 1} className="h-8 rounded-full border border-[#e6e8ec] px-3 text-[10px] font-semibold text-[#64748b] hover:border-[#8b7aca] disabled:opacity-40">Previous</button>
                      <button type="button" onClick={() => runPreview({ page: preview.page + 1 })} disabled={previewing || preview.page >= preview.totalPages} className="h-8 rounded-full border border-[#e6e8ec] px-3 text-[10px] font-semibold text-[#64748b] hover:border-[#8b7aca] disabled:opacity-40">Next</button>
                    </div>}
                  </div>
                </>
              ) : (
                <p className="text-xs text-[#98a2b3]">{manualEmailsInvalid ? "Fix the invalid address list before previewing recipients." : "Preview the matching accounts, then include or exclude individual recipients before sending."}</p>
              )}
              {needsManualPreview && !manualEmailsInvalid && <p className="text-[10px] font-semibold text-amber-700">A fresh recipient preview is required before sending to specific accounts.</p>}
            </div>

            {!readOnly && (
              <div className="rounded-2xl border border-[#e6e8ec] bg-[#fafbfc] p-4 flex flex-col gap-3">
                <span className="text-xs font-bold text-[#2f2b54] uppercase tracking-wide flex items-center gap-1.5">
                  <Calendar size={12} /> Schedule (optional)
                </span>
                <MktSelect
                  label="Delivery mode"
                  value={deliveryMode}
                  onChange={(v) => chooseDeliveryMode(v as "absolute" | "user_local")}
                  options={[
                    { value: "absolute",   label: "Same moment for everyone",     hint: "Fires at the picked time (scheduler TZ)" },
                    { value: "user_local", label: "User local time",              hint: "Each user receives it at their own local hour (best for nice arrival times)" },
                  ]}
                />
                {deliveryMode === "absolute" ? (
                  <div className="rounded-2xl border border-[#e6e8ec] bg-white p-3">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-[#98a2b3]">Quick schedule</div>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {([
                        ["now", "Now"], ["15m", "In 15 minutes"], ["30m", "In 30 minutes"], ["custom", "Custom date & time"],
                      ] as const).map(([preset, label]) => (
                        <button
                          key={preset}
                          type="button"
                          aria-pressed={schedulePreset === preset}
                          onClick={() => preset === "custom" ? setSchedulePreset("custom") : chooseRelativeSchedule(preset)}
                          className={`h-8 rounded-full border px-3 text-[10px] font-bold transition ${schedulePreset === preset ? "border-[#5e51a8] bg-[#f7f3ff] text-[#5e51a8]" : "border-[#e6e8ec] bg-white text-[#64748b] hover:border-[#5e51a8]/40 hover:text-[#5e51a8]"}`}
                        >{label}</button>
                      ))}
                    </div>
                    {schedulePreset === "custom" && (
                      <label className="mt-3 block text-[10px] font-bold uppercase tracking-wider text-[#98a2b3]">Date and time
                        <input
                          type="datetime-local"
                          min={dateTimeLocalInput(new Date(Date.now() + 60_000))}
                          value={scheduledDateTime}
                          onChange={(event) => {
                            setScheduledDateTime(event.target.value)
                            if (event.target.value) {
                              const [day, time] = event.target.value.split("T")
                              setScheduledDate(day)
                              setScheduledHour(Number(time.slice(0, 2)))
                            } else setScheduledDate("")
                          }}
                          className="mt-1.5 h-10 w-full rounded-2xl border border-[#e6e8ec] bg-white px-3 text-sm font-semibold text-[#2f2b54] outline-none transition focus:border-[#2f2b54] focus:ring-2 focus:ring-[#2f2b54]/10"
                        />
                      </label>
                    )}
                    <p className="mt-2 text-[10px] leading-relaxed text-[#98a2b3]">“Now” is picked up by the marketing scheduler on its next run (normally within 15 minutes). Times use your local timezone.</p>
                  </div>
                ) : (
                  <div className="flex flex-col items-end gap-3 sm:flex-row">
                    <label className="w-full min-w-0 flex-1">
                      <span className="mb-1.5 block text-[10px] font-bold uppercase tracking-wider text-[#98a2b3]">Date</span>
                      <input
                        type="date"
                        value={scheduledDate}
                        onChange={(event) => setScheduledDate(event.target.value)}
                        className="h-10 w-full rounded-2xl border border-[#e6e8ec] bg-white px-3 text-sm font-semibold text-[#2f2b54] outline-none transition hover:border-[#2f2b54]/40 focus:border-[#2f2b54] focus:ring-2 focus:ring-[#2f2b54]/10"
                      />
                    </label>
                    <div className="w-full min-w-0 flex-1">
                      <MktSelect
                        label="Hour in each user's timezone"
                        value={String(scheduledHour)}
                        onChange={(value) => setScheduledHour(Number(value))}
                        options={Array.from({ length: 24 }, (_, hour) => ({
                          value: String(hour),
                          label: `${String(hour).padStart(2, "0")}:00`,
                          hint: hour === 0 ? "Midnight" : hour === 12 ? "Noon" : undefined,
                        }))}
                      />
                    </div>
                  </div>
                )}
                {hasSchedule && (
                  <button
                    type="button"
                    onClick={() => { setScheduledDateTime(""); setScheduledDate(""); setScheduledHour(9); setSchedulePreset("none") }}
                    className="h-8 self-start rounded-xl border border-[#e6e8ec] bg-white px-3 text-[10px] font-bold text-[#64748b] transition hover:border-[#bf2d99]/40 hover:text-[#bf2d99]"
                  >Clear schedule</button>
                )}
                <p className="text-[11px] text-[#98a2b3]">
                  {!hasSchedule
                    ? "Leave empty to save as draft. Pick a date + hour to schedule for auto-dispatch."
                    : deliveryMode === "absolute"
                      ? <>Fires at <strong className="text-[#2f2b54]">{new Date(scheduledAt).toLocaleString()}</strong> (your local time).</>
                      : <>Each user receives this email at <strong className="text-[#2f2b54]">{String(scheduledHour).padStart(2, "0")}:00 local time</strong> on <strong className="text-[#2f2b54]">{scheduledDate}</strong> in their own timezone. Users without a saved timezone fall back to the server's scheduler TZ.</>}
                </p>
              </div>
            )}
          </div>

          {!readOnly && (
            <div className="shrink-0 border-t border-[#e6e8ec] px-5 py-3 flex items-center gap-2 bg-[#fafbfc]">
              <button onClick={onClose} disabled={saving} className="px-4 h-10 rounded-full text-sm font-semibold text-[#64748b] hover:bg-[#f0f2f6] transition disabled:opacity-50">Cancel</button>
              <div className="flex-1" />
              <button onClick={() => save()} disabled={saving || manualEmailsInvalid} className="px-4 h-10 rounded-full text-sm font-bold text-[#5e51a8] hover:bg-[#f7f3ff] transition disabled:opacity-50">
                {hasSchedule ? "Save schedule" : "Save draft"}
              </button>
              <button onClick={() => save({ sendNow: true })} disabled={saving || manualEmailsInvalid || needsManualPreview} className="inline-flex items-center gap-2 px-5 h-10 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white text-sm font-bold hover:opacity-90 transition disabled:opacity-50">
                {saving ? <><RefreshCw size={14} className="animate-spin" /> Working…</> : <><Send size={14} /> Send now</>}
              </button>
            </div>
          )}
        </div>
      </div>
    </Portal>
  )
}

// ============================================================
// TRIGGER MODAL
// ============================================================
function TriggerModal({ trigger, templates, mailboxes, onClose, onSaved, onError }: {
  trigger: EmailTrigger | null
  templates: MarketingTemplate[]
  mailboxes: AdminEmailMailbox[]
  onClose: () => void
  onSaved: () => void
  onError: (msg: string) => void
}) {
  const [name, setName] = useState(trigger?.name || "")
  const [subject, setSubject] = useState(trigger?.subject || "")
  const [html, setHtml] = useState(trigger?.html || "")
  const [senderAddress, setSenderAddress] = useState(trigger?.senderAddress || mailboxes.find(m => m.protected)?.address || "")
  const [condition, setCondition] = useState<EmailTriggerCondition>(trigger?.condition || {
    type: "signup_no_send", daysAfter: 1, requireNoSend: true,
  })
  const [filter, setFilter] = useState<MarketingRecipientFilter>(trigger?.filter || {})
  const [isActive, setIsActive] = useState(trigger?.isActive ?? false)
  const [sendAtHour, setSendAtHour] = useState<number | null>(trigger?.sendAtHour ?? null)
  const [sendAtMode, setSendAtMode] = useState<"scheduler" | "user_local">(trigger?.sendAtMode || "scheduler")
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!senderAddress) {
      const fallback = mailboxes.find(m => m.protected)?.address || mailboxes.find(m => m.isActive)?.address
      if (fallback) setSenderAddress(fallback)
    }
  }, [mailboxes, senderAddress])

  async function save() {
    if (!name.trim() || !subject.trim() || !html.trim()) {
      onError("Name, subject and body are required.")
      return
    }
    setSaving(true)
    try {
      if (trigger) {
        const payload: any = { name, subject, html, condition, filter, isActive, sendAtHour, sendAtMode }
        if (!trigger.isSystem) payload.senderAddress = senderAddress
        await updateEmailTrigger(trigger.id, payload)
      } else {
        await createEmailTrigger({ name, subject, html, senderAddress, condition, filter, isActive, sendAtHour, sendAtMode })
      }
      onSaved()
    } catch (e: any) {
      onError(e?.message || "Save failed")
      setSaving(false)
    }
  }

  return (
    <Portal>
      <div className="fixed inset-0 z-[1000] bg-black/40 sm:backdrop-blur-sm flex items-center justify-center p-0 sm:p-4" onClick={(e) => { if (e.target === e.currentTarget && !saving) onClose() }}>
        <div className="w-full max-w-3xl h-full sm:h-auto sm:max-h-[90vh] flex flex-col rounded-none sm:rounded-3xl bg-white shadow-2xl overflow-hidden">
          <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-[#e6e8ec]">
            <h2 className="text-base font-bold text-[#2f2b54]">{trigger ? "Edit trigger" : "New trigger"}</h2>
            <button onClick={onClose} disabled={saving} className="w-9 h-9 rounded-full hover:bg-[#f0f2f6] flex items-center justify-center text-[#64748b] disabled:opacity-50">
              <X size={18} />
            </button>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-5 flex flex-col gap-4 [&>*]:shrink-0">
            {templates.length > 0 && (
              <UseTemplatePicker
                templates={templates}
                onPick={(t) => { setSubject(t.subject); setHtml(t.html) }}
              />
            )}
            <Field label="Internal name">
              <input value={name} onChange={(e) => setName(e.target.value)} className={inputCls(false)} placeholder="e.g. Reactivate inactive signups" />
            </Field>
            <Field label="Email subject">
              <input value={subject} onChange={(e) => setSubject(e.target.value)} className={inputCls(false)} placeholder="What recipients see" />
            </Field>
            <Field label="Send from">
              <select value={senderAddress} onChange={(e) => setSenderAddress(e.target.value)} disabled={!!trigger?.isSystem} className={inputCls(!!trigger?.isSystem)}>
                {senderAddress && !mailboxes.some(m => m.address === senderAddress) && <option value={senderAddress} disabled>{senderAddress} (archived)</option>}
                {mailboxes.filter(m => m.isActive).map((m) => (
                  <option key={m.id} value={m.address}>{m.protected ? "No reply (send-only)" : m.displayName} · {m.address}</option>
                ))}
              </select>
              <p className="mt-1 text-[11px] text-[#98a2b3]">Replies to no-reply are not collected. Other addresses use their own company inbox.</p>
            </Field>
            <Field label="Body">
              <SimpleEmailEditor value={html} subject={subject} onChange={setHtml} />
            </Field>

            {trigger?.isSystem && (
              <div className="rounded-2xl border border-[#e9e3ff] bg-[#f7f3ff] px-4 py-3 text-[11px] text-[#5e51a8] leading-relaxed">
                <strong className="font-bold">System trigger.</strong> Fired automatically by the auth flow — you can edit subject + body but condition, schedule and delete are locked.
                {condition.type === "system_email_verify" && (
                  <> Use the placeholder <code className="bg-white border border-[#e9e3ff] rounded px-1 py-0.5 mx-0.5">{"{{verifyUrl}}"}</code> for the verification link.</>
                )}
                {condition.type === "system_password_reset" && (
                  <> Use the placeholder <code className="bg-white border border-[#e9e3ff] rounded px-1 py-0.5 mx-0.5">{"{{resetUrl}}"}</code> for the reset link.</>
                )}
              </div>
            )}
            <div className="rounded-2xl border border-[#e6e8ec] bg-[#fafbfc] p-4 flex flex-col gap-3">
              <span className="text-xs font-bold text-[#2f2b54] uppercase tracking-wide">When to fire</span>
              <div className="flex flex-col sm:flex-row gap-3 items-end">
                <div className="flex-1 min-w-0 w-full">
                  {trigger?.isSystem ? (
                    // System trigger: condição é fixa (referência do auth.ts).
                    <div>
                      <div className="text-[10px] font-bold text-[#98a2b3] uppercase tracking-wider mb-1.5">Condition (locked)</div>
                      <div className="w-full h-10 px-3 rounded-2xl border border-[#e6e8ec] bg-[#f0f2f6] text-sm font-semibold text-[#64748b] flex items-center">
                        {conditionLabel(condition)}
                      </div>
                    </div>
                  ) : (
                    <MktSelect
                      label="Condition"
                      value={condition.type}
                      onChange={(v) => setCondition({ ...condition, type: v as any })}
                      options={[
                        { value: "signup_no_send",       label: "After signup, no email sent",      hint: "Onboard creators who never sent" },
                        { value: "signup_no_verify",     label: "After signup, email not verified", hint: "Nudge unverified accounts" },
                        { value: "verify_no_send",       label: "After verify, no email sent",      hint: "Reactivate verified-but-quiet creators" },
                        { value: "signup_no_template",   label: "After signup, no template",        hint: "Push them to create their first template" },
                        { value: "first_reply_received", label: "After first reply received",       hint: "Celebrate their first brand reply" },
                        { value: "quota_near_limit",     label: "Quota near monthly limit",         hint: "Upsell when they hit X% of the plan limit" },
                      ]}
                    />
                  )}
                </div>
                {trigger?.isSystem ? null : condition.type === "quota_near_limit" ? (
                  <div className="flex items-center gap-2 shrink-0">
                    <input type="number" min={10} max={100} value={condition.quotaPercent ?? 80} onChange={(e) => setCondition({ ...condition, quotaPercent: Number(e.target.value) || 80 })} className="w-20 h-10 px-3 rounded-2xl border border-[#e6e8ec] bg-white text-sm text-[#2f2b54] focus:outline-none focus:border-[#2f2b54]/40" />
                    <span className="text-xs text-[#64748b]">% of limit</span>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 shrink-0">
                    <input type="number" min={0} max={365} value={condition.daysAfter || 0} onChange={(e) => setCondition({ ...condition, daysAfter: Math.max(0, Number(e.target.value) || 0) })} className="w-20 h-10 px-3 rounded-2xl border border-[#e6e8ec] bg-white text-sm text-[#2f2b54] focus:outline-none focus:border-[#2f2b54]/40" />
                    <span className="text-xs text-[#64748b]">days</span>
                  </div>
                )}
              </div>
              {condition.type === "first_reply_received" && (
                <p className="text-[11px] text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-2.5 py-1.5">
                  Set days to <strong>0</strong> for an immediate "congrats" email.
                </p>
              )}

              {/* Delivery time — escondido pra system triggers (event-driven). */}
              {!trigger?.isSystem && <div className="border-t border-[#e6e8ec] pt-3 mt-1 flex flex-col gap-3">
                <MktSelect
                  label="Delivery time mode"
                  value={sendAtMode}
                  onChange={(v) => setSendAtMode(v as "scheduler" | "user_local")}
                  options={[
                    { value: "scheduler",  label: "Server time",      hint: "Hour in the scheduler timezone (same for everyone)" },
                    { value: "user_local", label: "User local time",  hint: "Each user gets it at their own local hour" },
                  ]}
                />
                <MktSelect
                  label="Hour"
                  value={sendAtHour === null ? "any" : String(sendAtHour)}
                  onChange={(v) => setSendAtHour(v === "any" ? null : Number(v))}
                  options={[
                    { value: "any", label: "Any time", hint: "Fires on the next scheduler tick after the user matches" },
                    ...Array.from({ length: 24 }, (_, h) => ({
                      value: String(h),
                      label: `${String(h).padStart(2, "0")}:00`,
                      hint:  h === 0 ? "Midnight" : h === 12 ? "Noon" : undefined,
                    })),
                  ]}
                />
                {sendAtHour !== null && (
                  <p className="text-[11px] text-[#98a2b3]">
                    {sendAtMode === "user_local"
                      ? <>Each user receives this email at <strong className="text-[#2f2b54]">{String(sendAtHour).padStart(2, "0")}:00</strong> in their own timezone. Users without a saved timezone fall back to the server's scheduler TZ.</>
                      : <>Fires once a day at <strong className="text-[#2f2b54]">{String(sendAtHour).padStart(2, "0")}:00</strong> in the scheduler timezone.</>}
                  </p>
                )}
              </div>}

              {!trigger?.isSystem && (
                <p className="text-[11px] text-[#64748b] border-t border-[#e6e8ec] pt-3 mt-1">
                  <strong className="text-[#2f2b54]">How it runs:</strong> the scheduler checks every 15 min for users who match
                  this condition. Each user receives this trigger <strong>at most once ever</strong> (dedup is per user × trigger).
                </p>
              )}
            </div>

            {/* Filter + Active escondidos pra system triggers — não fazem sentido
                (são event-driven e a "elegibilidade" é do próprio fluxo de auth). */}
            {!trigger?.isSystem && <FilterEditor filter={filter} onChange={setFilter} />}

            {!trigger?.isSystem && (
              <label className="inline-flex items-center gap-2 text-sm text-[#2f2b54] cursor-pointer">
                <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} className="w-4 h-4 accent-[#5e51a8]" />
                <span className="font-semibold">Active</span>
                <span className="text-[11px] text-[#98a2b3]">(scheduler will pick it up)</span>
              </label>
            )}
          </div>

          <div className="shrink-0 border-t border-[#e6e8ec] px-5 py-3 flex items-center gap-2 bg-[#fafbfc]">
            <button onClick={onClose} disabled={saving} className="px-4 h-10 rounded-full text-sm font-semibold text-[#64748b] hover:bg-[#f0f2f6] transition disabled:opacity-50">Cancel</button>
            <div className="flex-1" />
            <button onClick={save} disabled={saving} className="inline-flex items-center gap-2 px-5 h-10 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white text-sm font-bold hover:opacity-90 transition disabled:opacity-50">
              {saving ? <><RefreshCw size={14} className="animate-spin" /> Saving…</> : "Save"}
            </button>
          </div>
        </div>
      </div>
    </Portal>
  )
}

// ============================================================
// SHARED — Filter editor + helpers
// ============================================================
function FilterEditor({ filter, onChange, disabled, showSpecificRecipients = false, onManualEmailsValidityChange }: {
  filter: MarketingRecipientFilter
  onChange: (f: MarketingRecipientFilter) => void
  disabled?: boolean
  showSpecificRecipients?: boolean
  onManualEmailsValidityChange?: (invalid: boolean) => void
}) {
  const plans = filter.plans || []
  const uniqueEmails = [...new Set((filter.emails || []).map(email => email.trim().toLowerCase()).filter(Boolean))]
  const validEmail = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  const invalidEmailCount = uniqueEmails.filter(email => !validEmail(email)).length
  const tooManyEmails = uniqueEmails.length > 100
  const invalidManualEmails = invalidEmailCount > 0 || tooManyEmails

  useEffect(() => {
    if (showSpecificRecipients) onManualEmailsValidityChange?.(invalidManualEmails)
  }, [invalidManualEmails, onManualEmailsValidityChange, showSpecificRecipients])

  function togglePlan(p: PlanName) {
    if (disabled) return
    const next = plans.includes(p) ? plans.filter(x => x !== p) : [...plans, p]
    onChange({ ...filter, plans: next })
  }

  function setDateRange(days: number) {
    const today = todayISO()
    const start = new Date()
    start.setHours(12, 0, 0, 0)
    start.setDate(start.getDate() - days + 1)
    const after = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, "0")}-${String(start.getDate()).padStart(2, "0")}`
    onChange({
      ...filter,
      signupAfter: after,
      signupBefore: today,
      minDaysSinceSignup: null,
      maxDaysSinceSignup: null,
    })
  }

  function setThisMonth() {
    const start = new Date()
    start.setDate(1)
    const after = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, "0")}-01`
    onChange({ ...filter, signupAfter: after, signupBefore: todayISO(), minDaysSinceSignup: null, maxDaysSinceSignup: null })
  }

  function setSignupDate(field: "signupAfter" | "signupBefore", value: string) {
    onChange({
      ...filter,
      [field]: value || null,
      minDaysSinceSignup: null,
      maxDaysSinceSignup: null,
    })
  }

  function clearSignupFilter() {
    onChange({ ...filter, signupAfter: null, signupBefore: null, minDaysSinceSignup: null, maxDaysSinceSignup: null })
  }

  function setRelativeSignupAge(field: "minDaysSinceSignup" | "maxDaysSinceSignup", value: string) {
    onChange({
      ...filter,
      [field]: value ? Number(value) : null,
      signupAfter: null,
      signupBefore: null,
    })
  }

  function updateEmailList(emails: string[]) {
    if (disabled) return
    onChange({ ...filter, emails: [...new Set(emails.map(email => email.trim().toLowerCase()).filter(Boolean))] })
  }

  return (
    <div className="rounded-2xl border border-[#e6e8ec] bg-[#fafbfc] p-4 flex flex-col gap-4">
      <div>
        <span className="text-xs font-bold text-[#2f2b54] uppercase tracking-wide">Who should receive this?</span>
        <p className="mt-1 text-[10px] text-[#98a2b3]">Enabled filters are combined. Marketing opt-outs are always excluded.</p>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-[11px] font-semibold text-[#64748b]">Plans <span className="font-normal text-[#98a2b3]">(none selected = all)</span></span>
        <div className="flex flex-wrap gap-1.5">
          {PLAN_OPTIONS.map(p => {
            const on = plans.includes(p)
            return (
              <button
                key={p}
                type="button"
                onClick={() => togglePlan(p)}
                disabled={disabled}
                className={`text-[10px] font-bold uppercase tracking-wider px-2.5 h-7 rounded-full transition border ${
                  on
                    ? "bg-[#f7f3ff] border-[#5e51a8] text-[#5e51a8]"
                    : "bg-white border-[#e6e8ec] text-[#98a2b3] hover:border-[#5e51a8]/40 hover:text-[#64748b]"
                }`}
              >
                {p}
              </button>
            )
          })}
        </div>
      </div>

      <label className="inline-flex items-center gap-2 text-xs text-[#2f2b54]">
        <input
          type="checkbox"
          checked={!!filter.verifiedOnly}
          onChange={(e) => onChange({ ...filter, verifiedOnly: e.target.checked })}
          disabled={disabled}
          className="w-4 h-4 accent-[#5e51a8]"
        />
        Verified users only
      </label>

      <div className="flex flex-col gap-1.5">
        <span className="text-[11px] font-semibold text-[#64748b]">Talent account type <span className="font-normal text-[#98a2b3]">(none selected = all account types)</span></span>
        <div className="flex flex-wrap gap-1.5">
          {([{ value: "talent_user", label: "Talent User" }, { value: "talent_manager", label: "Talent Manager" }] as const).map(option => {
            const selected = (filter.accountTypes || []).includes(option.value)
            return <button key={option.value} type="button" onClick={() => onChange({ ...filter, accountTypes: selected ? (filter.accountTypes || []).filter(item => item !== option.value) : [...(filter.accountTypes || []), option.value] })} disabled={disabled} aria-pressed={selected} className={`h-7 rounded-full border px-2.5 text-[10px] font-bold transition ${selected ? "border-[#5e51a8] bg-[#f7f3ff] text-[#5e51a8]" : "border-[#e6e8ec] bg-white text-[#98a2b3] hover:border-[#5e51a8]/40 hover:text-[#64748b]"}`}>{option.label}</button>
          })}
        </div>
      </div>

      <div className="rounded-xl border border-[#e6e8ec] bg-white p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-[11px] font-bold text-[#2f2b54]">Signup date</div>
            <div className="text-[9px] text-[#98a2b3]">Choose a recent group or set an exact date range.</div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {[7, 30, 90].map(days => <button key={days} type="button" disabled={disabled} onClick={() => setDateRange(days)} className="h-7 rounded-full border border-[#e6e8ec] px-2.5 text-[9px] font-bold text-[#64748b] transition hover:border-[#5e51a8]/40 hover:bg-[#f7f3ff] hover:text-[#5e51a8] disabled:opacity-40">Last {days} days</button>)}
            <button type="button" disabled={disabled} onClick={setThisMonth} className="h-7 rounded-full border border-[#e6e8ec] px-2.5 text-[9px] font-bold text-[#64748b] transition hover:border-[#5e51a8]/40 hover:bg-[#f7f3ff] hover:text-[#5e51a8] disabled:opacity-40">This month</button>
            <button type="button" disabled={disabled || (!filter.signupAfter && !filter.signupBefore && filter.minDaysSinceSignup == null && filter.maxDaysSinceSignup == null)} onClick={clearSignupFilter} className="h-7 rounded-full px-2 text-[9px] font-bold text-[#98a2b3] hover:text-[#5e51a8] disabled:opacity-40">Clear</button>
          </div>
        </div>
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="flex flex-col gap-1">
            <span className="text-[9px] font-bold uppercase tracking-wider text-[#64748b]">Joined on or after</span>
            <input type="date" value={filter.signupAfter || ""} max={filter.signupBefore || todayISO()} onChange={event => setSignupDate("signupAfter", event.target.value)} disabled={disabled} className={inputCls(!!disabled)} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[9px] font-bold uppercase tracking-wider text-[#64748b]">Joined on or before</span>
            <input type="date" value={filter.signupBefore || ""} min={filter.signupAfter || undefined} max={todayISO()} onChange={event => setSignupDate("signupBefore", event.target.value)} disabled={disabled} className={inputCls(!!disabled)} />
          </label>
        </div>
        <details open={filter.minDaysSinceSignup != null || filter.maxDaysSinceSignup != null} className="mt-3 border-t border-[#f0f2f6] pt-2">
          <summary className="cursor-pointer text-[10px] font-semibold text-[#64748b]">Relative signup age options</summary>
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className="text-[9px] font-bold uppercase tracking-wider text-[#64748b]">At least this many days ago</span>
              <input type="number" min={0} value={filter.minDaysSinceSignup ?? ""} onChange={event => setRelativeSignupAge("minDaysSinceSignup", event.target.value)} disabled={disabled} placeholder="Any age" className={inputCls(!!disabled)} />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[9px] font-bold uppercase tracking-wider text-[#64748b]">At most this many days ago</span>
              <input type="number" min={0} value={filter.maxDaysSinceSignup ?? ""} onChange={event => setRelativeSignupAge("maxDaysSinceSignup", event.target.value)} disabled={disabled} placeholder="Any age" className={inputCls(!!disabled)} />
            </label>
          </div>
        </details>
      </div>

      {showSpecificRecipients && <div className="rounded-xl border border-violet-100 bg-gradient-to-br from-violet-50/60 to-white p-3">
        <div className="mb-2">
          <div className="text-[11px] font-bold text-[#2f2b54]">Specific accounts <span className="font-normal text-[#98a2b3]">(optional)</span></div>
          <p className="mt-0.5 text-[9px] text-[#64748b]">Search by account name or email, then select matching accounts. Only existing WeCollably™ accounts can match.</p>
        </div>
        <AccountMultiSelect selectedEmails={filter.emails || []} onChange={updateEmailList} disabled={disabled} maxSelected={100} placeholder="Search by account name or email…" />
        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[9px] text-[#98a2b3]">
          <span>{uniqueEmails.length} account{uniqueEmails.length === 1 ? "" : "s"} selected · maximum 100</span>
        </div>
        {invalidEmailCount > 0 && <p className="mt-2 text-[10px] font-semibold text-red-600">{invalidEmailCount} invalid email address{invalidEmailCount === 1 ? "" : "es"}. Fix or remove them before previewing.</p>}
        {tooManyEmails && <p className="mt-2 text-[10px] font-semibold text-red-600">The manual audience is limited to 100 addresses.</p>}
        {uniqueEmails.length > 0 && !invalidManualEmails && <p className="mt-2 text-[9px] text-violet-700">These addresses are combined with the other filters above. Opted-out accounts will still be skipped.</p>}
      </div>}
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="text-xs font-bold text-[#2f2b54] mb-2 block uppercase tracking-wide">{label}</label>
      {children}
    </div>
  )
}

function inputCls(disabled: boolean): string {
  return `w-full h-11 px-4 rounded-2xl border border-[#e6e8ec] bg-white text-sm text-[#2f2b54] placeholder:text-[#98a2b3] focus:outline-none focus:border-[#2f2b54]/40 focus:ring-2 focus:ring-[#2f2b54]/10 transition ${disabled ? "opacity-60" : ""}`
}

// Quebra uma ISO date em { date: "YYYY-MM-DD", hour: 0..23 } pra preencher
// os 2 inputs separados. Hora local do browser — admin escolhe na zona dele.
// ===== Date helpers pros filtros do overview =====
function todayISO(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}
function dateNDaysAgoISO(n: number): string {
  const d = new Date(Date.now() - n * 86_400_000)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}
/** "Jan 5 → Mar 12, 2026" / "2026" / "last 30 days" — label humano pra UI */
function formatRangeLabel(since: string, until: string): string {
  if (!since || !until) return ""
  const s = new Date(since), u = new Date(until)
  const sameYear = s.getFullYear() === u.getFullYear()
  const yEnd = u.getFullYear()
  // Ano cheio (Jan 1 → Dec 31 ou today) — mostra só o ano
  if (sameYear && s.getMonth() === 0 && s.getDate() === 1) {
    const isFullYear = u.getMonth() === 11 && u.getDate() === 31
    const isYearToToday = until === todayISO()
    if (isFullYear || isYearToToday) return String(yEnd)
  }
  const fmt = (d: Date, showY: boolean) => d.toLocaleDateString(undefined, {
    month: "short",
    day:   "numeric",
    ...(showY ? { year: "numeric" } : {}),
  })
  return sameYear
    ? `${fmt(s, false)} → ${fmt(u, true)}`
    : `${fmt(s, true)} → ${fmt(u, true)}`
}

function splitScheduled(iso: string): { date: string; hour: number } {
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, "0")
  return {
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    hour: d.getHours(),
  }
}

// Combina date "YYYY-MM-DD" + hour 0..23 numa string ISO-compatible que
// new Date() entende como hora local. Salvo como UTC quando vai pro backend.
function combineScheduled(date: string, hour: number): string {
  if (!date) return ""
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${date}T${pad(hour)}:00:00`
}

function companyInboxDateBound(day: string, endOfDay = false): string | undefined {
  if (!day) return undefined
  const date = new Date(`${day}T00:00:00`)
  if (endOfDay) date.setHours(23, 59, 59, 999)
  return Number.isFinite(+date) ? date.toISOString() : undefined
}

function isEmailAddress(value: string): boolean {
  return /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(value.trim())
}

// Renderiza o schedule de uma campanha em formato humano. Trata os 2 modos:
//   absolute   → instante UTC convertido pra local do browser do admin
//   user_local → date + hour interpretados no TZ DE CADA destinatário,
//                então NÃO converte — mostra como "10:00 user-local time"
function formatSchedule(c: MarketingCampaign): string {
  if (c.deliveryMode === "user_local") {
    if (!c.scheduledLocalDate || c.scheduledLocalHour == null) return "no schedule set"
    const hour = String(c.scheduledLocalHour).padStart(2, "0")
    return `${c.scheduledLocalDate} at ${hour}:00 user-local time`
  }
  if (!c.scheduledAt) return "no schedule set"
  return new Date(c.scheduledAt).toLocaleString()
}

// ============================================================
// MktSelect — dropdown custom no padrão do AiSelect do user template
// (pages/InfluencerTemplate.tsx). Idêntico visualmente: chip clicável
// com chevron rotativo, popover com hint por opção, "active" em lavanda.
// ============================================================
function MktSelect({
  label, value, options, onChange, disabled,
}: {
  label: string
  value: string
  options: Array<{ value: string; label: string; hint?: string }>
  onChange: (v: string) => void
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    function onDoc(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener("mousedown", onDoc)
    return () => document.removeEventListener("mousedown", onDoc)
  }, [open])

  const selected = options.find((o) => o.value === value) || options[0]

  return (
    <div className="min-w-0">
      <div className="text-[10px] font-bold text-[#98a2b3] uppercase tracking-wider mb-1.5">
        {label}
      </div>
      <div ref={wrapRef} className="relative">
        <button
          type="button"
          disabled={disabled}
          onClick={() => setOpen((o) => !o)}
          aria-haspopup="listbox"
          aria-expanded={open}
          className={`w-full h-10 flex items-center justify-between gap-2 px-3 rounded-2xl border bg-white text-sm transition disabled:opacity-50 disabled:cursor-not-allowed ${
            open
              ? "border-[#2f2b54] ring-2 ring-[#2f2b54]/10"
              : "border-[#e6e8ec] hover:border-[#2f2b54]/40"
          }`}
        >
          <span className="font-semibold text-[#2f2b54] truncate">{selected.label}</span>
          <ChevronDown size={14} className={`text-[#64748b] shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
        </button>
        {open && (
          <div
            role="listbox"
            className="absolute left-0 right-0 top-[calc(100%+4px)] z-30 bg-white border border-[#e6e8ec] rounded-2xl shadow-xl overflow-hidden max-h-[260px] overflow-y-auto"
          >
            {options.map((opt) => {
              const active = opt.value === value
              return (
                <button
                  key={opt.value || "__auto"}
                  type="button"
                  role="option"
                  aria-selected={active}
                  onClick={() => { onChange(opt.value); setOpen(false) }}
                  className={`w-full px-3 py-2 text-left transition hover:bg-[#f8f9fb] ${active ? "bg-[#f7f3ff]" : ""}`}
                >
                  <div className={`text-sm font-semibold truncate ${active ? "text-[#5e51a8]" : "text-[#2f2b54]"}`}>
                    {opt.label}
                  </div>
                  {opt.hint && (
                    <div className="text-[11px] text-[#64748b] truncate">{opt.hint}</div>
                  )}
                </button>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}

// ============================================================
// USE TEMPLATE PICKER — bloco compacto que injeta subject+html
// no formulário (campaign ou trigger) quando o admin clica num template.
// ============================================================
function UseTemplatePicker({ templates, onPick }: {
  templates: MarketingTemplate[]
  onPick: (t: MarketingTemplate) => void
}) {
  const [open, setOpen] = useState(false)
  return (
    <div className="rounded-2xl border border-[#e9e3ff] bg-[#f7f3ff] p-3">
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-center justify-between gap-2 text-xs font-bold text-[#5e51a8]"
      >
        <span className="inline-flex items-center gap-1.5"><FileCode size={12} /> Use a template ({templates.length})</span>
        <span className="text-[#98a2b3]">{open ? "Hide" : "Show"}</span>
      </button>
      {open && (
        <ul className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2">
          {templates.map(t => (
            <li key={t.id}>
              <button
                type="button"
                onClick={() => onPick(t)}
                className="w-full text-left bg-white border border-[#e6e8ec] rounded-xl p-2.5 hover:border-[#5e51a8]/40 transition"
              >
                <div className="text-xs font-bold text-[#2f2b54] truncate">{t.name}</div>
                <div className="text-[10px] text-[#64748b] truncate">{t.subject}</div>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function AdminNotificationsTab({ onError, onSuccess }: { onError: (message: string) => void; onSuccess: (message: string) => void }) {
  const [section, setSection] = useState<"push" | "triggers" | "scheduled" | "popups" | "system" | "activity">("triggers")
  return <section className="flex flex-col gap-4 pb-6">
    <nav aria-label="Notification types" className="flex w-full max-w-full items-center gap-1 overflow-x-auto rounded-2xl border border-[#e6e8ec] bg-white p-1 shadow-sm sm:w-fit">
      <button type="button" role="tab" aria-selected={section === "push"} onClick={() => setSection("push")} className={`inline-flex h-9 shrink-0 items-center gap-2 rounded-xl px-3.5 text-xs font-bold transition ${section === "push" ? "bg-[#2f2b54] text-white shadow-sm" : "text-[#64748b] hover:bg-[#f7f3ff] hover:text-[#5e51a8]"}`}><Smartphone size={14} /> App push</button>
      <button type="button" role="tab" aria-selected={section === "triggers"} onClick={() => setSection("triggers")} className={`inline-flex h-9 shrink-0 items-center gap-2 rounded-xl px-3.5 text-xs font-bold transition ${section === "triggers" ? "bg-[#2f2b54] text-white shadow-sm" : "text-[#64748b] hover:bg-[#f7f3ff] hover:text-[#5e51a8]"}`}><AlertCircle size={14} /> Automatic triggers</button>
      <button type="button" role="tab" aria-selected={section === "scheduled"} onClick={() => setSection("scheduled")} className={`inline-flex h-9 shrink-0 items-center gap-2 rounded-xl px-3.5 text-xs font-bold transition ${section === "scheduled" ? "bg-[#2f2b54] text-white shadow-sm" : "text-[#64748b] hover:bg-[#f7f3ff] hover:text-[#5e51a8]"}`}><Clock size={14} /> Scheduled alerts</button>
      <button type="button" role="tab" aria-selected={section === "popups"} onClick={() => setSection("popups")} className={`inline-flex h-9 shrink-0 items-center gap-2 rounded-xl px-3.5 text-xs font-bold transition ${section === "popups" ? "bg-[#2f2b54] text-white shadow-sm" : "text-[#64748b] hover:bg-[#f7f3ff] hover:text-[#5e51a8]"}`}><Bell size={14} /> App install &amp; alerts</button>
      <button type="button" role="tab" aria-selected={section === "system"} onClick={() => setSection("system")} className={`inline-flex h-9 shrink-0 items-center gap-2 rounded-xl px-3.5 text-xs font-bold transition ${section === "system" ? "bg-[#2f2b54] text-white shadow-sm" : "text-[#64748b] hover:bg-[#f7f3ff] hover:text-[#5e51a8]"}`}><Sparkles size={14} /> System pop-ups</button>
      <button type="button" role="tab" aria-selected={section === "activity"} onClick={() => setSection("activity")} className={`inline-flex h-9 shrink-0 items-center gap-2 rounded-xl px-3.5 text-xs font-bold transition ${section === "activity" ? "bg-[#2f2b54] text-white shadow-sm" : "text-[#64748b] hover:bg-[#f7f3ff] hover:text-[#5e51a8]"}`}><FileCode size={14} /> Activity log</button>
    </nav>
    {section === "push" ? <AdminPushTab onError={onError} onSuccess={onSuccess} />
      : section === "triggers" ? <AdminPushAutomationTab view="triggers" onError={onError} onSuccess={onSuccess} />
        : section === "scheduled" ? <AdminPushAutomationTab view="scheduled" onError={onError} onSuccess={onSuccess} />
          : section === "popups" ? <AdminPopupTab onError={onError} onSuccess={onSuccess} />
          : section === "system" ? <AdminSystemDialogCatalog />
            : <AdminNotificationAuditTab onError={onError} />}
  </section>
}

type SystemDialogKind = "Modal" | "Plan gate" | "Verification gate" | "Confirmation" | "Billing" | "Gift" | "Toast" | "Onboarding"
type SystemDialogSpec = {
  title: string
  kind: SystemDialogKind
  trigger: string
  behavior: string
  source: string
  preview: React.ReactNode
}

function AdminSystemDialogCatalog() {
  const dialogs: SystemDialogSpec[] = [
    {
      title: "Plan upgrade welcome",
      kind: "Modal",
      trigger: "A plan upgrade is recorded on the account. It appears the next time the user opens the app.",
      behavior: "The user closes the welcome screen; the app records the dismissal so it does not reopen.",
      source: "Account plan change · creator app",
      preview: <div className="mx-auto w-full max-w-[230px] overflow-hidden rounded-xl border border-[#e8e5f1] bg-white shadow-sm"><div className="bg-gradient-to-r from-[#2f2b54] via-[#5e51a8] to-[#bf2d99] px-3 py-4 text-center text-white"><div className="mx-auto mb-2 grid h-7 w-7 place-items-center rounded-lg bg-white/20"><Sparkles size={14} /></div><div className="text-[8px] font-bold uppercase tracking-widest text-white/70">Welcome to</div><div className="mt-1 text-sm font-extrabold">Your new plan</div></div><div className="p-3 text-center"><div className="text-[9px] text-[#64748b]">Explore the features now available to you.</div><div className="mx-auto mt-2 h-6 w-24 rounded-full bg-gradient-to-r from-[#2f2b54] to-[#bf2d99]" /></div></div>,
    },
    {
      title: "Choose an upgrade plan",
      kind: "Plan gate",
      trigger: "A user opens a feature or contact that requires a higher plan, or reaches a plan limit.",
      behavior: "Shows eligible paid plans and their features. Checkout begins only after the user selects a plan and confirms.",
      source: "Feature access · billing",
      preview: <div className="mx-auto w-full max-w-[250px] rounded-xl border border-[#e8e5f1] bg-white p-3 shadow-sm"><div className="text-center text-xs font-extrabold text-[#2f2b54]">Choose your plan</div><div className="mt-3 grid grid-cols-2 gap-2"><div className="rounded-lg border border-[#e7e3f2] p-2"><div className="text-[9px] font-bold text-[#2f2b54]">PRO</div><div className="mt-2 h-1.5 w-4/5 rounded bg-[#eeeaf7]" /><div className="mt-1.5 h-1.5 w-3/5 rounded bg-[#eeeaf7]" /></div><div className="rounded-lg border-2 border-[#8d63b5] bg-[#faf7ff] p-2"><div className="text-[9px] font-bold text-[#8b338e]">PLUS</div><div className="mt-2 h-1.5 w-4/5 rounded bg-[#eeeaf7]" /><div className="mt-1.5 h-1.5 w-3/5 rounded bg-[#eeeaf7]" /></div></div></div>,
    },
    {
      title: "Choose an extra email pack",
      kind: "Billing",
      trigger: "A creator opens Add from the Emails card on Home.",
      behavior: "Shows one-time email add-ons. The creator chooses a pack, then continues to checkout; add-on balance is used after the monthly plan allowance.",
      source: "Email quota add-ons · creator Home",
      preview: <div className="mx-auto w-full max-w-[250px] overflow-hidden rounded-xl border border-[#e8e5f1] bg-white shadow-sm"><div className="bg-[linear-gradient(120deg,#2f2b54_0%,#5e51a8_35%,#bf2d99_72%,#e87428_100%)] px-3 py-2.5 text-white"><div className="flex items-center gap-1.5 text-[8px] font-bold uppercase tracking-widest text-white/75"><MailPlus size={11} /> Email add-ons</div><div className="mt-1 text-xs font-extrabold">Add extra sending capacity</div></div><div className="grid grid-cols-2 gap-1.5 bg-[#fcfbfe] p-2"><div className="rounded-lg border border-[#e8e2f0] bg-white p-2"><div className="text-[8px] font-bold text-[#827995]">Starter Pack</div><div className="mt-1 text-sm font-black text-[#342d5d]">20 <span className="text-[8px] font-semibold">emails</span></div></div><div className="rounded-lg border border-[#8b70c4] bg-[#f8f4ff] p-2"><div className="text-[8px] font-bold text-[#827995]">Boost Pack</div><div className="mt-1 text-sm font-black text-[#5e51a8]">50 <span className="text-[8px] font-semibold">emails</span></div></div><div className="rounded-lg border border-[#e8e2f0] bg-white p-2"><div className="text-[8px] font-bold text-[#827995]">Growth</div><div className="mt-1 text-sm font-black text-[#342d5d]">100 <span className="text-[8px] font-semibold">emails</span></div></div><div className="rounded-lg border border-[#e8e2f0] bg-white p-2"><div className="text-[8px] font-bold text-[#827995]">Power Pack</div><div className="mt-1 text-sm font-black text-[#342d5d]">200 <span className="text-[8px] font-semibold">emails</span></div></div></div></div>,
    },
    {
      title: "Extra email purchase confirmation",
      kind: "Billing",
      trigger: "Stripe confirms payment for an email add-on pack and the creator returns to the app.",
      behavior: "Confirms the purchased quantity. The plan quota is unchanged; the add-on balance is applied after monthly emails and remains until used.",
      source: "Stripe payment confirmation · creator app",
      preview: <div className="mx-auto w-full max-w-[230px] overflow-hidden rounded-xl border border-[#e8e5f1] bg-white text-center shadow-sm"><div className="bg-[linear-gradient(125deg,#2f2b54_0%,#6554aa_42%,#bf2d99_72%,#e87428_100%)] px-3 py-4 text-white"><div className="mx-auto grid h-8 w-8 place-items-center rounded-xl bg-white/15 ring-1 ring-white/30"><MailPlus size={16} /></div><div className="mt-2 text-[8px] font-bold uppercase tracking-widest text-white/70">More room for outreach</div><div className="mt-1 text-sm font-extrabold">Extra email allowance added</div><div className="mt-1 text-[9px] text-white/85">Your account now has 20 additional sends.</div></div><div className="p-3"><div className="rounded-lg border border-[#e9e2f2] bg-[#fbf9ff] p-2 text-[8px] leading-relaxed text-[#625b76]">Your plan limit stays unchanged. Extra emails remain until used.</div><div className="mx-auto mt-2 h-5 w-24 rounded-full bg-gradient-to-r from-[#5e51a8] to-[#bf2d99]" /></div></div>,
    },
    {
      title: "Admin-gifted email allowance",
      kind: "Gift",
      trigger: "An admin grants an email add-on pack to a creator from Manage Users.",
      behavior: "Shows a separate gift-style confirmation with the gifted quantity. It appears when the creator loads the app and stays pending until dismissed.",
      source: "Admin email add-on grant · creator app",
      preview: <div className="mx-auto w-full max-w-[230px] overflow-hidden rounded-xl border border-[#e8e5f1] bg-white text-center shadow-sm"><div className="bg-[linear-gradient(135deg,#f3bf3f_0%,#e87428_30%,#bf2d99_67%,#5e51a8_100%)] px-3 py-4 text-white"><div className="mx-auto grid h-8 w-8 place-items-center rounded-xl bg-white/20 ring-1 ring-white/40"><Gift size={16} /></div><div className="mt-2 text-[8px] font-bold uppercase tracking-widest text-white/75">A gift from WeCollably</div><div className="mt-1 text-sm font-extrabold">A little extra, just for you</div><div className="mt-1 text-[9px] text-white/85">WeCollably added 20 extra sends as a gift.</div></div><div className="p-3"><div className="rounded-lg border border-[#e9e2f2] bg-[#fbf9ff] p-2 text-[8px] leading-relaxed text-[#625b76]">Your plan limit stays unchanged. Gift balance is used after monthly emails.</div><div className="mx-auto mt-2 h-5 w-24 rounded-full bg-gradient-to-r from-[#e87428] via-[#bf2d99] to-[#5e51a8]" /></div></div>,
    },
    {
      title: "Email verification required",
      kind: "Verification gate",
      trigger: "An authenticated account has not verified its email address.",
      behavior: "Blocks app interaction until verification succeeds; the user can resend the verification email or update the address.",
      source: "Account security · authentication",
      preview: <div className="mx-auto w-full max-w-[230px] rounded-xl border border-[#e8e5f1] bg-white p-4 text-center shadow-sm"><div className="mx-auto grid h-8 w-8 place-items-center rounded-full bg-[#fff4d6] text-[#b77716]"><AlertCircle size={16} /></div><div className="mt-2 text-xs font-extrabold text-[#2f2b54]">Verify your email</div><div className="mt-1 text-[9px] text-[#64748b]">Check your inbox to continue.</div><div className="mx-auto mt-3 h-6 w-28 rounded-full bg-gradient-to-r from-[#2f2b54] to-[#bf2d99]" /></div>,
    },
    {
      title: "Action confirmation",
      kind: "Confirmation",
      trigger: "A user attempts a destructive or consequential action, such as deleting data or changing billing.",
      behavior: "Asks the user to confirm or cancel before the action continues. Some older actions still use the browser's native confirmation dialog.",
      source: "Sensitive actions · shared and page-level dialogs",
      preview: <div className="mx-auto w-full max-w-[230px] rounded-xl border border-[#e8e5f1] bg-white p-4 shadow-sm"><div className="text-xs font-extrabold text-[#2f2b54]">Delete this item?</div><div className="mt-1 text-[9px] leading-relaxed text-[#64748b]">This action may not be reversible.</div><div className="mt-4 flex justify-end gap-1.5"><span className="rounded-full border border-[#e6e8ec] px-2.5 py-1 text-[8px] font-bold text-[#64748b]">Cancel</span><span className="rounded-full bg-red-600 px-2.5 py-1 text-[8px] font-bold text-white">Delete</span></div></div>,
    },
    {
      title: "Success, error and info messages",
      kind: "Toast",
      trigger: "A page completes an action, encounters an error, or needs to show a brief status or validation message.",
      behavior: "Appears temporarily above the page content and can usually be dismissed. Message and duration depend on the action.",
      source: "Shared Toast component · page actions",
      preview: <div className="mx-auto flex w-full max-w-[250px] flex-col gap-2"><div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-white p-2.5 shadow-sm"><CheckCircle2 size={14} className="shrink-0 text-emerald-600" /><span className="text-[9px] font-semibold text-[#334155]">Changes saved.</span></div><div className="flex items-center gap-2 rounded-xl border border-red-200 bg-white p-2.5 shadow-sm"><AlertCircle size={14} className="shrink-0 text-red-600" /><span className="text-[9px] font-semibold text-[#334155]">Could not complete the action.</span></div></div>,
    },
    {
      title: "Product tours and first-pitch guide",
      kind: "Onboarding",
      trigger: "The creator is eligible for a tour or has a pending first-pitch walkthrough.",
      behavior: "Guides the user across screens and controls. Tour completion or progress is saved to the account/browser.",
      source: "Creator onboarding · Home and Brands",
      preview: <div className="mx-auto w-full max-w-[230px] rounded-xl border border-[#e8e5f1] bg-white p-3 shadow-sm"><div className="flex items-center gap-2"><span className="grid h-7 w-7 place-items-center rounded-lg bg-[#f7f3ff] text-[#6f5bc4]"><Sparkles size={13} /></span><div className="text-[10px] font-extrabold text-[#2f2b54]">Let's send your first pitch</div></div><div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#eeeaf7]"><div className="h-full w-1/3 rounded-full bg-gradient-to-r from-[#5e51a8] to-[#bf2d99]" /></div><div className="mt-2 text-[9px] leading-relaxed text-[#64748b]">Follow a few quick steps to contact your first brand.</div><div className="mt-2 flex justify-end"><span className="rounded-full bg-[#5e51a8] px-2.5 py-1 text-[8px] font-bold text-white">Next</span></div></div>,
    },
  ]

  return <section className="flex flex-col gap-4 pb-6">
    <div className="rounded-2xl border border-[#e6e8ec] bg-white p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#f7f3ff] text-[#6f5bc4]"><Sparkles size={16} /></span>
        <div><h2 className="text-sm font-bold text-[#2f2b54]">System pop-ups and dialogs</h2><p className="mt-1 max-w-3xl text-xs leading-relaxed text-[#64748b]">A reference for product-owned dialogs creators may see: plan changes, email add-ons, verification, confirmations, and feedback. These are part of app behavior, not promotional campaigns. The app-install and notification prompt remains in <strong>App install &amp; alerts</strong>.</p></div>
      </div>
      <div className="mt-4 rounded-xl border border-[#f2dfbd] bg-[#fffaf0] px-3.5 py-3 text-[10px] leading-relaxed text-[#805c2c]">This page documents the current user experience. Dialog triggers and copy are currently controlled by the product code; this catalog does not create or edit live dialogs.</div>
    </div>
    <div className="grid gap-3 xl:grid-cols-2">
      {dialogs.map(dialog => <article key={dialog.title} className="overflow-hidden rounded-2xl border border-[#e6e8ec] bg-white">
        <div className="flex items-center justify-between gap-2 border-b border-[#f0f2f6] px-4 py-3"><h3 className="text-xs font-extrabold text-[#2f2b54]">{dialog.title}</h3><span className="shrink-0 rounded-full bg-[#f7f3ff] px-2.5 py-1 text-[9px] font-bold text-[#5e51a8]">{dialog.kind}</span></div>
        <div className="bg-[#fafbfc] px-3 py-4 sm:px-4">{dialog.preview}</div>
        <div className="grid gap-3 p-4 sm:grid-cols-2">
          <div><div className="text-[9px] font-bold uppercase tracking-wider text-[#98a2b3]">When it appears</div><p className="mt-1 text-[10px] leading-relaxed text-[#475467]">{dialog.trigger}</p></div>
          <div><div className="text-[9px] font-bold uppercase tracking-wider text-[#98a2b3]">Behavior</div><p className="mt-1 text-[10px] leading-relaxed text-[#475467]">{dialog.behavior}</p></div>
        </div>
        <div className="border-t border-[#f0f2f6] px-4 py-2.5 text-[9px] text-[#98a2b3]">{dialog.source}</div>
      </article>)}
    </div>
  </section>
}

function dateTimeLocalInput(date: Date) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
  return local.toISOString().slice(0, 16)
}

function scheduledPushAudienceLabel(audience?: AdminScheduledPushAudience) {
  if (!audience) return "All opted-in app users"
  const parts: string[] = []
  if (audience.plans?.length) parts.push(audience.plans.map(plan => plan.toUpperCase()).join(", "))
  if (audience.accountTypes?.length) parts.push(audience.accountTypes.map(type => type === "talent_user" ? "Talent Users" : "Talent Managers").join(", "))
  if (audience.signupWindow && audience.signupWindow !== "all") parts.push(`Joined in last ${audience.signupWindow.slice(0, -1)} days`)
  if (audience.verifiedOnly) parts.push("Verified email")
  if (audience.emails?.length) parts.push(`${audience.emails.length} selected account${audience.emails.length === 1 ? "" : "s"}`)
  return parts.length ? parts.join(" · ") : "All opted-in app users"
}

function AdminPushAutomationTab({ view, onError, onSuccess }: { view: "triggers" | "scheduled"; onError: (message: string) => void; onSuccess: (message: string) => void }) {
  const [overview, setOverview] = useState<AdminSystemPopupsOverview | null>(null)
  const [pushConfigured, setPushConfigured] = useState<boolean | null>(null)
  const [loading, setLoading] = useState(true)
  const [changingKey, setChangingKey] = useState<string | null>(null)
  const [scheduledAlerts, setScheduledAlerts] = useState<AdminScheduledPushAlert[]>([])
  const [scheduledLoading, setScheduledLoading] = useState(true)
  const [scheduledFormOpen, setScheduledFormOpen] = useState(false)
  const [scheduledSaving, setScheduledSaving] = useState(false)
  const [scheduledTitle, setScheduledTitle] = useState("")
  const [scheduledBody, setScheduledBody] = useState("")
  const [scheduledLocalTime, setScheduledLocalTime] = useState(() => dateTimeLocalInput(new Date(Date.now() + 60 * 60 * 1000)))
  const [scheduledTiming, setScheduledTiming] = useState<"now" | "15m" | "30m" | "40m" | "1h" | "custom">("1h")
  const [scheduledAudience, setScheduledAudience] = useState<AdminScheduledPushAudience>({ plans: [], accountTypes: [], signupWindow: "all", verifiedOnly: false, emails: [] })
  const [audiencePreview, setAudiencePreview] = useState<AdminScheduledPushAudiencePreview | null>(null)
  const [audiencePreviewLoading, setAudiencePreviewLoading] = useState(false)
  const [adminTimezone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC")
  const invalidScheduledEmails = scheduledAudience.emails.some(email => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
  const tooManyScheduledEmails = scheduledAudience.emails.length > 100

  function scheduledDateForTiming() {
    const now = Date.now()
    if (scheduledTiming === "now") return new Date(now)
    if (scheduledTiming === "15m") return new Date(now + 15 * 60_000)
    if (scheduledTiming === "30m") return new Date(now + 30 * 60_000)
    if (scheduledTiming === "40m") return new Date(now + 40 * 60_000)
    if (scheduledTiming === "1h") return new Date(now + 60 * 60_000)
    return new Date(scheduledLocalTime)
  }

  function toggleScheduledPlan(plan: PlanName) {
    setScheduledAudience(current => ({
      ...current,
      plans: current.plans.includes(plan) ? current.plans.filter(item => item !== plan) : [...current.plans, plan],
    }))
  }

  async function refreshAlerts() {
    setLoading(true)
    try { setOverview(await getAdminSystemPopups()) }
    catch (error: any) { onError(error?.message || "Could not load automatic alerts") }
    finally { setLoading(false) }
  }

  async function refreshScheduledAlerts() {
    setScheduledLoading(true)
    try { setScheduledAlerts(await listScheduledPushAlerts()) }
    catch (error: any) { onError(error?.message || "Could not load scheduled app alerts") }
    finally { setScheduledLoading(false) }
  }

  async function refreshPushConfig() {
    try { setPushConfigured((await getAdminPushOverview()).configured) }
    catch { setPushConfigured(null) }
  }

  async function refreshScheduledView() {
    await Promise.all([refreshScheduledAlerts(), refreshPushConfig()])
  }

  async function refreshAllAlerts() {
    await Promise.all([refreshAlerts(), refreshScheduledView()])
  }

  useEffect(() => { void refreshAllAlerts() }, [])

  useEffect(() => {
    if (view !== "scheduled") setScheduledFormOpen(false)
  }, [view])

  useEffect(() => {
    if (!scheduledFormOpen) return
    if (invalidScheduledEmails || tooManyScheduledEmails) {
      setAudiencePreview(null)
      setAudiencePreviewLoading(false)
      return
    }
    let active = true
    const timer = window.setTimeout(async () => {
      setAudiencePreviewLoading(true)
      try {
        const preview = await previewScheduledPushAudience(scheduledAudience)
        if (active) setAudiencePreview(preview)
      } catch {
        if (active) setAudiencePreview(null)
      } finally {
        if (active) setAudiencePreviewLoading(false)
      }
    }, 300)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [scheduledFormOpen, scheduledAudience, invalidScheduledEmails, tooManyScheduledEmails])

  async function toggleAlert(key: string, enabled: boolean, name: string) {
    setChangingKey(key)
    try {
      await setAdminSystemPopupEnabled(key, enabled)
      onSuccess(`${name} ${enabled ? "resumed" : "paused"}.`)
      await refreshAlerts()
    } catch (error: any) { onError(error?.message || "Could not update automatic alert") }
    finally { setChangingKey(null) }
  }

  async function submitScheduledAlert(event: React.FormEvent) {
    event.preventDefault()
    const sendNow = scheduledTiming === "now"
    const date = scheduledDateForTiming()
    if (!Number.isFinite(date.getTime()) || (!sendNow && date.getTime() <= Date.now())) {
      onError("Choose a future date and time for this alert.")
      return
    }
    if (invalidScheduledEmails || tooManyScheduledEmails) {
      onError(tooManyScheduledEmails ? "The specific audience is limited to 100 accounts." : "Fix the invalid account emails before scheduling.")
      return
    }
    setScheduledSaving(true)
    try {
      await createScheduledPushAlert({
        title: scheduledTitle.trim(),
        body: scheduledBody.trim(),
        scheduledAt: date.toISOString(),
        timezone: adminTimezone,
        sendNow,
        audience: scheduledAudience,
      })
      onSuccess(sendNow ? "Alert queued to send now." : `Alert scheduled for ${date.toLocaleString()} (${adminTimezone}).`)
      setScheduledTitle("")
      setScheduledBody("")
      setScheduledLocalTime(dateTimeLocalInput(new Date(Date.now() + 60 * 60 * 1000)))
      setScheduledTiming("1h")
      setScheduledAudience({ plans: [], accountTypes: [], signupWindow: "all", verifiedOnly: false, emails: [] })
      setAudiencePreview(null)
      setScheduledFormOpen(false)
      await refreshScheduledAlerts()
    } catch (error: any) { onError(error?.message || "Could not schedule the app alert") }
    finally { setScheduledSaving(false) }
  }

  async function cancelScheduledAlert(alert: AdminScheduledPushAlert) {
    if (!window.confirm(`Cancel the scheduled notification “${alert.title}”?`)) return
    setChangingKey(alert.id)
    try {
      await cancelScheduledPushAlert(alert.id)
      onSuccess("Scheduled alert cancelled.")
      await refreshScheduledAlerts()
    } catch (error: any) { onError(error?.message || "Could not cancel the scheduled alert") }
    finally { setChangingKey(null) }
  }

  const isScheduledView = view === "scheduled"

  return <section className="flex flex-col gap-4">
    <div className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-[#e6e8ec] bg-white p-4 sm:p-5">
      <div className="flex min-w-0 items-start gap-3">
        <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full ${isScheduledView ? "bg-[#f7f3ff] text-[#5e51a8]" : "bg-[#fff4d6] text-[#be7626]"}`}>{isScheduledView ? <Clock size={16} /> : <Smartphone size={16} />}</span>
        <div><h2 className="text-sm font-bold text-[#2f2b54]">{isScheduledView ? "Scheduled alerts" : "Automatic triggers"}</h2><p className="mt-1 max-w-2xl text-xs leading-relaxed text-[#64748b]">{isScheduledView ? "One-time app alerts with a planned send time, audience filters, and a delivery history." : "These alerts are triggered by product events in the code. Pause each trigger globally without changing personal preferences."}</p></div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {isScheduledView && <button type="button" onClick={() => setScheduledFormOpen(true)} disabled={pushConfigured !== true} title={pushConfigured === false ? "Configure Web Push in the backend first" : undefined} className="inline-flex h-9 items-center gap-2 rounded-full bg-gradient-to-r from-[#f6c744] via-[#ed8d38] to-[#c449a7] px-3.5 text-[11px] font-bold text-white shadow-sm transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"><Plus size={13} /> Create scheduled alert</button>}
        <button type="button" onClick={() => void (isScheduledView ? refreshScheduledView() : refreshAlerts())} disabled={isScheduledView ? scheduledLoading : loading} className="inline-flex h-9 items-center gap-2 rounded-full border border-[#e6e8ec] bg-white px-3 text-[11px] font-bold text-[#64748b] hover:text-[#5e51a8] disabled:opacity-50"><RefreshCw size={12} className={(isScheduledView ? scheduledLoading : loading) ? "animate-spin" : ""} /> Refresh</button>
      </div>
    </div>

    {isScheduledView && pushConfigured === false && <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs leading-relaxed text-amber-900">
      <div className="font-bold">Web Push is not configured on this backend.</div>
      <p className="mt-1">Add <code>WEB_PUSH_PUBLIC_KEY</code>, <code>WEB_PUSH_PRIVATE_KEY</code>, and <code>WEB_PUSH_SUBJECT</code> to the backend environment, then redeploy it. Scheduled alerts are blocked until then.</p>
    </div>}

    {isScheduledView && scheduledFormOpen && <Portal><div className="fixed inset-0 z-[1200] flex items-center justify-center bg-slate-950/45 p-3 backdrop-blur-sm sm:p-5" onClick={event => { if (event.target === event.currentTarget && !scheduledSaving) setScheduledFormOpen(false) }}>
      <form role="dialog" aria-modal="true" aria-labelledby="scheduled-alert-title" onSubmit={event => void submitScheduledAlert(event)} onClick={event => event.stopPropagation()} className="max-h-[95dvh] w-full max-w-3xl overflow-y-auto rounded-3xl border border-violet-200 bg-gradient-to-br from-violet-50/70 to-white p-4 shadow-2xl sm:p-5">
      <div className="mb-4 flex items-start gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white text-[#5e51a8] shadow-sm"><Calendar size={15} /></span>
        <div className="min-w-0 flex-1"><h3 id="scheduled-alert-title" className="text-sm font-bold text-[#2f2b54]">Schedule a one-time app alert</h3><p className="mt-1 text-[11px] leading-relaxed text-[#64748b]">Choose when to send, then narrow the audience by plan, signup date, verification, or specific accounts.</p></div>
        <button type="button" onClick={() => setScheduledFormOpen(false)} disabled={scheduledSaving} aria-label="Close scheduled alert form" className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[#64748b] hover:bg-white hover:text-[#2f2b54] disabled:opacity-50"><X size={17} /></button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-[10px] font-bold uppercase tracking-wider text-[#64748b] sm:col-span-2">Title <span className="float-right font-medium normal-case tracking-normal text-[#98a2b3]">{scheduledTitle.length}/70</span>
          <input required maxLength={70} value={scheduledTitle} onChange={event => setScheduledTitle(event.target.value)} placeholder="A holiday message from WeCollably™" className="mt-1.5 h-10 w-full rounded-xl border border-[#e6e8ec] bg-white px-3 text-sm font-medium normal-case tracking-normal text-[#2f2b54] outline-none placeholder:text-[#98a2b3] focus:border-[#5e51a8]/50" />
        </label>

        <div className="rounded-xl border border-[#e6e8ec] bg-white p-3 sm:col-span-2">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#64748b]">When should it send?</div>
          <div className="mt-2 flex flex-wrap gap-2">
            {([
              ["now", "Now"], ["15m", "In 15 minutes"], ["30m", "In 30 minutes"], ["40m", "In 40 minutes"], ["1h", "In 1 hour"], ["custom", "Custom date & time"],
            ] as const).map(([value, label]) => <button key={value} type="button" aria-pressed={scheduledTiming === value} onClick={() => setScheduledTiming(value)} className={`h-8 rounded-full border px-3 text-[10px] font-bold transition ${scheduledTiming === value ? "border-[#5e51a8] bg-[#f7f3ff] text-[#5e51a8]" : "border-[#e6e8ec] bg-white text-[#64748b] hover:border-[#5e51a8]/40 hover:text-[#5e51a8]"}`}>{label}</button>)}
          </div>
          {scheduledTiming === "custom" ? <label className="mt-3 block text-[9px] font-bold uppercase tracking-wider text-[#64748b]">Custom date and time
            <input required type="datetime-local" min={dateTimeLocalInput(new Date(Date.now() + 60_000))} value={scheduledLocalTime} onChange={event => setScheduledLocalTime(event.target.value)} className="mt-1.5 h-10 w-full rounded-xl border border-[#e6e8ec] bg-white px-3 text-sm font-medium normal-case tracking-normal text-[#2f2b54] outline-none focus:border-[#5e51a8]/50" />
          </label> : <p className="mt-2 text-[10px] text-[#98a2b3]">{scheduledTiming === "now" ? "Queued now; sending begins as soon as the notification worker is available." : `Estimated send time: ${scheduledDateForTiming().toLocaleString()} (${adminTimezone}).`}</p>}
          <p className="mt-1 text-[9px] text-[#98a2b3]">Custom times use your local timezone: {adminTimezone}.</p>
        </div>

        <div className="rounded-xl border border-[#e6e8ec] bg-white p-3 sm:col-span-2">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div><div className="text-[10px] font-bold uppercase tracking-wider text-[#64748b]">Who should receive this?</div><p className="mt-1 text-[9px] leading-relaxed text-[#98a2b3]">Filters combine with each other. Recipients must have an active device and opt into product updates.</p></div>
            <span className="rounded-full bg-[#f7f3ff] px-2.5 py-1 text-[9px] font-bold text-[#5e51a8]">{audiencePreviewLoading ? "Counting…" : audiencePreview ? `${audiencePreview.accounts} accounts · ${audiencePreview.devices} devices` : "Audience preview"}</span>
          </div>

          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div>
              <div className="mb-1.5 text-[9px] font-bold uppercase tracking-wider text-[#64748b]">Plan <span className="font-medium normal-case tracking-normal text-[#98a2b3]">(none selected = all)</span></div>
              <div className="flex flex-wrap gap-1.5">
                {PLAN_OPTIONS.map(plan => <button key={plan} type="button" aria-pressed={scheduledAudience.plans.includes(plan)} onClick={() => toggleScheduledPlan(plan)} className={`h-7 rounded-full border px-2.5 text-[9px] font-bold uppercase tracking-wider transition ${scheduledAudience.plans.includes(plan) ? "border-[#5e51a8] bg-[#f7f3ff] text-[#5e51a8]" : "border-[#e6e8ec] bg-white text-[#98a2b3] hover:border-[#5e51a8]/40 hover:text-[#64748b]"}`}>{plan}</button>)}
              </div>
            </div>
            <div>
              <div className="mb-1.5 text-[9px] font-bold uppercase tracking-wider text-[#64748b]">Talent account type <span className="font-medium normal-case tracking-normal text-[#98a2b3]">(none = any)</span></div>
              <div className="flex flex-wrap gap-1.5">
                {([{ value: "talent_user", label: "Talent User" }, { value: "talent_manager", label: "Talent Manager" }] as const).map(option => <button key={option.value} type="button" aria-pressed={scheduledAudience.accountTypes.includes(option.value)} onClick={() => setScheduledAudience(current => ({ ...current, accountTypes: current.accountTypes.includes(option.value) ? current.accountTypes.filter(item => item !== option.value) : [...current.accountTypes, option.value] }))} className={`h-7 rounded-full border px-2.5 text-[9px] font-bold transition ${scheduledAudience.accountTypes.includes(option.value) ? "border-[#5e51a8] bg-[#f7f3ff] text-[#5e51a8]" : "border-[#e6e8ec] bg-white text-[#98a2b3] hover:border-[#5e51a8]/40"}`}>{option.label}</button>)}
              </div>
            </div>
            <label className="block text-[9px] font-bold uppercase tracking-wider text-[#64748b]">Signup date
              <select value={scheduledAudience.signupWindow} onChange={event => setScheduledAudience(current => ({ ...current, signupWindow: event.target.value as AdminScheduledPushAudience["signupWindow"] }))} className="mt-1.5 h-9 w-full rounded-xl border border-[#e6e8ec] bg-white px-3 text-[11px] font-semibold normal-case tracking-normal text-[#2f2b54] outline-none focus:border-[#5e51a8]/50">
                <option value="all">Any signup date</option><option value="7d">Joined in the last 7 days</option><option value="30d">Joined in the last 30 days</option><option value="90d">Joined in the last 90 days</option>
              </select>
            </label>
          </div>

          <label className="mt-3 inline-flex items-center gap-2 text-[10px] font-semibold text-[#2f2b54]">
            <input type="checkbox" checked={scheduledAudience.verifiedOnly} onChange={event => setScheduledAudience(current => ({ ...current, verifiedOnly: event.target.checked }))} className="h-4 w-4 accent-[#5e51a8]" />
            Verified email accounts only
          </label>

          <div className="mt-3 text-[9px] font-bold uppercase tracking-wider text-[#64748b]">Specific accounts <span className="font-medium normal-case tracking-normal text-[#98a2b3]">(optional, up to 100)</span>
            <div className="mt-1.5"><AccountMultiSelect selectedEmails={scheduledAudience.emails} onChange={emails => setScheduledAudience(current => ({ ...current, emails }))} maxSelected={100} placeholder="Search by account name or email…" /></div>
          </div>
          {invalidScheduledEmails && <p className="mt-1 text-[9px] font-semibold text-red-600">Remove invalid email addresses to preview and schedule this alert.</p>}
          {tooManyScheduledEmails && <p className="mt-1 text-[9px] font-semibold text-red-600">The specific audience is limited to 100 accounts.</p>}
          <p className="mt-2 text-[9px] text-[#98a2b3]">The preview is a snapshot. Eligibility is checked again when the alert sends, so it can change if a user changes plans or push preferences.</p>
        </div>

        <label className="block text-[10px] font-bold uppercase tracking-wider text-[#64748b] sm:col-span-2">Message <span className="float-right font-medium normal-case tracking-normal text-[#98a2b3]">{scheduledBody.length}/180</span>
          <textarea required maxLength={180} rows={3} value={scheduledBody} onChange={event => setScheduledBody(event.target.value)} placeholder="Write a short message…" className="mt-1.5 w-full resize-y rounded-xl border border-[#e6e8ec] bg-white px-3 py-2.5 text-sm font-medium normal-case tracking-normal text-[#2f2b54] outline-none placeholder:text-[#98a2b3] focus:border-[#5e51a8]/50" />
          <span className="mt-1 block font-medium normal-case tracking-normal text-[#98a2b3]">Emoji work as Unicode text on iOS and Android. Their appearance varies by device, and they count toward the character limit.</span>
        </label>
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-violet-100 pt-4">
        <p className="max-w-xl text-[10px] leading-relaxed text-[#98a2b3]">Actual recipients are recalculated when sending starts. Browser, network, or device settings can delay when a push appears. You can cancel while it is still scheduled.</p>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setScheduledFormOpen(false)} disabled={scheduledSaving} className="inline-flex h-9 items-center rounded-xl px-3 text-[11px] font-bold text-[#64748b] hover:bg-white">Cancel</button>
          <button type="submit" disabled={scheduledSaving || pushConfigured !== true || !scheduledTitle.trim() || !scheduledBody.trim() || (scheduledTiming === "custom" && !scheduledLocalTime) || invalidScheduledEmails || tooManyScheduledEmails} className="inline-flex h-9 items-center gap-2 rounded-xl bg-[#2f2b54] px-3.5 text-[11px] font-bold text-white transition hover:bg-[#4b3d91] disabled:opacity-50">{scheduledSaving ? <RefreshCw size={12} className="animate-spin" /> : <Clock size={12} />}{scheduledSaving ? "Scheduling…" : scheduledTiming === "now" ? "Send now" : "Schedule alert"}</button>
        </div>
      </div>
      </form>
    </div></Portal>}

    {!isScheduledView && (loading && !overview ? <div className="rounded-2xl border border-[#e6e8ec] bg-white px-5 py-10 text-center text-xs text-[#98a2b3]">Loading automatic alerts…</div> : (
      <div className="grid gap-3 xl:grid-cols-2">
        {overview?.pushAlerts.map(alert => <article key={alert.key} className="overflow-hidden rounded-2xl border border-[#e6e8ec] bg-white">
          <div className="flex flex-wrap items-start justify-between gap-3 p-4 sm:p-5">
            <div className="flex min-w-0 items-start gap-3">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#f7f3ff] text-[#6f5bc4]"><Bell size={15} /></span>
              <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h3 className="text-sm font-bold text-[#2f2b54]">{alert.name}</h3><span className={`rounded-full px-2.5 py-1 text-[9px] font-bold ${alert.enabled ? "bg-emerald-50 text-emerald-700" : "bg-[#f0f2f6] text-[#64748b]"}`}>{alert.enabled ? "Active" : "Paused"}</span></div><p className="mt-1 max-w-xl text-[11px] leading-relaxed text-[#64748b]">{alert.description}</p></div>
            </div>
            <button type="button" onClick={() => void toggleAlert(alert.key, !alert.enabled, alert.name)} disabled={changingKey === alert.key} aria-pressed={!alert.enabled} className={`inline-flex h-9 shrink-0 items-center gap-2 rounded-xl px-3 text-[11px] font-bold transition disabled:opacity-50 ${alert.enabled ? "border border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100" : "bg-gradient-to-r from-[#f6c744] via-[#ed8d38] to-[#c449a7] text-white hover:opacity-90"}`}>
              {changingKey === alert.key ? <RefreshCw size={13} className="animate-spin" /> : alert.enabled ? <Pause size={13} /> : <Play size={13} />}
              {changingKey === alert.key ? "Saving…" : alert.enabled ? "Pause" : "Resume"}
            </button>
          </div>
          <div className="grid grid-cols-3 gap-px border-t border-[#f0f2f6] bg-[#f0f2f6]">
            {[
              { label: "Alert records", value: alert.metrics.attempts.toLocaleString() },
              { label: "Unique accounts", value: alert.metrics.uniqueUsers.toLocaleString() },
              { label: "Last triggered", value: alert.metrics.lastTriggeredAt ? new Date(alert.metrics.lastTriggeredAt).toLocaleDateString() : "—" },
            ].map(metric => <div key={metric.label} className="min-w-0 bg-white px-3 py-3 sm:px-4">
              <div className="truncate text-[9px] font-bold uppercase tracking-wider text-[#98a2b3]">{metric.label}</div>
              <div className="mt-1 truncate text-lg font-bold tabular-nums text-[#2f2b54]" title={metric.value}>{metric.value}</div>
            </div>)}
          </div>
          <div className="border-t border-[#f0f2f6] bg-[#fafbfc] px-4 py-3 sm:px-5">
            <div className="text-[9px] font-bold uppercase tracking-wider text-[#98a2b3]">Notification preview</div>
            <div className="mt-1 text-[11px] font-bold text-[#2f2b54]">{alert.previewTitle}</div>
            <p className="mt-0.5 text-[10px] leading-relaxed text-[#64748b]">{alert.previewBody}</p>
          </div>
        </article>)}
      </div>
    ))}
    {isScheduledView && <section className="overflow-hidden rounded-2xl border border-[#e6e8ec] bg-white">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e6e8ec] px-4 py-3 sm:px-5">
        <div><h3 className="text-xs font-bold text-[#2f2b54]">Scheduled alerts &amp; history</h3><p className="mt-0.5 text-[10px] text-[#98a2b3]">Upcoming one-time sends and their delivery results.</p></div>
        <span className="text-[10px] text-[#98a2b3]">{scheduledAlerts.length} saved</span>
      </div>
      {scheduledLoading && !scheduledAlerts.length ? <div className="px-4 py-9 text-center text-xs text-[#98a2b3]">Loading scheduled alerts…</div>
        : scheduledAlerts.length ? <div className="divide-y divide-[#f0f2f6]">
          {scheduledAlerts.map(alert => {
            const statusStyles: Record<AdminScheduledPushAlert["status"], string> = {
              scheduled: "bg-blue-50 text-blue-700",
              sending: "bg-violet-50 text-violet-700",
              sent: "bg-emerald-50 text-emerald-700",
              partial: "bg-amber-50 text-amber-700",
              failed: "bg-red-50 text-red-700",
              cancelled: "bg-[#f0f2f6] text-[#64748b]",
            }
            const scheduledLabel = new Date(alert.scheduledAt).toLocaleString(undefined, {
              dateStyle: "medium", timeStyle: "short", timeZone: alert.timezone,
            })
            return <article key={alert.id} className="flex flex-wrap items-start gap-3 px-4 py-3.5 sm:px-5">
              <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-[#f7f3ff] text-[#6f5bc4]"><Bell size={14} /></span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2"><h4 className="text-xs font-bold text-[#2f2b54]">{alert.title}</h4><span className={`rounded-full px-2 py-1 text-[9px] font-bold ${statusStyles[alert.status]}`}>{alert.status}</span></div>
                <p className="mt-1 whitespace-pre-wrap break-words text-[11px] leading-relaxed text-[#64748b]">{alert.body}</p>
                <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[9px] text-[#98a2b3]">
                  <span><Clock size={10} className="mr-1 inline" />{scheduledLabel} · {alert.timezone}</span>
                  <span><Users size={10} className="mr-1 inline" />{scheduledPushAudienceLabel(alert.audience)}</span>
                  <span>Estimate: {alert.estimatedAccounts || 0} accounts · {alert.estimatedDevices || 0} devices</span>
                  {alert.status !== "scheduled" && alert.status !== "cancelled" && <span>{alert.accepted}/{alert.subscriptions} accepted · {alert.failed} failed</span>}
                  {alert.sentAt && <span>processed {new Date(alert.sentAt).toLocaleString()}</span>}
                </div>
                {alert.error && <p className="mt-1 text-[10px] text-red-600">{alert.error}</p>}
              </div>
              {alert.status === "scheduled" && <button type="button" onClick={() => void cancelScheduledAlert(alert)} disabled={changingKey === alert.id} className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-red-200 px-2.5 text-[10px] font-bold text-red-600 hover:bg-red-50 disabled:opacity-50">{changingKey === alert.id ? <RefreshCw size={11} className="animate-spin" /> : <X size={11} />} Cancel</button>}
            </article>
          })}
        </div>
        : <div className="px-4 py-9 text-center text-xs text-[#98a2b3]">No scheduled alerts yet. Use “Create scheduled alert” to add one.</div>}
    </section>}
    {!isScheduledView && <>
    <p className="text-[10px] leading-relaxed text-[#98a2b3]">Trigger records show that the server attempted an alert for an opted-in account. The operating system decides whether and when it appears; delivery and opening are not confirmed by this metric.</p>
    <section className="overflow-hidden rounded-2xl border border-[#e6e8ec] bg-white">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e6e8ec] px-4 py-3 sm:px-5">
        <div><h3 className="text-xs font-bold text-[#2f2b54]">Recent automatic alert records</h3><p className="mt-0.5 text-[10px] text-[#98a2b3]">Account and time when the server triggered an alert.</p></div>
        <span className="text-[10px] text-[#98a2b3]">Last {overview?.recentPushAlerts.length || 0} records</span>
      </div>
      {overview?.recentPushAlerts.length ? <div className="max-h-[420px] overflow-auto divide-y divide-[#f0f2f6]">
        {overview.recentPushAlerts.map(event => <div key={event.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-3 sm:px-5">
          <div className="min-w-0 flex-1"><div className="truncate text-xs font-semibold text-[#2f2b54]">{event.userName}</div><div className="truncate text-[10px] text-[#64748b]">{event.userEmail || event.userId}</div></div>
          <span className="rounded-full bg-[#fff4d6] px-2.5 py-1 text-[9px] font-bold text-[#9a6223]">{event.name}</span>
          <time className="w-full text-[9px] text-[#98a2b3] sm:w-auto sm:text-right">{new Date(event.createdAt).toLocaleString()}</time>
        </div>)}
      </div> : <div className="px-4 py-9 text-center text-xs text-[#98a2b3]">No automatic app alerts have been triggered yet.</div>}
    </section>
    </>}
  </section>
}

function AdminPopupTab({ onError, onSuccess }: { onError: (message: string) => void; onSuccess: (message: string) => void }) {
  const [overview, setOverview] = useState<AdminSystemPopupsOverview | null>(null)
  const [loading, setLoading] = useState(true)
  const [changingKey, setChangingKey] = useState<string | null>(null)

  async function refreshPopups() {
    setLoading(true)
    try { setOverview(await getAdminSystemPopups()) }
    catch (error: any) { onError(error?.message || "Could not load in-app pop-ups") }
    finally { setLoading(false) }
  }

  useEffect(() => { void refreshPopups() }, [])

  async function togglePopup(popupKey: string, enabled: boolean, name: string) {
    setChangingKey(popupKey)
    try {
      await setAdminSystemPopupEnabled(popupKey, enabled)
      onSuccess(`${name} ${enabled ? "resumed" : "paused"}.`)
      await refreshPopups()
    } catch (error: any) { onError(error?.message || "Could not update in-app pop-up") }
    finally { setChangingKey(null) }
  }

  const actionLabels: Record<string, string> = {
    shown: "Shown",
    cta_click: "Clicked main button",
    close: "Closed",
    not_now: "Selected Not now",
  }

  return <section className="flex flex-col gap-4">
    <div className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-[#e6e8ec] bg-white p-4 sm:p-5">
      <div className="flex min-w-0 items-start gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#f7f3ff] text-[#6f5bc4]"><Bell size={16} /></span>
        <div><h2 className="text-sm font-bold text-[#2f2b54]">App install &amp; notification prompt</h2><p className="mt-1 max-w-2xl text-xs leading-relaxed text-[#64748b]">Manage the app-install and push-notification reminder, see who saw it, and review how people responded.</p></div>
      </div>
      <button type="button" onClick={() => void refreshPopups()} disabled={loading} className="inline-flex h-9 items-center gap-2 rounded-full border border-[#e6e8ec] bg-white px-3 text-[11px] font-bold text-[#64748b] hover:text-[#5e51a8] disabled:opacity-50"><RefreshCw size={12} className={loading ? "animate-spin" : ""} /> Refresh</button>
    </div>

    <div className="flex flex-col gap-3">
      {overview?.popups.map(popup => <article key={popup.key} className="overflow-hidden rounded-2xl border border-[#e6e8ec] bg-white">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#f0f2f6] px-4 py-4 sm:px-5">
          <div className="flex min-w-0 items-start gap-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-[#fff1c2] via-[#ffe0c9] to-[#f5d9ef] text-[#7252a2]"><Bell size={15} /></span>
            <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h3 className="text-sm font-bold text-[#2f2b54]">{popup.name}</h3><span className={`rounded-full px-2.5 py-1 text-[9px] font-bold ${popup.enabled ? "bg-emerald-50 text-emerald-700" : "bg-[#f0f2f6] text-[#64748b]"}`}>{popup.enabled ? "Active" : "Paused"}</span></div><p className="mt-1 max-w-3xl text-[11px] leading-relaxed text-[#64748b]">{popup.description}</p></div>
          </div>
          <button type="button" onClick={() => void togglePopup(popup.key, !popup.enabled, popup.name)} disabled={changingKey === popup.key} aria-pressed={!popup.enabled} className={`inline-flex h-9 shrink-0 items-center gap-2 rounded-xl px-3 text-[11px] font-bold transition disabled:opacity-50 ${popup.enabled ? "border border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100" : "bg-gradient-to-r from-[#f6c744] via-[#ed8d38] to-[#c449a7] text-white hover:opacity-90"}`}>
            {changingKey === popup.key ? <RefreshCw size={13} className="animate-spin" /> : popup.enabled ? <Pause size={13} /> : <Play size={13} />}
            {changingKey === popup.key ? "Saving…" : popup.enabled ? "Pause pop-up" : "Resume pop-up"}
          </button>
        </div>
        <div className="grid grid-cols-2 gap-px bg-[#f0f2f6] sm:grid-cols-5">
          {[
            { label: "Times shown", value: popup.metrics.impressions.toLocaleString(), icon: <Eye size={12} /> },
            { label: "Unique users", value: popup.metrics.uniqueViewers.toLocaleString(), icon: <Users size={12} /> },
            { label: "Main button clicks", value: popup.metrics.ctaClicks.toLocaleString(), icon: <MousePointerClick size={12} /> },
            { label: "Dismissed", value: popup.metrics.dismissals.toLocaleString(), icon: <X size={12} /> },
            { label: "Last shown", value: popup.metrics.lastShownAt ? new Date(popup.metrics.lastShownAt).toLocaleDateString() : "—", icon: <Clock size={12} /> },
          ].map(metric => <div key={metric.label} className="min-w-0 bg-white px-4 py-3 sm:px-3">
            <div className="flex items-center gap-1.5 text-[9px] font-bold uppercase tracking-wider text-[#98a2b3]">{metric.icon}<span className="truncate">{metric.label}</span></div>
            <div className="mt-1 truncate text-lg font-bold tabular-nums text-[#2f2b54]" title={metric.value}>{metric.value}</div>
          </div>)}
        </div>
        <div className="grid gap-2 border-t border-[#f0f2f6] bg-[#fafbfc] p-3 sm:grid-cols-2 sm:p-4">
          <div className="rounded-xl border border-[#e6e8ec] bg-white p-3">
            <div className="text-[9px] font-bold uppercase tracking-wider text-[#98a2b3]">iOS · app not installed</div>
            <div className="mt-1 text-[11px] font-bold text-[#2f2b54]">Keep WeCollably™ close</div>
            <p className="mt-0.5 text-[10px] leading-relaxed text-[#64748b]">Add WeCollably™ to your Home Screen, then enable alerts for brand replies and important plan updates.</p>
            <span className="mt-2 inline-flex rounded-full bg-[#f7f3ff] px-2.5 py-1 text-[9px] font-bold text-[#5e51a8]">See setup</span>
          </div>
          <div className="rounded-xl border border-[#e6e8ec] bg-white p-3">
            <div className="text-[9px] font-bold uppercase tracking-wider text-[#98a2b3]">Installed or supported browser</div>
            <div className="mt-1 text-[11px] font-bold text-[#2f2b54]">Don’t miss a brand reply</div>
            <p className="mt-0.5 text-[10px] leading-relaxed text-[#64748b]">Get a notification when a brand replies, plus important plan updates. You can change alert choices in Settings.</p>
            <span className="mt-2 inline-flex rounded-full bg-[#f7f3ff] px-2.5 py-1 text-[9px] font-bold text-[#5e51a8]">Enable notifications</span>
          </div>
        </div>
        <div className="border-t border-[#f0f2f6] bg-[#fafbfc] px-4 py-3 text-[10px] leading-relaxed text-[#64748b] sm:px-5">
          It appears on the first authenticated launch of an installed app. For browser users, it becomes eligible after 2 distinct visit days and can appear at the next visit, at most once every 2 days. On iOS before installation, the button opens setup guidance; otherwise it requests notification permission and registers the device directly. This switch pauses or resumes future appearances.
        </div>
      </article>)}
      {!loading && !overview?.popups.length && <div className="rounded-2xl border border-dashed border-[#e6e8ec] bg-white px-5 py-10 text-center text-xs text-[#98a2b3]">No app-install prompts are registered.</div>}
      {loading && !overview && <div className="rounded-2xl border border-[#e6e8ec] bg-white px-5 py-10 text-center text-xs text-[#98a2b3]">Loading pop-up settings…</div>}
    </div>

    <section className="overflow-hidden rounded-2xl border border-[#e6e8ec] bg-white">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e6e8ec] px-4 py-3 sm:px-5"><div><h3 className="text-xs font-bold text-[#2f2b54]">Recent pop-up activity</h3><p className="mt-0.5 text-[10px] text-[#98a2b3]">Shows who saw the reminder and which action they took.</p></div><span className="text-[10px] text-[#98a2b3]">Last {overview?.recent.length || 0} events</span></div>
      {overview?.recent.length ? <div className="max-h-[520px] overflow-auto divide-y divide-[#f0f2f6]">
        {overview.recent.map(event => <div key={event.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-3 sm:px-5">
          <div className="min-w-0 flex-1"><div className="truncate text-xs font-semibold text-[#2f2b54]">{event.userName}</div><div className="truncate text-[10px] text-[#64748b]">{event.userEmail || event.userId}</div></div>
          <span className="rounded-full bg-[#f7f3ff] px-2.5 py-1 text-[9px] font-bold text-[#5e51a8]">{actionLabels[event.action] || event.action}</span>
          <time className="w-full text-[9px] text-[#98a2b3] sm:w-auto sm:text-right">{new Date(event.createdAt).toLocaleString()}</time>
        </div>)}
      </div> : <div className="px-4 py-9 text-center text-xs text-[#98a2b3]">No pop-up activity has been recorded yet.</div>}
    </section>
  </section>
}

function notificationAuditEventTitle(event: AdminNotificationAuditEvent) {
  if (event.eventType === "push_delivery") return event.title || "App push notification"
  if (event.eventType === "pwa_install") return event.details?.source === "appinstalled" ? "App installation detected" : "App opened in app mode"
  if (event.eventType === "push_enabled") return "Push notifications enabled"
  if (event.eventType === "push_disabled") return "Push notifications disabled"
  if (event.eventType === "push_endpoint_expired") return "Push device became inactive"
  if (event.eventType === "push_preferences_changed") return "Notification preferences changed"
  if (event.eventType === "in_app_popup") return `${event.popupKey || "In-app pop-up"} · ${event.popupAction || "activity"}`
  return "Notification activity"
}

function AdminNotificationAuditTab({ onError }: { onError: (message: string) => void }) {
  const [window, setWindow] = useState<AdminNotificationWindow>("7d")
  const [type, setType] = useState<"all" | "push" | "account" | "popup">("all")
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [activity, setActivity] = useState<AdminNotificationAuditResponse | null>(null)

  useEffect(() => {
    let active = true
    setLoading(true)
    getAdminNotificationAudit({ window, type, page, limit: 30 })
      .then(result => { if (active) setActivity(result) })
      .catch((error: any) => { if (active) onError(error?.message || "Could not load notification activity log") })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [onError, page, type, window])

  const metrics = activity?.metrics
  const pageCount = Math.max(1, Math.ceil((activity?.total || 0) / (activity?.limit || 30)))
  const eventTypeLabels: Record<AdminNotificationAuditEvent["eventType"], string> = {
    push_delivery: "Push delivery",
    pwa_install: "App install",
    push_enabled: "Push enabled",
    push_disabled: "Push disabled",
    push_preferences_changed: "Preferences changed",
    push_endpoint_expired: "Device inactive",
    in_app_popup: "In-app pop-up",
  }

  return <section className="flex flex-col gap-4">
    <div className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-[#e6e8ec] bg-white p-4 sm:p-5">
      <div><h2 className="text-sm font-bold text-[#2f2b54]">Notification activity log</h2><p className="mt-1 max-w-3xl text-[11px] leading-relaxed text-[#64748b]">Recipient-level push attempts and service-worker receipts, plus app installation, opt-in, preference, and in-app pop-up events. Today uses New York time.</p></div>
      <div className="flex flex-wrap items-center gap-2">
        <select value={window} onChange={event => { setWindow(event.target.value as AdminNotificationWindow); setPage(1) }} aria-label="Notification log date range" className="h-9 rounded-xl border border-[#e6e8ec] bg-white px-3 text-[11px] font-semibold text-[#475569] outline-none focus:border-[#5e51a8]/50">
          <option value="24h">Last 24 hours</option><option value="today">Today · New York</option><option value="7d">Last 7 days</option><option value="30d">Last 30 days</option><option value="all">All time</option>
        </select>
        <select value={type} onChange={event => { setType(event.target.value as typeof type); setPage(1) }} aria-label="Notification log event type" className="h-9 rounded-xl border border-[#e6e8ec] bg-white px-3 text-[11px] font-semibold text-[#475569] outline-none focus:border-[#5e51a8]/50">
          <option value="all">All activity</option><option value="push">Push deliveries</option><option value="account">App &amp; device changes</option><option value="popup">In-app pop-ups</option>
        </select>
      </div>
    </div>

    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
      {[
        ["Push attempts", metrics?.pushNotifications ?? 0],
        ["Provider accepted", metrics?.providerAccepted ?? 0],
        ["Device receipts", metrics?.deviceReceipts ?? 0],
        ["Clicks", metrics?.clicks ?? 0],
        ["Install signals", metrics?.installs ?? 0],
        ["Push disabled", metrics?.pushDisabled ?? 0],
      ].map(([label, value]) => <div key={String(label)} className="rounded-xl border border-[#e6e8ec] bg-white p-3">
        <div className="truncate text-[9px] font-bold uppercase tracking-wider text-[#98a2b3]">{label}</div><div className="mt-1 text-lg font-bold tabular-nums text-[#2f2b54]">{loading ? "—" : Number(value).toLocaleString()}</div>
      </div>)}
    </div>

    <p className="text-[10px] leading-relaxed text-[#98a2b3]">“Provider accepted” means the push service accepted the send request. “Device receipt” means the service worker processed it and called the notification API; the operating system may still suppress the visual alert. Older records created before this audit was enabled may not have recipient-level delivery details.</p>

    <section className="overflow-hidden rounded-2xl border border-[#e6e8ec] bg-white">
      <div className="flex items-center justify-between gap-3 border-b border-[#e6e8ec] px-4 py-3"><div><h3 className="text-xs font-bold text-[#2f2b54]">Activity records</h3><p className="mt-0.5 text-[10px] text-[#98a2b3]">{activity?.total ?? 0} matching records</p></div><RefreshCw size={13} className={loading ? "animate-spin text-[#5e51a8]" : "text-[#c1c6d0]"} /></div>
      {loading && !activity ? <div className="px-4 py-9 text-center text-xs text-[#98a2b3]">Loading notification activity…</div>
        : activity?.events.length ? <div className="divide-y divide-[#f0f2f6]">
          {activity.events.map(event => {
            const acceptedStyle = event.deliveryStatus === "accepted" ? "bg-emerald-50 text-emerald-700"
              : event.deliveryStatus === "partial" ? "bg-amber-50 text-amber-700"
                : event.deliveryStatus === "failed" ? "bg-red-50 text-red-700" : "bg-[#f0f2f6] text-[#64748b]"
            const changes = Array.isArray(event.details?.changes) ? event.details.changes.map((change: any) => `${change.category} ${change.to ? "on" : "off"}`).join(" · ") : ""
            const source = event.eventType === "push_delivery"
              ? event.source === "admin_broadcast" ? "Admin push" : event.source === "scheduled" ? "Scheduled alert" : `${event.category || "Automatic"} trigger`
              : event.eventType === "in_app_popup" ? "In-app pop-up" : event.actor === "admin" ? "Admin change" : "Account event"
            return <article key={event.id} className="flex flex-wrap items-start gap-x-3 gap-y-2 px-4 py-3 sm:px-5">
              <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-[#f7f3ff] text-[#6f5bc4]">{event.eventType === "push_delivery" || event.eventType === "in_app_popup" ? <Bell size={14} /> : <Smartphone size={14} />}</span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2"><span className="text-xs font-bold text-[#2f2b54]">{notificationAuditEventTitle(event)}</span><span className="rounded-full bg-[#f7f3ff] px-2 py-0.5 text-[8px] font-bold text-[#5e51a8]">{eventTypeLabels[event.eventType]}</span>{event.eventType === "push_delivery" && <span className={`rounded-full px-2 py-0.5 text-[8px] font-bold capitalize ${acceptedStyle}`}>{event.deliveryStatus || "recorded"}</span>}</div>
                {event.eventType === "push_delivery" && event.body && <p className="mt-1 line-clamp-2 text-[10px] leading-relaxed text-[#64748b]">{event.body}</p>}
                {changes && <p className="mt-1 text-[9px] text-[#64748b]">{changes}</p>}
                <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[9px] text-[#98a2b3]">
                  <span className="font-semibold text-[#64748b]">{event.userName}</span><span>{event.userEmail || event.userId}</span><span>{source}</span>{event.platform && <span>{event.platform}</span>}
                  {event.eventType === "push_delivery" && <span>{event.acceptedDevices}/{event.targetedDevices} accepted · {event.failedDevices} failed</span>}
                  {event.receivedAt && <span>Device receipt {new Date(event.receivedAt).toLocaleString()}</span>}{event.clickedAt && <span>Clicked {new Date(event.clickedAt).toLocaleString()}</span>}
                </div>
              </div>
              <time className="w-full shrink-0 text-[9px] text-[#98a2b3] sm:w-auto sm:text-right">{new Date(event.createdAt).toLocaleString()}</time>
            </article>
          })}
        </div> : <div className="px-4 py-9 text-center text-xs text-[#98a2b3]">No notification activity matches this filter.</div>}
      <div className="flex items-center justify-between gap-3 border-t border-[#f0f2f6] px-4 py-3">
        <span className="text-[10px] text-[#98a2b3]">Page {page} of {pageCount}</span>
        <div className="flex gap-2"><button type="button" disabled={page <= 1 || loading} onClick={() => setPage(value => Math.max(1, value - 1))} className="h-8 rounded-lg border border-[#e6e8ec] px-3 text-[10px] font-bold text-[#64748b] disabled:opacity-40">Previous</button><button type="button" disabled={page >= pageCount || loading} onClick={() => setPage(value => Math.min(pageCount, value + 1))} className="h-8 rounded-lg border border-[#e6e8ec] px-3 text-[10px] font-bold text-[#64748b] disabled:opacity-40">Next</button></div>
      </div>
    </section>
  </section>
}

function AdminPushTab({ onError, onSuccess }: { onError: (message: string) => void; onSuccess: (message: string) => void }) {
  const [overview, setOverview] = useState<AdminPushOverview | null>(null)
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const [title, setTitle] = useState("")
  const [body, setBody] = useState("")
  const [url, setUrl] = useState("/")
  const [audience, setAudience] = useState<AdminScheduledPushAudience>({ plans: [], accountTypes: [], signupWindow: "all", verifiedOnly: false, emails: [] })

  async function refreshPush() {
    setLoading(true)
    try { setOverview(await getAdminPushOverview()) }
    catch (error: any) { onError(error?.message || "Could not load push settings") }
    finally { setLoading(false) }
  }

  useEffect(() => { void refreshPush() }, [])

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!overview?.activeSubscriptions) return
    let matched: AdminScheduledPushAudiencePreview
    try { matched = await previewScheduledPushAudience(audience) }
    catch (error: any) { onError(error?.message || "Could not check push audience"); return }
    if (!matched.devices) { onError("No opted-in devices match this audience."); return }
    const confirmed = window.confirm(`Send this push notification to ${matched.accounts} accounts (${matched.devices} opted-in devices)?`)
    if (!confirmed) return
    setSending(true)
    try {
      const result = await sendAdminPushNotification({ title, body, url, audience })
      onSuccess(`Push sent: accepted by ${result.accepted} of ${result.subscriptions} devices${result.failed ? ` · ${result.failed} failed` : ""}.`)
      setTitle("")
      setBody("")
      setAudience({ plans: [], accountTypes: [], signupWindow: "all", verifiedOnly: false, emails: [] })
      await refreshPush()
    } catch (error: any) { onError(error?.message || "Could not send push notification") }
    finally { setSending(false) }
  }

  const statusStyle: Record<string, string> = {
    sent: "bg-emerald-50 text-emerald-700",
    partial: "bg-amber-50 text-amber-700",
    sending: "bg-blue-50 text-blue-700",
    failed: "bg-red-50 text-red-700",
  }

  return <section className="flex flex-col gap-4 pb-6">
    <div className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-[#e6e8ec] bg-white p-4 sm:p-5">
      <div className="flex min-w-0 items-start gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#fff4d6] text-[#be7626]"><Bell size={16} /></span>
        <div><h2 className="text-sm font-bold text-[#2f2b54]">Push notifications</h2><p className="mt-1 max-w-2xl text-xs leading-relaxed text-[#64748b]">A direct app notification channel. It does not create or send an email, and only devices whose owners opted in are included.</p></div>
      </div>
      <button type="button" onClick={() => void refreshPush()} disabled={loading} className="inline-flex h-9 items-center gap-2 rounded-full border border-[#e6e8ec] bg-white px-3 text-[11px] font-bold text-[#64748b] hover:text-[#5e51a8] disabled:opacity-50"><RefreshCw size={12} className={loading ? "animate-spin" : ""} /> Refresh</button>
    </div>

    {overview && !overview.configured && <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs leading-relaxed text-amber-900">
      <div className="font-bold">Push delivery is not configured on this backend yet.</div>
      <p className="mt-1">Add <code>WEB_PUSH_PUBLIC_KEY</code>, <code>WEB_PUSH_PRIVATE_KEY</code>, and <code>WEB_PUSH_SUBJECT</code> to the backend environment, then restart/redeploy it. The private key stays on the server.</p>
    </div>}

    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <div className="rounded-2xl border border-[#e6e8ec] bg-white p-4"><div className="text-[10px] font-bold uppercase tracking-wider text-[#98a2b3]">Install signals</div><div className="mt-1 text-2xl font-bold tabular-nums text-[#2f2b54]">{loading ? "—" : (overview?.installedUsers ?? 0).toLocaleString()}</div><p className="mt-1 text-[10px] text-[#64748b]">Accounts with an app-install signal</p></div>
      <div className="rounded-2xl border border-[#e6e8ec] bg-white p-4"><div className="text-[10px] font-bold uppercase tracking-wider text-[#98a2b3]">Registered push accounts</div><div className="mt-1 text-2xl font-bold tabular-nums text-[#2f2b54]">{loading ? "—" : (overview?.pushEnabledUsers ?? 0).toLocaleString()}</div><p className="mt-1 text-[10px] text-[#64748b]">Accounts with a saved device subscription</p></div>
      <div className="rounded-2xl border border-[#e6e8ec] bg-white p-4"><div className="text-[10px] font-bold uppercase tracking-wider text-[#98a2b3]">Update subscribers</div><div className="mt-1 text-2xl font-bold tabular-nums text-[#2f2b54]">{loading ? "—" : (overview?.activeSubscriptions ?? 0).toLocaleString()}</div><p className="mt-1 text-[10px] text-[#64748b]">Active devices that opted into WeCollably™ announcements</p></div>
      <div className="rounded-2xl border border-[#e6e8ec] bg-white p-4"><div className="text-[10px] font-bold uppercase tracking-wider text-[#98a2b3]">Recent sends</div><div className="mt-1 text-2xl font-bold tabular-nums text-[#2f2b54]">{loading ? "—" : (overview?.recent.length ?? 0)}</div><p className="mt-1 text-[10px] text-[#64748b]">Notifications retained in the admin history</p></div>
    </div>
    <p className="-mt-2 text-[10px] leading-relaxed text-[#98a2b3]">Install counts use browser signals and cannot confirm whether someone later uninstalled the app. Push counts reflect saved subscriptions; expired ones are cleared after a delivery attempt.</p>

    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.2fr)_minmax(280px,0.8fr)]">
      <form onSubmit={event => void submit(event)} className="rounded-2xl border border-[#e6e8ec] bg-white p-4 sm:p-5">
        <div className="mb-4"><h3 className="text-sm font-bold text-[#2f2b54]">Compose a push</h3><p className="mt-1 text-[11px] text-[#64748b]">Only active devices that opted into WeCollably™ updates and match the filters receive it.</p></div>
        <div className="mb-3 rounded-xl border border-[#e6e8ec] bg-[#fafbfc] p-3">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#64748b]">Audience filters</div>
          <div className="mt-2 text-[9px] font-bold uppercase tracking-wider text-[#64748b]">Plan</div>
          <div className="mt-1 flex flex-wrap gap-1.5">{PLAN_OPTIONS.map(plan => <button key={plan} type="button" aria-pressed={audience.plans.includes(plan)} onClick={() => setAudience(current => ({ ...current, plans: current.plans.includes(plan) ? current.plans.filter(item => item !== plan) : [...current.plans, plan] }))} className={`h-7 rounded-full border px-2.5 text-[9px] font-bold uppercase ${audience.plans.includes(plan) ? "border-[#5e51a8] bg-[#f7f3ff] text-[#5e51a8]" : "border-[#e6e8ec] bg-white text-[#98a2b3]"}`}>{plan}</button>)}</div>
          <div className="mt-2 text-[9px] font-bold uppercase tracking-wider text-[#64748b]">Talent account type</div>
          <div className="mt-1 flex flex-wrap gap-1.5">{([{ value: "talent_user", label: "Talent User" }, { value: "talent_manager", label: "Talent Manager" }] as const).map(option => <button key={option.value} type="button" aria-pressed={audience.accountTypes.includes(option.value)} onClick={() => setAudience(current => ({ ...current, accountTypes: current.accountTypes.includes(option.value) ? current.accountTypes.filter(item => item !== option.value) : [...current.accountTypes, option.value] }))} className={`h-7 rounded-full border px-2.5 text-[9px] font-bold ${audience.accountTypes.includes(option.value) ? "border-[#5e51a8] bg-[#f7f3ff] text-[#5e51a8]" : "border-[#e6e8ec] bg-white text-[#98a2b3]"}`}>{option.label}</button>)}</div>
          <div className="mt-2 text-[9px] font-bold uppercase tracking-wider text-[#64748b]">Specific accounts <span className="font-medium normal-case text-[#98a2b3]">(optional, up to 100)</span></div>
          <div className="mt-1"><AccountMultiSelect selectedEmails={audience.emails} onChange={emails => setAudience(current => ({ ...current, emails }))} maxSelected={100} placeholder="Search by account name or email…" /></div>
          <p className="mt-1 text-[9px] text-[#98a2b3]">Enabled filters combine. Leave them empty to target every opted-in account.</p>
        </div>
        <label className="mb-3 block text-[10px] font-bold uppercase tracking-wider text-[#64748b]">Title <span className="float-right font-medium normal-case tracking-normal text-[#98a2b3]">{title.length}/70</span><input required maxLength={70} value={title} onChange={event => setTitle(event.target.value)} placeholder="A quick update from WeCollably™" className="mt-1.5 h-10 w-full rounded-xl border border-[#e6e8ec] px-3 text-sm font-medium normal-case tracking-normal text-[#2f2b54] outline-none placeholder:text-[#98a2b3] focus:border-[#5e51a8]/50" /></label>
        <label className="mb-3 block text-[10px] font-bold uppercase tracking-wider text-[#64748b]">Message <span className="float-right font-medium normal-case tracking-normal text-[#98a2b3]">{body.length}/180</span><textarea required maxLength={180} rows={3} value={body} onChange={event => setBody(event.target.value)} placeholder="Tell creators what’s new…" className="mt-1.5 w-full resize-y rounded-xl border border-[#e6e8ec] px-3 py-2.5 text-sm font-medium normal-case tracking-normal text-[#2f2b54] outline-none placeholder:text-[#98a2b3] focus:border-[#5e51a8]/50" /></label>
        <label className="mb-4 block text-[10px] font-bold uppercase tracking-wider text-[#64748b]">Open this page<input value={url} onChange={event => setUrl(event.target.value)} placeholder="/" className="mt-1.5 h-10 w-full rounded-xl border border-[#e6e8ec] px-3 text-sm font-medium normal-case tracking-normal text-[#2f2b54] outline-none placeholder:text-[#98a2b3] focus:border-[#5e51a8]/50" /><span className="mt-1 block font-medium normal-case tracking-normal text-[#98a2b3]">Use an internal path, such as /inbox.</span></label>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#f0f2f6] pt-4"><p className="max-w-sm text-[10px] leading-relaxed text-[#98a2b3]">The push provider confirms acceptance, but the recipient’s device controls when or whether it appears.</p><button type="submit" disabled={sending || loading || !overview?.configured || !overview.activeSubscriptions || !title.trim() || !body.trim()} className="inline-flex h-10 items-center gap-2 rounded-xl bg-gradient-to-r from-[#f6c744] via-[#ed8d38] to-[#c449a7] px-4 text-xs font-bold text-white shadow-sm transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45">{sending ? <RefreshCw size={13} className="animate-spin" /> : <Send size={13} />}{sending ? "Sending…" : "Send push"}</button></div>
      </form>

      <div className="rounded-2xl border border-[#e6e8ec] bg-[#fafbfc] p-4 sm:p-5">
        <div className="mb-3 text-[10px] font-bold uppercase tracking-wider text-[#98a2b3]">Notification preview</div>
        <div className="rounded-2xl border border-[#e6e8ec] bg-white p-3 shadow-sm">
          <div className="flex items-center gap-2"><img src="/wecollably.png" alt="" className="h-7 w-7 rounded-lg" /><div className="text-[10px] font-semibold text-[#475569]">WeCollably™ <span className="font-normal text-[#98a2b3]">· now</span></div></div>
          <div className="mt-2 text-xs font-bold text-[#2f2b54]">{title || "Notification title"}</div>
          <p className="mt-0.5 whitespace-pre-wrap break-words text-[11px] leading-relaxed text-[#64748b]">{body || "Your message will appear here on opted-in devices."}</p>
        </div>
      </div>
    </div>

    <div className="overflow-hidden rounded-2xl border border-[#e6e8ec] bg-white">
      <div className="flex items-center justify-between gap-3 border-b border-[#e6e8ec] px-4 py-3"><div><h3 className="text-xs font-bold text-[#2f2b54]">Push history</h3><p className="mt-0.5 text-[10px] text-[#98a2b3]">Accepted and failed delivery attempts.</p></div><span className="text-[10px] text-[#98a2b3]">{overview?.recent.length || 0} recent</span></div>
      {overview?.recent.length ? <div className="divide-y divide-[#f0f2f6]">{overview.recent.map(item => <div key={item.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
        <div className="min-w-0 flex-1"><div className="truncate text-xs font-bold text-[#2f2b54]">{item.title}</div><div className="mt-0.5 truncate text-[10px] text-[#64748b]">{item.body}</div><div className="mt-1 text-[9px] text-[#98a2b3]">{new Date(item.sentAt || item.createdAt).toLocaleString()} · {item.accepted}/{item.subscriptions} accepted · {item.failed} failed</div></div>
        <span className={`rounded-full px-2.5 py-1 text-[9px] font-bold capitalize ${statusStyle[item.status] || "bg-[#f0f2f6] text-[#64748b]"}`}>{item.status}</span>
      </div>)}</div> : <div className="px-4 py-8 text-center text-xs text-[#98a2b3]">No push notifications have been sent yet.</div>}
    </div>
  </section>
}

function CompanyInboxTab({ mailboxes, onMailboxRefresh, initialMailboxLocalPart, initialThreadId, initialThreadContactEmail, onManageSenders, onError, onSuccess }: {
  mailboxes: AdminEmailMailbox[]
  onMailboxRefresh: () => void
  initialMailboxLocalPart: string
  initialThreadId: string
  initialThreadContactEmail: string
  onManageSenders: () => void
  onError: (msg: string) => void
  onSuccess: (msg: string) => void
}) {
  const [selected, setSelected] = useState(initialMailboxLocalPart)
  const [folder, setFolder] = useState<"inbox" | "sent" | "all">("all")
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [messages, setMessages] = useState<AdminEmailMessage[]>([])
  const [reloadKey, setReloadKey] = useState(0)
  const [activeMessage, setActiveMessage] = useState<AdminEmailMessage | null>(null)
  const [activeThreadMessages, setActiveThreadMessages] = useState<AdminEmailMessage[]>([])
  const [threadLoading, setThreadLoading] = useState(false)
  const threadRequestRef = useRef(0)
  const autoOpenedThreadRef = useRef("")
  const latestCompanyMessageRef = useRef<HTMLDivElement | null>(null)
  const companyThreadScrollRef = useRef<HTMLDivElement | null>(null)
  const [mobileStage, setMobileStage] = useState<"addresses" | "messages" | "message">("addresses")
  const [searchDraft, setSearchDraft] = useState("")
  const [search, setSearch] = useState("")
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [engagement, setEngagement] = useState<NonNullable<AdminEmailMessageFilters["engagement"]>>("")
  const [dateFrom, setDateFrom] = useState("")
  const [dateTo, setDateTo] = useState("")
  const [sort, setSort] = useState<NonNullable<AdminEmailMessageFilters["sort"]>>("newest")
  const [total, setTotal] = useState(0)
  const [skip, setSkip] = useState(0)
  const [busy, setBusy] = useState(false)
  const [composeOpen, setComposeOpen] = useState(false)
  const [to, setTo] = useState("")
  const [toSource, setToSource] = useState("")
  const [recipientDraft, setRecipientDraft] = useState("")
  const [recipientError, setRecipientError] = useState("")
  const [accountSearch, setAccountSearch] = useState("")
  const [accountMatches, setAccountMatches] = useState<AdminUserRow[]>([])
  const [accountSearchLoading, setAccountSearchLoading] = useState(false)
  const [subject, setSubject] = useState("")
  const [body, setBody] = useState("")
  const [emailForms, setEmailForms] = useState<EmailForm[]>([])
  const [composeFormId, setComposeFormId] = useState("")
  const [replyFormId, setReplyFormId] = useState("")
  const [attachments, setAttachments] = useState<Array<{ filename: string; content: string; contentType: string; size: number }>>([])
  const [replyToId, setReplyToId] = useState("")
  const [sending, setSending] = useState(false)
  const [replyText, setReplyText] = useState("")
  const [replyBody, setReplyBody] = useState("")
  const [replyComposerMode, setReplyComposerMode] = useState<"text" | "rich">("text")
  const [replyPreviewOpen, setReplyPreviewOpen] = useState(false)
  const [replyAttachments, setReplyAttachments] = useState<Array<{ filename: string; content: string; contentType: string; size: number }>>([])
  const [replySending, setReplySending] = useState(false)
  const replyFormRef = useRef<HTMLFormElement | null>(null)
  const pageSize = 30
  const current = mailboxes.find(m => m.localPart === selected)
  const isNoReply = current?.protected === true
  const latestReplyMessage = activeThreadMessages[activeThreadMessages.length - 1] || null
  const latestReplyRecipient = latestReplyMessage ? (latestReplyMessage.direction === "inbound" ? latestReplyMessage.fromAddress : latestReplyMessage.toAddress) : ""
  const latestReplySubject = latestReplyMessage
    ? (/^re:/i.test(latestReplyMessage.subject || "") ? latestReplyMessage.subject : `Re: ${latestReplyMessage.subject || "(no subject)"}`)
    : ""
  const replyContentText = replyComposerMode === "rich" ? emailHtmlToPlainText(replyBody) : replyText.trim()

  useEffect(() => { void listAdminEmailForms().then((data) => setEmailForms(data.forms)).catch(() => setEmailForms([])) }, [])

  function insertAdminFormVariable(target: "compose" | "reply") {
    const formId = target === "compose" ? composeFormId : replyFormId
    if (!formId) return
    if (target === "compose") setBody((value) => `${value}${value.trim() ? "<p></p>" : ""}<p>{{form_link}}</p>`)
    else if (replyComposerMode === "rich") setReplyBody((value) => `${value}${value.trim() ? "<p></p>" : ""}<p>{{form_link}}</p>`)
    else setReplyText((value) => `${value}${value.trim() ? "\n\n" : ""}{{form_link}}`)
  }

  useEffect(() => {
    if (!activeMessage || threadLoading || activeThreadMessages.length === 0) return
    const frame = window.requestAnimationFrame(() => {
      scrollElementToTopOfContainer(companyThreadScrollRef.current, latestCompanyMessageRef.current)
    })
    return () => window.cancelAnimationFrame(frame)
  }, [activeMessage, activeThreadMessages, threadLoading])

  useEffect(() => {
    if (!composeOpen) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = "hidden"
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setComposeOpen(false)
    }
    window.addEventListener("keydown", onKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener("keydown", onKeyDown)
    }
  }, [composeOpen])

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(searchDraft.trim()), 250)
    return () => window.clearTimeout(timer)
  }, [searchDraft])

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") onMailboxRefresh()
    }
    const timer = window.setInterval(refresh, 30_000)
    window.addEventListener("focus", refresh)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener("focus", refresh)
    }
  }, [onMailboxRefresh])

  useEffect(() => {
    const query = accountSearch.trim()
    if (!composeOpen || query.length < 2) {
      setAccountMatches([])
      setAccountSearchLoading(false)
      return
    }
    let active = true
    const timer = window.setTimeout(() => {
      setAccountSearchLoading(true)
      listAdminUsers({ q: query, limit: 8, globalLoading: false })
        .then(result => { if (active) setAccountMatches(result.data) })
        .catch(() => { if (active) setAccountMatches([]) })
        .finally(() => { if (active) setAccountSearchLoading(false) })
    }, 250)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [composeOpen, accountSearch])

  useEffect(() => {
    threadRequestRef.current += 1
    setSkip(0)
    setActiveMessage(null)
    setActiveThreadMessages([])
    setMobileStage(current => current === "addresses" ? "addresses" : "messages")
  }, [search, unreadOnly, engagement, dateFrom, dateTo, sort])

  useEffect(() => {
    if (initialMailboxLocalPart && mailboxes.some(mailbox => mailbox.localPart === initialMailboxLocalPart) && selected !== initialMailboxLocalPart) {
      selectMailbox(initialMailboxLocalPart)
      return
    }
    if (!selected && mailboxes.length) {
      const firstInbox = mailboxes.find(m => !m.protected && m.isActive)
      const noReply = mailboxes.find(m => m.protected)
      setSelected(firstInbox?.localPart || noReply?.localPart || "")
      setFolder(firstInbox ? "all" : "sent")
    }
  }, [initialMailboxLocalPart, mailboxes, selected])

  useEffect(() => {
    if (!initialMailboxLocalPart || !initialThreadId || !initialThreadContactEmail || selected !== initialMailboxLocalPart) return
    const key = `${initialMailboxLocalPart}:${initialThreadId}:${initialThreadContactEmail.toLowerCase()}`
    if (autoOpenedThreadRef.current === key) return
    autoOpenedThreadRef.current = key
    const existing = messages.find(message => message.threadId === initialThreadId && message.contactEmail.toLowerCase() === initialThreadContactEmail.toLowerCase())
    const notificationMessage = existing || ({
      id: `notification-${initialThreadId}`,
      threadId: initialThreadId,
      contactEmail: initialThreadContactEmail.toLowerCase(),
      threadMessageCount: 1,
      direction: "inbound",
      fromAddress: initialThreadContactEmail.toLowerCase(),
      fromName: "",
      toAddress: current?.address || "",
      subject: "",
      html: "",
      text: "",
      date: new Date().toISOString(),
      status: "received",
      source: "inbox",
      trackingEnabled: false,
      firstOpenAt: null,
      firstClickAt: null,
      clickCount: 0,
      clicks: [],
      attachments: [],
    } satisfies AdminEmailMessage)
    void selectThread(notificationMessage, initialMailboxLocalPart)
  }, [initialMailboxLocalPart, initialThreadId, initialThreadContactEmail, selected, messages, current?.address])

  useEffect(() => {
    if (!selected || (isNoReply && folder !== "sent")) return
    let canceled = false
    threadRequestRef.current += 1
    setThreadLoading(false)
    setBusy(true)
    listAdminEmailMessages(selected, folder, skip, pageSize, {
      search,
      unreadOnly,
      engagement,
      dateFrom: companyInboxDateBound(dateFrom),
      dateTo: companyInboxDateBound(dateTo, true),
      sort,
    })
      .then((r) => {
        if (canceled) return
        setMessages(r.data)
        setTotal(r.total)
        // The reader stays closed until the user selects a conversation.
      })
      .catch((e: any) => { if (!canceled) onError(e?.message || "Failed to load messages") })
      .finally(() => { if (!canceled) setBusy(false) })
    return () => { canceled = true }
  }, [selected, folder, skip, isNoReply, reloadKey, search, unreadOnly, engagement, dateFrom, dateTo, sort])

  function selectMailbox(local: string) {
    threadRequestRef.current += 1
    const mailbox = mailboxes.find(m => m.localPart === local)
    setSelected(local)
    setFolder(mailbox?.protected ? "sent" : "all")
    if (mailbox?.protected) setUnreadOnly(false)
    setSkip(0)
    setActiveMessage(null)
    setActiveThreadMessages([])
    setReplyText("")
    setReplyBody("")
    setReplyComposerMode("text")
    setReplyAttachments([])
    setReplyPreviewOpen(false)
    setMobileStage("messages")
    setComposeOpen(false)
  }

  async function selectThread(message: AdminEmailMessage, mailboxLocalPart = selected) {
    const requestId = ++threadRequestRef.current
    setActiveMessage(message)
    setMobileStage("message")
    setActiveThreadMessages([])
    setThreadLoading(false)
    setReplyText("")
    setReplyBody("")
    setReplyComposerMode("text")
    setReplyAttachments([])
    setReplyPreviewOpen(false)
    if (!message.threadId || !message.contactEmail) {
      setActiveThreadMessages([message])
      return
    }
    setThreadLoading(true)
    try {
      const thread = await getAdminEmailThread(mailboxLocalPart, message.threadId, message.contactEmail)
      if (threadRequestRef.current === requestId) {
        setActiveThreadMessages(thread.data.length ? thread.data : [message])
        setMessages(current => unreadOnly
          ? current.filter(row => row.threadId !== message.threadId)
          : current.map(row => row.threadId === message.threadId ? { ...row, unreadCount: 0 } : row))
        if (unreadOnly && (message.unreadCount ?? 0) > 0) setTotal(current => Math.max(0, current - 1))
        onMailboxRefresh()
      }
    } catch (e: any) {
      if (threadRequestRef.current === requestId) {
        setActiveThreadMessages([message])
        onError(e?.message || "Failed to load conversation")
      }
    } finally {
      if (threadRequestRef.current === requestId) setThreadLoading(false)
    }
  }

  function commitRecipient(raw = recipientDraft, source = "Manual email") {
    const address = raw.trim().replace(/[;,]+$/, "").trim().toLowerCase()
    if (!isEmailAddress(address)) {
      setRecipientError("Enter a valid email address.")
      return false
    }
    setTo(address)
    setToSource(source)
    setRecipientDraft("")
    setRecipientError("")
    setAccountSearch("")
    setAccountMatches([])
    return true
  }

  function removeRecipient() {
    setTo("")
    setToSource("")
    setRecipientError("")
  }

  async function submitMessage(e: React.FormEvent) {
    e.preventDefault()
    if (!selected) return
    const text = emailHtmlToPlainText(body)
    if (!text) {
      onError("Add email content before sending.")
      return
    }
    const recipient = (to || (isEmailAddress(recipientDraft) ? recipientDraft : "")).trim().toLowerCase()
    if (!isEmailAddress(recipient)) {
      setRecipientError("Add one valid recipient email before sending.")
      return
    }
    setTo(recipient)
    setRecipientDraft("")
    setRecipientError("")
    setSending(true)
    try {
      await sendAdminEmailMessage(selected, { to: recipient, subject, html: body, text, replyToId: replyToId || undefined, formId: composeFormId || undefined, attachments: attachments.map(({ filename, content, contentType }) => ({ filename, content, contentType })) })
      setComposeOpen(false)
      setTo(""); setToSource(""); setRecipientDraft(""); setRecipientError(""); setAccountSearch(""); setSubject(""); setBody(""); setReplyToId(""); setComposeFormId(""); setAttachments([])
      setFolder("sent"); setSkip(0); setActiveMessage(null); setActiveThreadMessages([])
      setMobileStage("messages")
      setReloadKey(k => k + 1)
      onSuccess("Email sent")
      // Let the state transition update the sent folder, then the effect loads it.
    } catch (e: any) { onError(e?.message || "Failed to send email") }
    finally { setSending(false) }
  }

  async function addAttachments(files: FileList | null) {
    if (!files?.length) return
    const currentSize = attachments.reduce((sum, item) => sum + item.size, 0)
    const picked = Array.from(files)
    if (attachments.length + picked.length > 5) return onError("You can attach up to 5 files.")
    if (picked.some(file => file.size > 5 * 1024 * 1024) || currentSize + picked.reduce((sum, file) => sum + file.size, 0) > 10 * 1024 * 1024) {
      return onError("Attachments are limited to 5 MB per file and 10 MB total.")
    }
    try {
      const encoded = await Promise.all(picked.map(file => new Promise<{ filename: string; content: string; contentType: string; size: number }>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve({ filename: file.name, content: String(reader.result || ""), contentType: file.type || "application/octet-stream", size: file.size })
        reader.onerror = () => reject(new Error("Could not read an attachment"))
        reader.readAsDataURL(file)
      })))
      setAttachments(current => [...current, ...encoded])
    } catch (e: any) { onError(e?.message || "Could not read attachments") }
  }

  async function addReplyAttachments(files: FileList | null) {
    if (!files?.length) return
    const currentSize = replyAttachments.reduce((sum, item) => sum + item.size, 0)
    const picked = Array.from(files)
    if (replyAttachments.length + picked.length > 5) return onError("You can attach up to 5 files.")
    if (picked.some(file => file.size > 5 * 1024 * 1024) || currentSize + picked.reduce((sum, file) => sum + file.size, 0) > 10 * 1024 * 1024) {
      return onError("Attachments are limited to 5 MB per file and 10 MB total.")
    }
    try {
      const encoded = await Promise.all(picked.map(file => new Promise<{ filename: string; content: string; contentType: string; size: number }>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve({ filename: file.name, content: String(reader.result || ""), contentType: file.type || "application/octet-stream", size: file.size })
        reader.onerror = () => reject(new Error("Could not read an attachment"))
        reader.readAsDataURL(file)
      })))
      setReplyAttachments(current => [...current, ...encoded])
    } catch (e: any) { onError(e?.message || "Could not read attachments") }
  }

  async function submitReply(e: React.FormEvent) {
    e.preventDefault()
    const latest = activeThreadMessages[activeThreadMessages.length - 1]
    if (!selected || !latest) return
    const recipient = (latest.direction === "inbound" ? latest.fromAddress : latest.toAddress).trim().toLowerCase()
    if (!isEmailAddress(recipient)) {
      onError("This conversation does not have a valid reply address.")
      return
    }
    const isRich = replyComposerMode === "rich"
    const text = isRich ? emailHtmlToPlainText(replyBody) : replyText.trim()
    if (!text) {
      onError("Add your reply before sending.")
      return
    }
    const baseSubject = (latest.subject || activeMessage?.subject || "").trim() || "(no subject)"
    const replySubject = /^re:/i.test(baseSubject) ? baseSubject : `Re: ${baseSubject}`
    const mailboxLocalPart = selected
    const threadId = latest.threadId || activeMessage?.threadId || ""
    const requestAtSend = threadRequestRef.current
    setReplySending(true)
    try {
      const sent = await sendAdminEmailMessage(mailboxLocalPart, {
        to: recipient,
        subject: replySubject,
        html: isRich ? replyBody : plainTextToEmailBody(replyText),
        text,
        replyToId: latest.id,
        formId: replyFormId || undefined,
        attachments: replyAttachments.map(({ filename, content, contentType }) => ({ filename, content, contentType })),
      })
      setReplyText("")
      setReplyFormId("")
      setReplyBody("")
      setReplyAttachments([])
      setReloadKey(key => key + 1)
      onSuccess("Reply sent")

      if (threadRequestRef.current !== requestAtSend) return
      setActiveThreadMessages(current => [...current, sent])
      setActiveMessage(sent)
      const refreshedThreadId = sent.threadId || threadId
      if (!refreshedThreadId) return
      const refreshRequestId = ++threadRequestRef.current
      try {
        const thread = await getAdminEmailThread(mailboxLocalPart, refreshedThreadId, latest.contactEmail || recipient)
        if (threadRequestRef.current === refreshRequestId) {
          const updatedMessages = thread.data.length ? thread.data : [...activeThreadMessages, sent]
          setActiveThreadMessages(updatedMessages)
          setActiveMessage(updatedMessages[updatedMessages.length - 1] || sent)
        }
      } catch (error: any) {
        if (threadRequestRef.current === refreshRequestId) onError(error?.message || "Reply sent, but the conversation could not be refreshed.")
      }
    } catch (error: any) {
      onError(error?.message || "Failed to send reply")
    } finally {
      setReplySending(false)
    }
  }

  async function downloadAttachment(message: AdminEmailMessage, index: number) {
    try {
      const result = await downloadAdminEmailAttachment(message.id, index)
      const url = URL.createObjectURL(result.blob)
      const link = document.createElement("a")
      link.href = url
      link.download = result.filename
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (e: any) { onError(e?.message || "Could not download attachment") }
  }

  return (
    <section className="flex h-full min-h-0 w-full flex-col overflow-hidden">
      <div className="hidden shrink-0 px-4 sm:px-5 py-3 lg:pt-11 border-b border-[#e6e8ec] md:flex md:flex-wrap md:items-center md:gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-bold text-[#2f2b54] flex items-center gap-2"><InboxIcon size={17} className="text-[#5e51a8]" /> Inbox</h2>
          <p className="mt-1 text-[11px] text-[#64748b]">Choose an address to read, reply, or review sent messages.</p>
        </div>
        <button type="button" onClick={onManageSenders} className="inline-flex items-center gap-1.5 h-9 px-3 rounded-full border border-[#e6e8ec] bg-white text-xs font-bold text-[#5e51a8] hover:bg-[#f7f3ff]">
          <Settings2 size={13} /> Manage senders
        </button>
      </div>

      {mobileStage === "addresses" && <div className="flex min-h-0 flex-1 flex-col overflow-hidden md:hidden">
        <div className="shrink-0 border-b border-[#e6e8ec] bg-gradient-to-r from-[#faf8ff] to-white px-4 py-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-[#5e51a8]"><InboxIcon size={17} /><span className="text-[10px] font-bold uppercase tracking-widest">Company inbox</span></div>
              <h2 className="mt-1 text-lg font-bold text-[#2f2b54]">Choose an address</h2>
              <p className="mt-1 text-xs leading-relaxed text-[#64748b]">Open a mailbox to see its sent and received messages.</p>
            </div>
            <button type="button" onClick={onManageSenders} className="inline-flex h-10 shrink-0 items-center gap-2 rounded-xl border border-[#e6e8ec] bg-white px-3 text-[11px] font-bold text-[#5e51a8] shadow-sm">
              <Settings2 size={14} /> Manage
            </button>
          </div>
          <div className="mt-3 text-[10px] font-bold uppercase tracking-wider text-[#98a2b3]">{mailboxes.length} {mailboxes.length === 1 ? "address" : "addresses"}</div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
          <div className="flex flex-col gap-2.5">
            {mailboxes.map(mailbox => (
              <button key={mailbox.id} type="button" onClick={() => selectMailbox(mailbox.localPart)} className="flex min-h-[88px] w-full items-center gap-3 rounded-2xl border border-[#e6e8ec] bg-white p-4 text-left shadow-sm transition active:scale-[0.99] hover:border-[#cfc5f4] hover:bg-[#fcfbff]">
                <span className={`relative grid h-11 w-11 shrink-0 place-items-center rounded-2xl ${mailbox.protected ? "bg-slate-100 text-slate-500" : "bg-[#f0eaff] text-[#5e51a8]"}`}><Mail size={19} />{(mailbox.unreadCount || 0) > 0 && <span className="absolute -left-1.5 -top-1.5 inline-flex min-w-5 h-5 items-center justify-center rounded-full bg-gradient-to-r from-[#5e51a8] to-[#bf2d99] px-1 text-[9px] font-extrabold tabular-nums text-white shadow-sm">{mailbox.unreadCount}</span>}</span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span className="text-sm font-bold text-[#2f2b54]">{mailbox.localPart}</span>
                    {mailbox.protected && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-slate-500">Send only</span>}
                    {!mailbox.isActive && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[9px] font-bold text-amber-700">Archived</span>}
                  </span>
                  <span className="mt-1 block truncate text-xs text-[#64748b]">{mailbox.address}</span>
                  <span className="mt-1 block text-[10px] text-[#98a2b3]">{mailbox.protected ? "Outgoing messages only" : "Inbox, replies, and sent mail"}</span>
                </span>
                <ChevronRight size={17} className="shrink-0 text-[#98a2b3]" />
              </button>
            ))}
            {mailboxes.length === 0 && <div className="rounded-2xl border border-dashed border-[#e6e8ec] px-4 py-10 text-center text-xs text-[#98a2b3]">No sender addresses available.</div>}
          </div>
        </div>
      </div>}

      <div className={`min-h-0 min-w-0 w-full flex-1 grid-rows-[minmax(0,1fr)] overflow-hidden ${mobileStage === "addresses" ? "hidden md:grid" : "grid"} ${activeMessage ? "md:grid-cols-1" : "md:grid-cols-[220px_minmax(0,1fr)]"}`}>
        <aside className={`${activeMessage ? "hidden" : "hidden md:block"} min-h-0 overflow-y-auto overscroll-contain border-r border-[#e6e8ec] p-3`}>
          <div className="hidden items-center px-2 pb-2 text-[10px] font-bold uppercase tracking-wider text-[#98a2b3] md:flex"><span>Addresses ({mailboxes.length})</span></div>
          {mailboxes.map(mailbox => (
            <div key={mailbox.id} className={`group flex shrink-0 items-center gap-1 rounded-xl md:w-full ${selected === mailbox.localPart ? "bg-[#f7f3ff]" : "hover:bg-[#fafbfc]"}`}>
              <button type="button" onClick={() => selectMailbox(mailbox.localPart)} className="min-w-0 w-[190px] text-left px-2.5 py-2 md:w-full md:py-2.5">
                <div className="flex items-center gap-1.5">
                  <span className="relative grid h-5 w-5 shrink-0 place-items-center"><Mail size={13} className={mailbox.protected ? "text-[#98a2b3]" : "text-[#5e51a8]"} />{(mailbox.unreadCount || 0) > 0 && <span className="absolute -left-1 -top-1 inline-flex min-w-4 h-4 items-center justify-center rounded-full bg-gradient-to-r from-[#5e51a8] to-[#bf2d99] px-1 text-[8px] font-extrabold leading-none text-white">{mailbox.unreadCount}</span>}</span>
                  <span className="text-xs font-bold text-[#2f2b54] truncate">{mailbox.localPart}</span>
                  {mailbox.protected && <span className="text-[9px] font-bold uppercase text-[#98a2b3]">send only</span>}
                </div>
                <div className="mt-0.5 text-[10px] text-[#64748b] truncate">{mailbox.address}</div>
                {!mailbox.isActive && <div className="mt-0.5 text-[9px] font-semibold text-amber-600">Archived</div>}
              </button>
            </div>
          ))}
          {mailboxes.length === 0 && <p className="shrink-0 px-2 py-2 text-xs text-[#98a2b3] md:py-4">No addresses available.</p>}
        </aside>

        <div className="flex min-h-0 min-w-0 flex-col overflow-hidden">
          <div className={`border-b border-[#e6e8ec] bg-[#fcfbff] px-3 py-2.5 md:hidden ${mobileStage === "message" ? "hidden" : ""}`}>
            <button type="button" onClick={() => { setMobileStage("addresses"); setComposeOpen(false) }} className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#5e51a8]">
              <ArrowLeft size={14} /> All addresses
            </button>
            <div className="mt-2 flex min-w-0 items-center gap-2">
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-[#f0eaff] text-[#5e51a8]"><Mail size={14} /></span>
              <div className="min-w-0">
                <div className="truncate text-xs font-bold text-[#2f2b54]">{current?.address || "Select an address"}</div>
                <div className="text-[10px] text-[#64748b]">{total.toLocaleString()} {total === 1 ? "message" : "messages"}</div>
              </div>
            </div>
          </div>
          <div className={`shrink-0 px-3 sm:px-4 py-2.5 border-b border-[#e6e8ec] flex flex-wrap items-center gap-2 ${activeMessage ? "hidden" : mobileStage === "message" ? "hidden md:flex" : ""}`}>
            <div className="flex p-1 rounded-full bg-[#f0f2f6]">
              {(["inbox", "sent", "all"] as const).map(value => {
                const disabled = isNoReply && value !== "sent"
                const label = value === "all" ? "All mail" : value === "inbox" ? "Received" : "Sent"
                return <button key={value} type="button" disabled={disabled} onClick={() => { setFolder(value); setSkip(0); setActiveMessage(null); setActiveThreadMessages([]); setMobileStage("messages"); if (value === "inbox") setEngagement("") }} className={`px-3 py-1.5 rounded-full text-[11px] font-bold transition ${folder === value ? "bg-white text-[#2f2b54] shadow-sm" : "text-[#64748b]"} disabled:opacity-30`}>{label}</button>
              })}
            </div>
            <button type="button" disabled={!current || isNoReply} aria-pressed={unreadOnly} onClick={() => { setUnreadOnly(value => !value); setSkip(0); setActiveMessage(null); setActiveThreadMessages([]); setMobileStage("messages") }} className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[11px] font-bold transition disabled:cursor-not-allowed disabled:opacity-40 ${unreadOnly ? "border-[#5e51a8] bg-[#f0eaff] text-[#5e51a8]" : "border-[#e6e8ec] bg-white text-[#64748b] hover:bg-[#fafbfc]"}`}>
              <Mail size={12} /> Unread
              {(current?.unreadCount || 0) > 0 && <span className="inline-flex min-w-4 h-4 items-center justify-center rounded-full bg-gradient-to-r from-[#5e51a8] to-[#bf2d99] px-1 text-[9px] font-extrabold tabular-nums text-white">{current?.unreadCount}</span>}
            </button>
            <div className="flex-1" />
            <span className="hidden sm:block text-[10px] text-[#98a2b3] truncate">{current?.address || "Select an address"}</span>
            {!isNoReply && current?.isActive && (
              <button type="button" onClick={() => { setReplyToId(""); setComposeFormId(""); setTo(""); setToSource(""); setRecipientDraft(""); setRecipientError(""); setAccountSearch(""); setSubject(""); setBody(""); setAttachments([]); setComposeOpen(true) }} className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-[#2f2b54] text-white text-[11px] font-bold"><Plus size={12} /> New email</button>
            )}
          </div>

          <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
            <div className={`${activeMessage ? "hidden" : mobileStage === "message" ? "hidden md:flex" : "flex"} min-h-0 min-w-0 flex-1 flex-col overflow-hidden border-r border-[#e6e8ec]`}>
              <div className={`shrink-0 border-b border-[#e6e8ec] px-3 py-2.5 ${mobileStage === "message" ? "hidden md:block" : ""}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="relative min-w-[180px] flex-1">
                    <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#98a2b3]" />
                    <input value={searchDraft} onChange={event => setSearchDraft(event.target.value)} placeholder="Search sender, recipient, subject, or message" className="h-9 w-full rounded-xl border border-[#e6e8ec] bg-white pl-9 pr-9 text-xs text-[#2f2b54] outline-none placeholder:text-[#98a2b3] focus:border-[#5e51a8]/50" />
                    {!!searchDraft && <button type="button" onClick={() => setSearchDraft("")} aria-label="Clear search" className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1 text-[#98a2b3] hover:bg-[#f0f2f6] hover:text-[#475569]"><X size={13} /></button>}
                  </label>
                  <button type="button" onClick={() => setFiltersOpen(open => !open)} aria-expanded={filtersOpen} className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition ${filtersOpen || unreadOnly || engagement || dateFrom || dateTo || sort !== "newest" ? "border-[#5e51a8]/30 bg-[#f7f3ff] text-[#5e51a8]" : "border-[#e6e8ec] bg-white text-[#64748b] hover:bg-[#fafbfc]"}`}>
                    <FilterIcon size={13} /> Filters
                    {(unreadOnly || engagement || dateFrom || dateTo || sort !== "newest") && <span className="h-1.5 w-1.5 rounded-full bg-[#bf2d99]" />}
                  </button>
                </div>
                {filtersOpen && <div className="mt-2 grid grid-cols-1 gap-2 rounded-xl bg-[#f8f9fb] p-3 sm:grid-cols-2">
                  <label className="text-[10px] font-semibold text-[#64748b]">Engagement
                    <select value={engagement} disabled={folder === "inbox"} onChange={event => setEngagement(event.target.value as typeof engagement)} className="mt-1 h-9 w-full rounded-lg border border-[#e6e8ec] bg-white px-2 text-xs text-[#2f2b54] outline-none disabled:bg-[#f0f2f6] disabled:text-[#98a2b3]">
                      <option value="">Any activity</option><option value="opened">Opened</option><option value="clicked">Clicked a link</option><option value="not-opened">Not opened</option><option value="not-clicked">No link click</option>
                    </select>
                  </label>
                  <label className="text-[10px] font-semibold text-[#64748b]">From date
                    <input type="date" value={dateFrom} onChange={event => setDateFrom(event.target.value)} className="mt-1 h-9 w-full rounded-lg border border-[#e6e8ec] bg-white px-2 text-xs text-[#2f2b54] outline-none" />
                  </label>
                  <label className="text-[10px] font-semibold text-[#64748b]">To date
                    <input type="date" value={dateTo} min={dateFrom || undefined} onChange={event => setDateTo(event.target.value)} className="mt-1 h-9 w-full rounded-lg border border-[#e6e8ec] bg-white px-2 text-xs text-[#2f2b54] outline-none" />
                  </label>
                  <label className="text-[10px] font-semibold text-[#64748b]">Order
                    <select value={sort} onChange={event => setSort(event.target.value as typeof sort)} className="mt-1 h-9 w-full rounded-lg border border-[#e6e8ec] bg-white px-2 text-xs text-[#2f2b54] outline-none">
                      <option value="newest">Newest first</option><option value="oldest">Oldest first</option>
                    </select>
                  </label>
                  <button type="button" onClick={() => { setUnreadOnly(false); setEngagement(""); setDateFrom(""); setDateTo(""); setSort("newest") }} className="text-left text-[10px] font-bold text-[#5e51a8] hover:text-[#bf2d99] sm:col-span-2">Clear filters</button>
                  <p className="text-[10px] text-[#98a2b3] sm:col-span-2">Open and click indicators are shown for messages sent by this address. Open tracking depends on the recipient's email client loading images.</p>
                </div>}
              </div>
              <div className="min-h-0 flex-1 divide-y divide-[#f0f2f6] overflow-y-auto overscroll-contain">
                {busy ? <p className="p-6 text-center text-xs text-[#64748b]">Loading messages…</p>
                  : messages.length === 0 ? <div className="p-8 text-center"><Mail size={22} className="mx-auto mb-2 text-[#cbd5e1]" /><p className="text-xs text-[#98a2b3]">No messages in this view.</p></div>
                  : messages.map(message => {
                    const unreadCount = message.unreadCount || 0
                    const unread = unreadCount > 0
                    return <button key={message.threadId || message.id} type="button" onClick={() => { void selectThread(message) }} className={`w-full text-left px-3 py-3.5 transition hover:bg-[#fafbfc] ${activeMessage?.threadId === message.threadId ? "bg-[#f7f3ff]" : unread ? "bg-[#fcfaff]" : ""}`}>
                      <div className="flex items-center gap-2"><span className={`flex-1 min-w-0 truncate text-xs ${unread ? "font-extrabold text-[#2f2b54]" : "font-bold text-[#2f2b54]"}`}>{message.direction === "inbound" ? (message.fromName || message.fromAddress) : message.toAddress}</span><span className="shrink-0 text-[9px] text-[#98a2b3]">{message.date ? new Date(message.date).toLocaleDateString() : ""}</span></div>
                      <div className={`mt-1 truncate text-[11px] ${unread ? "font-bold text-[#334155]" : "font-semibold text-[#475569]"}`}>{message.subject || "(no subject)"}</div>
                      <div className="mt-1 flex items-center gap-2 text-[10px] text-[#98a2b3]"><span className="min-w-0 flex-1 truncate">{message.source !== "inbox" ? message.source : message.text || ""}</span><span className="shrink-0">{message.threadMessageCount} {message.threadMessageCount === 1 ? "message" : "messages"}</span></div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        {unread && <span className="inline-flex items-center gap-1 rounded-full bg-[#f7f3ff] px-2 py-0.5 text-[9px] font-extrabold text-[#5e51a8]"><span className="h-1.5 w-1.5 rounded-full bg-[#bf2d99]" /> Unread{unreadCount > 1 ? ` · ${unreadCount}` : ""}</span>}
                        {message.direction === "inbound" ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-pink-50 px-2 py-0.5 text-[9px] font-bold text-[#bf2d99]"><InboxIcon size={10} /> Received</span>
                        ) : (
                          <>
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#f2eeff] px-2 py-0.5 text-[9px] font-bold text-[#5e51a8]"><Send size={10} /> Sent</span>
                            {message.status === "sent" && <span title={message.firstOpenAt ? `Opened ${new Date(message.firstOpenAt).toLocaleString()}` : message.trackingEnabled ? "No open detected; the recipient's email client may block images" : "Open tracking is unavailable for this message"} className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-semibold ${message.firstOpenAt ? "bg-emerald-50 text-emerald-700" : "bg-[#f0f2f6] text-[#64748b]"}`}><Eye size={10} />{message.firstOpenAt ? "Opened" : message.trackingEnabled ? "No open detected" : "Open tracking unavailable"}</span>}
                            {message.trackingEnabled && <span title={message.firstClickAt ? `First link click ${new Date(message.firstClickAt).toLocaleString()}` : "No link click detected"} className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-semibold ${message.clickCount > 0 ? "bg-pink-50 text-[#bf2d99]" : "bg-[#f0f2f6] text-[#64748b]"}`}><MousePointerClick size={10} />{message.clickCount} {message.clickCount === 1 ? "click" : "clicks"}</span>}
                          </>
                        )}
                      </div>
                    </button>
                  })}
              </div>
              <div className="shrink-0 px-3 py-2 border-t border-[#e6e8ec] flex items-center justify-between text-[10px] text-[#98a2b3]">
                <span>{total ? `${skip + 1}–${Math.min(skip + pageSize, total)} of ${total} conversations` : "0 conversations"}</span>
                <div className="flex gap-1"><button type="button" disabled={skip === 0 || busy} onClick={() => setSkip(Math.max(0, skip - pageSize))} className="px-2 py-1 rounded disabled:opacity-30 hover:bg-[#f0f2f6]">Prev</button><button type="button" disabled={skip + pageSize >= total || busy} onClick={() => setSkip(skip + pageSize)} className="px-2 py-1 rounded disabled:opacity-30 hover:bg-[#f0f2f6]">Next</button></div>
              </div>
            </div>

            {activeMessage && <section className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
              <div className="shrink-0 border-b border-[#e6e8ec] bg-white px-3 py-3 md:px-4">
                <div className="flex min-w-0 flex-col items-start gap-2.5">
                  <button type="button" onClick={() => { setActiveMessage(null); setActiveThreadMessages([]); setThreadLoading(false); setReplyBody(""); setReplyAttachments([]); setMobileStage("messages") }} aria-label="Back to conversations" title="Back to conversations" className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full pr-2 text-[11px] font-bold text-[#5e51a8] transition hover:bg-[#f7f3ff]">
                    <ArrowLeft size={15} /> Back to conversations
                  </button>
                  <div className="w-full min-w-0">
                    <h2 className="break-words text-sm font-bold leading-snug text-[#2f2b54] sm:text-base">{activeMessage.subject || "(no subject)"}</h2>
                    <div className="mt-1 flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-[10px] text-[#64748b] sm:text-[11px]">
                      <span className="shrink-0 font-semibold text-[#98a2b3]">Conversation with</span>
                      <span className="break-all font-medium text-[#475569]">{activeMessage.contactEmail || activeMessage.fromAddress}</span>
                    </div>
                    <div className="mt-1 text-[10px] text-[#98a2b3]">{activeThreadMessages.length || activeMessage.threadMessageCount} messages</div>
                  </div>
                </div>
              </div>
              <div ref={companyThreadScrollRef} className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain bg-[#f8f9fb] p-3 sm:p-4">
                {threadLoading ? <div className="grid min-h-[220px] place-items-center text-xs text-[#64748b]">Loading conversation…</div>
                  : activeThreadMessages.map((message, index) => <article key={message.id} className="overflow-hidden rounded-2xl border border-[#e6e8ec] bg-white shadow-sm">
                    <div ref={index === activeThreadMessages.length - 1 ? latestCompanyMessageRef : undefined} className="border-b border-[#f0f2f6] px-4 py-3">
                      <div className="flex flex-wrap items-center justify-between gap-2"><div className="flex items-center gap-2"><span className={`rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide ${message.direction === "outbound" ? "bg-[#f2eeff] text-[#5e51a8]" : "bg-pink-50 text-[#bf2d99]"}`}>{message.direction === "outbound" ? "Sent" : "Received"}</span><span className="text-[10px] text-[#98a2b3]">{message.date ? new Date(message.date).toLocaleString() : ""}</span></div><span className="text-[9px] capitalize text-[#98a2b3]">{message.status}</span></div>
                      <div className="mt-2 break-all text-[10px] leading-5 text-[#64748b]">From <strong className="text-[#2f2b54]">{message.fromName ? `${message.fromName} <${message.fromAddress}>` : message.fromAddress}</strong><br />To <strong className="text-[#2f2b54]">{message.toAddress}</strong></div>
                      {message.direction === "outbound" && message.status === "sent" && <div className="mt-2 flex flex-wrap gap-2">
                        <span className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[9px] font-semibold ${message.firstOpenAt ? "bg-emerald-50 text-emerald-700" : "bg-[#f0f2f6] text-[#64748b]"}`} title={message.firstOpenAt ? `Opened ${new Date(message.firstOpenAt).toLocaleString()}` : "No open detected; the recipient may block images"}><Eye size={10} /> {message.trackingEnabled ? (message.firstOpenAt ? "Opened" : "No open") : "Open tracking unavailable"}</span>
                        {message.trackingEnabled && <span className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[9px] font-semibold ${message.clickCount ? "bg-pink-50 text-[#bf2d99]" : "bg-[#f0f2f6] text-[#64748b]"}`}><MousePointerClick size={10} /> {message.clickCount} {message.clickCount === 1 ? "click" : "clicks"}</span>}
                      </div>}
                    </div>
                    <div className="px-4 py-4">{message.html ? <iframe title={`Email content from ${message.fromAddress}`} sandbox="allow-popups allow-popups-to-escape-sandbox" srcDoc={prepareEmailHtmlForExternalLinks(message.html)} className="min-h-[220px] w-full border-0" /> : <pre className="whitespace-pre-wrap break-words font-sans text-sm leading-relaxed text-[#334155]">{message.text || "(empty message)"}</pre>}</div>
                    {!!message.clicks?.length && <div className="border-t border-[#f0f2f6] px-4 py-3"><div className="mb-2 text-[9px] font-bold uppercase tracking-wide text-[#bf2d99]">Clicked links</div><div className="space-y-1.5">{message.clicks.slice().reverse().slice(0, 5).map((click, index) => <div key={`${click.at}-${index}`} className="flex min-w-0 justify-between gap-3 text-[9px]"><span className="min-w-0 break-all text-[#475569]">{click.url}</span><span className="shrink-0 text-[#98a2b3]">{new Date(click.at).toLocaleString()}</span></div>)}</div></div>}
                    {!!message.attachments?.length && <div className="border-t border-[#e6e8ec] px-4 py-3"><div className="mb-2 text-[9px] font-bold uppercase tracking-wide text-[#98a2b3]">Attachments</div><div className="flex flex-wrap gap-2">{message.attachments.map((attachment, index) => <button key={`${attachment.filename}-${index}`} type="button" disabled={!attachment.downloadable} onClick={() => downloadAttachment(message, index)} className="inline-flex max-w-full items-center gap-1.5 rounded-xl border border-[#e6e8ec] px-3 py-2 text-[10px] font-semibold text-[#5e51a8] disabled:opacity-40"><span className="truncate">{attachment.filename}</span><span className="shrink-0 text-[#98a2b3]">{attachment.size ? `${Math.ceil(attachment.size / 1024)} KB` : ""}</span></button>)}</div></div>}
                    {message.status === "failed" && <p className="border-t border-red-100 bg-red-50 px-4 py-2 text-xs text-red-600">{message.error || "Message failed to send."}</p>}
                  </article>)}
                {!threadLoading && latestReplyMessage && !isNoReply && current?.isActive && <section className="mt-2">
                  <div className="mb-3 flex min-w-0 items-center gap-2 px-1">
                    <Send size={14} className="shrink-0 text-[#5e51a8]" />
                    <h2 className="min-w-0 truncate text-sm font-bold text-[#2f2b54]">
                      Reply to <span className="font-mono font-normal text-[#98a2b3]">{latestReplyRecipient}</span>
                    </h2>
                  </div>
                  <form ref={replyFormRef} onSubmit={submitReply} className="rounded-2xl border border-[#e6e8ec] bg-white p-5">
                    {emailForms.length > 0 && <div className="mb-3 flex gap-2"><select value={replyFormId} onChange={event => setReplyFormId(event.target.value)} className="h-8 rounded-lg border border-[#e6e8ec] px-2 text-[10px]"><option value="">Choose a form</option>{emailForms.filter(form => form.isActive).map(form => <option key={form.id} value={form.id}>{form.name}</option>)}</select><button type="button" disabled={!replyFormId} onClick={() => insertAdminFormVariable("reply")} className="h-8 rounded-lg border border-[#ded6ed] px-3 text-[10px] font-bold text-[#5e51a8] disabled:opacity-40">Insert form link</button></div>}
                    {replyAttachments.length > 0 && <div className="mb-3 flex flex-wrap gap-2">
                      {replyAttachments.map((attachment, index) => <div key={`${attachment.filename}-${index}`} className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-[#e6e8ec] bg-[#f0f2f6] py-1 pl-2.5 pr-1 text-xs">
                        <Paperclip size={12} className="shrink-0 text-[#6f6aa1]" />
                        <span className="max-w-[180px] truncate font-semibold text-[#2f2b54]">{attachment.filename}</span>
                        <span className="shrink-0 tabular-nums text-[#98a2b3]">{Math.ceil(attachment.size / 1024)} KB</span>
                        <button type="button" onClick={() => setReplyAttachments(items => items.filter((_, itemIndex) => itemIndex !== index))} aria-label={`Remove ${attachment.filename}`} className="flex h-5 w-5 items-center justify-center rounded-full text-[#64748b] hover:bg-white"><X size={11} /></button>
                      </div>)}
                    </div>}
                    {replyComposerMode === "rich" ? (
                      <SimpleEmailEditor value={replyBody} subject={latestReplySubject} onChange={setReplyBody} />
                    ) : (
                      <textarea
                        value={replyText}
                        onChange={event => setReplyText(event.target.value)}
                        rows={5}
                        placeholder="Type your reply…"
                        disabled={replySending}
                        className="w-full resize-none rounded-xl border border-[#e6e8ec] bg-white px-4 py-3 text-sm focus:border-[#2f2b54]/40 focus:outline-none disabled:bg-[#f8f9fb] disabled:text-[#98a2b3]"
                        onKeyDown={event => {
                          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                            event.preventDefault()
                            replyFormRef.current?.requestSubmit()
                          }
                        }}
                      />
                    )}
                    <div className="mt-3 flex items-center gap-1.5">
                      <button type="button" onClick={() => setReplyComposerMode(mode => mode === "rich" ? "text" : "rich")} className={`inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-bold transition ${replyComposerMode === "rich" ? "bg-[#2f2b54] text-white" : "text-[#64748b] hover:bg-[#f0f2f6]"}`} title={replyComposerMode === "rich" ? "Switch to plain text" : "Switch to rich editor"}>
                        <Type size={13} /><span className="hidden sm:inline">Format</span>
                      </button>
                      <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-bold text-[#64748b] hover:bg-[#f0f2f6]">
                        <Paperclip size={13} /><span className="hidden sm:inline">Attach</span>
                        <input type="file" multiple className="hidden" onChange={event => { void addReplyAttachments(event.target.files); event.currentTarget.value = "" }} />
                      </label>
                      {replyComposerMode === "text" && <button type="button" onClick={() => setReplyPreviewOpen(true)} disabled={!replyText.trim()} className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-bold text-[#5e51a8] transition hover:bg-[#f7f3ff] disabled:cursor-not-allowed disabled:opacity-40" title={replyText.trim() ? "Preview your reply" : "Write a reply to preview it"}>
                        <Eye size={13} /><span className="hidden sm:inline">Preview</span>
                      </button>}
                      <span className="flex-1" />
                      <button type="submit" disabled={replySending || threadLoading || !replyContentText} className="gradient-brand flex h-9 items-center gap-2 rounded-full px-5 text-sm font-bold text-white shadow-sm shadow-fuchsia-500/20 transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50">
                        <Send size={14} />{replySending ? "Sending…" : "Send"}
                      </button>
                    </div>
                  </form>
                </section>}
              </div>
            </section>}
          </div>
        </div>
      </div>
      {composeOpen && <ModalShell
        icon={<span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-[#f7f3ff] text-[#5e51a8]"><Mail size={15} /></span>}
        title={replyToId ? "Reply" : "New email"}
        subtitle={current?.address || "Company email"}
        className="h-[95dvh] max-h-[95dvh] sm:h-[min(90vh,900px)] sm:max-h-[90vh]"
        onClose={() => setComposeOpen(false)}
      >
            <form onSubmit={submitMessage} className="min-h-0 flex-1 overflow-y-auto p-4 flex flex-col gap-3">
              <div className="rounded-xl border border-[#e6e8ec] bg-white px-3 py-2.5 focus-within:border-[#5e51a8]/50">
                <div className="flex min-w-0 items-start gap-3">
                  <span className="pt-1 text-xs font-bold text-[#64748b]">To</span>
                  <div className="flex min-h-7 min-w-0 flex-1 flex-wrap items-center gap-2">
                    {to ? (
                      <span className="inline-flex max-w-full items-center gap-2 rounded-full border border-[#ddd5f0] bg-[#f7f3ff] py-1 pl-2.5 pr-1.5 text-[11px] font-semibold text-[#4c4277]">
                        <span className="max-w-[min(56vw,360px)] truncate">{to}</span>
                        {toSource && <span className="hidden shrink-0 rounded-full bg-white/80 px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-wide text-[#8b81aa] sm:inline">{toSource}</span>}
                        <button type="button" onClick={removeRecipient} aria-label="Remove recipient" title="Remove recipient" className="grid h-5 w-5 shrink-0 place-items-center rounded-full text-[#83799e] transition hover:bg-white hover:text-[#bf2d99]"><X size={12} /></button>
                      </span>
                    ) : (
                      <input
                        type="text"
                        inputMode="email"
                        autoComplete="email"
                        value={recipientDraft}
                        onChange={event => { setRecipientDraft(event.target.value); setRecipientError("") }}
                        onKeyDown={event => {
                          if (event.key === "Enter" || event.key === "," || event.key === ";") {
                            event.preventDefault()
                            commitRecipient()
                          }
                        }}
                        placeholder="Type an email and press Enter"
                        aria-label="Type a recipient email address"
                        className="h-7 min-w-[180px] flex-1 bg-transparent text-sm text-[#2f2b54] outline-none placeholder:text-[#a4a0af]"
                      />
                    )}
                  </div>
                </div>

                {!to && <div className="mt-2 border-t border-[#f0edf5] pt-2.5">
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <span className="text-[10px] font-bold text-[#514777]">Choose a WeCollably™ account</span>
                    <span className="text-[9px] text-[#98a2b3]">One recipient per email</span>
                  </div>
                  <label className="relative block">
                    <Search size={13} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#98a2b3]" />
                    <input
                      value={accountSearch}
                      onChange={event => setAccountSearch(event.target.value)}
                      placeholder="Search by name or email…"
                      aria-label="Search WeCollably™ accounts by name or email"
                      autoComplete="off"
                      className="h-9 w-full rounded-lg border border-[#e6e8ec] bg-[#fcfbff] pl-9 pr-3 text-xs text-[#2f2b54] outline-none placeholder:text-[#a4a0af] focus:border-[#5e51a8]/50 focus:bg-white"
                    />
                  </label>
                  {accountSearch.trim().length >= 2 && <div className="mt-1.5 max-h-48 overflow-y-auto rounded-xl border border-[#e6e8ec] bg-white shadow-sm" aria-label="Matching WeCollably™ account email addresses">
                    {accountSearchLoading ? <div className="px-3 py-3 text-center text-[10px] text-[#98a2b3]">Searching accounts…</div>
                      : accountMatches.length === 0 ? <div className="px-3 py-3 text-center text-[10px] text-[#98a2b3]">No matching accounts found.</div>
                      : accountMatches.map(account => (
                        <div key={account.id} className="border-b border-[#f1eef5] p-2.5 last:border-b-0">
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[#f2eeff] text-[10px] font-bold text-[#5e51a8]">{(account.name || account.email || "?").trim().slice(0, 1).toUpperCase()}</span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[11px] font-bold text-[#2f2b54]">{account.name}</span>
                              <span className="block text-[9px] capitalize text-[#98a2b3]">{account.role} · {account.plan}</span>
                            </span>
                          </div>
                          <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
                            {account.platformEmail && <button type="button" aria-label={`Use ${account.platformEmail} WeCollably™ address`} onClick={() => commitRecipient(account.platformEmail || "", "WeCollably™ address")} className="flex min-w-0 items-center gap-2 rounded-lg border border-[#e9e3f5] bg-[#faf8ff] px-2.5 py-2 text-left transition hover:border-[#cfc5f4] hover:bg-[#f4efff]">
                              <Mail size={12} className="shrink-0 text-[#725aa5]" />
                              <span className="min-w-0 flex-1 truncate text-[10px] font-semibold text-[#4c4277]">{account.platformEmail}</span>
                              <span className="shrink-0 text-[8px] font-bold uppercase tracking-wide text-[#8b81aa]">WeCollably™</span>
                            </button>}
                            {account.email && <button type="button" aria-label={`Use ${account.email} account email`} onClick={() => commitRecipient(account.email, "Account email")} className="flex min-w-0 items-center gap-2 rounded-lg border border-[#e6e8ec] bg-white px-2.5 py-2 text-left transition hover:border-[#cfc5f4] hover:bg-[#fcfbff]">
                              <Mail size={12} className="shrink-0 text-[#8b849f]" />
                              <span className="min-w-0 flex-1 truncate text-[10px] font-semibold text-[#475569]">{account.email}</span>
                              <span className="shrink-0 text-[8px] font-bold uppercase tracking-wide text-[#98a2b3]">Account</span>
                            </button>}
                          </div>
                        </div>
                      ))}
                  </div>}
                  {recipientError && <p className="mt-1.5 text-[10px] font-semibold text-red-600">{recipientError}</p>}
                </div>}
                {to && recipientError && <p className="mt-1.5 pl-7 text-[10px] font-semibold text-red-600">{recipientError}</p>}
              </div>
              <input required value={subject} onChange={e => setSubject(e.target.value)} placeholder="Subject" className="h-10 px-3 rounded-xl border border-[#e6e8ec] text-sm outline-none" />
              <div className="overflow-hidden rounded-xl border border-[#e6e8ec] bg-white">
                {emailForms.length > 0 && <div className="flex gap-2"><select value={composeFormId} onChange={event => setComposeFormId(event.target.value)} className="h-8 rounded-lg border border-[#e6e8ec] px-2 text-[10px]"><option value="">Choose a form</option>{emailForms.filter(form => form.isActive).map(form => <option key={form.id} value={form.id}>{form.name}</option>)}</select><button type="button" disabled={!composeFormId} onClick={() => insertAdminFormVariable("compose")} className="h-8 rounded-lg border border-[#ded6ed] px-3 text-[10px] font-bold text-[#5e51a8] disabled:opacity-40">Insert form link</button></div>}
                <SimpleEmailEditor value={body} onChange={setBody} subject={subject} />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full border border-[#e6e8ec] text-[11px] font-bold text-[#64748b] cursor-pointer hover:bg-[#fafbfc]">
                  <Plus size={12} /> Attach files
                  <input type="file" multiple className="hidden" onChange={e => { void addAttachments(e.target.files); e.currentTarget.value = "" }} />
                </label>
                <span className="text-[10px] text-[#98a2b3]">Up to 5 files · 10 MB total</span>
                {attachments.map((attachment, index) => <button key={`${attachment.filename}-${index}`} type="button" onClick={() => setAttachments(current => current.filter((_, i) => i !== index))} className="max-w-full truncate px-2.5 py-1 rounded-full bg-[#f7f3ff] text-[10px] font-semibold text-[#5e51a8]">{attachment.filename} ×</button>)}
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[10px] text-[#98a2b3]">Format the message or switch to raw HTML in the editor.</span>
                <button disabled={sending} type="submit" className="inline-flex items-center gap-2 h-10 px-5 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white text-xs font-bold disabled:opacity-50">{sending ? <RefreshCw size={13} className="animate-spin" /> : <Send size={13} />} Send</button>
              </div>
            </form>
      </ModalShell>}
      <EmailHtmlPreview open={replyPreviewOpen} onClose={() => setReplyPreviewOpen(false)} html={plainTextToEmailHtml(replyText)} subject={latestReplySubject} title="Reply preview" />
    </section>
  )
}

function SenderSettingsTab({ mailboxes, domain, onReload, onError, onSuccess, onDelete }: {
  mailboxes: AdminEmailMailbox[]
  domain: string
  onReload: () => Promise<void>
  onError: (msg: string) => void
  onSuccess: (msg: string) => void
  onDelete: (mailbox: AdminEmailMailbox) => Promise<void>
}) {
  const [localPart, setLocalPart] = useState("")
  const [displayName, setDisplayName] = useState("WeCollably™")
  const [saving, setSaving] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)

  async function createAddress(event: React.FormEvent) {
    event.preventDefault()
    setSaving(true)
    try {
      await createAdminEmailMailbox({ localPart: localPart.trim().toLowerCase(), displayName: displayName.trim() })
      setLocalPart("")
      setDisplayName("WeCollably™")
      await onReload()
      onSuccess("Sender address created")
    } catch (error: any) {
      onError(error?.message || "Failed to create sender address")
    } finally {
      setSaving(false)
    }
  }

  async function toggleAddress(mailbox: AdminEmailMailbox) {
    if (mailbox.protected) return
    setBusyId(mailbox.id)
    try {
      if (mailbox.isActive) await archiveAdminEmailMailbox(mailbox.id)
      else await restoreAdminEmailMailbox(mailbox.id)
      await onReload()
      onSuccess(mailbox.isActive ? "Sender archived" : "Sender restored")
    } catch (error: any) {
      onError(error?.message || "Failed to update sender address")
    } finally {
      setBusyId(null)
    }
  }

  async function deleteAddress(mailbox: AdminEmailMailbox) {
    setBusyId(mailbox.id)
    try {
      await onDelete(mailbox)
    } finally {
      setBusyId(null)
    }
  }

  return (
    <section className="rounded-3xl border border-[#e6e8ec] bg-white p-4 sm:p-6 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-5">
        <div>
          <h2 className="text-base font-bold text-[#2f2b54] flex items-center gap-2"><Settings2 size={17} className="text-[#5e51a8]" /> Sender addresses</h2>
          <p className="mt-1 text-[11px] text-[#64748b]">Create and manage the WeCollably™ addresses available in Inbox, broadcasts, and automations.</p>
        </div>
        <span className="rounded-full bg-[#f7f3ff] px-3 py-1.5 text-[10px] font-bold text-[#5e51a8]">@{domain || "domain not configured"}</span>
      </div>

      <form onSubmit={createAddress} className="grid gap-3 rounded-2xl border border-[#eceaf5] bg-[#faf9ff] p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end sm:p-4">
        <label className="min-w-0">
          <span className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-[#64748b]">Email alias</span>
          <div className="flex h-10 min-w-0 items-center rounded-xl border border-[#e6e8ec] bg-white px-3 focus-within:border-[#8b7bd1]">
            <input required value={localPart} onChange={event => setLocalPart(event.target.value)} placeholder="team" autoCapitalize="none" autoComplete="off" className="min-w-0 flex-1 text-sm text-[#2f2b54] outline-none" />
            <span className="shrink-0 text-xs text-[#98a2b3]">@{domain || "…"}</span>
          </div>
        </label>
        <label className="min-w-0">
          <span className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-[#64748b]">Display name</span>
          <input value={displayName} onChange={event => setDisplayName(event.target.value)} placeholder="WeCollably™ Team" className="h-10 w-full rounded-xl border border-[#e6e8ec] bg-white px-3 text-sm text-[#2f2b54] outline-none focus:border-[#8b7bd1]" />
        </label>
        <button type="submit" disabled={saving || !domain} className="inline-flex h-10 items-center justify-center gap-1.5 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] px-4 text-xs font-bold text-white transition hover:opacity-90 disabled:opacity-50">
          {saving ? <RefreshCw size={13} className="animate-spin" /> : <Plus size={13} />} Create address
        </button>
      </form>
      <p className="mt-2 text-[10px] text-[#98a2b3]">Example: <strong>team@{domain || "wecollably.com"}</strong>. The protected noreply address stays available for marketing sends and is send-only here.</p>
      <p className="mt-1 text-[10px] text-[#98a2b3]">Archive an address to stop using it while keeping its history. Only archived addresses with no message or marketing history can be permanently deleted.</p>

      <div className="mt-5 overflow-hidden rounded-2xl border border-[#e6e8ec] divide-y divide-[#f0f2f6]">
        {mailboxes.map(mailbox => (
          <div key={mailbox.id} className="flex flex-wrap items-center gap-3 px-3 py-3 sm:px-4">
            <div className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${mailbox.protected ? "bg-slate-100 text-slate-500" : "bg-[#f7f3ff] text-[#5e51a8]"}`}><Mail size={15} /></div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="truncate text-xs font-bold text-[#2f2b54]">{mailbox.address}</span>
                {mailbox.protected && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-slate-500">Protected · send only</span>}
                {!mailbox.isActive && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-amber-700">Archived</span>}
              </div>
              <p className="mt-0.5 truncate text-[10px] text-[#64748b]">{mailbox.displayName || "WeCollably™"} · {mailbox.protected ? "No inbox or direct replies" : "Inbox and replies enabled"}</p>
            </div>
            {!mailbox.protected && <div className="flex shrink-0 items-center gap-1.5">
              <button type="button" disabled={busyId === mailbox.id} onClick={() => void toggleAddress(mailbox)} className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[#e6e8ec] px-3 text-[10px] font-bold text-[#64748b] transition hover:border-[#5e51a8]/30 hover:text-[#5e51a8] disabled:opacity-50">
                {busyId === mailbox.id ? <RefreshCw size={12} className="animate-spin" /> : mailbox.isActive ? <Archive size={12} /> : <RotateCcw size={12} />}
                {mailbox.isActive ? "Archive" : "Restore"}
              </button>
              {!mailbox.isActive && <button type="button" disabled={busyId === mailbox.id} onClick={() => void deleteAddress(mailbox)} title="Permanently delete this unused address" className="inline-flex h-8 items-center gap-1.5 rounded-full border border-red-200 px-3 text-[10px] font-bold text-red-600 transition hover:bg-red-50 disabled:opacity-50">
                {busyId === mailbox.id ? <RefreshCw size={12} className="animate-spin" /> : <Trash2 size={12} />} Delete
              </button>}
            </div>}
          </div>
        ))}
        {mailboxes.length === 0 && <p className="px-4 py-8 text-center text-xs text-[#98a2b3]">No sender addresses available.</p>}
      </div>
    </section>
  )
}

// ============================================================
// TEMPLATES TAB
// ============================================================
function TemplatesTab({ templates, loading, onNew, onEdit, onDelete }: {
  templates: MarketingTemplate[]
  loading: boolean
  onNew: () => void
  onEdit: (t: MarketingTemplate) => void
  onDelete: (id: string, name?: string) => void
}) {
  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <p className="text-sm text-[#64748b]">{templates.length} template{templates.length === 1 ? "" : "s"} — reuse across broadcasts and triggers.</p>
        <button
          onClick={onNew}
          className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white text-xs font-bold hover:opacity-90 transition"
        >
          <Plus size={13} /> New template
        </button>
      </div>
      {loading && templates.length === 0 ? (
        <p className="text-sm text-[#64748b] py-10 text-center">Loading…</p>
      ) : templates.length === 0 ? (
        <div className="border-2 border-dashed border-[#e6e8ec] rounded-3xl p-10 text-center">
          <FileCode size={28} className="text-[#98a2b3] mx-auto mb-2" />
          <p className="text-sm text-[#64748b]">No templates yet. Create one to reuse in broadcasts or triggers.</p>
        </div>
      ) : (
        <ul className="rounded-2xl border border-[#e6e8ec] bg-white divide-y divide-[#f0f2f6]">
          {templates.map(t => (
            <li key={t.id} className="px-4 py-3 flex items-center gap-3 flex-wrap">
              <div className="flex-1 min-w-0">
                <div className="text-sm font-bold text-[#2f2b54] truncate">{t.name}</div>
                <div className="text-[11px] text-[#64748b] truncate">{t.subject}</div>
              </div>
              <button onClick={() => onEdit(t)} className="inline-flex items-center gap-1 text-[11px] font-bold text-[#5e51a8] hover:text-[#bf2d99]">
                <Edit3 size={11} /> Edit
              </button>
              <button onClick={() => onDelete(t.id, t.name)} className="inline-flex items-center gap-1 text-[11px] font-bold text-red-600 hover:opacity-80">
                <Trash2 size={11} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

// ============================================================
// TEMPLATE MODAL
// ============================================================
function TemplateModal({ template, onClose, onSaved, onError }: {
  template: MarketingTemplate | null
  onClose: () => void
  onSaved: () => void
  onError: (msg: string) => void
}) {
  const [name, setName] = useState(template?.name || "")
  const [subject, setSubject] = useState(template?.subject || "")
  const [html, setHtml] = useState(template?.html || "")
  const [saving, setSaving] = useState(false)
  const [aiOpen, setAiOpen] = useState(false)
  const [showPreview, setShowPreview] = useState(false)
  const canPreview = !!(subject.trim() || html.trim())

  async function save() {
    if (!name.trim() || !subject.trim() || !html.trim()) {
      onError("Name, subject and body are required.")
      return
    }
    setSaving(true)
    try {
      if (template) await updateMarketingTemplate(template.id, { name, subject, html })
      else await createMarketingTemplate({ name, subject, html })
      onSaved()
    } catch (e: any) {
      onError(e?.message || "Save failed")
      setSaving(false)
    }
  }

  return (
    <Portal>
      <div className="fixed inset-0 z-[1000] bg-black/40 sm:backdrop-blur-sm flex items-center justify-center p-0 sm:p-4" onClick={(e) => { if (e.target === e.currentTarget && !saving) onClose() }}>
        <div className="w-full max-w-3xl h-full sm:h-auto sm:max-h-[90vh] flex flex-col rounded-none sm:rounded-3xl bg-white shadow-2xl overflow-hidden">
          <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-[#e6e8ec]">
            <h2 className="text-base font-bold text-[#2f2b54]">{template ? "Edit template" : "New template"}</h2>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowPreview((v) => !v)}
                disabled={saving || !canPreview}
                title={canPreview ? "Toggle final email preview" : "Type a subject or body to preview"}
                className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-full text-xs font-bold transition disabled:opacity-40 disabled:cursor-not-allowed ${
                  showPreview
                    ? "bg-[#f7f3ff] text-[#5e51a8] border border-[#5e51a8]/40"
                    : "bg-white text-[#5e51a8] border border-[#e6e8ec] hover:border-[#5e51a8]/40"
                }`}
              >
                <Eye size={12} /> {showPreview ? "Hide preview" : "Preview"}
              </button>
              <button
                type="button"
                onClick={() => setAiOpen(true)}
                disabled={saving}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-full bg-gradient-to-r from-[#bf2d99] to-[#5e51a8] text-white text-xs font-bold hover:opacity-90 transition disabled:opacity-50"
                title="Generate with AI"
              >
                <Sparkles size={12} /> AI
              </button>
              <button onClick={onClose} disabled={saving} className="w-9 h-9 rounded-full hover:bg-[#f0f2f6] flex items-center justify-center text-[#64748b] disabled:opacity-50">
                <X size={18} />
              </button>
            </div>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-5 flex flex-col gap-4 [&>*]:shrink-0">
            <Field label="Internal name">
              <input value={name} onChange={(e) => setName(e.target.value)} className={inputCls(false)} placeholder="e.g. Welcome onboarding v2" />
            </Field>
            <Field label="Email subject">
              <input value={subject} onChange={(e) => setSubject(e.target.value)} className={inputCls(false)} placeholder="Default subject line" />
            </Field>
            <Field label="Body">
              <SimpleEmailEditor value={html} subject={subject} onChange={setHtml} />
            </Field>
            <p className="text-[11px] text-[#98a2b3]">
              Placeholders supported per recipient: <code>{"{{firstName}}"}</code>, <code>{"{{plan}}"}</code>, <code>{"{{platformName}}"}</code>. Empty ones are stripped (no "Hi ,").
            </p>
            {/* Preview do email final (com footer de unsub + placeholders preenchidos
                com valores sample) — controlado pelo toggle "Preview" no header. */}
            {showPreview && canPreview && (
              <EmailPreview
                subject={previewFill(subject)}
                html={withSampleFooter(previewFill(html))}
                title="Final email preview (sample recipient)"
              />
            )}
          </div>
          <div className="shrink-0 border-t border-[#e6e8ec] px-5 py-3 flex items-center gap-2 bg-[#fafbfc]">
            <button onClick={onClose} disabled={saving} className="px-4 h-10 rounded-full text-sm font-semibold text-[#64748b] hover:bg-[#f0f2f6] transition disabled:opacity-50">Cancel</button>
            <div className="flex-1" />
            <button onClick={save} disabled={saving} className="inline-flex items-center gap-2 px-5 h-10 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white text-sm font-bold hover:opacity-90 transition disabled:opacity-50">
              {saving ? <><RefreshCw size={14} className="animate-spin" /> Saving…</> : "Save"}
            </button>
          </div>
        </div>
      </div>

      {aiOpen && (
        <AiPromptModal
          onClose={() => setAiOpen(false)}
          onGenerated={(t) => {
            setName(t.name)
            setSubject(t.subject)
            setHtml(t.html)
            setAiOpen(false)
          }}
          onError={onError}
        />
      )}
    </Portal>
  )
}

// ============================================================
// AI PROMPT MODAL — gera via OpenAI, preenche o editor.
// Independente do template modal pra deixar a UX simples.
// ============================================================
function AiPromptModal({ onClose, onGenerated, onError }: {
  onClose: () => void
  onGenerated: (t: { name: string; subject: string; html: string }) => void
  onError: (msg: string) => void
}) {
  const [prompt, setPrompt] = useState("")
  const [tone, setTone] = useState<"friendly" | "professional" | "playful" | "warm" | "urgent" | "casual" | "">("")
  const [length, setLength] = useState<"tiny" | "short" | "medium" | "long" | "">("")
  const [language, setLanguage] = useState<"en" | "pt" | "es" | "">("")
  const [busy, setBusy] = useState(false)

  async function generate() {
    if (prompt.trim().length < 5) {
      onError("Describe what the email should be about (min 5 chars).")
      return
    }
    setBusy(true)
    try {
      const r = await aiGenerateMarketingTemplate({
        prompt: prompt.trim(),
        tone:     (tone || undefined) as any,
        length:   (length || undefined) as any,
        language: (language || undefined) as any,
      })
      onGenerated(r)
    } catch (e: any) {
      onError(e?.message || "AI failed")
      setBusy(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-[1010] bg-black/40 sm:backdrop-blur-sm flex items-center justify-center p-0 sm:p-4"
      onClick={(e) => { if (e.target === e.currentTarget && !busy) onClose() }}
    >
      <div className="w-full h-full sm:h-auto max-w-xl rounded-none sm:rounded-3xl bg-white shadow-2xl overflow-hidden flex flex-col sm:max-h-[90vh]">
        <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-[#e6e8ec]">
          <h2 className="text-base font-bold text-[#2f2b54] inline-flex items-center gap-2"><Sparkles size={16} className="text-[#bf2d99]" /> Generate with AI</h2>
          <button onClick={onClose} disabled={busy} className="w-9 h-9 rounded-full hover:bg-[#f0f2f6] flex items-center justify-center text-[#64748b] disabled:opacity-50">
            <X size={18} />
          </button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-5 flex flex-col gap-4 [&>*]:shrink-0">
          <Field label="What's this email about?">
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value.slice(0, 800))}
              placeholder="e.g. Announce we just launched a new AI brand-fit recommendation feature. Aimed at Free users to nudge them to Pro."
              rows={4}
              disabled={busy}
              className="w-full rounded-2xl border border-[#e6e8ec] bg-white px-4 py-3 text-sm text-[#2f2b54] placeholder:text-[#98a2b3] focus:outline-none focus:border-[#2f2b54]/40 focus:ring-2 focus:ring-[#2f2b54]/10 transition disabled:opacity-60"
            />
            <div className="text-[10px] text-[#98a2b3] mt-1 text-right">{prompt.length}/800</div>
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <MktSelect
              label="Tone"
              value={tone}
              disabled={busy}
              onChange={(v) => setTone(v as any)}
              options={[
                { value: "",             label: "Auto",         hint: "Let the AI choose" },
                { value: "friendly",     label: "Friendly",     hint: "Warm peer voice" },
                { value: "professional", label: "Professional", hint: "Polished SaaS" },
                { value: "playful",      label: "Playful",      hint: "Light and fun" },
                { value: "warm",         label: "Warm",         hint: "Personal & caring" },
                { value: "urgent",       label: "Urgent",       hint: "Direct, time-sensitive" },
                { value: "casual",       label: "Casual",       hint: "Almost-DM short" },
              ]}
            />
            <MktSelect
              label="Length"
              value={length}
              disabled={busy}
              onChange={(v) => setLength(v as any)}
              options={[
                { value: "",       label: "Auto",   hint: "Let the AI choose" },
                { value: "tiny",   label: "Tiny",   hint: "30–60 words" },
                { value: "short",  label: "Short",  hint: "60–120 words" },
                { value: "medium", label: "Medium", hint: "130–220 words" },
                { value: "long",   label: "Long",   hint: "230–320 words" },
              ]}
            />
            <MktSelect
              label="Language"
              value={language}
              disabled={busy}
              onChange={(v) => setLanguage(v as any)}
              options={[
                { value: "",   label: "Auto",      hint: "Match the prompt" },
                { value: "en", label: "English",   hint: "Whole email in English" },
                { value: "pt", label: "Português", hint: "Em português (BR)" },
                { value: "es", label: "Español",   hint: "En español neutro" },
              ]}
            />
          </div>
        </div>
        <div className="shrink-0 border-t border-[#e6e8ec] px-5 py-3 flex items-center gap-2 bg-[#fafbfc]">
          <button onClick={onClose} disabled={busy} className="px-4 h-10 rounded-full text-sm font-semibold text-[#64748b] hover:bg-[#f0f2f6] transition disabled:opacity-50">Cancel</button>
          <div className="flex-1" />
          <button
            onClick={generate}
            disabled={busy || prompt.trim().length < 5}
            className="inline-flex items-center gap-2 px-5 h-10 rounded-full bg-gradient-to-r from-[#bf2d99] to-[#5e51a8] text-white text-sm font-bold hover:opacity-90 transition disabled:opacity-50"
          >
            {busy ? <><RefreshCw size={14} className="animate-spin" /> Generating…</> : <><Sparkles size={14} /> Generate</>}
          </button>
        </div>
      </div>
    </div>
  )
}

// ============================================================
// CAMPAIGN DETAIL MODAL — métricas + TODAS as sends + clicks
// ============================================================
function CampaignDetailModal({ campaignId, onClose, onError }: {
  campaignId: string
  onClose: () => void
  onError: (msg: string) => void
}) {
  const [data, setData] = useState<MarketingCampaignDetail | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    setLoading(true)
    getMarketingCampaign(campaignId)
      .then((d) => { if (alive) setData(d) })
      .catch((e) => onError(e?.message || "Failed to load"))
      .finally(() => alive && setLoading(false))
    return () => { alive = false }
  }, [campaignId])

  const sent = data?.stats?.sent || 0
  const resendSent = data?.stats?.resendSent ?? sent
  return (
    <Portal>
      <div className="fixed inset-0 z-[1000] bg-black/40 sm:backdrop-blur-sm flex items-center justify-center p-0 sm:p-4" onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
        <div className="w-full max-w-4xl h-full sm:h-auto sm:max-h-[90vh] flex flex-col rounded-none sm:rounded-3xl bg-white shadow-2xl overflow-hidden">
          <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-[#e6e8ec]">
            <div className="min-w-0">
              <h2 className="text-base font-bold text-[#2f2b54] truncate inline-flex items-center gap-2">
                <Megaphone size={16} className="text-[#5e51a8]" /> {data?.name || "Campaign"}
              </h2>
              <p className="text-[11px] text-[#64748b] truncate">{data?.subject}</p>
              {data && (
                <p className="text-[10px] text-[#98a2b3] mt-0.5">
                  {data.deliveryMode === "user_local" ? "User-local" : "Absolute"} delivery
                  {data.sentAt ? ` · sent ${new Date(data.sentAt).toLocaleString()}` : data.scheduledAt ? ` · scheduled ${new Date(data.scheduledAt).toLocaleString()}` : ""}
                </p>
              )}
            </div>
            <button onClick={onClose} className="w-9 h-9 rounded-full hover:bg-[#f0f2f6] flex items-center justify-center text-[#64748b]">
              <X size={18} />
            </button>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-5 flex flex-col gap-4 [&>*]:shrink-0">
            {loading ? (
              <p className="text-sm text-[#64748b]">Loading…</p>
            ) : data ? (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <Metric label="Target deliveries" value={data.stats?.recipients || 0} />
                  <Metric label="Account emails"   value={data.stats?.accountEmailRecipients ?? data.stats?.recipients ?? 0} />
                  <Metric label="WeCollab inbox targets" value={data.stats?.wecollabInboxRecipients ?? 0} accent="purple" />
                  <Metric label="Manually excluded" value={data.excludedUserIds?.length || 0} />
                  <Metric label="Sent"            value={sent} accent="emerald" />
                  <Metric label="Resend sent"     value={resendSent} accent="purple" />
                  <Metric label="Internal sent"   value={data.stats?.internalSent || 0} accent="emerald" />
                  <Metric label="WeCollab inbox sent" value={data.stats?.wecollabInboxSent ?? 0} accent="purple" />
                  <Metric label="Opened"          value={data.stats?.opened || 0} accent="purple" sub={pct(data.stats?.opened, resendSent)} />
                  <Metric label="Clicked"         value={data.stats?.clicked || 0} accent="pink" sub={pct(data.stats?.clicked, sent)} />
                  <Metric label="Bounced"         value={data.stats?.bounced || 0} accent="red" />
                  <Metric label="Failed"          value={data.stats?.failed || 0} />
                  <Metric label="Skipped opt-out" value={data.stats?.skippedOptOut || 0} />
                  <Metric label="Unsubscribed"    value={data.stats?.unsubscribed || 0} accent="amber" />
                </div>

                <EmailPreview subject={data.subject} html={data.html} />

                <DetailMetaGrid items={[
                  { label: "Delivery mode", value: data.deliveryMode === "user_local" ? "User local time" : "Absolute (server time)" },
                  data.scheduledAt
                    ? { label: "Scheduled at", value: new Date(data.scheduledAt).toLocaleString() }
                    : data.scheduledLocalDate
                      ? { label: "Scheduled at", value: `${data.scheduledLocalDate} · ${String(data.scheduledLocalHour ?? 0).padStart(2, "0")}:00 user-local` }
                      : { label: "Scheduled at", value: "—" },
                  { label: "Sent at",     value: data.sentAt ? new Date(data.sentAt).toLocaleString() : "—" },
                  { label: "WeCollab inbox copy", value: data.includeWeCollabInbox ? "included when available" : "not included" },
                  { label: "Created at",  value: new Date(data.createdAt).toLocaleString() },
                  { label: "Plans",       value: (data.filter?.plans?.length ? data.filter.plans.join(", ") : "all") },
                  { label: "Verified only", value: data.filter?.verifiedOnly ? "yes" : "no" },
                  { label: "Min days signup", value: data.filter?.minDaysSinceSignup != null ? String(data.filter.minDaysSinceSignup) : "any" },
                  { label: "Max days signup", value: data.filter?.maxDaysSinceSignup != null ? String(data.filter.maxDaysSinceSignup) : "any" },
                ]} />

                <SendsList load={(opts) => listCampaignSends(campaignId, opts)} />
              </>
            ) : (
              <p className="text-sm text-red-600">Couldn't load campaign details.</p>
            )}
          </div>
        </div>
      </div>
    </Portal>
  )
}

// ============================================================
// TRIGGER DETAIL MODAL — métricas + TODAS as sends + clicks
// ============================================================
function TriggerDetailModal({ triggerId, onClose, onError }: {
  triggerId: string
  onClose: () => void
  onError: (msg: string) => void
}) {
  const [data, setData] = useState<EmailTriggerDetail | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    setLoading(true)
    getEmailTrigger(triggerId)
      .then((d) => { if (alive) setData(d) })
      .catch((e) => onError(e?.message || "Failed to load"))
      .finally(() => alive && setLoading(false))
    return () => { alive = false }
  }, [triggerId])

  const sent = data?.stats?.totalSent || 0
  return (
    <Portal>
      <div className="fixed inset-0 z-[1000] bg-black/40 sm:backdrop-blur-sm flex items-center justify-center p-0 sm:p-4" onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
        <div className="w-full max-w-4xl h-full sm:h-auto sm:max-h-[90vh] flex flex-col rounded-none sm:rounded-3xl bg-white shadow-2xl overflow-hidden">
          <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-[#e6e8ec]">
            <div className="min-w-0">
              <h2 className="text-base font-bold text-[#2f2b54] truncate inline-flex items-center gap-2">
                <AlertCircle size={16} className="text-[#5e51a8]" /> {data?.name || "Trigger"}
              </h2>
              <p className="text-[11px] text-[#64748b] truncate">{data?.subject}</p>
              {data && (
                <p className="text-[10px] text-[#98a2b3] mt-0.5">
                  {conditionLabel(data.condition)}
                  {data.sendAtHour !== null && ` · ${String(data.sendAtHour).padStart(2, "0")}:00 ${data.sendAtMode === "user_local" ? "user local" : "server time"}`}
                  {data.stats?.lastRunAt && ` · last run ${new Date(data.stats.lastRunAt).toLocaleString()}`}
                  {` · ${data.isActive ? "active" : "paused"}`}
                </p>
              )}
            </div>
            <button onClick={onClose} className="w-9 h-9 rounded-full hover:bg-[#f0f2f6] flex items-center justify-center text-[#64748b]">
              <X size={18} />
            </button>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-5 flex flex-col gap-4 [&>*]:shrink-0">
            {loading ? (
              <p className="text-sm text-[#64748b]">Loading…</p>
            ) : data ? (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <Metric label="Sent total"   value={sent} accent="emerald" />
                  <Metric label="Opened"       value={data.stats?.totalOpened || 0} accent="purple" sub={pct(data.stats?.totalOpened, sent)} />
                  <Metric label="Clicked"      value={data.stats?.totalClicked || 0} accent="pink" sub={pct(data.stats?.totalClicked, sent)} />
                  <Metric label="Bounced"      value={data.stats?.totalBounced || 0} accent="red" />
                </div>

                <EmailPreview subject={data.subject} html={data.html} />

                <DetailMetaGrid items={[
                  { label: "Condition",   value: conditionLabel(data.condition) },
                  { label: "Active",      value: data.isActive ? "yes" : "no (paused)" },
                  { label: "Delivery time mode", value: data.sendAtMode === "user_local" ? "User local time" : "Server time" },
                  { label: "Send at hour", value: data.sendAtHour !== null ? `${String(data.sendAtHour).padStart(2, "0")}:00` : "any time" },
                  { label: "Plans",       value: (data.filter?.plans?.length ? data.filter.plans.join(", ") : "all") },
                  { label: "Verified only", value: data.filter?.verifiedOnly ? "yes" : "no" },
                  { label: "Min days signup", value: data.filter?.minDaysSinceSignup != null ? String(data.filter.minDaysSinceSignup) : "any" },
                  { label: "Max days signup", value: data.filter?.maxDaysSinceSignup != null ? String(data.filter.maxDaysSinceSignup) : "any" },
                  { label: "Last run",    value: data.stats?.lastRunAt ? new Date(data.stats.lastRunAt).toLocaleString() : "—" },
                  { label: "Created at",  value: new Date(data.createdAt).toLocaleString() },
                ]} />

                <SendsList load={(opts) => listTriggerSends(triggerId, opts)} />
              </>
            ) : (
              <p className="text-sm text-red-600">Couldn't load trigger details.</p>
            )}
          </div>
        </div>
      </div>
    </Portal>
  )
}

// ============================================================
// EMAIL PREVIEW — mostra subject + render do HTML body com toggle
// pra ver o source. Compartilhado entre campaign/trigger detail e template modal.
// shrink-0 garante que o bloco mantém altura natural dentro de um flex-col
// scroll body (senão o flex compress reduz e some content sem scroll).
// ============================================================
function EmailPreview({ subject, html, title }: { subject: string; html: string; title?: string }) {
  const [view, setView] = useState<"rendered" | "source">("rendered")
  return (
    <div className="shrink-0 rounded-2xl border border-[#e6e8ec] bg-white overflow-hidden">
      <div className="px-4 py-2.5 border-b border-[#f0f2f6] flex items-center gap-2 flex-wrap">
        <div className="text-[10px] font-bold uppercase tracking-wider text-[#98a2b3] flex items-center gap-1.5">
          <Mail size={11} /> {title || "Email preview"}
        </div>
        <div className="flex-1" />
        <div className="flex items-center gap-1 bg-[#f0f2f6] p-0.5 rounded-full">
          {(["rendered", "source"] as const).map((v) => (
            <button
              key={v}
              onClick={() => setView(v)}
              className={`px-2.5 h-6 rounded-full text-[10px] font-bold transition ${
                view === v ? "bg-white text-[#2f2b54] shadow-sm" : "text-[#64748b] hover:text-[#2f2b54]"
              }`}
            >
              {v === "rendered" ? "Rendered" : "HTML source"}
            </button>
          ))}
        </div>
      </div>
      <div className="px-4 py-2 border-b border-[#f0f2f6] bg-[#fafbfc] text-xs break-words">
        <span className="text-[10px] font-bold uppercase tracking-wider text-[#98a2b3] mr-2">Subject</span>
        <span className="font-semibold text-[#2f2b54]">{subject}</span>
      </div>
      {view === "rendered" ? (
        // overflow-x-auto pra wide HTML (CTAs com padding fixo, tabelas) não
        // ficarem clipped — scroll horizontal natural se passar do width.
        <div className="px-4 py-4 overflow-x-auto">
          <iframe title={title || "Rendered email"} sandbox="allow-popups allow-popups-to-escape-sandbox" srcDoc={prepareEmailHtmlForExternalLinks(html)} className="block min-h-[360px] w-full border-0 bg-white" />
        </div>
      ) : (
        <pre className="px-4 py-3 text-[11px] text-[#64748b] whitespace-pre-wrap break-words font-mono">{html}</pre>
      )}
    </div>
  )
}

// ============================================================
// CONFIRM DIALOG — substitui window.confirm() em ações destrutivas.
// Tone controla cor do header + botão (danger=red, warning=amber, primary=purple).
// Mensagem aceita ReactNode pra permitir <strong>/spans no texto.
// ============================================================
type ConfirmDialogProps = {
  title: string
  message: React.ReactNode
  confirmLabel?: string
  cancelLabel?: string
  tone: "danger" | "warning" | "primary"
  icon?: "trash" | "pause" | "send" | "alert"
  onConfirm: () => void | Promise<void>
  onClose:   () => void
}

function ConfirmDialog({
  title, message, confirmLabel = "Confirm", cancelLabel = "Cancel",
  tone, icon = "alert", onConfirm, onClose,
}: ConfirmDialogProps) {
  const [busy, setBusy] = useState(false)

  // Esc fecha; Enter confirma. ALW pra não bloquear leitores de tela.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (busy) return
      if (e.key === "Escape") onClose()
      if (e.key === "Enter")  handleConfirm()
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy])

  async function handleConfirm() {
    if (busy) return
    try {
      setBusy(true)
      await onConfirm()
    } finally {
      // onConfirm normalmente fecha o diálogo via setConfirmDlg(null) externamente;
      // mas se algo der errado e não fechar, restauramos o estado pra clique novo.
      setBusy(false)
    }
  }

  const accent =
    tone === "danger"
      ? { iconBg: "bg-red-100",    iconFg: "text-red-600",    btn: "bg-red-600 hover:bg-red-700" }
    : tone === "warning"
      ? { iconBg: "bg-amber-100",  iconFg: "text-amber-700",  btn: "bg-gradient-to-br from-[#e87428] to-[#bf2d99] hover:opacity-90" }
      : { iconBg: "bg-[#f7f3ff]",  iconFg: "text-[#5e51a8]",  btn: "bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] hover:opacity-90" }

  const Icon = icon === "trash" ? Trash2 : icon === "pause" ? Pause : icon === "send" ? Send : AlertCircle

  return (
    <Portal>
      <div
        className="fixed inset-0 z-[1100] bg-black/40 sm:backdrop-blur-sm flex items-center justify-center p-0 sm:p-6"
        onClick={(e) => { if (e.target === e.currentTarget && !busy) onClose() }}
      >
        <div className="w-full h-full sm:h-auto max-w-md rounded-none sm:rounded-3xl bg-white shadow-2xl overflow-hidden flex flex-col">
          <div className="px-6 pt-6 pb-4 flex flex-col gap-3">
            <div className="flex items-start gap-3">
              <div className={`shrink-0 w-11 h-11 rounded-2xl ${accent.iconBg} flex items-center justify-center ${accent.iconFg}`}>
                <Icon size={20} />
              </div>
              <div className="flex-1 min-w-0">
                <h2 className="text-base font-bold text-[#2f2b54] leading-tight">{title}</h2>
                <p className="text-[13px] text-[#64748b] mt-1.5 leading-relaxed">{message}</p>
              </div>
            </div>
          </div>
          <div className="px-6 pb-5 pt-3 flex items-center gap-2 justify-end">
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="px-4 h-10 rounded-full text-sm font-semibold text-[#64748b] hover:bg-[#f0f2f6] transition disabled:opacity-50"
            >
              {cancelLabel}
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              disabled={busy}
              autoFocus
              className={`inline-flex items-center gap-2 px-5 h-10 rounded-full text-sm font-bold text-white transition disabled:opacity-50 ${accent.btn}`}
            >
              {busy ? <><RefreshCw size={14} className="animate-spin" /> Working…</> : confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </Portal>
  )
}

// Helpers do preview: substitui {{placeholders}} por valores sample e
// adiciona o mesmo footer (com link de unsub fake) que o mailer injeta
// em runtime — pra o admin ver EXATAMENTE como o destinatário recebe.
const PREVIEW_SAMPLE: Record<string, string> = {
  firstName:    "Alex",
  plan:         "Pro",
  platformName: "WeCollably™",
  companyName:  "Brand Name",
}
function previewFill(s: string): string {
  return (s || "").replace(
    /([ \t])?\{\{\s*([a-zA-Z][a-zA-Z0-9_]*)\s*\}\}/g,
    (_m, leadingWs, rawKey) => {
      const key = String(rawKey)
      const val = PREVIEW_SAMPLE[key] ?? PREVIEW_SAMPLE[key.toLowerCase()] ?? PREVIEW_SAMPLE[key[0].toLowerCase() + key.slice(1)]
      if (val && String(val).trim()) return (leadingWs || "") + String(val).trim()
      return ""
    },
  )
}
function withSampleFooter(html: string): string {
  const footer = `
    <div style="margin-top:32px;padding-top:16px;border-top:1px solid #e6e8ec;font-family:Inter,Arial,sans-serif;font-size:11px;color:#98a2b3;text-align:center;">
      You're getting this because you have a WeCollably™ account.<br/>
      <a href="#" style="color:#5e51a8;text-decoration:underline;">Unsubscribe from marketing emails</a>
    </div>`
  return html.includes("</body>")
    ? html.replace(/<\/body>/i, `${footer}</body>`)
    : html + footer
}

// ============================================================
// DETAIL META GRID — key/value grid pra metadata de filter/schedule/etc.
// ============================================================
function DetailMetaGrid({ items }: { items: Array<{ label: string; value: string }> }) {
  return (
    <div className="shrink-0 rounded-2xl border border-[#e6e8ec] bg-white overflow-hidden">
      <div className="px-4 py-2 border-b border-[#f0f2f6] text-[10px] font-bold uppercase tracking-wider text-[#98a2b3]">
        Metadata
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-[#f0f2f6]">
        {items.map((it, i) => (
          <div key={i} className="bg-white px-3 py-2 min-w-0">
            <div className="text-[9px] font-bold uppercase tracking-wider text-[#98a2b3]">{it.label}</div>
            {/* break-words em vez de truncate — não corta info, só quebra linha */}
            <div className="text-[11px] text-[#2f2b54] break-words">{it.value}</div>
          </div>
        ))}
      </div>
    </div>
  )
}

// ============================================================
// SENDS LIST — compartilhado entre campaign e trigger detail.
// Cada linha expande pra mostrar histórico de cliques (URL + IP + UA + timestamp).
// ============================================================
function SendsList({ load }: {
  /** Loader paginado — recebe (status, skip) e retorna a página de sends.
   *  Decoupled da source (campaign vs trigger) pra reuso entre detail modals. */
  load: (opts: { status?: "opened" | "clicked" | "bounced" | "unsub" | "error"; skip: number; limit: number }) => Promise<MarketingDetailSendsResponse>
}) {
  const PAGE_SIZE = 50
  const [filter, setFilter] = useState<"all" | "opened" | "clicked" | "bounced" | "unsub" | "error">("all")
  const [expanded, setExpanded] = useState<string | null>(null)
  const [items, setItems] = useState<MarketingSendRow[]>([])
  const [total, setTotal] = useState<number | undefined>(undefined)
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  // Reset + reload sempre que o filtro mudar
  useEffect(() => {
    let alive = true
    setLoading(true)
    setErr(null)
    setExpanded(null)
    load({ status: filter === "all" ? undefined : filter, skip: 0, limit: PAGE_SIZE })
      .then((r) => {
        if (!alive) return
        setItems(r.data); setTotal(r.total); setHasMore(r.hasMore)
      })
      .catch((e) => alive && setErr(e?.message || "Failed to load sends"))
      .finally(() => alive && setLoading(false))
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter])

  async function loadMore() {
    if (loadingMore || !hasMore) return
    setLoadingMore(true)
    try {
      const r = await load({ status: filter === "all" ? undefined : filter, skip: items.length, limit: PAGE_SIZE })
      setItems((prev) => [...prev, ...r.data])
      setHasMore(r.hasMore)
    } catch (e: any) {
      setErr(e?.message || "Failed to load more")
    } finally {
      setLoadingMore(false)
    }
  }

  return (
    <div className="rounded-2xl border border-[#e6e8ec] bg-white overflow-hidden">
      {/* Header: título + filter pill. Em mobile o pill quebra pra próxima linha
          se não couber; em desktop fica à direita junto. */}
      <div className="px-4 py-2.5 border-b border-[#f0f2f6] flex items-center gap-2 flex-wrap">
        <div className="text-[10px] font-bold uppercase tracking-wider text-[#98a2b3] flex items-center gap-1.5 shrink-0">
          <Eye size={11} /> Sends ({total ?? items.length}{filter !== "all" && total != null ? ` filtered` : ""})
        </div>
        <div className="flex-1" />
        <div className="flex items-center gap-1 bg-[#f0f2f6] p-0.5 rounded-full flex-wrap">
          {([
            ["all", "All"], ["opened", "Opened"], ["clicked", "Clicked"],
            ["bounced", "Bounced"], ["unsub", "Unsub"], ["error", "Errors"],
          ] as const).map(([k, l]) => (
            <button
              key={k}
              onClick={() => setFilter(k)}
              className={`px-2.5 h-6 rounded-full text-[10px] font-bold transition ${
                filter === k ? "bg-white text-[#2f2b54] shadow-sm" : "text-[#64748b] hover:text-[#2f2b54]"
              }`}
            >
              {l}
            </button>
          ))}
        </div>
      </div>
      {loading ? (
        <p className="text-xs text-[#64748b] px-4 py-6 text-center">Loading…</p>
      ) : err ? (
        <p className="text-xs text-red-600 px-4 py-6 text-center">{err}</p>
      ) : items.length === 0 ? (
        <p className="text-xs text-[#98a2b3] italic px-4 py-6 text-center">
          {filter === "all" ? "No sends recorded yet." : "No sends match this filter."}
        </p>
      ) : (
        <ul className="divide-y divide-[#f0f2f6]">
          {items.map((s) => {
            const isOpen = expanded === s.id
            const hasClicks = s.clicks && s.clicks.length > 0
            return (
              <li key={s.id} className="text-xs">
                <button
                  type="button"
                  onClick={() => setExpanded(isOpen ? null : s.id)}
                  className="w-full px-4 py-2.5 text-left hover:bg-[#fafbfc] transition"
                >
                  {/* Linha 1: recipient (flex-1) + badges em desktop + chevron */}
                  <div className="flex items-center gap-2">
                    <div className="flex-1 min-w-0">
                      <div className="font-semibold text-[#2f2b54] truncate">
                        {s.userName ? <>{s.userName} <span className="text-[#98a2b3] font-normal">· {s.email}</span></> : s.email}
                      </div>
                      <div className="text-[10px] text-[#98a2b3] flex items-center gap-1.5 flex-wrap mt-0.5">
                        {s.recipientType === "wecollab_inbox" && <span className="font-bold text-[#5e51a8]">WeCollab inbox</span>}
                        {s.userPlan && <span className="uppercase font-bold text-[#5e51a8]">{s.userPlan}</span>}
                        {s.userTimezone && <span className="inline-flex items-center gap-0.5"><Globe size={9} /> {s.userTimezone}</span>}
                        {s.userEmailVerified === false && <span className="text-amber-700">unverified</span>}
                        <span>{formatSendDate(s.sentAt)}</span>
                      </div>
                    </div>
                    {/* Badges em desktop (sm+) */}
                    <div className="hidden sm:flex items-center gap-1 shrink-0">
                      <SendStatusBadges row={s} />
                    </div>
                    <ChevronDown size={12} className={`text-[#98a2b3] transition-transform shrink-0 ${isOpen ? "rotate-180" : ""}`} />
                  </div>
                  {/* Linha 2 (mobile só): badges */}
                  {hasAnyBadge(s) && (
                    <div className="sm:hidden flex items-center gap-1 flex-wrap mt-1.5">
                      <SendStatusBadges row={s} />
                    </div>
                  )}
                </button>
                {isOpen && (
                  <div className="px-4 pb-3 pt-1 bg-[#fafbfc] border-t border-[#f0f2f6] flex flex-col gap-2">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10px]">
                      <DetailKV label="First open" value={s.firstOpenAt ? new Date(s.firstOpenAt).toLocaleString() : "—"} />
                      <DetailKV label="First click" value={s.firstClickAt ? new Date(s.firstClickAt).toLocaleString() : "—"} />
                      <DetailKV label="Bounced at" value={s.bouncedAt ? new Date(s.bouncedAt).toLocaleString() : "—"} />
                      <DetailKV label="Unsub at" value={s.unsubscribedAt ? new Date(s.unsubscribedAt).toLocaleString() : "—"} />
                    </div>
                    {s.providerMsgId && (
                      <div className="text-[10px] text-[#98a2b3] truncate"><span className="font-bold uppercase tracking-wider mr-1">Provider id</span>{s.providerMsgId}</div>
                    )}
                    {s.error && (
                      <div className="text-[10px] text-red-700 bg-red-50 border border-red-200 rounded-xl px-2 py-1.5">
                        <span className="font-bold uppercase tracking-wider mr-1">Error</span>{s.error}
                      </div>
                    )}
                    <div className="text-[10px] font-bold uppercase tracking-wider text-[#98a2b3] flex items-center gap-1 mt-1">
                      <MousePointerClick size={10} /> Click history ({s.clicks.length})
                    </div>
                    {!hasClicks ? (
                      <p className="text-[10px] text-[#98a2b3] italic">No clicks tracked.</p>
                    ) : (
                      <ul className="flex flex-col gap-1">
                        {s.clicks.map((c, i) => (
                          <li key={i} className="rounded-xl bg-white border border-[#e6e8ec] px-2.5 py-1.5 flex items-center gap-2 flex-wrap text-[10px]">
                            <span className="text-[#98a2b3] tabular-nums shrink-0">{new Date(c.at).toLocaleString()}</span>
                            <a
                              href={c.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[#5e51a8] hover:text-[#bf2d99] truncate flex-1 min-w-0 inline-flex items-center gap-1 font-mono"
                              title={c.url}
                            >
                              <ExternalLink size={9} className="shrink-0" />
                              <span className="truncate">{c.url}</span>
                            </a>
                            {c.ip && <span className="text-[#98a2b3] shrink-0">{c.ip}</span>}
                            {c.ua && (
                              <span className="text-[#98a2b3] shrink-0 truncate max-w-[160px]" title={c.ua}>{shortUA(c.ua)}</span>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {hasMore && !loading && (
        <div className="px-4 py-3 border-t border-[#f0f2f6] flex items-center justify-center bg-[#fafbfc]">
          <button
            onClick={loadMore}
            disabled={loadingMore}
            className="inline-flex items-center gap-2 px-4 h-9 rounded-full bg-white border border-[#e6e8ec] text-xs font-bold text-[#5e51a8] hover:border-[#5e51a8]/40 disabled:opacity-50 transition"
          >
            {loadingMore ? <><RefreshCw size={12} className="animate-spin" /> Loading…</> : `Load more (${total != null ? `${items.length} of ${total}` : `${items.length} loaded`})`}
          </button>
        </div>
      )}
    </div>
  )
}

function DetailKV({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[9px] font-bold uppercase tracking-wider text-[#98a2b3]">{label}</div>
      <div className="text-[11px] text-[#2f2b54] truncate" title={value}>{value}</div>
    </div>
  )
}

function shortUA(ua: string): string {
  // Heurística simples — só pra dar pista no popup. Não vale como detection real.
  if (/iPhone|iPad/.test(ua))    return "iOS Safari"
  if (/Android/.test(ua))         return "Android"
  if (/Edg\//.test(ua))           return "Edge"
  if (/Chrome\//.test(ua))        return "Chrome"
  if (/Firefox\//.test(ua))       return "Firefox"
  if (/Safari\//.test(ua))        return "Safari"
  if (/Gmail/i.test(ua))          return "Gmail"
  if (/Outlook/i.test(ua))        return "Outlook"
  return ua.slice(0, 30)
}

function pct(value: number | undefined, total: number): string | undefined {
  if (!total) return undefined
  const v = value || 0
  return `${Math.round((v / total) * 100)}%`
}

function Metric({ label, value, suffix, accent, sub }: {
  label: string
  value: number
  suffix?: string
  accent?: "emerald" | "purple" | "red" | "amber" | "pink"
  sub?: string
}) {
  const colorCls = accent === "emerald" ? "text-emerald-700"
    : accent === "purple" ? "text-[#5e51a8]"
    : accent === "red"    ? "text-red-700"
    : accent === "amber"  ? "text-amber-700"
    : accent === "pink"   ? "text-[#bf2d99]"
    : "text-[#2f2b54]"
  return (
    <div className="rounded-2xl border border-[#e6e8ec] bg-white px-3 py-2.5">
      <div className="text-[10px] font-bold uppercase tracking-wider text-[#98a2b3]">{label}</div>
      <div className={`text-2xl font-bold tabular-nums ${colorCls}`}>
        {value}{suffix || ""}
      </div>
      {sub && <div className="text-[10px] text-[#98a2b3]">{sub}</div>}
    </div>
  )
}
