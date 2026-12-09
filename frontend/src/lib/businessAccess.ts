import type { BusinessWorkspaceOverview } from "./api"

export function canOpenBusinessInbox(overview: BusinessWorkspaceOverview) {
  return overview.membership.permissions.canReadInbox && overview.mailboxes.length > 0
}

export function getBusinessLandingPath(overview: BusinessWorkspaceOverview) {
  if (canOpenBusinessInbox(overview)) return "/business/inbox"
  if (overview.membership.permissions.canSearchCreators) return "/business/creators"
  return "/business/home"
}

export function canOpenBusinessPath(pathname: string, overview: BusinessWorkspaceOverview) {
  if (pathname === "/business/inbox" || pathname.startsWith("/business/inbox/")) {
    return canOpenBusinessInbox(overview)
  }
  if (pathname === "/business/creators" || pathname.startsWith("/business/creators/")) {
    return overview.membership.permissions.canSearchCreators
  }
  if (pathname === "/business/manage" || pathname.startsWith("/business/manage/")) {
    return ["owner", "admin"].includes(overview.membership.role)
      || overview.membership.permissions.canManageTeam
      || overview.membership.permissions.canManageRoles
  }
  if (pathname === "/business/profile" || pathname.startsWith("/business/profile/")) {
    return overview.membership.permissions.canEditBusinessProfile
  }
  return true
}
