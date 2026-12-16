export type VipVenue = { id: string; name: string; timezone: string; guestName: string };
export type VipProfileSummary = { photoCount: number; videoCount: number; followerCount?: number; profileViewsToday?: number };
export type VipProfileImages = {
  portraitUrl: string;
  avatar?: { url: string; revision: string; focalX: number; focalY: number };
};
export type VipDancer = { id: string; stage_name: string; city?: string | null; working_now: boolean; photoUrl?: string | null; previewPhotoIds?: string[]; profileSummary?: VipProfileSummary; profileImages?: VipProfileImages; profileHref?: string | null; following?: boolean; workingAlertsEnabled?: boolean; previouslyRequested?: boolean; canRequest?: boolean };
export type VipRequest = {
  id: string; venue_id: string; guest_name: string; nickname?: string; starts_at: string; timezone: string;
  dancers: Array<{ id: string; stageName: string; profileAvailable?: boolean; photoUrl?: string | null; photoSrcSet?: string | null;
    preview?: Pick<VipDancer, "city" | "working_now" | "profileSummary" | "profileImages" | "previewPhotoIds"> }>; notes: string;
  status: "pending" | "confirmed" | "declined" | "cancelled";
  response_note: string; created_at: string; updated_at?: string;
};
export type VipInvitation = { venueName: string; maskedEmail: string; expiresAt: string | null };
export type VipDashboardView = "overview" | "dancers" | "plan" | "requests" | "account";
export type VipRequestFilter = "all" | "upcoming" | "past" | VipRequest["status"];
export type VipSummary = { pending: number; upcoming: number; nextVisit: VipRequest | null; pendingVisit?: Pick<VipRequest, "starts_at" | "timezone"> | null };
export type VipState = {
  venues: VipVenue[]; selectedVenueId: string; dancers: VipDancer[]; requests: VipRequest[]; hasMore: boolean;
  summary?: VipSummary; requestCount?: number;
};
export type VenueVipState = {
  invitations: Array<{ id: string; email: string; nickname?: string; expires_at: string | null }>;
  members: Array<{ id: string; display_name: string; nickname: string }>;
  memberCount: number; membersHasMore: boolean;
  requests: VipRequest[]; hasMore: boolean; requestCount?: number;
};

export function formatVipDate(value: string, timeZone: string) {
  return new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone }).format(new Date(value));
}

export function vipLocalDate(timeZone: string, now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  return ["year", "month", "day"].map(key => parts.find(part => part.type === key)?.value).join("-");
}
