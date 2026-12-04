import { useEffect, useMemo, useState, type FormEvent } from "react"
import { Check, ChevronDown, Clock3, Copy, Eye, EyeOff, KeyRound, LoaderCircle, Mail, Pencil, Plus, Search, ShieldCheck, Trash2, UsersRound, X } from "lucide-react"
import { useBusinessWorkspace } from "../../components/business/BusinessLayout"
import Portal from "../../components/Portal"
import {
  createBusinessCustomRole,
  createBusinessTeamMember,
  deleteBusinessCustomRole,
  getBusinessTeamLoginOptions,
  removeBusinessMember,
  resendBusinessTeamSetupEmail,
  updateBusinessCustomRole,
  updateBusinessMemberPermissions,
  updateBusinessMemberRole,
  type BusinessAccessPermissions,
  type BusinessCustomRole,
  type BusinessWorkspaceOverview,
} from "../../lib/api"

const INITIAL_PERMISSIONS: BusinessAccessPermissions = {
  canReadInbox: false,
  canManageInbox: false,
  canSendEmail: false,
  canSearchCreators: false,
  canEditBusinessProfile: false,
  canManageCreatorVisibility: false,
  canManageTeam: false,
  canManageRoles: false,
  mailboxIds: [],
  mailboxPermissions: [],
}

type Member = BusinessWorkspaceOverview["team"][number]
type PreviewMemberOverride = Partial<Pick<Member, "role" | "customRoleId" | "customRoleName" | "roleBasePermissions" | "permissionsCustomized" | "permissions" | "showEmailToCreators">>
type AssignableRole = Exclude<Member["role"], "owner"> | `role:${string}`

const PREVIEW_TEAM_SEEDS: Array<{
  name: string
  role: Member["role"]
  email: string
  platformEmail: string
  showEmailToCreators: boolean
  mailboxScope: "all" | "first" | "none"
  permissions: Pick<BusinessAccessPermissions, "canReadInbox" | "canManageInbox" | "canSendEmail" | "canSearchCreators">
  joinedDaysAgo: number
}> = [
  { name: "Maya Chen", role: "admin", email: "maya.chen@example.test", platformEmail: "maya.demobusiness@wecollably.example", showEmailToCreators: false, mailboxScope: "all", permissions: { canReadInbox: true, canManageInbox: true, canSendEmail: true, canSearchCreators: true }, joinedDaysAgo: 2 },
  { name: "Ana Martins", role: "sender", email: "ana.martins@example.test", platformEmail: "ana.demobusiness@wecollably.example", showEmailToCreators: true, mailboxScope: "all", permissions: { canReadInbox: true, canManageInbox: false, canSendEmail: true, canSearchCreators: true }, joinedDaysAgo: 5 },
  { name: "Lucas Ribeiro", role: "viewer", email: "lucas.ribeiro@example.test", platformEmail: "lucas.demobusiness@wecollably.example", showEmailToCreators: false, mailboxScope: "first", permissions: { canReadInbox: true, canManageInbox: false, canSendEmail: false, canSearchCreators: false }, joinedDaysAgo: 8 },
  { name: "Jordan Lee", role: "sender", email: "jordan.lee@example.test", platformEmail: "jordan.demobusiness@wecollably.example", showEmailToCreators: false, mailboxScope: "first", permissions: { canReadInbox: true, canManageInbox: true, canSendEmail: true, canSearchCreators: false }, joinedDaysAgo: 12 },
  { name: "Sofia Almeida", role: "viewer", email: "sofia.almeida@example.test", platformEmail: "sofia.demobusiness@wecollably.example", showEmailToCreators: true, mailboxScope: "none", permissions: { canReadInbox: false, canManageInbox: false, canSendEmail: false, canSearchCreators: true }, joinedDaysAgo: 17 },
  { name: "Noah Carter", role: "sender", email: "noah.carter@example.test", platformEmail: "noah.demobusiness@wecollably.example", showEmailToCreators: false, mailboxScope: "all", permissions: { canReadInbox: true, canManageInbox: false, canSendEmail: true, canSearchCreators: false }, joinedDaysAgo: 23 },
  { name: "Isabella Costa", role: "viewer", email: "isabella.costa@example.test", platformEmail: "isabella.demobusiness@wecollably.example", showEmailToCreators: false, mailboxScope: "none", permissions: { canReadInbox: false, canManageInbox: false, canSendEmail: false, canSearchCreators: false }, joinedDaysAgo: 31 },
]

function buildPreviewMembers(mailboxes: BusinessWorkspaceOverview["mailboxes"], actualCount: number): Member[] {
  if (!import.meta.env.DEV) return []
  const previewCount = Math.max(0, Math.min(PREVIEW_TEAM_SEEDS.length, 8 - actualCount))
  return PREVIEW_TEAM_SEEDS.slice(0, previewCount).map((seed, index) => ({
    userId: `preview-team-member-${index + 1}`,
    role: seed.role,
    permissions: {
      ...INITIAL_PERMISSIONS,
      ...(seed.role === "admin" ? basePermissionsForRole("admin", mailboxes) : {}),
      ...seed.permissions,
      mailboxIds: seed.mailboxScope === "all" ? null : seed.mailboxScope === "first" ? mailboxes.slice(0, 1).map((mailbox) => mailbox.id) : [],
    },
    roleBasePermissions: {
      ...INITIAL_PERMISSIONS,
      ...seed.permissions,
      mailboxIds: seed.mailboxScope === "all" ? null : seed.mailboxScope === "first" ? mailboxes.slice(0, 1).map((mailbox) => mailbox.id) : [],
    },
    customRoleId: null,
    customRoleName: "",
    permissionsCustomized: false,
    showEmailToCreators: seed.showEmailToCreators,
    status: "active",
    name: seed.name,
    email: seed.email,
    platformEmail: seed.platformEmail,
    joinedAt: new Date(Date.now() - seed.joinedDaysAgo * 86_400_000).toISOString(),
  }))
}

function buildPreviewMailboxes(members: Member[]): BusinessWorkspaceOverview["mailboxes"] {
  if (!import.meta.env.DEV) return []
  return members.map((member) => {
    const localPart = member.platformEmail.split("@")[0]
    return {
      id: `preview-mailbox-${member.userId}`,
      localPart,
      address: member.platformEmail,
      displayName: member.name,
      isPrimary: false,
      isActive: true,
    }
  })
}

function roleLabel(role: Member["role"]) {
  if (role === "owner") return "Owner"
  if (role === "admin") return "Business Admin"
  if (role === "sender") return "Sender"
  if (role === "viewer") return "Viewer"
  return "Custom access"
}

function assignedRoleValue(member: Pick<Member, "role" | "customRoleId">): AssignableRole {
  return member.role === "custom" && member.customRoleId ? `role:${member.customRoleId}` : member.role as AssignableRole
}

function basePermissionsForRole(role: Exclude<Member["role"], "owner">, mailboxes: BusinessWorkspaceOverview["mailboxes"]): BusinessAccessPermissions {
  if (role === "admin") return {
    canReadInbox: true, canManageInbox: true, canSendEmail: true, canSearchCreators: true,
    canEditBusinessProfile: true, canManageCreatorVisibility: true, canManageTeam: true, canManageRoles: true,
    mailboxIds: null,
  }
  if (role === "sender" || role === "viewer") {
    const mailboxPermissions = mailboxes.map((mailbox) => ({
      mailboxId: mailbox.id,
      canReadInbox: true,
      canManageInbox: role === "sender",
      canSendEmail: role === "sender",
    }))
    return {
      ...INITIAL_PERMISSIONS,
      canReadInbox: mailboxes.length > 0,
      canManageInbox: role === "sender" && mailboxes.length > 0,
      canSendEmail: role === "sender" && mailboxes.length > 0,
      canSearchCreators: true,
      mailboxIds: mailboxPermissions.map((item) => item.mailboxId),
      mailboxPermissions,
    }
  }
  return { ...INITIAL_PERMISSIONS }
}

function joinedLabel(value?: string) {
  if (!value) return "Join date unavailable"
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return "Join date unavailable"
  return `Joined ${date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`
}

export default function BusinessManage() {
  const { overview, refresh } = useBusinessWorkspace()
  const isAdmin = ["owner", "admin"].includes(overview.membership.role)
  const canManage = isAdmin || overview.membership.permissions.canManageTeam
  const canManageRoles = isAdmin || overview.membership.permissions.canManageRoles
  const previewMembers = useMemo(() => buildPreviewMembers(overview.mailboxes, overview.team.length), [overview.mailboxes, overview.team.length])
  const previewMailboxes = useMemo(() => buildPreviewMailboxes(previewMembers), [previewMembers])
  const permissionMailboxes = useMemo(
    () => [...overview.mailboxes, ...previewMailboxes.filter((sample) => !overview.mailboxes.some((mailbox) => mailbox.address.toLowerCase() === sample.address.toLowerCase()))],
    [overview.mailboxes, previewMailboxes],
  )
  const [previewMemberOverrides, setPreviewMemberOverrides] = useState<Record<string, PreviewMemberOverride>>({})
  const displayedMembers = useMemo(() => [
    ...overview.team,
    ...previewMembers.map((member) => {
      const override = previewMemberOverrides[member.userId]
      return override ? { ...member, ...override, permissions: override.permissions ?? member.permissions } : member
    }),
  ], [overview.team, previewMembers, previewMemberOverrides])
  const [createModalOpen, setCreateModalOpen] = useState(false)
  const [roleModalOpen, setRoleModalOpen] = useState(false)
  const [editingRole, setEditingRole] = useState<BusinessCustomRole | null>(null)
  const [roleName, setRoleName] = useState("")
  const [roleDescription, setRoleDescription] = useState("")
  const [rolePermissions, setRolePermissions] = useState<BusinessAccessPermissions>(INITIAL_PERMISSIONS)
  const [memberSearch, setMemberSearch] = useState("")
  const [memberRoleFilter, setMemberRoleFilter] = useState<"all" | Member["role"]>("all")
  const [expandedMemberId, setExpandedMemberId] = useState("")
  const [roleSelectionVersion, setRoleSelectionVersion] = useState(0)
  const [firstName, setFirstName] = useState("")
  const [lastName, setLastName] = useState("")
  const [recoveryEmail, setRecoveryEmail] = useState("")
  const [loginOptions, setLoginOptions] = useState<string[]>([])
  const [selectedLoginEmail, setSelectedLoginEmail] = useState("")
  const [loginOptionsLoading, setLoginOptionsLoading] = useState(false)
  const [loginOptionsError, setLoginOptionsError] = useState("")
  const [loginOptionsRetry, setLoginOptionsRetry] = useState(0)
  const [permissions, setPermissions] = useState<BusinessAccessPermissions>(INITIAL_PERMISSIONS)
  const [createRoleValue, setCreateRoleValue] = useState<AssignableRole>("custom")
  const [createRoleBasePermissions, setCreateRoleBasePermissions] = useState<BusinessAccessPermissions | null>(null)
  const [showEmailToCreators, setShowEmailToCreators] = useState(false)
  const [createdAccount, setCreatedAccount] = useState<{ userId: string; platformEmail: string; recoveryEmail: string; setupEmailSent: boolean } | null>(null)
  const [busyId, setBusyId] = useState("")
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  const [previewRoleChanges] = useState(() => import.meta.env.DEV ? [
    { id: "activity-1", title: "Access changed", detail: "Evelyn updated Jordan Lee’s inbox permissions.", hoursAgo: 3 },
    { id: "activity-2", title: "Team account created", detail: "Ana Martins received a secure setup link.", hoursAgo: 22 },
    { id: "activity-3", title: "Creator visibility updated", detail: "Sofia Almeida’s team address was hidden from the directory.", hoursAgo: 49 },
  ] : [])

  const filteredMembers = useMemo(() => {
    const term = memberSearch.trim().toLowerCase()
    return displayedMembers.filter((member) => {
      if (memberRoleFilter !== "all" && member.role !== memberRoleFilter) return false
      if (!term) return true
      return [member.name, member.email, member.platformEmail].some((value) => value.toLowerCase().includes(term))
    })
  }, [displayedMembers, memberSearch, memberRoleFilter])

  function setCreateRole(value: AssignableRole) {
    setCreateRoleValue(value)
    if (value.startsWith("role:")) {
      const role = overview.roles.find((item) => item.id === value.slice(5))
      const next = role?.permissions || INITIAL_PERMISSIONS
      setPermissions(next)
      setCreateRoleBasePermissions(next)
      return
    }
    const next = basePermissionsForRole(value as Exclude<Member["role"], "owner">, overview.mailboxes)
    setPermissions(next)
    setCreateRoleBasePermissions(value === "custom" ? null : next)
  }

  function openRoleEditor(role?: BusinessCustomRole) {
    setEditingRole(role || null)
    setRoleName(role?.name || "")
    setRoleDescription(role?.description || "")
    setRolePermissions(role?.permissions || INITIAL_PERMISSIONS)
    setError("")
    setRoleModalOpen(true)
  }

  async function saveCustomRole(event: FormEvent) {
    event.preventDefault()
    if (!canManageRoles || busyId) return
    setBusyId("role-save"); setError(""); setNotice("")
    try {
      if (editingRole) await updateBusinessCustomRole(editingRole.id, { name: roleName, description: roleDescription, permissions: rolePermissions })
      else await createBusinessCustomRole({ name: roleName, description: roleDescription, permissions: rolePermissions })
      await refresh()
      setRoleModalOpen(false)
      setNotice(editingRole ? `Role “${roleName}” updated. Members inherit the update unless they have individual overrides.` : `Role “${roleName}” created and ready to assign.`)
    } catch (cause: any) { setError(String(cause?.message || "Could not save this role.")) }
    finally { setBusyId("") }
  }

  async function deleteRole(role: BusinessCustomRole) {
    if (!canManageRoles || busyId || !window.confirm(`Delete the “${role.name}” role? It must not be assigned to any team member or pending invitation.`)) return
    setBusyId(`role-delete:${role.id}`); setError(""); setNotice("")
    try { await deleteBusinessCustomRole(role.id); await refresh(); setNotice(`Role “${role.name}” deleted.`) }
    catch (cause: any) { setError(String(cause?.message || "Could not delete this role.")) }
    finally { setBusyId("") }
  }

  useEffect(() => {
    if (!createModalOpen) return
    const first = firstName.trim()
    const last = lastName.trim()
    if (first.length < 2 || last.length < 2) {
      setLoginOptions([])
      setSelectedLoginEmail("")
      setLoginOptionsLoading(false)
      setLoginOptionsError("")
      return
    }
    let active = true
    setLoginOptionsLoading(true)
    setLoginOptionsError("")
    const timer = window.setTimeout(() => {
      getBusinessTeamLoginOptions({ firstName: first, lastName: last })
        .then(({ options }) => {
          if (!active) return
          setLoginOptions(options)
          setSelectedLoginEmail((current) => options.includes(current) ? current : options[0] || "")
          if (!options.length) setLoginOptionsError("No available sign-in addresses were found. Try a different name or contact support.")
        })
        .catch((cause: any) => {
          if (!active) return
          setLoginOptions([])
          setSelectedLoginEmail("")
          setLoginOptionsError(cause?.message || "Could not check available sign-in addresses.")
        })
        .finally(() => { if (active) setLoginOptionsLoading(false) })
    }, 250)
    return () => { active = false; window.clearTimeout(timer) }
  }, [createModalOpen, firstName, lastName, loginOptionsRetry])

  async function createTeamAccount(event: FormEvent) {
    event.preventDefault()
    if (!canManage || busyId) return
    setBusyId("create-account"); setError(""); setNotice(""); setCreatedAccount(null)
    try {
      const customRoleId = createRoleValue.startsWith("role:") ? createRoleValue.slice(5) : null
      const role = customRoleId ? "custom" : createRoleValue as Exclude<Member["role"], "owner">
      const roleBasePermissions = customRoleId ? undefined : createRoleValue === "custom" ? permissions : createRoleBasePermissions || permissions
      const result = await createBusinessTeamMember({ firstName: firstName.trim(), lastName: lastName.trim(), loginEmail: selectedLoginEmail, recoveryEmail: recoveryEmail.trim(), role, customRoleId, permissions, roleBasePermissions, showEmailToCreators })
      setCreatedAccount({ ...result.member, setupEmailSent: result.setupEmailSent })
      setFirstName("")
      setLastName("")
      setRecoveryEmail("")
      setLoginOptions([])
      setSelectedLoginEmail("")
      setPermissions(INITIAL_PERMISSIONS)
      setCreateRoleValue("custom")
      setCreateRoleBasePermissions(null)
      setShowEmailToCreators(false)
      setNotice(result.setupEmailSent ? `Team account created. A secure password setup link was sent to ${result.member.recoveryEmail}.` : `Team account created, but the password setup email could not be sent to ${result.member.recoveryEmail}.`)
      await refresh()
      setCreateModalOpen(false)
    } catch (cause: any) {
      setError(teamAccountErrorMessage(cause))
      if (cause?.code === "business_member_login_email_unavailable") setLoginOptionsRetry((current) => current + 1)
    }
    finally { setBusyId("") }
  }

  async function resendSetupEmail() {
    if (!createdAccount || busyId) return
    setBusyId("setup-email"); setError(""); setNotice("")
    try {
      const result = await resendBusinessTeamSetupEmail(createdAccount.userId)
      setCreatedAccount((current) => current ? { ...current, recoveryEmail: result.recoveryEmail, setupEmailSent: result.emailSent } : current)
      setNotice(result.emailSent ? `Password setup link sent to ${result.recoveryEmail}.` : `The setup email could not be sent to ${result.recoveryEmail}.`)
    } catch (cause: any) { setError(String(cause?.message || "Could not resend the password setup email.")) }
    finally { setBusyId("") }
  }

  async function saveMember(member: Member, next: BusinessAccessPermissions, nextShowEmailToCreators: boolean) {
    if (!canManage || busyId) return
    if (member.userId.startsWith("preview-")) {
      setPreviewMemberOverrides((current) => ({
        ...current,
        [member.userId]: { ...current[member.userId], permissions: next, showEmailToCreators: nextShowEmailToCreators },
      }))
      setError("")
      setNotice(`Preview permissions updated for ${member.name}. This sample change is not saved.`)
      return
    }
    setBusyId(member.userId); setError(""); setNotice("")
    try {
      await updateBusinessMemberPermissions(member.userId, member.role as Exclude<Member["role"], "owner">, next, nextShowEmailToCreators === member.showEmailToCreators ? undefined : nextShowEmailToCreators, member.customRoleId)
      await refresh()
      setNotice(`Access updated for ${member.name}.`)
    } catch (cause: any) { setError(String(cause?.message || "Could not update teammate access.")) }
    finally { setBusyId("") }
  }

  async function changeMemberRole(member: Member, assignmentValue: AssignableRole) {
    const isPreview = member.userId.startsWith("preview-")
    const customRoleId = assignmentValue.startsWith("role:") ? assignmentValue.slice(5) : null
    const role = customRoleId ? "custom" : assignmentValue as Exclude<Member["role"], "owner">
    const roleTemplate = customRoleId ? overview.roles.find((item) => item.id === customRoleId)?.permissions : undefined
    const nextPermissions = roleTemplate || basePermissionsForRole(role, isPreview ? permissionMailboxes : overview.mailboxes)
    if (!canManage || member.userId === overview.membership.userId || busyId || (role === member.role && customRoleId === member.customRoleId)) return
    const confirmation = isPreview
      ? `Change the sample account ${member.name} to ${roleLabel(role)}? This affects only the local preview and is not saved.`
      : role === "admin"
        ? `Make ${member.name} a Business Admin? This grants full access within this Business workspace only; it does not grant WeCollab platform-admin access.`
        : `Change ${member.name} to ${customRoleId ? overview.roles.find((item) => item.id === customRoleId)?.name || "custom role" : roleLabel(role)}? Their current individual overrides will be cleared and the selected role permissions applied.`
    if (!window.confirm(confirmation)) {
      setRoleSelectionVersion((version) => version + 1)
      return
    }
    if (isPreview) {
      setPreviewMemberOverrides((current) => ({
        ...current,
        [member.userId]: { ...current[member.userId], role, customRoleId, customRoleName: overview.roles.find((item) => item.id === customRoleId)?.name || "", permissions: nextPermissions, roleBasePermissions: nextPermissions, permissionsCustomized: false },
      }))
      setExpandedMemberId(role === "admin" ? "" : member.userId)
      setNotice(`${member.name} preview role changed to ${customRoleId ? overview.roles.find((item) => item.id === customRoleId)?.name : roleLabel(role)}. This sample change is not saved.`)
      return
    }
    setBusyId(member.userId); setError(""); setNotice("")
    try {
      await updateBusinessMemberRole(member.userId, role, customRoleId, nextPermissions)
      await refresh()
      setExpandedMemberId(role === "admin" ? "" : member.userId)
      setNotice(`${member.name} is now ${customRoleId ? overview.roles.find((item) => item.id === customRoleId)?.name : roleLabel(role)}.`)
    } catch (cause: any) { setError(String(cause?.message || "Could not update this member’s role.")) }
    finally { setBusyId("") }
  }

  async function removeMember(userId: string) {
    if (!canManage || userId.startsWith("preview-") || busyId || !window.confirm("Remove this teammate from the business workspace?")) return
    setBusyId(userId); setError(""); setNotice("")
    try { await removeBusinessMember(userId); await refresh(); setNotice("Teammate removed from the workspace.") }
    catch (cause: any) { setError(String(cause?.message || "Could not remove this teammate.")) }
    finally { setBusyId("") }
  }

  if (!canManage && !canManageRoles) return <main className="mx-auto max-w-4xl px-4 py-10"><section className="rounded-3xl border border-[#ece7f2] bg-white p-7 text-center"><ShieldCheck className="mx-auto text-[#8274af]" /><h1 className="mt-3 text-lg font-black text-[#302b4e]">Manage workspace access</h1><p className="mt-2 text-sm text-[#89839a]">Your Business role does not include team or role management.</p></section></main>

  return <main className="mx-auto max-w-7xl px-4 py-6 sm:px-7 sm:py-9 lg:px-10">
    <header className="mb-6 flex items-start gap-3">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#f3effb] text-[#6d5da2]"><UsersRound size={21} /></span>
      <div className="min-w-0 flex-1"><p className="text-[10px] font-extrabold uppercase tracking-[.16em] text-[#8a7db5]">Business workspace</p><h1 className="mt-1 text-2xl font-black tracking-tight text-[#2f2b54]">Team management</h1><p className="mt-1 max-w-2xl text-sm leading-6 text-[#89839a]">Create reusable roles, assign access to each workspace inbox, and keep individual adjustments visible.</p></div>
      <div className="flex shrink-0 flex-wrap justify-end gap-2">{canManageRoles && <button type="button" onClick={() => openRoleEditor()} className="inline-flex h-10 items-center gap-2 rounded-full border border-[#ded6ed] bg-white px-3.5 text-xs font-bold text-[#655393] shadow-sm transition hover:bg-[#faf8fd] sm:px-4"><Plus size={15} /><span>Create role</span></button>}{canManage && <button type="button" onClick={() => { setError(""); setCreateModalOpen(true) }} className="inline-flex h-10 items-center gap-2 rounded-full gradient-brand px-3.5 text-xs font-bold text-white shadow-sm transition hover:opacity-90 sm:px-5"><Plus size={15} /><span className="hidden sm:inline">Create team account</span><span className="sm:hidden">Create</span></button>}</div>
    </header>

    {notice && <div role="status" className="mb-4 rounded-xl border border-emerald-100 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">{notice}</div>}
    {error && !createModalOpen && <div role="alert" className="mb-4 rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700">{error}</div>}
    {createdAccount && <div role="status" className="mb-4 rounded-2xl border border-[#e6e1f0] bg-white p-4 shadow-sm"><div className="flex flex-wrap items-center justify-between gap-2"><div className="text-xs font-bold text-[#3b3655]">Latest team account</div><span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${createdAccount.setupEmailSent ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"}`}>{createdAccount.setupEmailSent ? "Setup email sent" : "Setup email not sent"}</span></div><div className="mt-3 flex flex-wrap items-center gap-2"><span className="min-w-0 flex-1 break-all text-sm font-semibold text-[#514a63]">{createdAccount.platformEmail}</span><button type="button" onClick={() => void navigator.clipboard?.writeText(createdAccount.platformEmail)} className="inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#f8f6fb] px-3 text-[10px] font-bold text-[#655393]"><Copy size={13} /> Copy login</button></div><p className="mt-2 text-[10px] leading-5 text-[#89839a]">Password setup and recovery go to {createdAccount.recoveryEmail}.</p>{!createdAccount.setupEmailSent && <button type="button" onClick={() => void resendSetupEmail()} disabled={busyId === "setup-email"} className="mt-3 inline-flex h-8 items-center gap-1.5 rounded-full border border-[#ded6ed] bg-white px-3 text-[10px] font-bold text-[#655393] disabled:opacity-50">{busyId === "setup-email" ? "Sending…" : <><Mail size={12} /> Resend setup link</>}</button>}</div>}

    {(canManageRoles || overview.roles.length > 0) && <section className="mb-4 rounded-3xl border border-[#ece7f2] bg-white p-4 shadow-sm sm:p-5"><div className="flex flex-wrap items-start justify-between gap-3"><div><div className="flex items-center gap-2 text-sm font-extrabold text-[#302b4e]"><KeyRound size={16} className="text-[#7b6ca8]" /> Custom roles</div><p className="mt-1 max-w-2xl text-[10px] leading-5 text-[#89839a]">Roles are reusable permission sets. Members inherit future role updates; personal changes are shown as overrides and stay unique to that member.</p></div><span className="rounded-full bg-[#f4effb] px-2.5 py-1 text-[9px] font-bold text-[#655393]">{overview.roles.length} saved</span></div>{overview.roles.length ? <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{overview.roles.map((role) => <article key={role.id} className="rounded-2xl border border-[#eeeaf5] bg-[#fdfcff] p-3.5"><div className="flex items-start gap-2"><span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#f2eef9] text-[#6d5da2]"><ShieldCheck size={15} /></span><div className="min-w-0 flex-1"><h2 className="truncate text-xs font-extrabold text-[#3b3655]">{role.name}</h2><p className="mt-1 line-clamp-2 min-h-8 text-[10px] leading-4 text-[#89839a]">{role.description || "No description added."}</p></div></div><div className="mt-3 flex flex-wrap gap-1.5"><AccessTag enabled={role.permissions.canSearchCreators} label="Creators" /><AccessTag enabled={role.permissions.canReadInbox} label="Inbox" /><AccessTag enabled={role.permissions.canEditBusinessProfile} label="Profile" /><AccessTag enabled={role.permissions.canManageTeam} label="Team" /></div>{canManageRoles && <div className="mt-3 flex justify-end gap-2"><button type="button" onClick={() => openRoleEditor(role)} className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[#e7e2ef] px-3 text-[10px] font-bold text-[#655393] hover:bg-white"><Pencil size={11} /> Edit</button><button type="button" disabled={busyId === `role-delete:${role.id}`} onClick={() => void deleteRole(role)} className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[10px] font-bold text-[#9b6d7e] hover:bg-red-50 disabled:opacity-50"><Trash2 size={11} /> Delete</button></div>}</article>)}</div> : <p className="mt-3 rounded-xl border border-dashed border-[#e7e2ef] px-3 py-4 text-center text-[10px] text-[#9690a4]">No custom roles yet. Create one with the exact inboxes and workspace actions this team needs.</p>}</section>}

    {canManage && <section className="rounded-3xl border border-[#ece7f2] bg-white p-4 shadow-sm sm:p-6 lg:p-7">
      <div className="flex flex-wrap items-start justify-between gap-3"><div><div className="flex items-center gap-2 text-sm font-extrabold text-[#302b4e]"><UsersRound size={17} className="text-[#7b6ca8]" /> Workspace members</div><p className="mt-1 text-xs text-[#89839a]">{overview.team.length} real member{overview.team.length === 1 ? "" : "s"}{previewMembers.length > 0 && <span> · {previewMembers.length} local preview account{previewMembers.length === 1 ? "" : "s"}</span>}</p><p className="mt-1 max-w-2xl text-[10px] leading-4 text-[#9690a4]">These are roles inside this Business workspace only; they never grant WeCollab platform-admin access. Change a member’s role on their row. <strong className="font-semibold text-[#746d84]">Permissions</strong> opens detailed inbox, mailbox, and creator access. Business Admin has full workspace access; use Sender or Viewer for custom permissions.</p></div><div className="flex w-full flex-wrap gap-2 sm:w-auto"><label className="relative min-w-[180px] flex-1 sm:w-64 sm:flex-none"><Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#9690a4]" /><input value={memberSearch} onChange={(event) => setMemberSearch(event.target.value)} placeholder="Find a member" aria-label="Search workspace members" className="h-9 w-full rounded-full border border-[#e7e2ef] bg-[#fbfaff] pl-9 pr-3 text-xs text-[#302b4e] outline-none placeholder:text-[#a49db1] focus:border-[#8e80bf]" /></label><select value={memberRoleFilter} onChange={(event) => setMemberRoleFilter(event.target.value as typeof memberRoleFilter)} aria-label="Filter members by role" className="h-9 min-w-32 rounded-full border border-[#e7e2ef] bg-white px-3 text-xs font-semibold text-[#625b76] outline-none focus:border-[#8e80bf]"><option value="all">All roles</option><option value="owner">Owner</option><option value="admin">Business Admin</option><option value="sender">Sender</option><option value="viewer">Viewer</option><option value="custom">Custom access</option></select></div></div>
      {previewMembers.length > 0 && <div className="mt-4 flex items-start gap-2 rounded-xl border border-[#e8e2f2] bg-[#faf8fd] px-3 py-2.5 text-[10px] leading-4 text-[#77718f]"><Eye size={13} className="mt-0.5 shrink-0 text-[#7b6ca8]" /><span><strong className="font-bold text-[#625486]">Local preview data.</strong> Sample roles and permissions are editable to preview the controls, but changes stay in this browser session and are never saved to real accounts.</span></div>}

      <div className="mt-4 space-y-3">
        {filteredMembers.map((member) => {
          const isPreview = member.userId.startsWith("preview-")
          const isCurrentUser = member.userId === overview.membership.userId
          const isExpanded = expandedMemberId === member.userId
          const isFullAccess = member.role === "owner" || member.role === "admin"
          const inboxScope = isFullAccess ? "All inboxes" : !member.permissions.canReadInbox ? "No inbox access" : member.permissions.mailboxIds === null ? "All inboxes" : `${member.permissions.mailboxIds.length} inbox${member.permissions.mailboxIds.length === 1 ? "" : "es"}`
          return <article key={member.userId} className={`overflow-hidden rounded-2xl border bg-white transition ${isPreview ? "border-dashed border-[#d9d0e9]" : "border-[#ece7f2]"}`}>
            <div className="flex flex-wrap items-center gap-3 p-3.5 sm:p-4">
              <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-black ${isFullAccess ? "bg-[#f3effb] text-[#6d5da2]" : "bg-[#f7f5fa] text-[#81798f]"}`}>{member.name.slice(0, 1).toUpperCase()}</span>
              <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="truncate text-sm font-bold text-[#3b3655]">{member.name}</span>{isCurrentUser && <span className="rounded-full bg-[#f3effb] px-2 py-0.5 text-[9px] font-bold text-[#6d5da2]">You</span>}{isPreview && <span className="rounded-full bg-[#faf5e8] px-2 py-0.5 text-[9px] font-bold text-[#98701c]">Preview</span>}{member.permissionsCustomized && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[9px] font-bold text-amber-800">Role modified</span>}</div><div className="mt-1 break-all text-[10px] leading-4 text-[#9690a4]">{member.platformEmail || member.email}</div><div className="mt-1 flex flex-wrap items-center gap-x-2 text-[9px] text-[#aaa4b8]"><span>{joinedLabel(member.joinedAt)}</span>{member.platformEmail && member.email.toLowerCase() !== member.platformEmail.toLowerCase() && <span>Recovery: {member.email}</span>}</div></div>
              <div className="grid w-full shrink-0 grid-cols-[minmax(0,1fr)_minmax(112px,132px)_36px] items-end gap-2 sm:ml-auto sm:w-auto sm:grid-cols-[166px_140px_36px]">
                <label className="flex min-w-0 flex-col gap-1"><span className="text-[8px] font-extrabold uppercase tracking-wide text-[#9690a4]">Business role</span><select key={`${member.userId}-${roleSelectionVersion}`} value={assignedRoleValue(member)} disabled={member.role === "owner" || isCurrentUser || Boolean(busyId)} onChange={(event) => void changeMemberRole(member, event.target.value as AssignableRole)} aria-label={`Business workspace role for ${member.name}`} className="h-9 w-full min-w-0 rounded-xl border border-[#e7e2ef] bg-white px-2.5 text-[10px] font-bold text-[#625b76] outline-none focus:border-[#8e80bf] disabled:bg-[#faf9fc] disabled:text-[#9690a4]">{isAdmin && <option value="admin">Business Admin · full access</option>}<option value="sender">Sender</option><option value="viewer">Viewer</option><option value="custom">Custom access</option>{overview.roles.map((role) => <option key={role.id} value={`role:${role.id}`}>{role.name}</option>)}{member.role === "owner" && <option value="owner">Owner · full access</option>}</select></label>
                <button type="button" onClick={() => setExpandedMemberId(isExpanded ? "" : member.userId)} aria-expanded={isExpanded} title={isExpanded ? "Hide permissions" : "View permissions"} className="inline-flex h-9 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-[#e7e2ef] px-2 text-[10px] font-bold text-[#655393] transition hover:bg-[#faf8fd]"><ChevronDown size={13} className={`shrink-0 transition-transform ${isExpanded ? "rotate-180" : ""}`} /><span>Permissions</span></button>
                {member.role !== "owner" && !isPreview && !isCurrentUser ? <button type="button" onClick={() => void removeMember(member.userId)} disabled={Boolean(busyId)} aria-label={`Remove ${member.name}`} title="Remove teammate" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[#a47a8e] transition hover:bg-red-50 disabled:opacity-40"><Trash2 size={15} /></button> : <span aria-hidden="true" className="h-9 w-9" />}
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5 border-t border-[#f2eef6] bg-[#fcfbfd] px-3.5 py-2.5 sm:px-4"><AccessTag enabled={isFullAccess || member.permissions.canReadInbox} label={inboxScope} /><AccessTag enabled={isFullAccess || member.permissions.canSendEmail} label="Send and reply" /><AccessTag enabled={isFullAccess || member.permissions.canManageInbox} label="Organize inbox" /><AccessTag enabled={isFullAccess || member.permissions.canSearchCreators} label="Search creators" /><AccessTag enabled={member.permissions.canEditBusinessProfile} label="Edit profile" /><AccessTag enabled={member.permissions.canManageCreatorVisibility} label="Share email" /><AccessTag enabled={member.showEmailToCreators} label={member.showEmailToCreators ? "Visible to creators" : "Hidden from creators"} /></div>
            {isExpanded && <div className="border-t border-[#f0edf5] px-3.5 pb-4 sm:px-4">{member.role === "owner" ? <p className="pt-4 text-[11px] leading-5 text-[#89839a]">Owner is the creator and highest role. It has full access and is protected. This is separate from WeCollab platform administration.</p> : member.role === "admin" ? <><div className="mt-3 rounded-xl border border-[#e8e2f2] bg-[#faf8fd] p-3 text-[11px] leading-5 text-[#746b8b]"><strong className="font-bold text-[#625486]">Business Admin is a full-access preset.</strong> Its workspace permissions are locked. This does not grant WeCollab platform-admin access.</div><PermissionEditor permissions={member.permissions} basePermissions={member.roleBasePermissions} mailboxes={isPreview ? permissionMailboxes : overview.mailboxes} showEmailToCreators={member.showEmailToCreators} canToggleCreatorVisibility={isAdmin || overview.membership.permissions.canManageCreatorVisibility} disabled={Boolean(busyId)} lockAccessControls onSave={(next, nextShowEmailToCreators) => void saveMember(member, next, nextShowEmailToCreators)} /></> : <PermissionEditor permissions={member.permissions} basePermissions={member.roleBasePermissions} mailboxes={isPreview ? permissionMailboxes : overview.mailboxes} showEmailToCreators={member.showEmailToCreators} canToggleCreatorVisibility={isAdmin || overview.membership.permissions.canManageCreatorVisibility} disabled={Boolean(busyId)} onSave={(next, nextShowEmailToCreators) => void saveMember(member, next, nextShowEmailToCreators)} />}</div>}
          </article>
        })}
        {filteredMembers.length === 0 && <div className="rounded-2xl border border-dashed border-[#e5dfed] px-4 py-10 text-center"><UsersRound size={22} className="mx-auto text-[#c5bed1]" /><p className="mt-2 text-xs font-semibold text-[#625b76]">No members match those filters.</p><button type="button" onClick={() => { setMemberSearch(""); setMemberRoleFilter("all") }} className="mt-2 text-[10px] font-bold text-[#655393] hover:underline">Clear search and role</button></div>}
      </div>
    </section>}

    {canManage && previewRoleChanges.length > 0 && <details open className="mt-4 overflow-hidden rounded-2xl border border-[#e8e2f2] bg-white shadow-sm"><summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3.5"><Clock3 size={15} className="text-[#7b6ca8]" /><span className="text-xs font-bold text-[#3b3655]">Recent activity</span><span className="rounded-full bg-[#faf5e8] px-2 py-0.5 text-[8px] font-bold uppercase tracking-wide text-[#98701c]">Sample preview</span><span className="ml-auto text-[10px] text-[#9690a4]">Local only</span></summary><div className="border-t border-[#f0edf5] px-4 py-1">{previewRoleChanges.map((activity) => <div key={activity.id} className="flex gap-3 border-b border-[#f6f3f8] py-3 last:border-0"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#8d7dbb]" /><div className="min-w-0 flex-1"><div className="text-[10px] font-bold text-[#625486]">{activity.title}</div><p className="mt-0.5 text-[11px] leading-5 text-[#746d84]">{activity.detail}</p></div><span className="shrink-0 text-[9px] text-[#aaa4b8]">{new Date(Date.now() - activity.hoursAgo * 3_600_000).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span></div>)}</div><p className="border-t border-[#f0edf5] bg-[#fcfbfd] px-4 py-2.5 text-[9px] text-[#9690a4]">These sample events demonstrate the future audit-log layout. They are not real member actions and are not saved.</p></details>}

    {createModalOpen && <Portal><div className="fixed inset-0 z-[1300] flex items-center justify-center bg-black/50 p-3 backdrop-blur-sm sm:p-5" onMouseDown={(event) => { if (event.target === event.currentTarget && !busyId) setCreateModalOpen(false) }}><section role="dialog" aria-modal="true" aria-labelledby="create-team-account-title" onMouseDown={(event) => event.stopPropagation()} className="flex max-h-[94dvh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-[#e6e1ed] bg-white shadow-2xl">
      <header className="flex shrink-0 items-start gap-3 border-b border-[#eeeaf4] px-5 py-4 sm:px-6"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#f3effb] text-[#6d5da2]"><Plus size={18} /></span><div className="min-w-0 flex-1"><h2 id="create-team-account-title" className="text-sm font-extrabold text-[#302b4e]">Create a team account</h2><p className="mt-1 text-[11px] leading-5 text-[#89839a]">Set up a fixed WeCollably sign-in address, recovery email, and the access this teammate needs.</p></div><button type="button" onClick={() => setCreateModalOpen(false)} disabled={Boolean(busyId)} aria-label="Close" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#77718b] transition hover:bg-[#f3f1f7] disabled:opacity-40"><X size={17} /></button></header>
      <form onSubmit={createTeamAccount} className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6">
          <section><p className="mb-3 text-[10px] leading-5 text-[#89839a]">Choose one available sign-in address. The business name is concatenated without separators, and uniqueness is checked again before account creation. The teammate sets a password through a secure link sent to their recovery email.</p><div className="grid gap-3 sm:grid-cols-2">
            <label><span className="mb-1.5 block text-[10px] font-extrabold uppercase tracking-wide text-[#746d84]">First name</span><input autoComplete="given-name" required minLength={2} maxLength={80} value={firstName} onChange={(event) => { setFirstName(event.target.value); setLoginOptions([]); setSelectedLoginEmail("") }} placeholder="First name" className="h-11 w-full rounded-xl border border-[#e7e2ef] bg-white px-3 text-sm text-[#302b4e] outline-none focus:border-[#8e80bf]" /></label>
            <label><span className="mb-1.5 block text-[10px] font-extrabold uppercase tracking-wide text-[#746d84]">Last name</span><input autoComplete="family-name" required minLength={2} maxLength={80} value={lastName} onChange={(event) => { setLastName(event.target.value); setLoginOptions([]); setSelectedLoginEmail("") }} placeholder="Last name" className="h-11 w-full rounded-xl border border-[#e7e2ef] bg-white px-3 text-sm text-[#302b4e] outline-none focus:border-[#8e80bf]" /></label>
            <fieldset className="sm:col-span-2"><legend className="mb-1.5 text-[10px] font-extrabold uppercase tracking-wide text-[#746d84]">Choose a WeCollably sign-in email</legend>{loginOptionsLoading ? <div role="status" className="flex h-11 items-center gap-2 rounded-xl border border-[#e7e2ef] bg-[#f8f7fb] px-3 text-xs font-semibold text-[#77718f]"><LoaderCircle size={14} className="animate-spin" /> Checking available addresses…</div> : loginOptions.length ? <div className="grid gap-2 sm:grid-cols-2">{loginOptions.map((email, index) => <label key={email} className={`flex min-w-0 cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2.5 transition ${selectedLoginEmail === email ? "border-[#b9add8] bg-[#f5f1fb]" : "border-[#e7e2ef] bg-white hover:bg-[#faf9fc]"}`}><input type="radio" name="business-team-login-email" checked={selectedLoginEmail === email} onChange={() => setSelectedLoginEmail(email)} className="h-4 w-4 shrink-0 accent-[#66558f]" /><span className="min-w-0 flex-1 break-all text-xs font-semibold text-[#514a68]">{email}</span>{index === 0 && <span className="shrink-0 rounded-full bg-white px-2 py-1 text-[8px] font-bold uppercase tracking-wide text-[#7666a6]">Suggested</span>}</label>)}</div> : <div className={`rounded-xl border px-3 py-2.5 text-[10px] ${loginOptionsError ? "border-amber-200 bg-amber-50 text-amber-800" : "border-dashed border-[#e7e2ef] bg-[#faf9fc] text-[#9690a4]"}`}>{loginOptionsError || "Enter first and last name to see available sign-in options."}</div>}<span className="mt-1 block text-[10px] text-[#9690a4]">If a name is already in use, choose another available option.</span></fieldset>
            <label className="sm:col-span-2"><span className="mb-1.5 block text-[10px] font-extrabold uppercase tracking-wide text-[#746d84]">Security / recovery email</span><input type="email" autoComplete="email" required value={recoveryEmail} onChange={(event) => setRecoveryEmail(event.target.value)} placeholder="teammate@company.com" className="h-11 w-full rounded-xl border border-[#e7e2ef] bg-white px-3 text-sm text-[#302b4e] outline-none focus:border-[#8e80bf]" /><span className="mt-1 block text-[10px] text-[#9690a4]">Used for password setup and recovery. This is not the sign-in address.</span></label>
          </div></section>
          <section className="rounded-2xl border border-[#eeeaf5] p-3 sm:p-4">
            <div className="mb-1 text-xs font-bold text-[#3b3655]">Initial access</div>
            <p className="mb-2 text-[10px] text-[#9690a4]">Choose a saved role, then make any one-time adjustments for this teammate.</p>
            <label className="mb-3 block max-w-lg">
              <span className="mb-1 block text-[9px] font-extrabold uppercase tracking-wide text-[#746d84]">Workspace role</span>
              <select value={createRoleValue} onChange={(event) => setCreateRole(event.target.value as AssignableRole)} className="h-10 w-full rounded-xl border border-[#e7e2ef] bg-white px-3 text-xs font-bold text-[#625b76] outline-none focus:border-[#8e80bf]">
                <option value="custom">Custom access · configure below</option>
                <option value="sender">Sender · send and organize selected inboxes</option>
                <option value="viewer">Viewer · read selected inboxes</option>
                {isAdmin && <option value="admin">Business Admin · full workspace access</option>}
                {overview.roles.map((role) => <option key={role.id} value={`role:${role.id}`}>{role.name}</option>)}
              </select>
            </label>
            <PermissionEditor
              permissions={permissions}
              basePermissions={createRoleValue.startsWith("role:")
                ? overview.roles.find((role) => role.id === createRoleValue.slice(5))?.permissions
                : createRoleValue === "custom" ? undefined : createRoleBasePermissions || undefined}
              mailboxes={overview.mailboxes}
              onChange={setPermissions}
              showEmailToCreators={showEmailToCreators}
              canToggleCreatorVisibility={isAdmin || overview.membership.permissions.canManageCreatorVisibility}
              onShowEmailToCreatorsChange={setShowEmailToCreators}
              lockAccessControls={createRoleValue === "admin"}
            />
          </section>
          {error && <p role="alert" className="rounded-xl border border-red-100 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">{error}</p>}
        </div>
        <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-[#eeeaf4] bg-[#fcfbfd] px-5 py-3.5 sm:px-6"><span className="hidden text-[10px] text-[#9690a4] sm:inline">No password is set by the administrator.</span><div className="ml-auto flex gap-2"><button type="button" onClick={() => setCreateModalOpen(false)} disabled={Boolean(busyId)} className="h-10 rounded-full px-4 text-xs font-semibold text-[#746d84] hover:bg-[#f3f1f7] disabled:opacity-40">Cancel</button><button type="submit" disabled={busyId === "create-account" || loginOptionsLoading || !selectedLoginEmail || !firstName.trim() || !lastName.trim() || !recoveryEmail.trim()} className="inline-flex h-10 items-center gap-2 rounded-full gradient-brand px-5 text-xs font-bold text-white shadow-sm disabled:opacity-50"><Plus size={14} />{busyId === "create-account" ? "Creating account…" : "Create account"}</button></div></footer>
      </form>
    </section></div></Portal>}

    {roleModalOpen && <Portal><div className="fixed inset-0 z-[1310] flex items-center justify-center bg-black/50 p-3 backdrop-blur-sm sm:p-5" onMouseDown={(event) => { if (event.target === event.currentTarget && !busyId) setRoleModalOpen(false) }}><form role="dialog" aria-modal="true" aria-labelledby="business-role-dialog-title" onSubmit={saveCustomRole} onMouseDown={(event) => event.stopPropagation()} className="flex max-h-[94dvh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-[#e6e1ed] bg-white shadow-2xl">
      <header className="flex shrink-0 items-start gap-3 border-b border-[#eeeaf4] px-5 py-4 sm:px-6"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#f3effb] text-[#6d5da2]"><KeyRound size={18} /></span><div className="min-w-0 flex-1"><h2 id="business-role-dialog-title" className="text-sm font-extrabold text-[#302b4e]">{editingRole ? `Edit ${editingRole.name}` : "Create a custom role"}</h2><p className="mt-1 text-[11px] leading-5 text-[#89839a]">Select reusable workspace permissions and access separately for each inbox. New inboxes stay unassigned until you edit the role.</p></div><button type="button" onClick={() => setRoleModalOpen(false)} disabled={Boolean(busyId)} aria-label="Close" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#77718b] transition hover:bg-[#f3f1f7] disabled:opacity-40"><X size={17} /></button></header>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6"><div className="grid gap-3 sm:grid-cols-2"><label><span className="mb-1.5 block text-[10px] font-extrabold uppercase tracking-wide text-[#746d84]">Role name</span><input autoFocus required minLength={2} maxLength={60} value={roleName} onChange={(event) => setRoleName(event.target.value)} placeholder="Partnerships coordinator" className="h-10 w-full rounded-xl border border-[#e7e2ef] bg-white px-3 text-sm text-[#302b4e] outline-none focus:border-[#8e80bf]" /></label><label><span className="mb-1.5 block text-[10px] font-extrabold uppercase tracking-wide text-[#746d84]">Description · optional</span><input maxLength={240} value={roleDescription} onChange={(event) => setRoleDescription(event.target.value)} placeholder="Can manage outreach for the partnerships team." className="h-10 w-full rounded-xl border border-[#e7e2ef] bg-white px-3 text-sm text-[#302b4e] outline-none focus:border-[#8e80bf]" /></label></div><section className="rounded-2xl border border-[#eeeaf5] p-3 sm:p-4"><div className="mb-1 text-xs font-bold text-[#3b3655]">Role permissions</div><p className="mb-2 text-[10px] leading-5 text-[#9690a4]">When assigned, members inherit these permissions. Updating this role updates members who have not overridden a setting.</p><PermissionEditor permissions={rolePermissions} mailboxes={overview.mailboxes} onChange={setRolePermissions} showEmailToCreators={false} includeCreatorVisibilitySetting={false} canToggleCreatorVisibility={false} disabled={busyId === "role-save"} /></section>{error && <p role="alert" className="rounded-xl border border-red-100 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">{error}</p>}</div>
      <footer className="flex shrink-0 justify-end gap-2 border-t border-[#eeeaf4] bg-[#fcfbfd] px-5 py-3.5 sm:px-6"><button type="button" onClick={() => setRoleModalOpen(false)} disabled={Boolean(busyId)} className="h-10 rounded-full px-4 text-xs font-semibold text-[#746d84] hover:bg-[#f3f1f7] disabled:opacity-40">Cancel</button><button type="submit" disabled={busyId === "role-save" || !roleName.trim()} className="inline-flex h-10 items-center gap-2 rounded-full gradient-brand px-5 text-xs font-bold text-white shadow-sm disabled:opacity-50"><Check size={14} />{busyId === "role-save" ? "Saving role…" : editingRole ? "Save role" : "Create role"}</button></footer>
    </form></div></Portal>}
  </main>
}

function PermissionEditor({ permissions, mailboxes, onChange, onSave, showEmailToCreators, onShowEmailToCreatorsChange, disabled = false, lockAccessControls = false, basePermissions, includeCreatorVisibilitySetting = true, canToggleCreatorVisibility = true }: {
  permissions: BusinessAccessPermissions
  mailboxes: BusinessWorkspaceOverview["mailboxes"]
  onChange?: (permissions: BusinessAccessPermissions) => void
  onSave?: (permissions: BusinessAccessPermissions, showEmailToCreators: boolean) => void
  showEmailToCreators: boolean
  onShowEmailToCreatorsChange?: (visible: boolean) => void
  disabled?: boolean
  lockAccessControls?: boolean
  basePermissions?: BusinessAccessPermissions
  includeCreatorVisibilitySetting?: boolean
  canToggleCreatorVisibility?: boolean
}) {
  const [draft, setDraft] = useState(permissions)
  const [draftShowEmailToCreators, setDraftShowEmailToCreators] = useState(showEmailToCreators)
  const [mailboxSearch, setMailboxSearch] = useState("")
  const [saving, setSaving] = useState(false)
  useEffect(() => setDraft(permissions), [permissions])
  useEffect(() => setDraftShowEmailToCreators(showEmailToCreators), [showEmailToCreators])
  const dirty = JSON.stringify(draft) !== JSON.stringify(permissions) || draftShowEmailToCreators !== showEmailToCreators
  const accessDisabled = disabled || lockAccessControls
  const normalizedMailboxSearch = mailboxSearch.trim().toLowerCase()
  const filteredMailboxes = normalizedMailboxSearch
    ? mailboxes.filter((mailbox) => [mailbox.address, mailbox.localPart, mailbox.displayName, mailbox.isPrimary ? "business inbox" : "team inbox"]
      .some((value) => String(value || "").toLowerCase().includes(normalizedMailboxSearch)))
    : mailboxes
  const set = (next: BusinessAccessPermissions) => { setDraft(next); onChange?.(next) }
  const generalPermissions: Array<{ key: keyof Pick<BusinessAccessPermissions, "canSearchCreators" | "canEditBusinessProfile" | "canManageCreatorVisibility" | "canManageTeam" | "canManageRoles">; label: string; description: string }> = [
    { key: "canSearchCreators", label: "Search creators", description: "Browse and filter creator profiles." },
    { key: "canEditBusinessProfile", label: "Edit Business profile", description: "Change the workspace name, categories, description, contacts, logo and banner." },
    { key: "canManageCreatorVisibility", label: "Share team emails with creators", description: "Control whether team inbox addresses appear in the Creator directory." },
    { key: "canManageTeam", label: "Manage team accounts", description: "Create, update and remove non-admin team accounts." },
    { key: "canManageRoles", label: "Manage custom roles", description: "Create and edit reusable permission sets within your own access limits." },
  ]
  const generalSource = (key: typeof generalPermissions[number]["key"]) => !basePermissions ? null : draft[key] === basePermissions[key] ? "Role" : "Individual"
  const renderGeneralPermission = ({ key, label, description }: typeof generalPermissions[number]) => {
    const source = generalSource(key)
    const checked = draft[key]
    return <label key={key} className={`flex min-w-0 items-start gap-2.5 rounded-xl border border-[#eeeaf5] bg-white p-3 ${accessDisabled ? "opacity-60" : "cursor-pointer"}`}><input type="checkbox" checked={checked} disabled={accessDisabled} onChange={(event) => set({ ...draft, [key]: event.target.checked })} className={`mt-0.5 h-4 w-4 ${source === "Individual" ? "accent-[#d18b32]" : "accent-[#5e51a8]"}`} /><span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-1.5 text-xs font-bold text-[#3b3655]">{label}{source && <span className={`rounded-full px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-wide ${source === "Role" ? "bg-[#f2eef9] text-[#655393]" : "bg-amber-50 text-amber-800"}`}>{source === "Role" ? "Role" : "Custom"}</span>}</span><span className="mt-0.5 block text-[10px] leading-4 text-[#9690a4]">{description}</span></span></label>
  }
  const renderCreatorVisibilitySetting = () => <div className={`flex min-w-0 flex-col justify-between gap-3 rounded-xl border border-[#eeeaf5] bg-white p-3 ${disabled || !canToggleCreatorVisibility ? "opacity-60" : ""}`}>
    <div className="flex min-w-0 items-start gap-2.5">
      <span className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${draftShowEmailToCreators ? "bg-emerald-50 text-emerald-700" : "bg-[#f4f1f8] text-[#746d84]"}`}>{draftShowEmailToCreators ? <Eye size={15} /> : <EyeOff size={15} />}</span>
      <span className="min-w-0"><span className="block text-xs font-bold text-[#3b3655]">Show team email to creators</span><span className="mt-0.5 block text-[10px] leading-4 text-[#9690a4]">{draftShowEmailToCreators ? "Visible on the Business brand. Existing conversations stay in the inbox if hidden later." : "Hide this teammate’s address from the Creator directory."}</span></span>
    </div>
    <label className={`flex w-fit shrink-0 cursor-pointer items-center gap-2 rounded-full border px-3 py-2 text-[10px] font-bold transition ${draftShowEmailToCreators ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-[#e7e2ef] bg-[#faf9fc] text-[#77718f]"} ${disabled ? "cursor-not-allowed" : ""}`}>
      <input type="checkbox" role="switch" aria-label="Show this team email to creators" checked={draftShowEmailToCreators} disabled={disabled || !canToggleCreatorVisibility} onChange={(event) => { setDraftShowEmailToCreators(event.target.checked); onShowEmailToCreatorsChange?.(event.target.checked) }} className="h-4 w-4 accent-[#5e51a8]" />
      {draftShowEmailToCreators ? "Visible" : "Hidden"}
    </label>
  </div>
  const mailboxPermission = (mailboxId: string) => {
    if (draft.mailboxPermissions) return draft.mailboxPermissions.find((item) => item.mailboxId === mailboxId)
      || { mailboxId, canReadInbox: false, canManageInbox: false, canSendEmail: false }
    const inScope = draft.mailboxIds === null || draft.mailboxIds.includes(mailboxId)
    const canReadInbox = inScope && draft.canReadInbox
    return {
      mailboxId,
      canReadInbox,
      canManageInbox: canReadInbox && draft.canManageInbox,
      canSendEmail: canReadInbox && draft.canSendEmail,
    }
  }
  const mailboxPermissionFrom = (source: BusinessAccessPermissions | undefined, mailboxId: string) => {
    if (!source) return null
    if (source.mailboxPermissions) return source.mailboxPermissions.find((item) => item.mailboxId === mailboxId)
      || { mailboxId, canReadInbox: false, canManageInbox: false, canSendEmail: false }
    const inScope = source.mailboxIds === null || source.mailboxIds.includes(mailboxId)
    const canReadInbox = inScope && source.canReadInbox
    return { mailboxId, canReadInbox, canManageInbox: canReadInbox && source.canManageInbox, canSendEmail: canReadInbox && source.canSendEmail }
  }
  const toggleMailboxPermission = (mailboxId: string, key: "canReadInbox" | "canManageInbox" | "canSendEmail", value: boolean) => {
    const currentById = new Map(mailboxes.map((mailbox) => [mailbox.id, mailboxPermission(mailbox.id)]))
    const current = currentById.get(mailboxId) || { mailboxId, canReadInbox: false, canManageInbox: false, canSendEmail: false }
    const updated = { ...current, [key]: value }
    if (key === "canReadInbox" && !value) { updated.canManageInbox = false; updated.canSendEmail = false }
    if ((key === "canManageInbox" || key === "canSendEmail") && value) updated.canReadInbox = true
    currentById.set(mailboxId, updated)
    const mailboxPermissions = mailboxes.map((mailbox) => currentById.get(mailbox.id)!).filter(Boolean)
    const mailboxIds = mailboxPermissions.filter((item) => item.canReadInbox).map((item) => item.mailboxId)
    set({
      ...draft,
      canReadInbox: mailboxPermissions.some((item) => item.canReadInbox),
      canManageInbox: mailboxPermissions.some((item) => item.canManageInbox),
      canSendEmail: mailboxPermissions.some((item) => item.canSendEmail),
      mailboxIds,
      mailboxPermissions,
    })
  }
  async function save() {
    if (!onSave || !dirty || saving || disabled) return
    setSaving(true)
    try { await onSave(draft, draftShowEmailToCreators) } finally { setSaving(false) }
  }
  return <div className="mt-4 rounded-2xl bg-[#faf9fc] p-4">
    {basePermissions && <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-[#eeeaf5] bg-white px-3 py-2 text-[9px] font-semibold text-[#81798f]"><span className="font-bold text-[#625b76]">Permission source</span><span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[#6d5da2]" /> From role</span><span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[#d18b32]" /> Individual override</span></div>}
    <div className="grid gap-2 sm:grid-cols-2">
      {includeCreatorVisibilitySetting ? <>
        {renderGeneralPermission(generalPermissions[0])}
        {renderCreatorVisibilitySetting()}
        {generalPermissions.slice(1).map(renderGeneralPermission)}
      </> : generalPermissions.map(renderGeneralPermission)}
    </div>
    <div className="mt-3 rounded-xl border border-[#eeeaf5] bg-white p-3">
      <div className="flex flex-wrap items-start justify-between gap-2"><div><div className="text-xs font-bold text-[#3b3655]">Business and team inbox access</div><p className="mt-1 text-[10px] leading-4 text-[#9690a4]">Choose the Business inbox or any teammate’s own inbox, then set Read, Send and Organize access separately. New addresses start with no access.</p></div><span className="rounded-full bg-[#f5f2fa] px-2.5 py-1 text-[9px] font-semibold text-[#746d84]">{mailboxes.length} inbox{mailboxes.length === 1 ? "" : "es"}</span></div>
      {mailboxes.length > 0 ? <>
        <label className="relative mt-3 block">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#9690a4]" />
          <input type="search" value={mailboxSearch} onChange={(event) => setMailboxSearch(event.target.value)} placeholder="Search inbox by name or email" aria-label="Search business and team inboxes" className="h-9 w-full rounded-xl border border-[#e7e2ef] bg-[#fdfcff] pl-9 pr-3 text-xs text-[#3b3655] outline-none placeholder:text-[#aaa4b4] focus:border-[#9a8bc5]" />
        </label>
        <div className="mt-2 hidden grid-cols-[minmax(0,1fr)_76px_76px_76px] items-center gap-2 border-b border-[#eeeaf5] px-2 pb-2 text-center text-[9px] font-bold uppercase tracking-wide text-[#9690a4] sm:grid"><span className="text-left">Email address</span><span>Read</span><span>Send</span><span>Organize</span></div>
        <div className="mt-2 grid gap-2">
          {filteredMailboxes.map((mailbox) => {
            const mailboxAccess = mailboxPermission(mailbox.id)
            const baseMailboxAccess = mailboxPermissionFrom(basePermissions, mailbox.id)
            const controls: Array<["canReadInbox" | "canSendEmail" | "canManageInbox", string]> = [["canReadInbox", "Read"], ["canSendEmail", "Send"], ["canManageInbox", "Organize"]]
            return <div key={mailbox.id} className="grid gap-2 rounded-xl border border-[#f0edf5] bg-[#fdfcff] p-2 sm:grid-cols-[minmax(0,1fr)_76px_76px_76px] sm:items-center sm:gap-2">
              <div className="min-w-0 px-1"><div className="text-[11px] font-semibold text-[#4b4561] [overflow-wrap:anywhere]">{mailbox.address}</div><div className="mt-0.5 flex flex-wrap gap-1.5 text-[9px] text-[#9690a4]">{mailbox.isPrimary ? <span>Business inbox</span> : mailbox.displayName && <span>{mailbox.displayName} · team inbox</span>}{mailbox.id.startsWith("preview-mailbox-") && <span className="rounded-full bg-[#faf5e8] px-1.5 text-[#98701c]">Preview</span>}{!mailbox.isActive && <span className="text-amber-700">Archived</span>}</div></div>
              <div className="grid grid-cols-3 gap-1 sm:contents">{controls.map(([key, label]) => { const isCustom = Boolean(baseMailboxAccess && baseMailboxAccess[key] !== mailboxAccess[key]); return <label key={key} className={`flex items-center justify-center gap-1.5 rounded-lg px-1.5 py-1.5 text-[9px] font-semibold text-[#746d84] sm:py-1 ${accessDisabled ? "opacity-55" : "cursor-pointer hover:bg-[#f4f1f8]"}`} title={`${label} access for ${mailbox.address}${baseMailboxAccess ? ` · ${isCustom ? "Individual override" : "Inherited from role"}` : ""}`}><input type="checkbox" aria-label={`${label} access for ${mailbox.address}`} checked={mailboxAccess[key]} disabled={accessDisabled || (key !== "canReadInbox" && !mailboxAccess.canReadInbox)} onChange={(event) => toggleMailboxPermission(mailbox.id, key, event.target.checked)} className={`h-3.5 w-3.5 shrink-0 ${isCustom ? "accent-[#d18b32]" : "accent-[#5e51a8]"}`} /><span className="sm:hidden">{label}</span></label>})}</div>
            </div>
          })}
          {filteredMailboxes.length === 0 && <p className="rounded-xl border border-dashed border-[#e7e2ef] bg-[#fdfcff] p-4 text-center text-[10px] text-[#9690a4]">No inboxes match “{mailboxSearch.trim()}”.</p>}
        </div>
      </> : <p className="mt-3 rounded-xl bg-[#faf9fc] p-3 text-[10px] text-[#9690a4]">No business email addresses are available yet.</p>}
      {mailboxes.length > 0 && !draft.canReadInbox && <p className="mt-2 text-[10px] font-medium text-amber-700">No inbox access selected. This teammate will not see any conversations until you enable an address.</p>}
    </div>
    {onSave && <div className="mt-3 flex justify-end"><button type="button" disabled={!dirty || saving || disabled} onClick={() => void save()} className="inline-flex h-8 items-center gap-1.5 rounded-full gradient-brand px-3 text-[10px] font-bold text-white disabled:opacity-45">{saving ? "Saving…" : <><Check size={12} /> Save changes</>}</button></div>}
  </div>
}

function AccessTag({ enabled, label }: { enabled: boolean; label: string }) {
  return <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[9px] font-semibold ${enabled ? "bg-emerald-50 text-emerald-700" : "bg-[#f2f0f5] text-[#9690a4]"}`}><span className={`h-1.5 w-1.5 rounded-full ${enabled ? "bg-emerald-500" : "bg-[#c7c1d0]"}`} />{label}</span>
}

function teamAccountErrorMessage(cause: any) {
  const code = String(cause?.message || "")
  if (code === "external_recovery_email_required") return "Use an external email address for password setup and account recovery."
  if (code === "business_member_login_email_unavailable") return "That sign-in email was just taken. The available options are refreshing; choose another and try again."
  return code.replaceAll("_", " ") || "Could not create this team account."
}
