import type { VenueWeeklyHours } from "./venue-weekly-hours";
export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type UserRole = "customer" | "dancer" | "venue" | "admin";
export type AccountState = "active" | "disabled" | "deleted";
export type DancerStatus = "draft" | "pending_review" | "approved" | "rejected" | "disabled";
export type ShiftStatus = "draft" | "posted" | "cancelled" | "completed";
export type ReviewStatus = "pending" | "approved" | "rejected";
export type SocialPlatform = "instagram" | "tiktok" | "snapchat" | "x" | "onlyfans";
export type NotificationChannel = "in_app" | "push" | "email";
export type LocationStatus = "self_reported" | "location_confirmed" | "club_confirmed";
export type DealSourceType = "club_page" | "dancer_profile";
export type ClubDealOfferType = "admission" | "other";
export type RedemptionStatus = "generated" | "redeemed" | "expired" | "voided";
export type CommissionStatus = "pending" | "available" | "payout_processing" | "paid" | "reversed" | "failed";
export type NotificationType =
  | "shift_posted"
  | "shift_updated"
  | "shift_cancelled"
  | "ranking_milestone"
  | "approval_status"
  | "venue_claim_status"
  | "venue_publication_status"
  | "venue_affiliation_status"
  | "tv_video_status"
  | "dmca_status"
  | "support_message"
  | "engagement"
  | "weekly_summary";

export type Database = {
  public: {
    Tables: Record<string, never>;
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: {
      user_role: UserRole;
      dancer_status: DancerStatus;
      shift_status: ShiftStatus;
      social_platform: SocialPlatform;
      notification_channel: NotificationChannel;
      notification_type: NotificationType;
      account_state: AccountState;
    };
  };
};

export type DancrAccount = {
  id: string;
  role: UserRole;
  displayName: string | null;
  email: string | null;
  accountState: AccountState;
};

export type CustomerProfile = {
  userId: string;
  city: string;
  notificationSettings: Record<string, Json>;
};

export type DancerAccountProfile = {
  id: string;
  userId: string;
  realName: string | null;
  stageName: string;
  slug: string;
  city: string;
  status: DancerStatus;
  verificationStatus: string;
  photoReviewStatus: string;
  avatarStoragePath: string | null;
  avatarUpdatedAt: string | null;
  isPublic: boolean;
  venueApprovedAt: string | null;
};

export type VenueSummary = {
  id: string;
  slug: string;
  name: string;
  city: string;
  state: string | null;
  address: string | null;
  latitude?: number | null;
  longitude?: number | null;
  hoursLabel: string | null;
  openDays?: number[];
  weeklyHours?: VenueWeeklyHours | null;
  coverImageUrl?: string | null;
  coverImageSrcSet?: string | null;
  coverImageWidth?: number | null;
  coverImageHeight?: number | null;
  logoImageUrl?: string | null;
  logoImageSrcSet?: string | null;
  logoImageWidth?: number | null;
  logoImageHeight?: number | null;
};

export type VenueOwnerProfile = {
  id: string;
  ownerUserId: string;
  slug: string;
  name: string;
  city: string;
  state: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  phone: string | null;
  website: string | null;
  timezone: string;
  transportEnabled: boolean;
  opensAt: string | null;
  closesAt: string | null;
  openDays?: number[];
  weeklyHours?: VenueWeeklyHours | null;
  isActive: boolean;
  publishedAt: string | null;
  pageReviewStatus: "admin_draft" | "venue_review" | "changes_requested" | "venue_approved" | "published";
  pageReviewSentAt: string | null;
  pageReviewedAt: string | null;
  pageReviewedByUserId: string | null;
  pageReviewNotes: string | null;
  logoStoragePath: string | null;
  logoImageUrl: string | null;
  logoImageSrcSet: string | null;
  logoImageWidth: number | null;
  logoImageHeight: number | null;
  logoUpdatedAt: string | null;
  coverImageStoragePath: string | null;
  coverImageUrl: string | null;
  coverImageSrcSet: string | null;
  coverImageWidth: number | null;
  coverImageHeight: number | null;
  coverImageUpdatedAt: string | null;
  qrCodeStoragePath: string | null;
  qrCodeUrl: string | null;
  qrCodeLabel: string | null;
  qrCodeUpdatedAt: string | null;
};

export type VenueDashboardAnalytics = {
  valueReport: import("./venue-analytics").VenueValueReport;
  period: "tonight" | "7d" | "30d" | "all";
  periodLabel: string;
  periodStart: string;
  periodEnd: string;
  totalFollowers: number;
  followersGained30Days: number;
  directions30Days: number;
  pageViews30Days: number;
  pageViewsToday: number;
  dressingRoomNfcTaps30Days: number;
  cashierNfcRedemptions30Days: number;
  upcomingShiftCount: number;
  activeDancersNow: number;
  goingSignals30Days: number;
  pageViews: number;
  directions: number;
  followersGained: number;
  goingSignals: number;
  dressingRoomNfcTaps: number;
  cashierNfcAttempts: number;
  cashierNfcRedemptions: number;
  admissionPassesClaimed: number;
  claimToAdmissionPercent: number | null;
  pageViewsChangePercent: number | null;
  directionsChangePercent: number | null;
  redemptionsChangePercent: number | null;
  directionConversionPercent: number | null;
  redemptionConversionPercent: number | null;
};

export type VenueDashboardDancer = {
  shiftId: string;
  dancerId: string;
  dancerSlug: string;
  stageName: string;
  startsAt: string;
  endsAt: string;
  shiftDate?: string | null;
  shiftSource?: "scheduled" | "nfc_presence" | "demo_locked";
  checkedInAt: string | null;
  lastLocationVerifiedAt: string | null;
  locationStatus: string;
  mainPhotoUrl?: string | null;
  avatarUrl: string | null;
  avatarSrcSet: string | null;
};

export type DancerCard = {
  id: string;
  slug: string;
  stageName: string;
  city: string;
  verified: boolean;
  /** Completed Ondato ID, face and 18+ checks; distinct from profile approval. */
  identityVerified?: boolean;
  /** This public check-in is also on the club's guest table roster. */
  inClubRequests?: boolean;
  distanceMiles?: number;
  primaryPhotoUrl: string | null;
  primaryPhotoFocalX?: number;
  primaryPhotoFocalY?: number;
  primaryPhotoSrcSet?: string | null;
  primaryPhotoWidth?: number | null;
  primaryPhotoHeight?: number | null;
  avatarPhotoUrl?: string | null;
  avatarSourcePhotoId?: string | null;
  avatarPhotoFocalX?: number;
  avatarPhotoFocalY?: number;
  avatarPhotoSrcSet?: string | null;
  avatarPhotoWidth?: number | null;
  avatarPhotoHeight?: number | null;
  galleryPhotoUrls?: string[];
  galleryPhotoSrcSets?: Array<string | null>;
  galleryPhotoIds?: string[];
  galleryPhotoLikeCounts?: number[];
  galleryPhotoPins?: boolean[];
  socialLinks?: SocialLink[];
  currentRank: number | null;
  venueName: string | null;
  venueSlug: string | null;
  venueId?: string | null;
  shiftId: string | null;
  shiftSource?: "scheduled" | "nfc_presence" | "demo_locked" | null;
  shiftLabel: string | null;
  shiftStartsAt: string | null;
  shiftEndsAt: string | null;
  shiftTimeZone?: string | null;
  locationStatus?: LocationStatus;
  checkedInAt?: string | null;
  checkedOutAt?: string | null;
  locationVerificationExpiresAt?: string | null;
  followerCount?: number;
  metricsUnavailable?: boolean;
  notificationCount?: number;
  profileViewsToday?: number;
  goingCount?: number;
};

export type DancerProfile = DancerCard & {
  followerCount: number;
  goingCount: number;
  socialLinks: SocialLink[];
  photos: DancerPhoto[];
  upcomingShifts: ShiftSummary[];
};

export type DancerPhoto = {
  id: string;
  likeCount?: number;
  imageUrl: string;
  focalX?: number;
  focalY?: number;
  imageSrcSet?: string | null;
  imageWidth?: number | null;
  imageHeight?: number | null;
  isPrimary: boolean;
  sortOrder: number;
  reviewStatus?: ReviewStatus;
  reviewNotes?: string | null;
  reviewedAt?: string | null;
  createdAt?: string;
};

export type ApprovalReview = {
  id: string;
  reviewType: string;
  status: ReviewStatus;
  notes: string | null;
  createdAt: string;
  reviewedAt: string | null;
};

export type AdminDancerAccount = {
  id: string;
  displayName: string | null;
  email: string | null;
  accountState: AccountState;
  createdAt: string;
  updatedAt: string;
};

export type AdminDancerSubscription = {
  id: string;
  status: string;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  currentPeriodEnd: string | null;
};

export type AdminApprovalDancer = {
  profileReviewVersion?: import("./profile-review-version").ProfileReviewVersion;
  id: string;
  userId: string;
  stageName: string;
  slug: string;
  city: string;
  status: DancerStatus;
  isPublic?: boolean;
  verificationStatus: ReviewStatus;
  venueApprovedAt?: string | null;
  photoReviewStatus: ReviewStatus;
  createdAt: string;
  updatedAt?: string | null;
  approvedAt?: string | null;
  disabledAt?: string | null;
  account?: AdminDancerAccount | null;
  subscription?: AdminDancerSubscription | null;
  socialLinks: SocialLink[];
  photos: DancerPhoto[];
  reviews: ApprovalReview[];
};

export type SocialLink = {
  id: string;
  platform: SocialPlatform;
  handle: string;
  url: string;
};

export type ShiftSummary = {
  id: string;
  venueId: string;
  venueName: string;
  venueSlug: string;
  startsAt: string;
  endsAt: string;
  shiftDate?: string | null;
  shiftSource?: "scheduled" | "nfc_presence" | "demo_locked";
  timezone?: string | null;
  status: ShiftStatus;
  locationStatus?: LocationStatus;
  checkedInAt?: string | null;
  checkedOutAt?: string | null;
  locationVerificationExpiresAt?: string | null;
};

export type PublicClubDeal = Pick<ClubDeal,
  "id" | "venueId" | "dealTitle" | "dealDescription" | "dealTerms" | "isActive" |
  "validDays" | "validStartTime" | "validEndTime" | "offerType" | "bookingUrl" | "sortOrder"
>;

export type ClubDeal = {
  id: string;
  venueId: string;
  dealTitle: string;
  dealDescription: string;
  dealTerms: string | null;
  isActive: boolean;
  validDays: string[] | null;
  validStartTime: string | null;
  validEndTime: string | null;
  redemptionRules: Json;
  payoutType: "none" | "flat" | "percent";
  payoutAmountCents: number;
  currency?: string;
  offerType: ClubDealOfferType;
  bookingUrl: string | null;
  sortOrder: number;
};

export type DancerDashboardAnalytics = {
  totalFollowers: number;
  notificationSubscribers: number;
  profileViewsToday: number;
  profileViews30Days: number;
  followersGained30Days: number;
  scheduleViews30Days: number;
  directionRequests30Days: number;
  goingSignals30Days: number;
  favoritesAdded30Days: number;
  mediaLikes: number;
  socialClicks30Days: Record<SocialPlatform, number>;
  notificationsSent30Days: number;
  notificationsOpened30Days: number;
};

export type DancerWeeklyReport = {
  periodStart: string;
  periodEnd: string;
  profileViews: number;
  followersGained: number;
  scheduleViews: number;
  directionRequests: number;
  goingSignals: number;
  socialClicks: number;
  notificationOpens: number;
};
