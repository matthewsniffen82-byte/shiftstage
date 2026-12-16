export const clubStages = [
  ["all", "All clubs"], ["setup", "Setup required"], ["changes", "Changes requested"],
  ["waiting", "Waiting for club approval"], ["live", "Live"], ["hidden", "Hidden"],
] as const;
export type ClubStage = typeof clubStages[number][0];

export const clubAccountSections = [
  { id: "overview", label: "Overview" }, { id: "page", label: "Club page" }, { id: "deals", label: "Deals" },
  { id: "access", label: "Access" }, { id: "equipment", label: "Equipment" }, { id: "settings", label: "Settings" },
] as const;

export function clubStepSection(step: string) {
  switch (step) {
    case "application": case "access": return "access";
    case "page": case "hours": case "branding": return "page";
    case "deal": return "deals";
    case "tables": case "stickers": return "equipment";
    case "visibility": return "settings";
    default: return "overview";
  }
}

// The listing, filters and visibility actions must agree even when approval
// survives removal of the club's last live offer.
export function clubAccountStatus(venue: Record<string, unknown>) {
  const stage = clubStage(venue);
  const needsDeal = stage === "hidden" && venue.is_active === true;
  const canRestore = stage === "hidden" && venue.is_active === false
    && venue.page_review_status === "published" && Boolean(venue.published_at);
  const label = stage === "live" ? "Live" : stage === "hidden" ? "Hidden"
    : stage === "waiting" ? "Awaiting approval" : stage === "changes" ? "Changes requested"
    : venue.page_review_status === "venue_approved" ? "Club approved" : "Setup required";
  return { stage, label, needsDeal, canRestore, canHide: stage === "live" };
}

export function clubStage(venue: Record<string, unknown>): Exclude<ClubStage, "all"> {
  if (venue.page_review_status === "changes_requested") return "changes";
  if (venue.page_review_status === "venue_review") return "waiting";
  if (venue.is_active === true) return venue.has_active_club_deal === false ? "hidden" : "live";
  if (venue.published_at || venue.page_review_status === "published") return "hidden";
  return "setup";
}

export function clubNextStep(venue: Record<string, unknown>, missing?: string) {
  switch (clubStage(venue)) {
    case "hidden": return venue.is_active ? "Add an active deal" : "Review before restoring";
    case "waiting": return "View or resend review";
    case "changes": return "Review requested edits";
    case "live": return "Manage club";
    case "setup":
      if (!venue.owner_user_id && !venue.ownerUserId) return "Connect manager";
      if (missing) return "Complete " + missing.toLowerCase();
      return venue.page_review_status === "venue_approved" ? "Review approved page" : "Preview and send";
  }
}
