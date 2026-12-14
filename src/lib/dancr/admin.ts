import { isVenueWeeklyHours, legacyHoursFromWeek, type VenueWeeklyHours } from "./venue-weekly-hours";
import "server-only";
import { permitsStaffScope, staffRole, type StaffScope } from "./admin-workspace-policy";
import { changeVenuePublication } from "./venue-publication";

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  responsivePublicImage,
} from "./responsive-image";
import type { AdminApprovalDancer, DancerStatus, ReviewStatus } from "./types";
import { deliverNotificationRows } from "./notification-delivery";
import { transitionDancerPublication } from "./profile-publication";
import { getActiveClubDealListsForVenues, getActiveClubDealsForVenue } from "./deals";
import { getVenueById, getVenuePublicationState } from "./venue";
import { getStripe } from "../stripe";
import { safeErrorMetadata } from "../security/safe-error-metadata";
import { getRankingMetricBatch, type TrendingMetricCounts } from "./ranking-metrics";
import { getAdminVenueRegistrations } from "./admin-venue-registration";
import { findAvailableMyDancrCity } from "./markets";
import { PublicApiError } from "../api-error-policy";
import { ensureDancerPrimaryPhoto } from "./primary-photo";
import { tryRetireGalleryStorageFiles } from "./gallery-storage-retirement";
import { recordContentDecision } from "./content-decisions";
import { buildContentReviewVersion } from "./content-review-version";
import { buildProfileReviewVersion } from "./profile-review-version";
import { recordProfileDecision } from "./profile-decisions";

type DancrClient = SupabaseClient;

const REVIEWABLE_STATUSES = new Set<DancerStatus>(["draft", "pending_review", "rejected"]);
const ADMIN_DIRECTORY_STATUSES = new Set<DancerStatus>(["draft", "pending_review", "approved", "rejected", "disabled"]);
const REVIEW_STATUSES = new Set<ReviewStatus>(["approved", "rejected"]);
const APPROVAL_QUEUE_SELECT = `
  id,
  user_id,
  stage_name,
  slug,
  city,
  status,
  is_public,
  verification_status,
  venue_approved_at,
  venue_approved_by_user_id,
  venue_approved_venue_id,
  photo_review_status,
  avatar_storage_path,
  approved_at,
  disabled_at,
  admin_disabled_at,
  created_at,
  updated_at,
  social_links(id, platform, handle, url, is_active, updated_at),
  dancer_photos(id, storage_path, is_primary, review_status, sort_order, created_at),
  approval_reviews(id, review_type, status, notes, created_at, reviewed_at)
`;
const APPROVAL_QUEUE_SELECT_WITHOUT_VISIBILITY = APPROVAL_QUEUE_SELECT.replace(/\n\s*is_public,\s*/m, "\n");

export type ReviewDancerInput = {
  dancerId: string;
  reviewerId: string;
  status: ReviewStatus;
  notes?: string | null;
  expectedVersion?: unknown;
};

export type DeleteAdminDancerProfileInput = {
  dancerId: string;
  adminId: string;
};

export type DeleteAdminDancerContentInput = {
  dancerId: string;
  targetId: string;
  adminId: string;
};

export type ReviewSubmissionContentInput = {
  dancerId: string;
  reviewerId: string;
  targetType: "photo" | "social_link";
  targetId: string;
  expectedVersion?: unknown;
  status: ReviewStatus;
  notes?: string | null;
  label?: string | null;
};

export type AdminVenueInput = {
  name?: string;
  slug?: string;
  city?: string;
  state?: string | null;
  address?: string | null;
  latitude?: number | string | null;
  longitude?: number | string | null;
  phone?: string | null;
  website?: string | null;
  timezone?: string | null;
  transportEnabled?: boolean;
  opensAt?: string | null;
  closesAt?: string | null;
  openDays?: number[];
  weeklyHours?: VenueWeeklyHours;
  isActive?: boolean;
};

export type AdminContentReportAction = "resolved" | "removed";

export type AdminMonitoringStatus = {
  checkedAt: string;
  database: Array<{ name: string; ok: boolean; count: number | null; error?: string }>;
  integrations: Array<{ name: string; ok: boolean; required: string[] }>;
};

export async function requireAdmin(client: DancrClient, userId: string, scope: StaffScope = "owner") {
  const { data, error } = await client
    .from("app_users")
    .select("id, role, account_state, admin_workspace_role")
    .eq("id", userId)
    .maybeSingle();

  if (error) throw error;
  if (!data || data.role !== "admin" || data.account_state !== "active") {
    console.warn(JSON.stringify({
      event: "security.admin_authorization_denied",
      accountFound: Boolean(data),
      activeAccount: data?.account_state === "active",
    }));
    throw new Error("Admin access required.");
  }
  const role = staffRole(data.admin_workspace_role);
  if (!permitsStaffScope(role, scope)) throw new PublicApiError("FORBIDDEN", "Your staff role does not allow this action.", 403);
  return role!;
}

export async function getApprovalQueue(client: DancrClient): Promise<AdminApprovalDancer[]> {
  const db = client as any;
  const pendingContentDancerIds = await pendingContentReviewDancerIds(db);
  const data = await selectApprovalRows(db, (query) =>
    query
      .eq("club_dancer_approvals.status", "approved")
      .or(`status.in.(${Array.from(REVIEWABLE_STATUSES).join(",")}),photo_review_status.eq.pending`)
      .order("created_at", { ascending: true }),
    true,
  );

  const rowsById = new Map((data || []).map((row: any) => [row.id, row]));
  const missingPendingContentIds = pendingContentDancerIds.filter((id) => !rowsById.has(id));
  if (missingPendingContentIds.length) {
    const contentRows = await selectApprovalRows(db, (query) =>
      query
        .eq("club_dancer_approvals.status", "approved")
        .in("id", missingPendingContentIds)
        .order("created_at", { ascending: true }),
      true,
    );
    (contentRows || []).forEach((row: any) => rowsById.set(row.id, row));
  }

  return Promise.all(Array.from(rowsById.values()).map((row: any) => mapAdminApprovalDancer(client, row)));
}

export async function getAdminDancerDirectory(client: DancrClient): Promise<AdminApprovalDancer[]> {
  const data = await selectApprovalRows((client as any), (query) =>
    query
      .in("status", Array.from(ADMIN_DIRECTORY_STATUSES))
      .order("created_at", { ascending: false }),
  );

  return Promise.all((data || []).map((row: any) => mapAdminApprovalDancer(client, row)));
}

export async function getAdminDancerDetail(
  client: DancrClient,
  dancerId: string,
): Promise<AdminApprovalDancer | null> {
  const db = client as any;
  const rows = await selectApprovalRows(db, (query) => query.eq("id", dancerId).limit(1));
  const row = rows?.[0];
  if (!row) return null;

  const [profile, accountResult, subscriptionResult] = await Promise.all([
    mapAdminApprovalDancer(client, row),
    db
      .from("app_users")
      .select("id, display_name, email, account_state, created_at, updated_at")
      .eq("id", row.user_id)
      .maybeSingle(),
    db
      .from("subscriptions")
      .select("id, status, stripe_customer_id, stripe_subscription_id, current_period_end")
      .eq("dancer_id", dancerId)
      .maybeSingle(),
  ]);

  if (accountResult.error) throw accountResult.error;
  if (subscriptionResult.error) throw subscriptionResult.error;

  const account = accountResult.data;
  const subscription = subscriptionResult.data;

  return {
    ...profile,
    account: account
      ? {
          id: account.id,
          displayName: account.display_name,
          email: account.email,
          accountState: account.account_state,
          createdAt: account.created_at,
          updatedAt: account.updated_at,
        }
      : null,
    subscription: subscription
      ? {
          id: subscription.id,
          status: subscription.status,
          stripeCustomerId: subscription.stripe_customer_id,
          stripeSubscriptionId: subscription.stripe_subscription_id,
          currentPeriodEnd: subscription.current_period_end,
        }
      : null,
  };
}

export async function deleteAdminDancerProfile(
  client: DancrClient,
  input: DeleteAdminDancerProfileInput,
) {
  const db = client as any;
  const { data: dancer, error: dancerError } = await db
    .from("dancer_profiles")
    .select("id, user_id, stage_name, slug")
    .eq("id", input.dancerId)
    .maybeSingle();

  if (dancerError) throw dancerError;
  if (!dancer) return null;

  const [photosResult, moderationResult, subscriptionResult, verificationListing] = await Promise.all([
    db
      .from("dancer_photos")
      .select("id, storage_path")
      .eq("dancer_id", dancer.id),
    db
      .from("image_moderation_records")
      .select("id, temporary_storage_path, final_storage_path")
      .eq("user_id", dancer.user_id),
    db
      .from("subscriptions")
      .select("stripe_subscription_id, status")
      .eq("dancer_id", dancer.id)
      .maybeSingle(),
    listBucketPaths(client, "verification-documents", `${dancer.user_id}/verification`),
  ]);

  if (photosResult.error) throw photosResult.error;
  if (moderationResult.error) throw moderationResult.error;
  if (subscriptionResult.error) throw subscriptionResult.error;

  const subscription = subscriptionResult.data;
  if (
    subscription?.stripe_subscription_id &&
    !["canceled", "incomplete_expired"].includes(String(subscription.status || "").toLowerCase())
  ) {
    try {
      await getStripe().subscriptions.cancel(subscription.stripe_subscription_id);
    } catch (error) {
      console.error("ADMIN_DANCER_DELETE_SUBSCRIPTION_CANCEL_FAILED", {
        dancerId: dancer.id,
        ...safeErrorMetadata(error),
      });
      throw new Error("Unable to cancel this dancer's active subscription. The profile was not deleted.");
    }
  }

  const { data: deletedRows, error: deleteError } = await db
    .from("dancer_profiles")
    .delete()
    .eq("id", dancer.id)
    .select("id");

  if (deleteError) throw deleteError;
  if (!(deletedRows || []).some((row: any) => row.id === dancer.id)) {
    throw new Error("Dancer profile was not deleted.");
  }

  const warnings: string[] = [];
  const moderationRows = moderationResult.data || [];
  const moderationIds = moderationRows.map((row: any) => row.id).filter(Boolean);
  if (moderationIds.length) {
    const { error } = await db
      .from("image_moderation_records")
      .delete()
      .eq("user_id", dancer.user_id)
      .in("id", moderationIds);
    if (error) {
      console.warn("ADMIN_DANCER_DELETE_MODERATION_CLEANUP_FAILED", safeErrorMetadata(error));
      warnings.push("Moderation history cleanup failed.");
    }
  }

  const approvedPhotoPaths = uniqueStoragePaths([
    ...(photosResult.data || []).map((photo: any) => photo.storage_path),
    ...moderationRows.map((row: any) => row.final_storage_path),
  ]);
  const moderationTemporaryPaths = uniqueStoragePaths(
    moderationRows.map((row: any) => row.temporary_storage_path),
  );

  for (const storagePath of approvedPhotoPaths) {
    if (await tryRetireGalleryStorageFiles(client, dancer.id, storagePath) !== "retired") {
      warnings.push("Gallery file cleanup retained for review.");
    }
  }
  await removeBucketPaths(client, "dancr-image-moderation-temp", moderationTemporaryPaths, warnings);
  await removeBucketPaths(client, "dancr-image-moderation-review", moderationTemporaryPaths, warnings);
  if (verificationListing.error) {
    warnings.push("Verification file listing failed.");
  } else {
    await removeBucketPaths(client, "verification-documents", verificationListing.paths, warnings);
  }

  try {
    await logAdminAction(client, {
      adminId: input.adminId,
      targetType: "dancer_profile",
      targetId: dancer.id,
      action: "delete_dancer_profile",
      notes: `${dancer.stage_name} (${dancer.slug}); login account retained`,
    });
  } catch (error) {
    console.warn("ADMIN_DANCER_DELETE_AUDIT_LOG_FAILED", safeErrorMetadata(error));
    warnings.push("Audit log failed.");
  }

  if (warnings.length) {
    console.warn("ADMIN_DANCER_DELETE_CLEANUP_WARNING", {
      dancerId: dancer.id,
      warningCount: warnings.length,
      warnings,
    });
  } else {
    console.info("ADMIN_DANCER_PROFILE_DELETED", {
      dancerId: dancer.id,
      adminId: input.adminId,
    });
  }

  return {
    id: dancer.id,
    userId: dancer.user_id,
    stageName: dancer.stage_name,
    loginAccountRetained: true,
    warnings,
  };
}

export async function deleteAdminDancerPhoto(
  client: DancrClient,
  input: DeleteAdminDancerContentInput,
) {
  const db = client as any;
  const { data: photo, error: photoError } = await db
    .from("dancer_photos")
    .select("id, dancer_id, storage_path, is_primary, sort_order")
    .eq("id", input.targetId)
    .eq("dancer_id", input.dancerId)
    .maybeSingle();

  if (photoError) throw photoError;
  if (!photo) return null;

  const { data: deletedRows, error: deleteError } = await db
    .from("dancer_photos")
    .delete()
    .eq("id", photo.id)
    .eq("dancer_id", input.dancerId)
    .select("id");

  if (deleteError) throw deleteError;
  if (!(deletedRows || []).some((row: any) => row.id === photo.id)) {
    throw new Error("Dancer photo was not deleted.");
  }

  const warnings: string[] = [];
  const reviewType = contentReviewType("photo", photo.id);
  const [reviewCleanup, moderationRows] = await Promise.all([
    db
      .from("approval_reviews")
      .delete()
      .eq("dancer_id", input.dancerId)
      .eq("review_type", reviewType),
    db
      .from("image_moderation_records")
      .select("id, temporary_storage_path, final_storage_path")
      .eq("final_storage_path", photo.storage_path),
  ]);

  if (reviewCleanup.error) recordAdminCleanupWarning(warnings, "Photo review cleanup failed.", reviewCleanup.error);
  if (moderationRows.error) {
    recordAdminCleanupWarning(warnings, "Photo moderation cleanup lookup failed.", moderationRows.error);
  } else {
    const moderationIds = (moderationRows.data || []).map((row: any) => row.id).filter(Boolean);
    if (moderationIds.length) {
      const { error } = await db
        .from("image_moderation_records")
        .delete()
        .in("id", moderationIds);
      if (error) recordAdminCleanupWarning(warnings, "Photo moderation cleanup failed.", error);
    }
    const temporaryPaths = (moderationRows.data || []).map((row: any) => row.temporary_storage_path);
    await removeBucketPaths(client, "dancr-image-moderation-temp", temporaryPaths, warnings);
    await removeBucketPaths(client, "dancr-image-moderation-review", temporaryPaths, warnings);
  }

  let promotedPhotoId: string | null = null;
  try {
    promotedPhotoId = await ensureDancerPrimaryPhoto(client, input.dancerId, input.adminId);
  } catch (error) {
    console.warn("PRIMARY_PHOTO_SELECTION_FAILED", safeErrorMetadata(error));
    warnings.push("Photo deleted; primary photo selection could not be confirmed. Refresh the profile to check it.");
  }

  if (await tryRetireGalleryStorageFiles(client, input.dancerId, photo.storage_path) !== "retired") {
    warnings.push("Gallery file cleanup retained for review.");
  }

  try {
    await logAdminAction(client, {
      adminId: input.adminId,
      targetType: "dancer_photo",
      targetId: photo.id,
      action: "delete_dancer_photo",
      notes: `Dancer ${input.dancerId}; storage path ${photo.storage_path}`,
    });
  } catch (error) {
    recordAdminCleanupWarning(warnings, "Audit log failed.", error);
  }

  console.info("ADMIN_DANCER_PHOTO_DELETED", {
    dancerId: input.dancerId,
    photoId: photo.id,
    adminId: input.adminId,
    warningCount: warnings.length,
  });

  return {
    id: photo.id,
    dancerId: input.dancerId,
    promotedPhotoId,
    warnings,
  };
}

export async function deleteAdminDancerSocialLink(
  client: DancrClient,
  input: DeleteAdminDancerContentInput,
) {
  const db = client as any;
  const { data: social, error: socialError } = await db
    .from("social_links")
    .select("id, dancer_id, platform, handle, url")
    .eq("id", input.targetId)
    .eq("dancer_id", input.dancerId)
    .maybeSingle();

  if (socialError) throw socialError;
  if (!social) return null;

  const { data: deletedRows, error: deleteError } = await db
    .from("social_links")
    .delete()
    .eq("id", social.id)
    .eq("dancer_id", input.dancerId)
    .select("id");

  if (deleteError) throw deleteError;
  if (!(deletedRows || []).some((row: any) => row.id === social.id)) {
    throw new Error("Dancer social link was not deleted.");
  }

  const warnings: string[] = [];
  const { error: reviewCleanupError } = await db
    .from("approval_reviews")
    .delete()
    .eq("dancer_id", input.dancerId)
    .eq("review_type", contentReviewType("social_link", social.id));
  if (reviewCleanupError) recordAdminCleanupWarning(warnings, "Social review cleanup failed.", reviewCleanupError);

  try {
    await logAdminAction(client, {
      adminId: input.adminId,
      targetType: "dancer_social_link",
      targetId: social.id,
      action: "delete_dancer_social_link",
      notes: `Dancer ${input.dancerId}; ${social.platform} ${social.handle}`,
    });
  } catch (error) {
    recordAdminCleanupWarning(warnings, "Audit log failed.", error);
  }

  console.info("ADMIN_DANCER_SOCIAL_LINK_DELETED", {
    dancerId: input.dancerId,
    socialLinkId: social.id,
    adminId: input.adminId,
    warningCount: warnings.length,
  });

  return {
    id: social.id,
    dancerId: input.dancerId,
    warnings,
  };
}

async function selectApprovalRows(db: any, configure: (query: any) => any, clubApprovedOnly = false) {
  // Staff can still inspect every dancer in the directory. The actionable
  // approval queue starts only after a club has reviewed their application.
  const clubJoin = clubApprovedOnly ? ", club_dancer_approvals!inner(status)" : "";
  const { data, error } = await configure(db.from("dancer_profiles").select(APPROVAL_QUEUE_SELECT + clubJoin));
  if (!error) return data || [];
  if (!isMissingVisibilityColumnError(error)) throw error;

  const { data: fallbackData, error: fallbackError } = await configure(
    db.from("dancer_profiles").select(APPROVAL_QUEUE_SELECT_WITHOUT_VISIBILITY + clubJoin),
  );
  if (fallbackError) throw fallbackError;
  return fallbackData || [];
}

function isMissingVisibilityColumnError(error: any) {
  const message = String(error?.message || error?.details || "");
  return error?.code === "42703" && message.includes("is_public");
}

async function mapAdminApprovalDancer(client: DancrClient, row: any): Promise<AdminApprovalDancer> {
  const reviews = row.approval_reviews || [];
  return {
    id: row.id,
    userId: row.user_id,
    stageName: row.stage_name,
    slug: row.slug,
    city: row.city,
    status: row.status,
    isPublic: row.is_public !== false,
    verificationStatus: row.verification_status,
    venueApprovedAt: row.venue_approved_at || null,
    photoReviewStatus: row.photo_review_status,
    createdAt: row.created_at,
    updatedAt: row.updated_at || null,
    approvedAt: row.approved_at || null,
    disabledAt: row.disabled_at || null,
    profileReviewVersion: buildProfileReviewVersion(row),
    socialLinks: (row.social_links || [])
      .filter((social: any) => social.is_active !== false)
      .map((social: any) => {
        const review = latestReviewFor(reviews, contentReviewType("social_link", social.id));
        const defaultReviewStatus = row.status === "approved" ? "approved" : "pending";
        return {
          id: social.id,
          reviewVersion: buildContentReviewVersion("social_link", social, review),
          platform: social.platform,
          handle: social.handle,
          url: social.url,
          reviewStatus: review?.status || defaultReviewStatus,
          reviewNotes: review?.notes || null,
          reviewedAt: review?.reviewed_at || null,
        };
      }),
    photos: (row.dancer_photos || [])
      .map((photo: any) => {
        const review = latestReviewFor(reviews, contentReviewType("photo", photo.id));
        return {
          id: photo.id,
          reviewVersion: buildContentReviewVersion("photo", photo, review),
          imageUrl: toDancerPhotoUrl(client, photo.storage_path),
          isPrimary: photo.is_primary,
          reviewStatus: review?.status || photo.review_status,
          reviewNotes: review?.notes || null,
          reviewedAt: review?.reviewed_at || null,
          sortOrder: photo.sort_order,
          createdAt: photo.created_at,
        };
      })
      .sort((a: any, b: any) => a.sortOrder - b.sortOrder),
    reviews: reviews.map((review: any) => ({
      id: review.id,
      reviewType: review.review_type,
      status: review.status,
      notes: review.notes,
      createdAt: review.created_at,
      reviewedAt: review.reviewed_at,
    })),
  };
}

async function pendingContentReviewDancerIds(db: any): Promise<string[]> {
  const { data, error } = await db
    .from("approval_reviews")
    .select("dancer_id, review_type")
    .eq("status", "pending");

  if (error) throw error;

  return [
    ...new Set<string>(
      (data || [])
        .filter((review: any) => /^(photo|social_link):/.test(String(review.review_type || "")))
        .map((review: any) => review.dancer_id)
        .filter(Boolean),
    ),
  ];
}

export async function getAdminVenues(client: DancrClient, city?: string | null) {
  let query = (client as any)
    .from("venues")
    .select("id, slug, name, city, state, address, latitude, longitude, phone, website, timezone, opens_at, closes_at, open_days, weekly_hours, transport_enabled, is_active, published_at, owner_user_id, logo_storage_path, cover_image_storage_path, page_review_status, page_review_sent_at, page_reviewed_at, page_reviewed_by_user_id, page_review_notes, admin_archived_at, has_active_club_deal, created_at, updated_at")
    .is("admin_deleted_at", null)
    .order("city", { ascending: true })
    .order("name", { ascending: true });

  if (city) query = query.eq("city", city);

  const { data, error } = await query;
  if (error) throw error;

  const rows = data || [];
  const venueIds = rows.map((row: any) => String(row.id));
  const [dealLists, registrations] = await Promise.all([
    getActiveClubDealListsForVenues(client, venueIds),
    getAdminVenueRegistrations(client, venueIds),
  ]);
  return rows.map((row: any) => {
    const logo = responsivePublicImage(client, "venue-logo-images", row.logo_storage_path);
    const cover = responsivePublicImage(client, "venue-cover-images", row.cover_image_storage_path);
    return {
      ...row,
      signup_request: registrations.get(String(row.id)) || null,
      logo_image_url: logo?.imageUrl || null,
      cover_image_url: cover?.imageUrl || null,
      active_deal_count: dealLists.get(String(row.id))?.length || 0,
    };
  });
}

export async function createAdminVenue(client: DancrClient, adminId: string, input: AdminVenueInput) {
  if (!input.name?.trim()) throw new Error("Club name is required.");
  if (!input.city?.trim()) throw new Error("Club city is required.");

  const row = venueInputToRow(input, true);
  const { data, error } = await (client as any)
    .from("venues")
    .insert(row)
    .select("id, slug, name, city, state, address, latitude, longitude, phone, website, timezone, opens_at, closes_at, open_days, weekly_hours, transport_enabled, is_active")
    .single();

  if (error) throw error;

  await logAdminAction(client, {
    adminId,
    targetType: "venue",
    targetId: data.id,
    action: "create_venue",
    notes: data.name,
  });

  return data;
}

export async function updateAdminVenue(
  client: DancrClient,
  adminId: string,
  venueId: string,
  input: AdminVenueInput,
) {
  const row = venueInputToRow(input, false);
  if (typeof input.isActive === "boolean") {
    throw new PublicApiError("INVALID_REQUEST", "Use the separate club visibility controls.", 400);
  }
  if (!Object.keys(row).length) throw new Error("No club updates provided.");

  const current = await getVenueById(client, venueId);
  const addressChanged = ["address", "city", "state"].some((key) => key in row
    && row[key] !== current[key as "address" | "city" | "state"]);
  if (addressChanged && !("latitude" in input) && !("longitude" in input)) {
    row.latitude = null;
    row.longitude = null;
  }
  if (!current.isActive && current.pageReviewStatus !== "published") {
    row.page_review_status = "admin_draft";
    row.page_review_sent_at = null;
    row.page_reviewed_at = null;
    row.page_reviewed_by_user_id = null;
    row.page_review_notes = null;
  }
  const result = await (client as any)
    .from("venues")
    .update(row)
    .eq("id", venueId)
    .select("id, slug, name, city, state, address, latitude, longitude, phone, website, timezone, opens_at, closes_at, open_days, weekly_hours, transport_enabled, is_active, published_at, owner_user_id, logo_storage_path, cover_image_storage_path, page_review_status, page_review_sent_at, page_reviewed_at, page_reviewed_by_user_id, page_review_notes")
    .single();
  const { data, error } = result;

  if (error) throw error;

  await logAdminAction(client, {
    adminId,
    targetType: "venue",
    targetId: data.id,
    action: "update_venue",
    notes: data.name,
  });

  return data;
}

export async function setAdminVenueVisibility(client: DancrClient, adminId: string, venueId: string, visible: boolean) {
  const profile = await getVenueById(client, venueId);
  if (profile.pageReviewStatus !== "published" || !profile.publishedAt) {
    throw new PublicApiError("CONFLICT", "Complete club approval before changing visibility.", 409);
  }
  if (visible) {
    requireAvailableVenueCity(profile.city);
    const deals = await getActiveClubDealsForVenue(client, venueId);
    if (!getVenuePublicationState(profile, deals).isReady) {
      throw new PublicApiError("CONFLICT", "Complete the club details and activate a Club Deal before restoring it.", 409);
    }
  }
  const data = await changeVenuePublication(client, adminId, venueId, visible ? "admin_restore" : "admin_hide", {}, "id, name, is_active, published_at, page_review_status");
  await logAdminAction(client, { adminId, targetType: "venue", targetId: venueId,
    action: visible ? "restore_venue_visibility" : "hide_venue", notes: `${profile.name} · existing approval preserved` });
  return data;
}

export async function transitionAdminManagedVenuePage(
  client: DancrClient,
  adminId: string,
  venueId: string,
  action: "send_for_review" | "publish",
) {
  const profile = await getVenueById(client, venueId);
  requireAvailableVenueCity(profile.city);
  const deals = await getActiveClubDealsForVenue(client, venueId);
  const publication = getVenuePublicationState(profile, deals);

  if (!publication.isReady) {
    const missing = publication.requirements
      .filter((requirement) => !requirement.complete)
      .map((requirement) => requirement.label);
    throw new PublicApiError("INVALID_REQUEST", `Complete the MyDancr club page first: ${missing.join(", ")}.`, 400);
  }

  const now = new Date().toISOString();
  if (action === "send_for_review") {
    if (!profile.ownerUserId) throw new PublicApiError("INVALID_REQUEST", "The approved club manager must create their account before review can be sent.", 400);
    if (profile.isActive || profile.pageReviewStatus === "published") throw new PublicApiError("CONFLICT", "This club is already approved. Use its visibility controls to restore it.", 409);
    const { data, error } = await (client as any)
      .from("venues")
      .update({
        page_review_status: "venue_review",
        page_review_sent_at: now,
        page_reviewed_at: null,
        page_reviewed_by_user_id: null,
        page_review_notes: null,
      })
      .eq("id", venueId)
      .select("id, slug, name, city, state, address, latitude, longitude, phone, website, timezone, opens_at, closes_at, open_days, weekly_hours, transport_enabled, is_active, published_at, owner_user_id, logo_storage_path, cover_image_storage_path, page_review_status, page_review_sent_at, page_reviewed_at, page_reviewed_by_user_id, page_review_notes")
      .single();
    if (error) throw error;

    const notificationRow = {
      recipient_id: profile.ownerUserId,
      notification_type: "approval_status" as const,
      title: "Your club page is ready to review",
      body: `${profile.name} is ready for your approval. ${deals[0]?.dealTitle || "The recorded Club Deal"} is included with the club subscription. Open the club dashboard to review the exact page and guest terms, request changes, or approve it to make it live.`,
      payload: {
        venueId,
        venueSlug: profile.slug,
        event: "venue_page_review",
        emailPath: "/dashboard/venue#venue-publication",
        dealId: deals[0]?.id || null,
        dealTitle: deals[0]?.dealTitle || null,
        billingModel: "subscription",
      },
    };
    const { error: notificationError } = await (client as any).from("notifications").insert(notificationRow);
    if (notificationError) throw notificationError;
    await deliverNotificationRows(client, [notificationRow]);
    await logAdminAction(client, { adminId, targetType: "venue", targetId: venueId, action: "send_venue_page_for_review", notes: profile.name });
    return data;
  }

  if (profile.pageReviewStatus !== "venue_approved") {
    throw new PublicApiError("INVALID_REQUEST", "The connected club manager must approve this exact page before MyDancr can publish it.", 400);
  }

  const data = await changeVenuePublication(client, adminId, venueId, "admin_publish", {}, "id, slug, name, city, state, address, latitude, longitude, phone, website, timezone, opens_at, closes_at, open_days, weekly_hours, transport_enabled, is_active, published_at, owner_user_id, logo_storage_path, cover_image_storage_path, page_review_status, page_review_sent_at, page_reviewed_at, page_reviewed_by_user_id, page_review_notes");

  if (profile.ownerUserId) {
    const notificationRow = {
      recipient_id: profile.ownerUserId,
      notification_type: "approval_status" as const,
      title: "Your club page is live",
      body: `${profile.name} is now published on MyDancr.`,
      payload: { venueId, venueSlug: profile.slug, event: "venue_page_published" },
    };
    const { error: notificationError } = await (client as any).from("notifications").insert(notificationRow);
    if (notificationError) throw notificationError;
    await deliverNotificationRows(client, [notificationRow]);
  }
  await logAdminAction(client, { adminId, targetType: "venue", targetId: venueId, action: "publish_approved_venue_page", notes: profile.name });
  return data;
}

export async function resetManagedVenuePageReview(
  client: DancrClient,
  adminId: string,
  venueId: string,
  reason: string,
) {
  const profile = await getVenueById(client, venueId);
  if (!profile.isActive && profile.pageReviewStatus !== "published") {
    const { error } = await (client as any)
      .from("venues")
      .update({
        page_review_status: "admin_draft",
        page_review_sent_at: null,
        page_reviewed_at: null,
        page_reviewed_by_user_id: null,
        page_review_notes: null,
      })
      .eq("id", venueId);
    if (error) throw error;
  }
  await logAdminAction(client, {
    adminId,
    targetType: "venue",
    targetId: venueId,
    action: "update_managed_venue_page",
    notes: reason,
  });
}

export async function getAdminSubscriptions(client: DancrClient, status?: string | null) {
  let query = (client as any)
    .from("subscriptions")
    .select(
      `
        id,
        dancer_id,
        stripe_customer_id,
        stripe_subscription_id,
        stripe_price_id,
        status,
        current_period_end,
        created_at,
        updated_at,
        dancer_profiles(id, stage_name, slug, city, status, user_id)
      `,
    )
    .order("updated_at", { ascending: false });

  if (status) query = query.eq("status", status);

  const { data, error } = await query;
  if (error) throw error;

  return (data || []).map((row: any) => {
    const dancer = Array.isArray(row.dancer_profiles) ? row.dancer_profiles[0] : row.dancer_profiles;

    return {
      id: row.id,
      dancerId: row.dancer_id,
      stripeCustomerId: row.stripe_customer_id,
      stripeSubscriptionId: row.stripe_subscription_id,
      stripePriceId: row.stripe_price_id,
      status: row.status,
      currentPeriodEnd: row.current_period_end,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      dancer: dancer
        ? {
            id: dancer.id,
            userId: dancer.user_id,
            stageName: dancer.stage_name,
            slug: dancer.slug,
            city: dancer.city,
            status: dancer.status,
          }
        : null,
    };
  });
}

export async function getContentReports(client: DancrClient, status = "open") {
  const db = client as any;
  let query = db
    .from("content_reports")
    .select("id, reporter_id, target_type, target_id, target_label, reason, details, status, reviewed_by, reviewed_at, created_at, case_kind, intake, priority, next_action_due_at, deadline_basis, closure_notes, action_evidence")
    .order("priority", { ascending: false }).order("next_action_due_at", { ascending: true, nullsFirst: false }).order("created_at", { ascending: true });

  if (status) query = query.eq("status", status);

  const { data, error } = await query;
  if (error) throw error;

  const reports = data || [];
  const uniqueIds = (values: unknown[]) => [...new Set(values.filter((value): value is string => typeof value === "string" && Boolean(value)))];
  const photoIds = uniqueIds(reports.filter((report: any) => report.target_type === "profile_photo").map((report: any) => report.target_id));
  const videoIds = uniqueIds(reports.filter((report: any) => report.target_type === "tv_video").map((report: any) => report.target_id));
  const shiftIds = uniqueIds(reports.filter((report: any) => report.target_type === "shift").map((report: any) => report.target_id));
  const directDancerIds = uniqueIds(reports.filter((report: any) => report.target_type === "dancer_profile").map((report: any) => report.target_id));
  const directVenueIds = uniqueIds(reports.filter((report: any) => report.target_type === "venue").map((report: any) => report.target_id));

  const [videoResult, shiftResult, photoResult] = await Promise.all([
    videoIds.length
      ? db.from("mydancr_tv_videos").select("id, dancer_id").in("id", videoIds)
      : Promise.resolve({ data: [], error: null }),
    shiftIds.length
      ? db.from("shifts").select("id, dancer_id, venue_id").in("id", shiftIds)
      : Promise.resolve({ data: [], error: null }),
    photoIds.length ? db.from("dancer_photos").select("id, dancer_id").in("id", photoIds) : Promise.resolve({ data: [], error: null }),
  ]);
  if (photoResult.error) throw photoResult.error;
  if (videoResult.error) throw videoResult.error;
  if (shiftResult.error) throw shiftResult.error;

  const videosById = new Map<string, any>((videoResult.data || []).map((row: any) => [String(row.id), row]));
  const shiftsById = new Map<string, any>((shiftResult.data || []).map((row: any) => [String(row.id), row]));
  const relatedDancerIds = uniqueIds([
    ...directDancerIds,
    ...(photoResult.data || []).map((row: any) => row.dancer_id),
    ...(videoResult.data || []).map((row: any) => row.dancer_id),
    ...(shiftResult.data || []).map((row: any) => row.dancer_id),
  ]);
  const relatedVenueIds = uniqueIds([
    ...directVenueIds,
    ...(shiftResult.data || []).map((row: any) => row.venue_id),
  ]);

  const [dancerResult, venueResult] = await Promise.all([
    relatedDancerIds.length
      ? db.from("dancer_profiles").select("id, stage_name, slug").in("id", relatedDancerIds)
      : Promise.resolve({ data: [], error: null }),
    relatedVenueIds.length
      ? db.from("venues").select("id, name, slug").in("id", relatedVenueIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (dancerResult.error) throw dancerResult.error;
  if (venueResult.error) throw venueResult.error;

  const dancersById = new Map<string, any>((dancerResult.data || []).map((row: any) => [String(row.id), row]));
  const venuesById = new Map<string, any>((venueResult.data || []).map((row: any) => [String(row.id), row]));

  function profileTargetForReport(report: any) {
    const targetId = report.target_id ? String(report.target_id) : "";
    const photo = report.target_type === "profile_photo" ? (photoResult.data || []).find((row: any) => row.id === targetId) : null;
    const video = report.target_type === "tv_video" ? videosById.get(targetId) : null;
    const shift = report.target_type === "shift" ? shiftsById.get(targetId) : null;
    const dancerId = report.target_type === "dancer_profile"
      ? targetId
      : photo?.dancer_id || video?.dancer_id || shift?.dancer_id || "";
    if (dancerId) {
      const dancer = dancersById.get(String(dancerId));
      return {
        kind: "dancer",
        id: String(dancerId),
        label: dancer?.stage_name || report.target_label || "Dancer",
        slug: dancer?.slug || null,
      };
    }

    const venueId = report.target_type === "venue" ? targetId : shift?.venue_id || "";
    if (venueId) {
      const venue = venuesById.get(String(venueId));
      return {
        kind: "venue",
        id: String(venueId),
        label: venue?.name || report.target_label || "Club",
        slug: venue?.slug || null,
      };
    }

    return null;
  }

  return reports.map((report: any) => ({
    id: report.id,
    reporterId: report.reporter_id,
    targetType: report.target_type,
    targetId: report.target_id,
    targetLabel: report.target_label,
    reason: report.reason,
    details: report.details,
    status: report.status,
    reviewedBy: report.reviewed_by,
    reviewedAt: report.reviewed_at,
    createdAt: report.created_at,
    profileTarget: profileTargetForReport(report),
    caseKind: report.case_kind, intake: report.intake, priority: report.priority,
    nextActionDueAt: report.next_action_due_at, deadlineBasis: report.deadline_basis,
    closureNotes: report.closure_notes, actionEvidence: report.action_evidence,
  }));
}

export async function updateContentReport(
  client: DancrClient, adminId: string, reportId: string, action: AdminContentReportAction, notes: string,
) {
  const { data, error } = await client.rpc("close_public_case", {
    p_admin_id: adminId, p_report_id: reportId, p_action: action, p_notes: notes,
  });
  if (error) throw error;
  if (!data || data.id !== reportId || data.status !== action || !data.reviewed_at) {
    throw new Error("The case decision could not be confirmed.");
  }
  return { id: data.id, status: data.status, reviewedAt: data.reviewed_at, actionEvidence: data.action_evidence };
}

export async function getAdminMonitoringStatus(client: DancrClient): Promise<AdminMonitoringStatus> {
  const [users, venues, dancers, reports, notifications, subscriptions] = await Promise.all([
    countTable(client, "app_users"),
    countTable(client, "venues"),
    countTable(client, "dancer_profiles"),
    countTable(client, "content_reports"),
    countTable(client, "notifications"),
    countTable(client, "subscriptions"),
  ]);

  return {
    checkedAt: new Date().toISOString(),
    database: [
      { name: "Users", ...users },
      { name: "Clubs", ...venues },
      { name: "Dancer profiles", ...dancers },
      { name: "Content reports", ...reports },
      { name: "Notifications", ...notifications },
      { name: "Subscriptions", ...subscriptions },
    ],
    integrations: [
      integrationStatus("Supabase", ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY"]),
      integrationStatus("Stripe", ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET"]),
      integrationStatus("Web Push", ["WEB_PUSH_VAPID_PUBLIC_KEY", "WEB_PUSH_VAPID_PRIVATE_KEY", "WEB_PUSH_VAPID_SUBJECT"]),
      integrationStatus("Resend", ["RESEND_API_KEY", "EMAIL_FROM"]),
      integrationStatus("Google Maps", ["NEXT_PUBLIC_GOOGLE_MAPS_API_KEY"]),
    ],
  };
}

export async function recalculateCityRankings(client: DancrClient, adminId: string, city: string) {
  const since = new Date();
  since.setDate(since.getDate() - 30);

  const dancers: any[] = [];
  for (let offset = 0; ; offset += 500) {
    const page = await (client as any).from("dancer_profiles")
      .select("id, user_id, stage_name, city, trending_scores(rank, highest_rank, best_rank_this_week)")
      .eq("status", "approved").eq("city", city).order("id").range(offset, offset + 499);
    if (page.error) throw page.error;
    dancers.push(...(page.data || []));
    if ((page.data || []).length < 500) break;
    if (dancers.length >= 10_000) throw new Error("This city requires a scheduled ranking calculation. No rankings were changed.");
  }
  const metricBatch = await getRankingMetricBatch(client, dancers.map(dancer => dancer.id), since,
    id => getTrendingMetricCounts(client, id, since));
  const scored = dancers.map((dancer: any) => {
      const metrics = metricBatch.get(dancer.id)!;
      const previous = Array.isArray(dancer.trending_scores) ? dancer.trending_scores[0] : dancer.trending_scores;

      return {
        dancer,
        metrics,
        previousRank: previous?.rank || null,
        previousHighestRank: previous?.highest_rank || null,
        previousBestRankThisWeek: previous?.best_rank_this_week || null,
        score: calculateTrendingScore(metrics),
      };
    });

  scored.sort((a, b) => b.score - a.score || a.dancer.stage_name.localeCompare(b.dancer.stage_name));

  const calculatedAt = new Date().toISOString();
  const rankingRows = scored.map((entry, index) => {
    const rank = index + 1;
    const highestRank = entry.previousHighestRank
      ? Math.min(entry.previousHighestRank, rank)
      : rank;
    const bestRankThisWeek = entry.previousBestRankThisWeek
      ? Math.min(entry.previousBestRankThisWeek, rank)
      : rank;

    return {
      dancer_id: entry.dancer.id,
      city,
      score: entry.score,
      rank,
      previous_rank: entry.previousRank,
      highest_rank: highestRank,
      best_rank_this_week: bestRankThisWeek,
      trend: getRankTrend(entry.previousRank, rank),
      calculated_at: calculatedAt,
    };
  });

  if (rankingRows.length) {
    const { error: upsertError } = await (client as any)
      .from("trending_scores")
      .upsert(rankingRows, { onConflict: "dancer_id" });

    if (upsertError) throw upsertError;
  }

  const milestoneRows = scored
    .map((entry, index) => getRankingMilestone(entry.dancer, city, entry.previousRank, index + 1))
    .filter(Boolean);
  const biggestMover = getBiggestMoverMilestone(scored, city);
  if (biggestMover) milestoneRows.push(biggestMover);

  const warnings: string[] = [];
  try {
  if (milestoneRows.length) {
    const { error: eventError } = await (client as any).from("ranking_events").insert(
      milestoneRows.map((event: any) => ({
        dancer_id: event.dancer_id,
        city: event.city,
        event_type: event.event_type,
        old_rank: event.old_rank,
        new_rank: event.new_rank,
        message: event.message,
        notified_at: null,
      })),
    );
    if (eventError) throw eventError;

    // Ranking milestones are retained for operations, never sent to dancers.
  }
  } catch (error) {
    warnings.push("Rankings were saved, but milestone history could not be completed.");
    console.error("RANKING_HISTORY_INCOMPLETE", safeErrorMetadata(error));
  }

  try {
  await logAdminAction(client, {
    adminId,
    targetType: "city",
    targetId: "00000000-0000-0000-0000-000000000000",
    action: "recalculate_rankings",
    notes: `${city}: ${rankingRows.length} dancers`,
  });
  } catch (error) {
    warnings.push("Rankings were saved, but the activity log is temporarily unavailable.");
    console.error("RANKING_AUDIT_INCOMPLETE", safeErrorMetadata(error));
  }

  return { rankings: rankingRows, warnings };
}

export async function reviewDancerProfile(client: DancrClient, input: ReviewDancerInput) {
  if (!REVIEW_STATUSES.has(input.status)) {
    throw new Error("Review status must be approved or rejected.");
  }

  const recorded = await recordProfileDecision(client, input);
  const approved = recorded.decision === "approved";
  const reviewedAt = recorded.reviewedAt;
  const db = client as any;
  let notificationNeedsReview = false;
  let notificationDelivery = { push: 0, email: 0 };
  try {
    const approvalIssues = await profileApprovalIssueSummary(client, input.dancerId);
    const notificationCopy = dancerApprovalNotificationCopy(recorded.stageName, approved, input.notes, approvalIssues);
    const notificationRow = {
      recipient_id: recorded.recipientId,
      notification_type: "approval_status" as const,
      channel: "in_app",
      title: notificationCopy.title,
      body: notificationCopy.body,
      payload: { dancerId: input.dancerId, status: input.status, notes: input.notes || null, setupStep: approved ? null : "approval", reviewedAt },
      sent_at: reviewedAt,
    };
    const { data: savedNotification, error: notificationError } = await db.from("notifications").insert(notificationRow).select("id").single();
    if (notificationError) throw notificationError;
    if (!savedNotification?.id) throw new Error("PROFILE_NOTIFICATION_NOT_CONFIRMED");
    notificationDelivery = await deliverNotificationRows(client, [notificationRow]);
  } catch (error) {
    notificationNeedsReview = true;
    console.warn("PROFILE_REVIEW_NOTIFICATION_NOT_CONFIRMED", safeErrorMetadata(error));
  }

  return {
    dancerId: recorded.dancerId,
    status: recorded.status,
    decision: recorded.decision,
    reviewId: recorded.reviewId,
    reviewedAt,
    reviewVersion: recorded.reviewVersion,
    notificationNeedsReview,
    notificationDelivery,
  };
}

export async function reviewSubmissionContent(client: DancrClient, input: ReviewSubmissionContentInput) {
  if (!REVIEW_STATUSES.has(input.status)) {
    throw new Error("Review status must be approved or rejected.");
  }

  const notes = optionalText(input.notes);
  if (input.status === "rejected" && !notes) {
    throw new Error("Add a reason before disapproving this submitted item.");
  }

  const recorded = await recordContentDecision(client, { ...input, notes });
  const reviewedAt = recorded.reviewedAt;
  const dancer = { user_id: recorded.recipientId, status: recorded.profileStatus };
  const db = client as any;

  const isApprovedProfileContentFix = dancer.status === "approved" && (input.targetType === "photo" || input.targetType === "social_link");
  let notificationDelivery = null;
  let notificationNeedsReview = false;
  if (input.status === "rejected" || isApprovedProfileContentFix) {
    const notificationCopy =
      input.status === "approved"
        ? submittedContentApprovedNotificationCopy(input.targetType, input.label)
        : submittedContentRejectedNotificationCopy(input.targetType, input.label, notes);
    const notificationRow = {
      recipient_id: dancer.user_id,
      notification_type: "approval_status" as const,
      channel: "in_app",
      title: notificationCopy.title,
      body: notificationCopy.body,
      payload: {
        dancerId: input.dancerId,
        status: input.status,
        targetType: input.targetType,
        targetId: input.targetId,
        label: input.label || notificationCopy.label,
        notes,
        setupStep: setupStepForRejectedContent(input.targetType),
        reviewedAt,
      },
      sent_at: reviewedAt,
    };
    try {
      const { data: savedNotification, error: notificationError } = await db.from("notifications").insert(notificationRow).select("id").single();
      if (notificationError) throw notificationError;
      if (!savedNotification?.id) throw new Error("CONTENT_NOTIFICATION_NOT_CONFIRMED");
      notificationDelivery = await deliverNotificationRows(client, [notificationRow], { email: isApprovedProfileContentFix });
    } catch (error) {
      notificationNeedsReview = true;
      console.warn("CONTENT_REVIEW_NOTIFICATION_NOT_CONFIRMED", safeErrorMetadata(error));
    }
  }

  return {
    dancerId: input.dancerId,
    targetType: input.targetType,
    targetId: input.targetId,
    reviewId: recorded.reviewId,
    status: recorded.status,
    reviewedAt,
    reviewVersion: recorded.reviewVersion,
    notificationNeedsReview,
    notificationDelivery,
  };
}

function dancerApprovalNotificationCopy(
  stageName: string | null | undefined,
  approved: boolean,
  notes?: string | null,
  approvalIssues: string[] = [],
) {
  const displayName = stageName?.trim() || "Your Dancr profile";
  const issueCopy = approvalIssues.length ? ` Items to fix: ${approvalIssues.join("; ")}.` : "";
  if (approved) {
    return {
      title: "Your Dancr profile content is approved",
      body: `${displayName} passed profile review and remains private until a verified club manager confirms your club affiliation.${issueCopy}`,
    };
  }

  const reviewNotes = notes?.trim() ? ` Notes: ${notes.trim()}` : "";
  return {
    title: "Your Dancr profile needs changes",
    body: `Your Dancr profile review is complete. Update your verification setup and resubmit.${reviewNotes}${issueCopy}`,
  };
}

async function profileApprovalIssueSummary(client: DancrClient, dancerId: string) {
  const db = client as any;
  const { data, error } = await db
    .from("approval_reviews")
    .select("review_type, status, notes, created_at, reviewed_at")
    .eq("dancer_id", dancerId);

  if (error) throw error;

  const latestByType = new Map<string, any>();
  for (const review of data || []) {
    const reviewType = review.review_type;
    const previous = latestByType.get(reviewType);
    const reviewTime = Date.parse(review.reviewed_at || review.created_at || "") || 0;
    const previousTime = previous ? Date.parse(previous.reviewed_at || previous.created_at || "") || 0 : -1;
    if (!previous || reviewTime >= previousTime) latestByType.set(reviewType, review);
  }

  return Array.from(latestByType.entries())
    .filter(([reviewType, review]) =>
      review.status === "rejected"
      && reviewType !== "profile"
      && reviewType !== "identity"
      && !reviewType.startsWith("verification_document:")
    )
    .map(([reviewType, review]) => {
      const label = approvalIssueLabel(reviewType);
      return review.notes ? `${label} - ${review.notes}` : label;
    });
}

function approvalIssueLabel(reviewType: string) {
  if (reviewType.startsWith("photo:")) return "Profile photo";
  if (reviewType.startsWith("social_link:")) return "Social link";
  return "Profile review";
}

function submittedContentRejectedNotificationCopy(targetType: ReviewSubmissionContentInput["targetType"], label?: string | null, notes?: string | null) {
  const itemLabel = label?.trim() || rejectedContentLabel(targetType);
  const reason = notes?.trim() ? ` Reason: ${notes.trim()}` : "";
  return {
    title: `${itemLabel} needs changes`,
    body: `Dancr reviewed your ${itemLabel.toLowerCase()} and needs you to fix or resend it.${reason}`,
    label: itemLabel,
  };
}

function submittedContentApprovedNotificationCopy(targetType: ReviewSubmissionContentInput["targetType"], label?: string | null) {
  const itemLabel = label?.trim() || rejectedContentLabel(targetType);
  return {
    title: `${itemLabel} approved`,
    body: `Dancr approved your ${itemLabel.toLowerCase()} update. Your live profile has been updated for that item.`,
    label: itemLabel,
  };
}

function rejectedContentLabel(targetType: ReviewSubmissionContentInput["targetType"]) {
  if (targetType === "photo") return "Profile photo";
  return "Social link";
}

function setupStepForRejectedContent(targetType: ReviewSubmissionContentInput["targetType"]) {
  if (targetType === "photo") return "photos";
  return "profile";
}

async function getTrendingMetricCounts(client: DancrClient, dancerId: string, since: Date): Promise<TrendingMetricCounts> {
  const [
    profileViews,
    scheduleViews,
    followers,
    favorites,
    directionRequests,
    goingSignals,
    notificationOpens,
    socialClicks,
  ] = await Promise.all([
    countRows(client, "profile_views", "dancer_id", dancerId, "viewed_at", since),
    countRows(client, "schedule_views", "dancer_id", dancerId, "viewed_at", since),
    countRows(client, "follows", "dancer_id", dancerId, "created_at", since),
    countRows(client, "favorites", "dancer_id", dancerId, "created_at", since),
    countRows(client, "direction_requests", "dancer_id", dancerId, "requested_at", since),
    countGoingSignals(client, dancerId, since),
    countNotificationOpens(client, dancerId, since),
    countRows(client, "social_clicks", "dancer_id", dancerId, "clicked_at", since),
  ]);

  return {
    profileViews,
    scheduleViews,
    followers,
    favorites,
    directionRequests,
    goingSignals,
    notificationOpens,
    socialClicks,
  };
}

async function countRows(
  client: DancrClient,
  table: string,
  idColumn: string,
  idValue: string,
  dateColumn: string,
  since: Date,
) {
  const { count, error } = await (client as any)
    .from(table)
    .select("*", { count: "exact", head: true })
    .eq(idColumn, idValue)
    .gte(dateColumn, since.toISOString());

  if (error) throw error;
  return count || 0;
}

async function countTable(client: DancrClient, table: string) {
  const { count, error } = await (client as any)
    .from(table)
    .select("id", { count: "exact", head: true });

  if (error || !Number.isSafeInteger(count) || count < 0) {
    console.warn("ADMIN_MONITORING_COUNT_FAILED", {
      table,
      ...safeErrorMetadata(error),
    });
    return { ok: false, count: null, error: "Monitoring query failed." };
  }
  return { ok: true, count };
}

async function listBucketPaths(
  client: DancrClient,
  bucketName: string,
  prefix: string,
): Promise<{ paths: string[]; error: boolean }> {
  const bucket = client.storage.from(bucketName);
  const paths: string[] = [];
  const pageSize = 100;

  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await bucket.list(prefix, {
      limit: pageSize,
      offset,
      sortBy: { column: "name", order: "asc" },
    });
    if (error) {
      console.warn("ADMIN_STORAGE_LIST_FAILED", {
        bucketName,
        ...safeErrorMetadata(error),
      });
      return { paths, error: true };
    }

    const rows = data || [];
    for (const row of rows) {
      if (row?.name && row?.id) paths.push(`${prefix}/${row.name}`);
    }
    if (rows.length < pageSize) break;
  }

  return { paths: uniqueStoragePaths(paths), error: false };
}

async function removeBucketPaths(
  client: DancrClient,
  bucketName: string,
  paths: string[],
  warnings: string[],
) {
  const uniquePaths = uniqueStoragePaths(paths);
  for (let index = 0; index < uniquePaths.length; index += 100) {
    const batch = uniquePaths.slice(index, index + 100);
    const { error } = await client.storage.from(bucketName).remove(batch);
    if (error) {
      console.warn("ADMIN_STORAGE_CLEANUP_FAILED", {
        bucketName,
        ...safeErrorMetadata(error),
      });
      warnings.push(`${bucketName} cleanup failed.`);
    }
  }
}

function uniqueStoragePaths(paths: Array<string | null | undefined>) {
  return [
    ...new Set(
      paths
        .map((path) => String(path || "").trim().replace(/^\/+/, ""))
        .filter(Boolean),
    ),
  ];
}

function integrationStatus(name: string, required: string[]) {
  return {
    name,
    ok: required.every((key) => Boolean(process.env[key])),
    required,
  };
}

async function countGoingSignals(client: DancrClient, dancerId: string, since: Date) {
  const { count, error } = await (client as any)
    .from("going_signals")
    .select("shift_id, shifts!inner(dancer_id)", { count: "exact", head: true })
    .eq("shifts.dancer_id", dancerId)
    .gte("created_at", since.toISOString());

  if (error) throw error;
  return count || 0;
}

async function countNotificationOpens(client: DancrClient, dancerId: string, since: Date) {
  const { count, error } = await (client as any)
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .contains("payload", { dancerId })
    .not("read_at", "is", null)
    .gte("created_at", since.toISOString());

  if (error) throw error;
  return count || 0;
}

function calculateTrendingScore(metrics: TrendingMetricCounts) {
  return (
    metrics.profileViews * 1 +
    metrics.scheduleViews * 2 +
    metrics.followers * 7 +
    metrics.favorites * 6 +
    metrics.directionRequests * 8 +
    metrics.goingSignals * 9 +
    metrics.notificationOpens * 5 +
    metrics.socialClicks * 3
  );
}

function getRankTrend(previousRank: number | null, rank: number) {
  if (!previousRank) return "new";
  if (previousRank > rank) return "rising";
  if (previousRank < rank) return "falling";
  return "stable";
}

function getRankingMilestone(dancer: any, city: string, oldRank: number | null, newRank: number) {
  const milestone = getMilestoneType(oldRank, newRank);
  if (!milestone) return null;

  const message = getMilestoneMessage(dancer.stage_name, city, oldRank, newRank, milestone);

  return {
    dancer_id: dancer.id,
    userId: dancer.user_id,
    city,
    event_type: milestone,
    old_rank: oldRank,
    new_rank: newRank,
    message,
    notified_at: new Date().toISOString(),
  };
}

function getBiggestMoverMilestone(scored: Array<{ dancer: any; previousRank: number | null }>, city: string) {
  const biggestMover = scored
    .map((entry, index) => ({
      dancer: entry.dancer,
      oldRank: entry.previousRank,
      newRank: index + 1,
      movement: entry.previousRank ? entry.previousRank - (index + 1) : 0,
    }))
    .filter((entry) => entry.movement > 0)
    .sort((a, b) => b.movement - a.movement || a.newRank - b.newRank)[0];

  if (!biggestMover) return null;

  return {
    dancer_id: biggestMover.dancer.id,
    userId: biggestMover.dancer.user_id,
    city,
    event_type: "biggest_mover",
    old_rank: biggestMover.oldRank,
    new_rank: biggestMover.newRank,
    message: getMilestoneMessage(
      biggestMover.dancer.stage_name,
      city,
      biggestMover.oldRank,
      biggestMover.newRank,
      "biggest_mover",
    ),
    notified_at: new Date().toISOString(),
  };
}

function getMilestoneType(oldRank: number | null, newRank: number) {
  if (newRank === 1 && oldRank !== 1) return "number_one";
  if (newRank <= 10 && (!oldRank || oldRank > 10)) return "entered_top_10";
  if (!oldRank) return "first_time_trending";
  if (oldRank - newRank >= 3) return "moved_up_3_plus";
  return null;
}

function getMilestoneMessage(stageName: string, city: string, oldRank: number | null, newRank: number, milestone: string) {
  if (milestone === "number_one") return `${stageName} reached #1 Trending in ${city}.`;
  if (milestone === "entered_top_10") return `${stageName} entered the Top 10 Trending in ${city}.`;
  if (milestone === "moved_up_3_plus") return `${stageName} moved from #${oldRank} to #${newRank} Trending in ${city}.`;
  if (milestone === "biggest_mover") return `${stageName} is the biggest mover in ${city}, climbing from #${oldRank} to #${newRank}.`;
  return `${stageName} is now #${newRank} Trending in ${city}.`;
}

function venueInputToRow(input: AdminVenueInput, creating: boolean) {
  const row: Record<string, string | number | number[] | VenueWeeklyHours | boolean | null> = {};

  if (typeof input.name === "string") {
    row.name = requiredText(input.name, "Club name is required.");
    if (creating && !input.slug) row.slug = slugify(input.name);
  }

  if (typeof input.slug === "string") row.slug = requiredText(input.slug, "Club slug is required.");
  if ("city" in input) row.city = requireAvailableVenueCity(input.city);
  if ("state" in input) row.state = optionalText(input.state);
  if ("address" in input) row.address = optionalText(input.address);
  if ("latitude" in input) row.latitude = optionalCoordinate(input.latitude, "latitude", -90, 90);
  if ("longitude" in input) row.longitude = optionalCoordinate(input.longitude, "longitude", -180, 180);
  if ("phone" in input) row.phone = optionalText(input.phone);
  if ("website" in input) row.website = optionalWebsite(input.website);
  if ("timezone" in input) row.timezone = venueTimeZone(input.timezone);
  if ("opensAt" in input) row.opens_at = optionalText(input.opensAt);
  if ("closesAt" in input) row.closes_at = optionalText(input.closesAt);
  if ("openDays" in input && !("weeklyHours" in input)) {
    if (!Array.isArray(input.openDays) || input.openDays.length < 1 || input.openDays.length > 7
      || input.openDays.some(day => !Number.isInteger(day) || day < 0 || day > 6)
      || new Set(input.openDays).size !== input.openDays.length) {
      throw new PublicApiError("INVALID_REQUEST", "Select at least one valid open day.", 400);
    }
    row.open_days = [...input.openDays].sort((a, b) => a - b);
  }
  if ("weeklyHours" in input) {
    if (!isVenueWeeklyHours(input.weeklyHours)) {
      throw new PublicApiError("INVALID_REQUEST", "Choose Closed, 24 hours, or different opening and closing times for each day.", 400);
    }
    const legacy = legacyHoursFromWeek(input.weeklyHours);
    row.weekly_hours = input.weeklyHours;
    row.opens_at = legacy.opensAt || null;
    row.closes_at = legacy.closesAt || null;
    // Legacy fields remain available for existing clients and publication requirements.
    row.open_days = legacy.openDays ? legacy.openDays.split(",").map(Number) : [0, 1, 2, 3, 4, 5, 6];
  } else if ("opensAt" in input || "closesAt" in input || "openDays" in input) {
    row.weekly_hours = null;
  }
  if ("transportEnabled" in input) {
    if (typeof input.transportEnabled !== "boolean") throw new PublicApiError("INVALID_REQUEST", "Choose whether this club offers transport.", 400);
    row.transport_enabled = input.transportEnabled;
  }
  if (typeof input.isActive === "boolean") row.is_active = input.isActive;

  if (creating) {
    row.slug = row.slug || slugify(String(row.name));
    row.timezone = row.timezone || "America/Los_Angeles";
    row.is_active = false;
  }

  return row;
}

function requireAvailableVenueCity(value: unknown) {
  const city = findAvailableMyDancrCity(value);
  if (!city) throw new PublicApiError("INVALID_REQUEST", "Select an available city for this club.", 400);
  return city;
}

function optionalCoordinate(value: number | string | null | undefined, label: string, minimum: number, maximum: number) {
  if (value === null || value === undefined || String(value).trim() === "") return null;
  return requiredCoordinate(value, label, minimum, maximum);
}

function requiredCoordinate(value: number | string | null | undefined, label: string, minimum: number, maximum: number) {
  if (value === null || value === undefined || String(value).trim() === "") {
    throw new Error(`Club ${label} is required.`);
  }
  const coordinate = Number(value);
  if (!Number.isFinite(coordinate) || coordinate < minimum || coordinate > maximum) {
    throw new Error(`Enter a valid club ${label} between ${minimum} and ${maximum}.`);
  }
  return coordinate;
}

function recordAdminCleanupWarning(warnings: string[], warning: string, error: unknown) {
  warnings.push(warning);
  console.warn("ADMIN_CONTENT_CLEANUP_FAILED", { warning, ...safeErrorMetadata(error) });
}

async function logAdminAction(
  client: DancrClient,
  input: { adminId: string; targetType: string; targetId: string; action: string; notes?: string | null },
) {
  const { error } = await (client as any).from("admin_actions").insert({
    admin_id: input.adminId,
    target_type: input.targetType,
    target_id: input.targetId,
    action: input.action,
    notes: input.notes || null,
  });

  if (error) throw error;
}

function requiredText(value: string, message: string) {
  const text = value.trim();
  if (!text) throw new Error(message);
  return text;
}

function optionalWebsite(value: string | null | undefined) {
  const text = optionalText(value);
  if (!text) return null;

  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    throw new Error("Enter a valid club website, such as www.yourclub.com.");
  }

  if (!["http:", "https:"].includes(url.protocol) || !url.hostname.includes(".") || url.username || url.password) {
    throw new Error("Enter a valid club website, such as www.yourclub.com.");
  }

  url.hash = "";
  return url.toString();
}

function optionalText(value: string | null | undefined) {
  if (typeof value !== "string") return null;
  return value.trim() || null;
}

function slugify(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function toDancerPhotoUrl(client: DancrClient, storagePath: string) {
  return (
    responsivePublicImage(client, "dancer-photos", storagePath, { preview: true })?.imageUrl || ""
  );
}

function isFinalReviewStatus(status: string | null | undefined) {
  return status === "approved" || status === "rejected";
}

function contentReviewType(targetType: ReviewSubmissionContentInput["targetType"], targetId: string) {
  return `${targetType}:${targetId}`;
}

function latestReviewFor(reviews: any[], reviewType: string) {
  return (reviews || [])
    .filter((review) => review.review_type === reviewType || review.reviewType === reviewType)
    .sort((a, b) => Number(b.status === "pending") - Number(a.status === "pending")
      || Number(reviewTimestamp(b) - reviewTimestamp(a)) || String(b.id || "").localeCompare(String(a.id || "")))[0];
}

function reviewTimestamp(review: any) {
  const value = review.reviewed_at || review.reviewedAt || review.created_at || review.createdAt || "";
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return BigInt(0);
  // Date.parse normalizes the timezone but discards PostgreSQL's last three fractional digits.
  const fraction = String(value).match(/[T ]\d{2}:\d{2}:\d{2}\.(\d{1,6})(?:Z|[+-]\d{2}(?::?\d{2})?)$/i)?.[1] || "";
  return BigInt(timestamp) * BigInt(1000) + BigInt(fraction.padEnd(6, "0").slice(3));
}

function venueTimeZone(value: unknown): string {
  const invalid = () => new PublicApiError("INVALID_REQUEST", "Choose a named time zone, such as America/Los_Angeles.", 400);
  if (value !== null && value !== undefined && typeof value !== "string") throw invalid();
  const zone = typeof value === "string" && value.trim() ? value.trim() : "America/Los_Angeles";
  // Abbreviations and raw offsets can mean different things to Intl and PostgreSQL.
  if (!zone.includes("/") && zone.toUpperCase() !== "UTC" && zone.toUpperCase() !== "GMT") throw invalid();
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone }).format(0);
    return zone;
  } catch {
    throw invalid();
  }
}
