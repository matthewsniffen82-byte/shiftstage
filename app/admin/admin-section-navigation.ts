export const ADMIN_REVIEW_SECTIONS = [
  { id: "media", label: "Review media" },
  { id: "reports", label: "Reports" },
] as const;

export const ADMIN_CLUB_SECTIONS = [
  { id: "directory", label: "Club accounts" },
  { id: "requests", label: "Requests" },
  { id: "guests", label: "Guest operations" },
  { id: "tools", label: "Club tools" },
] as const;

export const ADMIN_TOOL_SECTIONS = [
  { id: "compliance", label: "Safety & privacy" },
  { id: "support", label: "Messages" },
  { id: "platform", label: "Platform" },
  { id: "team", label: "Staff access" },
  { id: "history", label: "Archive" },
] as const;

export function savedAdminSection(workspace: string, section: string | null) {
  const sections = workspace === "approvals" ? ADMIN_REVIEW_SECTIONS
    : workspace === "clubs" ? ADMIN_CLUB_SECTIONS : workspace === "more" ? ADMIN_TOOL_SECTIONS : [];
  return sections.find(item => item.id === section)?.id;
}

export function clearAdminSettingsHash() {
  const { hash, pathname, search } = window.location;
  if (hash === "#admin-account-settings" || hash === "#admin-staff-security") {
    window.history.replaceState(window.history.state, "", pathname + search);
  }
}

export function adminSectionForPanel(workspace: string, panel: string): string | null {
  if (!panel) return null;
  if (workspace === "approvals") {
    if (panel === "admin-reports" || panel === "admin-urgent-reports") return "reports";
    return "media";
  }
  if (workspace === "clubs") {
    if (["admin-club-requests", "admin-club-approval-history", "admin-deal-requests", "admin-club-page-changes"].includes(panel)) return "requests";
    if (panel === "admin-guest-operations") return "guests";
    if (["admin-tap-stickers", "admin-deal-attribution"].includes(panel)) return "tools";
    return "directory";
  }
  if (workspace === "more") {
    if (panel === "admin-compliance") return "compliance";
    if (panel === "admin-staff-access") return "team";
    if (panel === "admin-inbox-archive") return "history";
    if (["admin-dmca", "admin-monitoring", "admin-rankings", "admin-pilot-analytics"].includes(panel)) return "platform";
    return "support";
  }
  return null;
}
