import type { BusinessWorkspaceOverview } from "./api"

export function canOpenBusinessInbox(overview: BusinessWorkspaceOverview) {
  return overview.membership.permissions.canReadInbox && overview.mailboxes.length > 0
}

export function getBusinessLandingPath(_overview: BusinessWorkspaceOverview) {
  // Home is the default destination after sign-in for every Business member.
  // Keep permission fallbacks predictable too: a blocked deep link returns to Home.
  return "/business/home"
}

export function canOpenBusinessPath(pathname: string, overview: BusinessWorkspaceOverview) {
  if (pathname === "/business/inbox" || pathname.startsWith("/business/inbox/")) {
    return canOpenBusinessInbox(overview)
  }
  if (pathname === "/business/creators" || pathname.startsWith("/business/creators/")) {
    return overview.membership.permissions.canSearchCreators
  }
  if (pathname === "/business/campaigns" || pathname.startsWith("/business/campaigns/")) {
    return overview.membership.permissions.canManageCampaigns
  }
  if (pathname === "/business/manage" || pathname.startsWith("/business/manage/")) {
    return ["owner", "admin"].includes(overview.membership.role)
      || overview.membership.permissions.canManageTeam
      || overview.membership.permissions.canManageRoles
  }
  if (pathname === "/business/profile" || pathname.startsWith("/business/profile/")) {
    // Every workspace member can view the shared Business card. The profile
    // page itself hides editing controls and fields unless edit permission is granted.
    return true
  }
  return true
}
