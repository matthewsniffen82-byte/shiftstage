import { mediaRejectionLabel, mediaReviewLabel } from "./media-review-label.ts";

export type ClubMediaStatus = {
  id: string; photoId: string | null; kind: string; venueId: string;
  venueName: string; status: string; reason: string | null;
  hidden?: boolean; isMain?: boolean; isPinned?: boolean | null;
  submissionState?: "draft" | "pending" | "approved" | "needs_changes";
};
export type MediaClub = { id: string; name: string; slug?: string | null };
export type MediaSubmissionDraft = { id: string; kind: string };
export type ClubMediaRequirements = { venueId: string; approvedPhotos: number; approvedVideos: number; hasApprovedMain: boolean; eligible: boolean };
export type ClubMediaState = {
  statuses: ClubMediaStatus[]; error: string; loading?: boolean; stale?: boolean;
  requirements?: ClubMediaRequirements[];
  activeClub?: (MediaClub & { workingUntil: string; audience?: { internal: boolean | null; publicGrid: boolean | null } }) | null;
  selectedClub?: MediaClub | null;
  clubs?: MediaClub[];
  filterToClub?: boolean;
  submissionDrafts?: MediaSubmissionDraft[];
};
export type ClubMediaViewState = ClubMediaState & {
  clubs: MediaClub[];
  selection: string;
  onSelectClub?: (value: string) => void;
};

export function mediaClubOptions(state: ClubMediaState) {
  const clubs = new Map<string, MediaClub>();
  for (const club of state.clubs || []) clubs.set(club.id, club);
  for (const row of state.statuses) if (row.venueId && row.venueName && !clubs.has(row.venueId)) clubs.set(row.venueId, { id: row.venueId, name: row.venueName });
  if (state.activeClub) clubs.set(state.activeClub.id, { ...clubs.get(state.activeClub.id), ...state.activeClub });
  return [...clubs.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function selectedMediaClub(state: ClubMediaState, selection = "auto", now = Date.now()): MediaClub | null {
  if (selection === "auto") return state.activeClub && Date.parse(state.activeClub.workingUntil) > now ? state.activeClub : null;
  return mediaClubOptions(state).find(club => club.id === selection) || null;
}

export function selectedClubMediaRows(state?: ClubMediaState) {
  if (!state || (state.error && !state.stale) || state.selectedClub === null) return [];
  return state.selectedClub ? state.statuses.filter(row => row.venueId === state.selectedClub?.id) : state.statuses;
}

export function mediaClubItemLabel(state: ClubMediaState | undefined, id: string, kind = "photo", platformStatus = "approved") {
  if (!state?.selectedClub) return "";
  if (state.error) return "Club approval unavailable";
  if (state.loading) return "Checking club approval…";
  if (["rejected", "denied"].includes(platformStatus)) return "Not approved for publication";
  const decision = mediaClubStatuses(selectedClubMediaRows(state), id, kind)[0]?.status;
  const club = state.selectedClub.name;
  if (decision === "rejected") return `Not approved at ${club}`;
  if (decision === "approved") return platformStatus === "approved" ? `Approved at ${club}` : `Approved at ${club} · Awaiting final approval`;
  return `Awaiting approval at ${club}`;
}

export function clubPreviewMedia<T extends { id: string; status: string; isPrimary?: boolean; distributionScope?: string }>(
  items: T[], state: ClubMediaState, kind = "photo",
): T[] {
  if (!state.selectedClub || state.error || state.loading) return [];
  return items.filter(item => item.status === "approved" && (kind !== "video" || item.distributionScope !== "feed_only")
    && mediaClubStatuses(selectedClubMediaRows(state), item.id, kind).some(row => row.status === "approved" && !row.hidden));
}

// One club's published media and unfinished updates share a single editor.
// The complete inventory is retained separately for storage limits.
export function clubEditorMedia<T extends { id: string; status: string; distributionScope?: string; editorVenueId?: string | null; previewKey?: string }>(
  items: T[], state?: ClubMediaState, kind = "photo",
): T[] {
  if (!state?.filterToClub) {
    if (!state?.selectedClub) return items;
    const rows = selectedClubMediaRows(state);
    return items.filter(item => !mediaClubStatuses(rows, item.id, kind).some(row => row.status === "rejected"));
  }
  if (!state.selectedClub || state.loading || (state.error && !state.stale)) return [];
  const rows = selectedClubMediaRows(state);
  return items.filter(item => {
    if (kind === "video" && item.distributionScope === "feed_only") return false;
    const matches = mediaClubStatuses(rows, item.id, kind);
    if (matches.length) return matches.some(row => !row.hidden && row.status !== "rejected");
    return item.previewKey && item.editorVenueId === state.selectedClub?.id;
  });
}

export function mediaClubStatuses(rows: ClubMediaStatus[], id: string | undefined, kind = "photo") {
  return id ? rows.filter(row => row.kind === kind && (row.photoId === id || row.id === id
    || id === `review:${row.id}` || id === `pending:${row.id}`)) : [];
}

export function mediaClubRejection(rows: ClubMediaStatus[], id: string | undefined, kind = "photo") {
  const rejected = mediaClubStatuses(rows, id, kind).some(row => row.status === "rejected");
  // Keep the display neutral; stored decisions remain scoped to their clubs.
  return rejected ? mediaRejectionLabel(kind === "video" ? "video" : "photo") : "";
}


type LibraryStatusItem = { id: string; status: string; moderationStatus?: string; previewKey?: string; upload?: { error?: string; label: string } };
export type MediaLibraryFilter = "all" | "approved" | "pending" | "draft" | "needs_changes";
export const MEDIA_DRAFT_LABEL = "Ready to submit";

export function mediaLibraryStatus(item: LibraryStatusItem, club: ClubMediaState | undefined, kind: "photo" | "video") {
  const row = mediaClubStatuses(selectedClubMediaRows(club), item.id, kind)[0];
  if (item.upload?.error || ["rejected", "denied", "failed"].includes(item.status) || row?.status === "rejected"
    || ["Not approved", "Upload failed", "Review delayed"].includes(mediaReviewLabel(item.status, item.moderationStatus, kind))) return "needs_changes";
  if (club?.submissionDrafts?.some(draft => draft.kind === kind && [draft.id, `review:${draft.id}`, `pending:${draft.id}`].includes(item.id))) return "draft";
  if (row?.submissionState) return row.submissionState;
  // A retained preview is not evidence of an unsubmitted upload. Use saved batch state.
  if (item.upload || item.previewKey && club?.selectedClub && !row) return "draft";
  if (item.status === "approved" && (!club?.selectedClub || row?.status === "approved")) return "approved";
  return "pending";
}

export function mediaLibraryStatusLabel(item: LibraryStatusItem, club: ClubMediaState | undefined, kind: "photo" | "video") {
  return { approved: "Approved", pending: "Pending approval", draft: item.upload && !item.upload.error ? item.upload.label : MEDIA_DRAFT_LABEL, needs_changes: "Needs changes" }[mediaLibraryStatus(item, club, kind)];
}

// A pending upload can still be a draft until the current batch has loaded.
export function onboardingSubmissionLabel(state: ReturnType<typeof mediaLibraryStatus>, club?: ClubMediaState) {
  if (state === "draft") return "Ready for review";
  if (state === "pending") return club?.submissionDrafts ? "Awaiting approval" : "Checking…";
  return null;
}
