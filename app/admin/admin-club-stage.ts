export const clubStages = [
  ["all", "All clubs"], ["setup", "Setup required"], ["changes", "Changes requested"],
  ["waiting", "Waiting for club approval"], ["live", "Live"], ["hidden", "Hidden"],
] as const;
export type ClubStage = typeof clubStages[number][0];

export function clubStage(venue: Record<string, unknown>): Exclude<ClubStage, "all"> {
  if (venue.page_review_status === "changes_requested") return "changes";
  if (venue.page_review_status === "venue_review") return "waiting";
  if (venue.is_active !== false) return venue.has_active_club_deal === false ? "hidden" : "live";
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
      return venue.page_review_status === "venue_approved" ? "Publish page" : "Preview and send";
  }
}
