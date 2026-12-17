import { attachWeeklyDancerScores } from "./performance-placement";
import { changeVenuePublication } from "./venue-publication";
import { PublicApiError } from "../api";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  MODERATION_TEMP_BUCKET,
} from "./image-moderation";
import {
  normalizeDancrVenueLogoImage,
  validateAndPrepareDancrImage,
} from "./image-validation";
import { evaluateVenueImage, queueVenueMediaReview } from "./venue-media-review";
import {
  removeResponsiveImage,
  responsivePublicImage,
  uploadResponsiveImage,
} from "./responsive-image";
import { removeArchivedOriginalMedia } from "./media-watermark";
import { requireStorageUploadReceipt } from "./storage-upload-receipt";
import {
  getActiveClubDealsForVenue,
  getVenueDealsForAccount,
} from "./deals";
import { isActiveNfcPresence } from "./shift-presence";
import { getVenueAccess, requireVenueAccess } from "./venue-access";
import { getTonightWindow } from "./schedule";
import { venueRosterMainPhotos } from "./venue-roster-photos";
import type { VenueValueReport } from "./venue-analytics";
import type {
  ClubDeal,
  VenueDashboardAnalytics,
  VenueDashboardDancer,
  VenueOwnerProfile,
} from "./types";

type DancrClient = SupabaseClient;

const QR_BUCKET = "venue-qr-codes";
const COVER_BUCKET = "venue-cover-images";
const LOGO_BUCKET = "venue-logo-images";

export async function getVenueForAccount(client: DancrClient, userId: string): Promise<VenueOwnerProfile | null> {
  const access = await getVenueAccess(client, userId);
  if (!access) return null;
  const { data, error } = await client
    .from("venues")
    .select(VENUE_OWNER_COLUMNS)
    .eq("id", access.venueId)
    .maybeSingle();

  if (error) throw error;
  return data ? toVenueOwnerProfile(client, data) : null;
}

export async function updateVenueForAccount(
  client: DancrClient,
  userId: string,
  _input: {
    name?: string;
    city?: string;
    state?: string | null;
    address?: string | null;
    phone?: string | null;
    website?: string | null;
    opensAt?: string | null;
    closesAt?: string | null;
    qrCodeLabel?: string | null;
  },
): Promise<VenueOwnerProfile> {
  await requireVenueAccess(client, userId, "manage_profile");
  await requireVenueForAccount(client, userId);
  throw new Error("MyDancr manages club page changes. Review the private page or send a change request from your club dashboard.");
}

export async function uploadVenueQrCode(
  client: DancrClient,
  userId: string,
  file: Blob,
  label?: string | null,
): Promise<VenueOwnerProfile> {
  const access = await requireVenueAccess(client, userId, "manage_profile");
  const venue = await requireVenueForAccount(client, userId);
  const qrCodeLabel = optionalText(label, "QR label", 100);
  const image = await validateAndPrepareDancrImage(file);
  if (image.width < 180 || image.height < 180) {
    throw new Error("QR image must be at least 180 by 180 pixels.");
  }
  const ratio = image.width / image.height;
  if (ratio < 0.8 || ratio > 1.25) {
    throw new Error("QR image must be approximately square.");
  }

  const storagePath = `${venue.id}/${image.storageFileName}`;
  const { data: uploaded, error: uploadError } = await client.storage
    .from(QR_BUCKET)
    .upload(storagePath, image.buffer, {
      contentType: image.contentType,
      cacheControl: "31536000",
      upsert: false,
    });
  if (uploadError) throw uploadError;
  requireStorageUploadReceipt(uploaded, QR_BUCKET, storagePath);

  const { data, error } = await client
    .from("venues")
    .update({
      qr_code_storage_path: storagePath,
      qr_code_label: qrCodeLabel,
      qr_code_updated_at: new Date().toISOString(),
    })
    .eq("id", access.venueId)
    .filter("qr_code_storage_path", venue.qrCodeStoragePath === null ? "is" : "eq", venue.qrCodeStoragePath)
    .filter("qr_code_updated_at", venue.qrCodeUpdatedAt === null ? "is" : "eq", venue.qrCodeUpdatedAt)
    .select(VENUE_OWNER_COLUMNS)
    .single();

  // A missing database reply does not prove publication failed. Retain the upload.
  if (error) throw error;
  requireVenueMediaReceipt(data, venue.id, "qr_code_storage_path", storagePath);
  const profile = toVenueOwnerProfile(client, data);

  if (venue.qrCodeStoragePath && venue.qrCodeStoragePath !== storagePath) {
    await client.storage.from(QR_BUCKET).remove([venue.qrCodeStoragePath]).catch(() => null);
  }

  return profile;
}

export async function deleteVenueQrCode(client: DancrClient, userId: string): Promise<VenueOwnerProfile> {
  const access = await requireVenueAccess(client, userId, "manage_profile");
  const venue = await requireVenueForAccount(client, userId);
  const { data, error } = await client
    .from("venues")
    .update({
      qr_code_storage_path: null,
      qr_code_label: null,
      qr_code_updated_at: null,
    })
    .eq("id", access.venueId)
    .select(VENUE_OWNER_COLUMNS)
    .single();

  if (error) throw error;
  if (venue.qrCodeStoragePath) {
    await client.storage.from(QR_BUCKET).remove([venue.qrCodeStoragePath]).catch(() => null);
  }
  return toVenueOwnerProfile(client, data);
}

export async function uploadVenueCoverImage(
  client: DancrClient,
  userId: string,
  _file: Blob,
): Promise<VenueOwnerProfile> {
  await requireVenueAccess(client, userId, "manage_profile");
  await requireVenueForAccount(client, userId);
  throw new Error("MyDancr manages club page images. Send a change request from your club dashboard.");
}

export async function uploadVenueCoverImageByAdmin(
  client: DancrClient,
  adminId: string,
  venueId: string,
  file: Blob,
): Promise<VenueOwnerProfile & { mediaReviewPending?: boolean }> {
  const venue = await getVenueById(client, venueId);
  const image = await validateAndPrepareDancrImage(file);
  if (image.width < 720 || image.height < 720) {
    throw new Error("Club cover image must be at least 720 by 720 pixels.");
  }

  const ratio = image.width / image.height;
  if (ratio < 0.65 || ratio > 1.9) {
    throw new Error("Choose a portrait, square, or landscape club image.");
  }

  const tempPath = `${adminId}/venue-cover/${venue.id}/${Date.now()}-${image.storageFileName}`;

  try {
    const { data: tempUploaded, error: tempUploadError } = await client.storage
      .from(MODERATION_TEMP_BUCKET)
      .upload(tempPath, image.buffer, {
        contentType: image.contentType,
        cacheControl: "300",
        upsert: false,
      });
    if (tempUploadError) throw tempUploadError;
    requireStorageUploadReceipt(tempUploaded, MODERATION_TEMP_BUCKET, tempPath);

    const evaluation = await evaluateVenueImage();
    if (evaluation.decision === "review") {
      await queueVenueMediaReview(client, { adminId, venue, kind: "cover", image, path: tempPath, evaluation });
      return { ...venue, mediaReviewPending: true };
    }
    if (evaluation.decision !== "approved") {
      console.warn("VENUE_COVER_MODERATION_BLOCKED", {
        venueId: venue.id,
        decision: evaluation.decision,
        reasonCodes: evaluation.reasonCodes,
      });
      throw new PublicApiError("INVALID_REQUEST", "This image was blocked. Clear branding, logos, and unsafe content are not allowed.", 400);
    }

    const uploadedImage = await uploadResponsiveImage(
      client,
      COVER_BUCKET,
      venue.id,
      image,
      "31536000",
      { archiveOriginal: true },
    );
    const finalPath = uploadedImage.storagePath;

    const { data, error } = await client
      .from("venues")
      .update({
        cover_image_storage_path: finalPath,
        cover_image_updated_at: new Date().toISOString(),
        ...venuePageDraftReset(venue),
      })
      .eq("id", venue.id)
      .filter("cover_image_storage_path", venue.coverImageStoragePath === null ? "is" : "eq", venue.coverImageStoragePath)
      .filter("cover_image_updated_at", venue.coverImageUpdatedAt === null ? "is" : "eq", venue.coverImageUpdatedAt)
      .select(VENUE_OWNER_COLUMNS)
      .single();

    if (error) throw error;
    requireVenueMediaReceipt(data, venue.id, "cover_image_storage_path", finalPath);
    const profile = toVenueOwnerProfile(client, data);
    if (venue.coverImageStoragePath && venue.coverImageStoragePath !== finalPath) {
      await removeResponsiveImage(
        client,
        COVER_BUCKET,
        venue.coverImageStoragePath,
      ).catch(() => null);
      await removeArchivedOriginalMedia(
        client,
        COVER_BUCKET,
        venue.coverImageStoragePath,
      ).catch(() => null);
    }
    console.info("VENUE_COVER_PUBLISHED", { venueId: venue.id });
    return profile;
  } finally {
    // Only the moderation input is temporary. The published image may already
    // be referenced even when the database reply or profile mapping failed.
    await client.storage.from(MODERATION_TEMP_BUCKET).remove([tempPath]).catch(() => null);
  }
}

export async function deleteVenueCoverImage(
  client: DancrClient,
  userId: string,
): Promise<VenueOwnerProfile> {
  await requireVenueAccess(client, userId, "manage_profile");
  await requireVenueForAccount(client, userId);
  throw new Error("MyDancr manages club page images. Send a change request from your club dashboard.");
}

export async function deleteVenueCoverImageByAdmin(
  client: DancrClient,
  venueId: string,
): Promise<VenueOwnerProfile> {
  const venue = await getVenueById(client, venueId);
  const { data, error } = await client
    .from("venues")
    .update({
      cover_image_storage_path: null,
      cover_image_updated_at: null,
      ...venuePageDraftReset(venue),
    })
    .eq("id", venue.id)
    .filter("cover_image_storage_path", venue.coverImageStoragePath === null ? "is" : "eq", venue.coverImageStoragePath)
    .filter("cover_image_updated_at", venue.coverImageUpdatedAt === null ? "is" : "eq", venue.coverImageUpdatedAt)
    .select(VENUE_OWNER_COLUMNS)
    .single();

  if (error) throw error;
  requireVenueMediaReceipt(data, venue.id, "cover_image_storage_path", null);
  const profile = toVenueOwnerProfile(client, data);
  if (venue.coverImageStoragePath) {
    await removeResponsiveImage(
      client,
      COVER_BUCKET,
      venue.coverImageStoragePath,
    ).catch(() => null);
    await removeArchivedOriginalMedia(
      client,
      COVER_BUCKET,
      venue.coverImageStoragePath,
    ).catch(() => null);
  }
  console.info("VENUE_COVER_REMOVED", { venueId: venue.id });
  return profile;
}

export async function uploadVenueLogoImage(
  client: DancrClient,
  userId: string,
  _file: Blob,
): Promise<VenueOwnerProfile> {
  await requireVenueAccess(client, userId, "manage_profile");
  await requireVenueForAccount(client, userId);
  throw new Error("MyDancr manages club page images. Send a change request from your club dashboard.");
}

export async function uploadVenueLogoImageByAdmin(
  client: DancrClient,
  adminId: string,
  venueId: string,
  file: Blob,
): Promise<VenueOwnerProfile & { mediaReviewPending?: boolean; logoReview?: { id: string; version: string } }> {
  const venue = await getVenueById(client, venueId);
  const validatedImage = await validateAndPrepareDancrImage(file);
  if (validatedImage.width < 512 || validatedImage.height < 512) {
    throw new PublicApiError("INVALID_REQUEST", "Club logo must be at least 512 by 512 pixels.", 400);
  }
  const ratio = validatedImage.width / validatedImage.height;
  if (ratio < 0.5 || ratio > 2) {
    throw new PublicApiError("INVALID_REQUEST", "Choose a logo between 1:2 and 2:1 in shape.", 400);
  }
  const image = await normalizeDancrVenueLogoImage(validatedImage);

  const tempPath = `${adminId}/venue-logo/${venue.id}/${Date.now()}-${image.storageFileName}`;
  try {
    const { data: tempUploaded, error: tempUploadError } = await client.storage
      .from(MODERATION_TEMP_BUCKET)
      .upload(tempPath, image.buffer, {
        contentType: image.contentType,
        cacheControl: "300",
        upsert: false,
      });
    if (tempUploadError) throw tempUploadError;
    requireStorageUploadReceipt(tempUploaded, MODERATION_TEMP_BUCKET, tempPath);

    const evaluation = await evaluateVenueImage();
    if (evaluation.decision === "review") {
      const logoReview = await queueVenueMediaReview(client, { adminId, venue, kind: "logo", image: validatedImage, path: tempPath, evaluation });
      return { ...venue, mediaReviewPending: true, logoReview };
    }
    if (evaluation.decision !== "approved") {
      throw new PublicApiError("INVALID_REQUEST", "This image was blocked. Clear branding, logos, and unsafe content are not allowed.", 400);
    }

    const uploadedImage = await uploadResponsiveImage(
      client,
      LOGO_BUCKET,
      venue.id,
      image,
      "31536000",
      { archiveOriginal: true, watermark: false },
    );
    const finalPath = uploadedImage.storagePath;

    const { data, error } = await client
      .from("venues")
      .update({
        logo_storage_path: finalPath,
        logo_updated_at: new Date().toISOString(),
        ...venuePageDraftReset(venue),
      })
      .eq("id", venue.id)
      .filter("logo_storage_path", venue.logoStoragePath === null ? "is" : "eq", venue.logoStoragePath)
      .filter("logo_updated_at", venue.logoUpdatedAt === null ? "is" : "eq", venue.logoUpdatedAt)
      .select(VENUE_OWNER_COLUMNS)
      .single();
    if (error) throw error;
    requireVenueMediaReceipt(data, venue.id, "logo_storage_path", finalPath);
    const profile = toVenueOwnerProfile(client, data);

    if (venue.logoStoragePath && venue.logoStoragePath !== finalPath) {
      await removeResponsiveImage(client, LOGO_BUCKET, venue.logoStoragePath).catch(() => null);
      await removeArchivedOriginalMedia(client, LOGO_BUCKET, venue.logoStoragePath).catch(() => null);
    }
    console.info("VENUE_LOGO_PUBLISHED", { venueId: venue.id });
    return profile;
  } finally {
    // Retain final objects after an uncertain database acknowledgment.
    await client.storage.from(MODERATION_TEMP_BUCKET).remove([tempPath]).catch(() => null);
  }
}

export async function deleteVenueLogoImage(
  client: DancrClient,
  userId: string,
): Promise<VenueOwnerProfile> {
  await requireVenueAccess(client, userId, "manage_profile");
  await requireVenueForAccount(client, userId);
  throw new Error("MyDancr manages club page images. Send a change request from your club dashboard.");
}

export async function deleteVenueLogoImageByAdmin(
  client: DancrClient,
  venueId: string,
): Promise<VenueOwnerProfile> {
  const venue = await getVenueById(client, venueId);
  const { data, error } = await client
    .from("venues")
    .update({ logo_storage_path: null, logo_updated_at: null, ...venuePageDraftReset(venue) })
    .eq("id", venue.id)
    .filter("logo_storage_path", venue.logoStoragePath === null ? "is" : "eq", venue.logoStoragePath)
    .filter("logo_updated_at", venue.logoUpdatedAt === null ? "is" : "eq", venue.logoUpdatedAt)
    .select(VENUE_OWNER_COLUMNS)
    .single();
  if (error) throw error;
  requireVenueMediaReceipt(data, venue.id, "logo_storage_path", null);
  const profile = toVenueOwnerProfile(client, data);
  if (venue.logoStoragePath) {
    await removeResponsiveImage(client, LOGO_BUCKET, venue.logoStoragePath).catch(() => null);
    await removeArchivedOriginalMedia(client, LOGO_BUCKET, venue.logoStoragePath).catch(() => null);
  }
  console.info("VENUE_LOGO_REMOVED", { venueId: venue.id });
  return profile;
}

export type VenuePublicationState = {
  isPublished: boolean;
  isReady: boolean;
  workflowStatus: VenueOwnerProfile["pageReviewStatus"];
  canVenueReview: boolean;
  completedCount: number;
  totalCount: number;
  requirements: Array<{ key: string; label: string; complete: boolean }>;
};

export function getVenuePublicationState(
  profile: VenueOwnerProfile,
  deals: ClubDeal[],
): VenuePublicationState {
  const requirements = [
    { key: "details", label: "Club name, public address, city, and state", complete: Boolean(profile.name && profile.address && profile.city && profile.state) },
    { key: "contact", label: "Public phone number", complete: Boolean(profile.phone) },
    { key: "hours", label: "Opening and closing hours", complete: Boolean(profile.opensAt && profile.closesAt) },
    { key: "logo", label: "Club logo", complete: Boolean(profile.logoImageUrl) },
    { key: "deal", label: "At least one active Club Deal", complete: deals.some((deal) => deal.isActive) },
  ];
  const completedCount = requirements.filter((requirement) => requirement.complete).length;
  return {
    isPublished: profile.isActive && deals.some((deal) => deal.isActive),
    isReady: completedCount === requirements.length,
    workflowStatus: profile.pageReviewStatus,
    canVenueReview: !profile.isActive && profile.pageReviewStatus === "venue_review",
    completedCount,
    totalCount: requirements.length,
    requirements,
  };
}

export async function reviewVenuePageForAccount(
  client: DancrClient,
  userId: string,
  input: { decision: "approved" | "changes_requested"; notes?: string | null },
): Promise<{ profile: VenueOwnerProfile; publication: VenuePublicationState }> {
  const access = await requireVenueAccess(client, userId, "manage_profile");
  const profile = await requireVenueForAccount(client, userId);
  if (profile.pageReviewStatus !== "venue_review") {
    throw new Error("This club page is not currently awaiting your review.");
  }

  const deals = await getActiveClubDealsForVenue(client, access.venueId);
  const publication = getVenuePublicationState(profile, deals);
  if (input.decision === "approved" && !publication.isReady) {
    const missing = publication.requirements.filter((requirement) => !requirement.complete).map((requirement) => requirement.label);
    throw new Error(`MyDancr must complete the page before club approval: ${missing.join(", ")}.`);
  }

  const notes = String(input.notes || "").trim();
  if (input.decision === "changes_requested" && notes.length < 10) {
    throw new Error("Describe the requested changes in at least 10 characters.");
  }

  const approved = input.decision === "approved";
  const data = await changeVenuePublication(
    client, userId, access.venueId, approved ? "owner_approve" : "owner_request_changes",
    { notes }, VENUE_OWNER_COLUMNS,
  );
  const reviewedProfile = toVenueOwnerProfile(client, data);
  console.info(approved ? "VENUE_PAGE_APPROVED_AND_PUBLISHED" : "VENUE_PAGE_CHANGES_REQUESTED", {
    venueId: access.venueId,
    userId,
  });
  return {
    profile: reviewedProfile,
    publication: getVenuePublicationState(reviewedProfile, deals),
  };
}

// Opening the workspace needs its identity and publication state, not the
// historical analytics or dancer roster. Keep these reads request-scoped.
export async function getVenueDashboardSummary(client: DancrClient, userId: string) {
  await requireVenueAccess(client, userId, "view_dashboard");
  const [profile, venueDeal] = await Promise.all([
    requireVenueForAccount(client, userId),
    getVenueDealsForAccount(client, userId),
  ]);
  const deals = venueDeal?.deals || [];
  return { profile, deal: deals[0] || null, deals, publication: getVenuePublicationState(profile, deals) };
}

export async function getVenueDashboardOperations(client: DancrClient, userId: string) {
  const summary = await getVenueDashboardSummary(client, userId);
  const workingNow = await getWorkingDancers(client, summary.profile.id, new Date());
  return { ...summary, workingNow };
}

export function getVenueDashboard(client: DancrClient, userId: string, period: VenueAnalyticsPeriod = "30d") {
  return loadVenueDashboard(client, userId, period, false);
}

export async function getVenueAnalytics(client: DancrClient, userId: string, period: VenueAnalyticsPeriod = "30d") {
  return (await loadVenueDashboard(client, userId, period, true)).analytics;
}

async function loadVenueDashboard(
  client: DancrClient,
  userId: string,
  period: VenueAnalyticsPeriod,
  analyticsOnly: boolean,
): Promise<{
  profile: VenueOwnerProfile;
  analytics: VenueDashboardAnalytics;
  workingNow: VenueDashboardDancer[];
  deal: ClubDeal | null;
  deals: ClubDeal[];
  publication: VenuePublicationState;
}> {
  await requireVenueAccess(client, userId, "view_dashboard");
  const profile = await requireVenueForAccount(client, userId);
  const now = new Date();
  const tonight = getTonightWindow(profile.timezone, now, "reportEnd");
  const range = venueAnalyticsRange(tonight.startsAt, period, now);
  // Same authorized club and exclusive bounds within this request only.
  const currentViews = countVenueEvents(client, profile.id, "page_view", range.start, range.end);

  const [
    totalFollowers,
    followersGained,
    pageViews,
    pageViewsToday,
    dressingRoomNfcTaps,
    cashierNfcAttempts,
    upcomingShiftCount,
    goingSignals,
    previousPageViews,
    workingNow,
    venueDeal,
    valueReport,
  ] = await Promise.all([
    countByVenue(client, "venue_follows", profile.id),
    countByVenueBetween(client, "venue_follows", profile.id, "created_at", range.start, range.end),
    currentViews,
    period === "tonight" ? currentViews : countVenueEvents(client, profile.id, "page_view", new Date(tonight.startsAt), now),
    countVenueNfcTaps(client, profile.id, "dressing_room", range.start, range.end),
    countVenueNfcTaps(client, profile.id, "cashier", range.start, range.end),
    countUpcomingShifts(client, profile.id, now),
    countVenueGoingSignals(client, profile.id, range.start, range.end),
    period === "all" ? 0 : countVenueEvents(client, profile.id, "page_view", range.previousStart, range.start),
    analyticsOnly ? countWorkingDancers(client, profile.id, now) : getWorkingDancers(client, profile.id, now),
    analyticsOnly ? Promise.resolve(null) : getVenueDealsForAccount(client, userId),
    client.rpc("get_venue_performance_analytics", {
      p_venue_id: profile.id, p_since: range.start.toISOString(), p_until: range.end.toISOString(),
      p_tonight_since: tonight.startsAt, p_tonight_until: tonight.endsAt,
    }),
  ]);

  if (valueReport.error) throw valueReport.error;
  const report = valueReport.data as VenueValueReport;
  if (report.performance?.dancers.length) {
    // Use the same approved main portraits as dancer cards; private profiles keep placeholders.
    // Batch IDs so a busy venue cannot silently hit the API's default row limit.
    const dancers = report.performance.dancers;
    await attachWeeklyDancerScores(client, profile.id, dancers, now.getTime(), period === "7d");
    for (let offset = 0; offset < dancers.length; offset += 200) {
      const batch = dancers.slice(offset, offset + 200);
      const { data: photos, error } = await client.from("dancer_profiles").select("id,avatar_storage_path")
        .in("id", batch.map(dancer => dancer.id)).eq("status", "approved").eq("verification_status", "approved")
        .eq("is_public", true).is("disabled_at", null);
      if (error) throw error;
      const approvedIds = (photos || []).map(photo => photo.id);
      const primary = approvedIds.length ? await client.from("dancer_photos").select("dancer_id,storage_path")
        .in("dancer_id", approvedIds).eq("is_primary", true).eq("review_status", "approved") : { data: [], error: null };
      if (primary.error) throw primary.error;
      const primaryPaths = new Map((primary.data || []).map(photo => [photo.dancer_id, photo.storage_path]));
      const avatars = new Map((photos || []).map(photo => [photo.id, photo.avatar_storage_path]));
      for (const dancer of batch) {
        const image = responsivePublicImage(client, "dancer-photos", primaryPaths.get(dancer.id))
          || responsivePublicImage(client, "dancer-photos", avatars.get(dancer.id));
        dancer.photoUrl = image?.imageUrl || null;
        dancer.photoSrcSet = image?.imageSrcSet || null;
      }
    }
  }
  const admissionMetrics = { claims: valueReport.data.current.claims, redemptions: valueReport.data.current.admissions, cohortRedemptions: valueReport.data.current.cohortRedemptions, previousRedemptions: valueReport.data.previous.admissions };
  const directions = valueReport.data.current.directions;
  const previousDirections = valueReport.data.previous.directions;
  return {
    profile,
    analytics: {
      valueReport: valueReport.data,
      period,
      periodLabel: range.label,
      periodStart: range.start.toISOString(),
      periodEnd: range.end.toISOString(),
      totalFollowers,
      followersGained30Days: followersGained,
      directions30Days: directions,
      pageViews30Days: pageViews,
      pageViewsToday,
      dressingRoomNfcTaps30Days: dressingRoomNfcTaps,
      cashierNfcRedemptions30Days: admissionMetrics.redemptions,
      upcomingShiftCount,
      activeDancersNow: typeof workingNow === "number" ? workingNow : workingNow.length,
      goingSignals30Days: goingSignals,
      pageViews,
      directions,
      followersGained,
      goingSignals,
      dressingRoomNfcTaps,
      cashierNfcAttempts,
      cashierNfcRedemptions: admissionMetrics.redemptions,
      admissionPassesClaimed: admissionMetrics.claims,
      claimToAdmissionPercent: conversionPercent(admissionMetrics.cohortRedemptions, admissionMetrics.claims),
      pageViewsChangePercent: period === "all" ? null : percentChange(pageViews, previousPageViews),
      directionsChangePercent: period === "all" ? null : percentChange(directions, previousDirections),
      redemptionsChangePercent: period === "all" ? null : percentChange(admissionMetrics.redemptions, admissionMetrics.previousRedemptions),
      directionConversionPercent: conversionPercent(directions, pageViews),
      redemptionConversionPercent: conversionPercent(admissionMetrics.cohortRedemptions, admissionMetrics.claims),
    },
    workingNow: typeof workingNow === "number" ? [] : workingNow,
    deal: venueDeal?.deals[0] || null,
    deals: venueDeal?.deals || [],
    publication: getVenuePublicationState(profile, venueDeal?.deals || []),
  };
}

export type VenueAnalyticsPeriod = VenueDashboardAnalytics["period"];

export function readVenueAnalyticsPeriod(value: string | null | undefined): VenueAnalyticsPeriod {
  return value === "tonight" || value === "7d" || value === "30d" || value === "all" ? value : "30d";
}

const VENUE_OWNER_COLUMNS =
  "id, owner_user_id, slug, name, city, state, address, latitude, longitude, phone, website, timezone, opens_at, closes_at, open_days, weekly_hours, transport_enabled, is_active, published_at, page_review_status, page_review_sent_at, page_reviewed_at, page_reviewed_by_user_id, page_review_notes, logo_storage_path, logo_updated_at, cover_image_storage_path, cover_image_updated_at, qr_code_storage_path, qr_code_label, qr_code_updated_at";

function requireVenueMediaReceipt(
  data: unknown,
  venueId: string,
  column: "cover_image_storage_path" | "logo_storage_path" | "qr_code_storage_path",
  storagePath: string | null,
): void {
  if (!data || typeof data !== "object" || Array.isArray(data)
    || !("id" in data) || data.id !== venueId
    || !(column in data) || (data as Record<string, unknown>)[column] !== storagePath) {
    throw new Error("Unable to confirm the club image update. Refresh the club before trying again.");
  }
}

async function requireVenueForAccount(client: DancrClient, userId: string) {
  const venue = await getVenueForAccount(client, userId);
  if (!venue) throw new Error("Club profile not found.");
  return venue;
}

export async function getVenueById(client: DancrClient, venueId: string) {
  const { data, error } = await client
    .from("venues")
    .select(VENUE_OWNER_COLUMNS)
    .is("admin_deleted_at", null)
    .eq("id", venueId)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Club not found.");
  return toVenueOwnerProfile(client, data);
}

function venuePageDraftReset(venue: VenueOwnerProfile) {
  return venue.isActive ? {} : {
    page_review_status: "admin_draft",
    page_review_sent_at: null,
    page_reviewed_at: null,
    page_reviewed_by_user_id: null,
    page_review_notes: null,
  };
}

function toVenueOwnerProfile(client: DancrClient, row: any): VenueOwnerProfile {
  const coverImage = responsivePublicImage(
    client,
    COVER_BUCKET,
    row.cover_image_storage_path,
  );
  const logoImage = responsivePublicImage(client, LOGO_BUCKET, row.logo_storage_path);
  return {
    id: row.id,
    ownerUserId: row.owner_user_id,
    slug: row.slug,
    name: row.name,
    city: row.city,
    state: row.state || null,
    address: row.address || null,
    latitude: validCoordinate(row.latitude, -90, 90),
    longitude: validCoordinate(row.longitude, -180, 180),
    phone: row.phone || null,
    website: row.website || null,
    timezone: row.timezone,
    transportEnabled: row.transport_enabled === true,
    openDays: row.open_days,
    weeklyHours: row.weekly_hours,
    opensAt: row.opens_at || null,
    closesAt: row.closes_at || null,
    isActive: row.is_active !== false,
    publishedAt: row.published_at || null,
    pageReviewStatus: row.page_review_status || (row.is_active !== false ? "published" : "admin_draft"),
    pageReviewSentAt: row.page_review_sent_at || null,
    pageReviewedAt: row.page_reviewed_at || null,
    pageReviewedByUserId: row.page_reviewed_by_user_id || null,
    pageReviewNotes: row.page_review_notes || null,
    logoStoragePath: row.logo_storage_path || null,
    logoImageUrl: logoImage?.imageUrl || null,
    logoImageSrcSet: logoImage?.imageSrcSet || null,
    logoImageWidth: logoImage?.imageWidth || null,
    logoImageHeight: logoImage?.imageHeight || null,
    logoUpdatedAt: row.logo_updated_at || null,
    coverImageStoragePath: row.cover_image_storage_path || null,
    coverImageUrl: coverImage?.imageUrl || null,
    coverImageSrcSet: coverImage?.imageSrcSet || null,
    coverImageWidth: coverImage?.imageWidth || null,
    coverImageHeight: coverImage?.imageHeight || null,
    coverImageUpdatedAt: row.cover_image_updated_at || null,
    qrCodeStoragePath: row.qr_code_storage_path || null,
    qrCodeUrl: row.qr_code_storage_path
      ? client.storage.from(QR_BUCKET).getPublicUrl(row.qr_code_storage_path).data.publicUrl
      : null,
    qrCodeLabel: row.qr_code_label || null,
    qrCodeUpdatedAt: row.qr_code_updated_at || null,
  };
}

function validCoordinate(value: unknown, minimum: number, maximum: number) {
  if (value === null || value === undefined || String(value).trim() === "") return null;
  const coordinate = Number(value);
  return Number.isFinite(coordinate) && coordinate >= minimum && coordinate <= maximum ? coordinate : null;
}

async function countByVenue(client: DancrClient, table: string, venueId: string) {
  const { count, error } = await client.from(table).select("*", { count: "exact", head: true }).eq("venue_id", venueId);
  if (error) throw error;
  return count || 0;
}

async function countByVenueBetween(
  client: DancrClient,
  table: string,
  venueId: string,
  column: string,
  since: Date,
  until: Date,
) {
  const { count, error } = await client
    .from(table)
    .select("*", { count: "exact", head: true })
    .eq("venue_id", venueId)
    .gte(column, since.toISOString())
    .lt(column, until.toISOString());
  if (error) throw error;
  return count || 0;
}

async function countVenueEvents(
  client: DancrClient,
  venueId: string,
  eventType: "page_view" | "qr_impression",
  since: Date,
  until: Date,
  source?: "venue_page" | "dancer_profile",
) {
  let query = client
    .from("venue_page_events")
    .select("*", { count: "exact", head: true })
    .eq("venue_id", venueId)
    .eq("event_type", eventType)
    .gte("occurred_at", since.toISOString())
    .lt("occurred_at", until.toISOString());
  if (source) query = query.eq("source", source);
  const { count, error } = await query;
  if (error) throw error;
  return count || 0;
}

async function countVenueNfcTaps(
  client: DancrClient,
  venueId: string,
  tagType: "dressing_room" | "cashier",
  since: Date,
  until: Date,
  eventType?: "deal_redeemed",
) {
  let query = client
    .from("nfc_tap_events")
    .select("id", { count: "exact", head: true })
    .eq("venue_id", venueId)
    .eq("tag_type", tagType)
    .gte("occurred_at", since.toISOString())
    .lt("occurred_at", until.toISOString());
  if (eventType) query = query.eq("event_type", eventType);
  const { count, error } = await query;
  if (error) throw error;
  return count || 0;
}

async function countUpcomingShifts(client: DancrClient, venueId: string, now: Date) {
  const { count, error } = await client
    .from("shifts")
    .select("id", { count: "exact", head: true })
    .eq("venue_id", venueId)
    .eq("status", "posted")
    .gt("starts_at", now.toISOString());
  if (error) throw error;
  return count || 0;
}

async function countVenueGoingSignals(client: DancrClient, venueId: string, since: Date, until: Date) {
  const { count, error } = await client
    .from("going_signals")
    .select("shift_id, shifts!inner(venue_id)", { count: "exact", head: true })
    .eq("shifts.venue_id", venueId)
    .gte("created_at", since.toISOString())
    .lt("created_at", until.toISOString());
  if (error) throw error;
  return count || 0;
}

async function countWorkingDancers(client: DancrClient, venueId: string, now: Date) {
  const { count, error } = await client.from("shifts").select("id", { count: "exact", head: true })
    .eq("venue_id", venueId).eq("status", "posted").not("checked_in_at", "is", null)
    .is("checked_out_at", null).eq("location_status", "club_confirmed")
    .gt("location_verification_expires_at", now.toISOString()).lt("location_verification_expires_at", "infinity");
  if (error) throw error;
  return count || 0;
}

async function getWorkingDancers(client: DancrClient, venueId: string, now: Date): Promise<VenueDashboardDancer[]> {
  // Walk immutable IDs so a checkout in an earlier page cannot shift the next
  // page's offset. PostgREST can return fewer rows than the requested limit.
  const pageSize = 200;
  const page = (after: string) => {
    const query = client
      .from("shifts")
      .select("id, status, shift_date, shift_source, starts_at, ends_at, location_status, checked_in_at, checked_out_at, last_location_verified_at, location_verification_expires_at, dancer_profiles(id, slug, stage_name, avatar_storage_path)", { count: "exact" })
      .eq("venue_id", venueId)
      .eq("status", "posted")
      .not("checked_in_at", "is", null)
      .is("checked_out_at", null)
      .eq("location_status", "club_confirmed")
      .gt("location_verification_expires_at", now.toISOString())
      .order("id").limit(pageSize);
    return after ? query.gt("id", after) : query;
  };
  type Profile = { id: string; slug: string; stage_name: string; avatar_storage_path: string | null };
  type WorkingShift = {
    id: string; status: string; shift_date: string | null; shift_source: VenueDashboardDancer["shiftSource"];
    starts_at: string; ends_at: string; location_status: string; checked_in_at: string; checked_out_at: null;
    last_location_verified_at: string | null; location_verification_expires_at: string;
    dancer_profiles: Profile | Profile[] | null;
  };
  const active: WorkingShift[] = [];
  let cursor = "";
  for (;;) {
    const { data, error, count } = await page(cursor);
    if (error) throw error;
    if (!data || (!data.length && count)) throw new Error("Incomplete club roster.");
    for (const row of data as WorkingShift[]) {
      if (!row.id || row.id <= cursor) throw new Error("Club roster cursor did not advance.");
      cursor = row.id;
      if (isActiveNfcPresence(row, now.getTime())) active.push(row);
    }
    if (count == null ? data.length < pageSize : data.length >= count) break;
  }
  active.sort((a, b) => Date.parse(b.checked_in_at) - Date.parse(a.checked_in_at));
  const mainPhotos = await venueRosterMainPhotos(client, venueId, active.map(row => {
    const dancer = Array.isArray(row.dancer_profiles) ? row.dancer_profiles[0] : row.dancer_profiles;
    return dancer?.id || "";
  }));
  return active.map(row => {
    const dancer = Array.isArray(row.dancer_profiles) ? row.dancer_profiles[0] : row.dancer_profiles;
    const avatar = responsivePublicImage(client, "dancer-photos", dancer?.avatar_storage_path, { preview: true });
    return {
      shiftId: row.id,
      dancerId: dancer?.id || "",
      dancerSlug: dancer?.slug || "",
      stageName: dancer?.stage_name || "Dancer",
      startsAt: row.starts_at,
      endsAt: row.ends_at,
      shiftDate: row.shift_date || null,
      shiftSource: row.shift_source || "scheduled",
      checkedInAt: row.checked_in_at,
      lastLocationVerifiedAt: row.last_location_verified_at || null,
      locationStatus: row.location_status,
      mainPhotoUrl: dancer ? mainPhotos.get(dancer.id) || null : null,
      avatarUrl: avatar?.imageUrl || null,
      avatarSrcSet: avatar?.imageSrcSet || null,
    };
  });
}

function venueAnalyticsRange(tonightStart: string, period: VenueAnalyticsPeriod, now: Date) {
  let start: Date;
  let label: string;
  if (period === "tonight") {
    start = new Date(tonightStart);
    label = "Tonight";
  } else if (period === "all") {
    // The epoch selects all history in the service-only reporting RPCs.
    start = new Date(0);
    label = "All time";
  } else {
    const days = period === "7d" ? 7 : 30;
    start = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
    label = period === "7d" ? "Last 7 days" : "Last 30 days";
  }
  const duration = Math.max(60_000, now.getTime() - start.getTime());
  return {
    label,
    start,
    end: now,
    previousStart: period === "all" ? start : new Date(start.getTime() - duration),
  };
}

function percentChange(current: number, previous: number) {
  if (previous <= 0) return current > 0 ? 100 : null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

function conversionPercent(completed: number, total: number) {
  if (total <= 0) return null;
  return Math.round((completed / total) * 1000) / 10;
}

function optionalText(value: string | null | undefined, label: string, max: number) {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) return null;
  if (text.length > max) throw new Error(`${label} must be ${max} characters or fewer.`);
  if (/[<>]/.test(text)) throw new Error(`${label} contains unsupported characters.`);
  return text;
}
