import { NextResponse } from "next/server";
import { onboardingMediaSubmission } from "@/src/lib/dancr/onboarding-media-submission";
import { apiError, PublicApiError } from "@/src/lib/api";
import { readBoundedJsonObject } from "@/src/lib/bounded-json-body";
import { deleteOwnDancerPhoto } from "@/src/lib/dancr/dancer";
import { enqueueDancerContentReviews } from "@/src/lib/dancr/content-reviews";
import { saveDancerSocialLinks } from "@/src/lib/dancr/social-saves";
import { ACTIVE_IMAGE_MODERATION_STATUSES } from "@/src/lib/dancr/image-moderation-status";
import { mediaRejectionLabel, mediaReviewExplanation } from "@/src/lib/dancr/media-review-label";
import { transitionDancerPublication } from "@/src/lib/dancr/profile-publication";
import { acceptDancerProfileSubmissionAgreement, requireDancerAgreementAcceptance } from "@/src/lib/dancr/dancer-agreement";
import {
  PROFILE_AVATAR_CONTEXT,
  profilePhotoSlotFromUploadContext,
  profilePhotoSlotKey,
} from "@/src/lib/dancr/photo-slot";
import { responsivePublicImage } from "@/src/lib/dancr/responsive-image";
import { MAX_DANCER_PROFILE_PHOTOS, MIN_DANCER_ONBOARDING_PHOTOS, MIN_DANCER_ONBOARDING_VIDEOS } from "@/src/lib/dancr/media-limits";
import { validateProfilePhotoDeletionInput } from "@/src/lib/dancr/profile-photo-input";
import type { SocialPlatform } from "@/src/lib/dancr/types";
import { DancerSignupCityInputError, requireDancerSignupCity } from "@/src/lib/dancr/signup-cities";
import { safeSocialProfileUrl, socialProfileHandle } from "@/src/lib/dancr/social-profile-url";
import { createAdminSupabaseClient } from "@/src/lib/supabase/admin";
import { createRequestSupabaseContext } from "@/src/lib/supabase/request";
import { safeErrorMetadata } from "@/src/lib/security/safe-error-metadata";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SOCIAL_PLATFORMS = new Set(["instagram", "tiktok", "snapchat", "x", "onlyfans"]);
const PROFILE_SAVE_VERSION = "canonical-profile-approval-v14";
const MAX_DANCER_PROFILE_BODY_BYTES = 65_536;

function withProfileSaveVersion(response: NextResponse) {
  response.headers.set("x-dancr-profile-save-version", PROFILE_SAVE_VERSION);
  return response;
}
const MIN_DANCER_STAGE_NAME_LENGTH = 2;
const MAX_DANCER_STAGE_NAME_LENGTH = 40;
const APPROVED_PHOTO_BUCKET = "dancer-photos";
const MODERATION_TEMP_BUCKET = "dancr-image-moderation-temp";
const MODERATION_REVIEW_BUCKET = "dancr-image-moderation-review";

type ProfileSaveStage =
  | "authenticate"
  | "update_social_links"
  | "delete_photos"
  | "update_profile_fields"
  | "update_primary_photo"
  | "insert_new_photos"
  | "persist_photo_order"
  | "submit_for_review"
  | "verify_saved_profile";

class ProfileInputError extends Error {
  readonly code = "INVALID_PROFILE_INPUT";
}

function normalizeDancerStageName(value: unknown) {
  if (typeof value !== "string") throw new ProfileInputError("Stage name must be text.");

  const stageName = value.trim().replace(/\s+/gu, " ");
  const characterCount = [...stageName].length;
  if (!stageName) throw new ProfileInputError("Stage name is required.");
  if (characterCount < MIN_DANCER_STAGE_NAME_LENGTH) {
    throw new ProfileInputError(`Stage name must be at least ${MIN_DANCER_STAGE_NAME_LENGTH} characters.`);
  }
  if (characterCount > MAX_DANCER_STAGE_NAME_LENGTH) {
    throw new ProfileInputError(`Stage name must be ${MAX_DANCER_STAGE_NAME_LENGTH} characters or fewer.`);
  }
  if (/[\u0000-\u001f\u007f<>]/u.test(stageName)) {
    throw new ProfileInputError("Stage name contains unsupported characters.");
  }
  if (!/[\p{L}\p{N}]/u.test(stageName)) {
    throw new ProfileInputError("Stage name must include a letter or number.");
  }

  return stageName;
}

function logProfileSaveStage(stage: ProfileSaveStage) {
  console.log("PROFILE_SAVE_STAGE", { stage });
}

type ProtectedProfileKey =
  | "status"
  | "isPublic"
  | "approvedAt"
  | "disabledAt"
  | "verificationStatus"
  | "photoReviewStatus";

type ProtectedProfileState = Record<ProtectedProfileKey, string | boolean | null> & {
  dancerId: string | null;
};

const PROTECTED_PROFILE_KEYS: ProtectedProfileKey[] = [
  "status",
  "isPublic",
  "approvedAt",
  "disabledAt",
  "verificationStatus",
  "photoReviewStatus",
];

function normalizeBoolean(value: unknown): boolean | null {
  if (value === true || value === "true") return true;
  if (value === false || value === "false") return false;
  if (value === null || value === undefined) return null;
  return Boolean(value);
}

function normalizeStatus(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  return String(value).trim().toLowerCase();
}

function normalizeTimestamp(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  const timestamp = Date.parse(text);
  return Number.isNaN(timestamp) ? text : new Date(timestamp).toISOString();
}

function publicProfileState(profile: any): ProtectedProfileState {
  return {
    dancerId: profile?.id || null,
    status: normalizeStatus(profile?.status),
    isPublic: normalizeBoolean(profile?.is_public),
    approvedAt: normalizeTimestamp(profile?.approved_at),
    disabledAt: normalizeTimestamp(profile?.disabled_at),
    verificationStatus: normalizeStatus(profile?.verification_status),
    photoReviewStatus: normalizeStatus(profile?.photo_review_status),
  };
}

function protectedFieldChanges(
  before: ProtectedProfileState,
  after: ProtectedProfileState,
  keys: ProtectedProfileKey[],
) {
  return keys
    .filter((field) => before[field] !== after[field])
    .map((field) => ({ field, before: before[field], after: after[field] }));
}

function isMissingIsPublicColumnError(error: any) {
  const code = String(error?.code || "");
  const message = String(error?.message || "").toLowerCase();
  return (code === "42703" || code === "PGRST204") && message.includes("is_public");
}

async function loadProfileForSave(db: any, userId: string) {
  const columns = "id, stage_name, city, identity_saved_at, status, approved_at, disabled_at, verification_status, photo_review_status";
  const current = await db
    .from("dancer_profiles")
    .select(`${columns}, is_public`)
    .eq("user_id", userId)
    .maybeSingle();

  if (!current.error || !isMissingIsPublicColumnError(current.error)) {
    return { profile: current.data, error: current.error, supportsIsPublic: true };
  }

  console.warn("DANCER_PROFILE_VISIBILITY_COLUMN_MISSING", {
    ...safeErrorMetadata(current.error),
  });
  const legacy = await db
    .from("dancer_profiles")
    .select(columns)
    .eq("user_id", userId)
    .maybeSingle();
  return { profile: legacy.data, error: legacy.error, supportsIsPublic: false };
}

function safeProfileSaveError(stage: ProfileSaveStage, error: any) {
  const message = typeof error?.message === "string" ? error.message : "";
  if (message === "PROFILE_VISIBILITY_SCHEMA_UNAVAILABLE") return "Profile visibility is temporarily unavailable while the live database is upgraded.";
  if (message.startsWith("DELETED_PHOTO_RETURNED_AFTER_SAVE")) return "The deleted photo returned during save verification.";
  if (message.startsWith("PROFILE_PHOTO_DELETE_COUNT_MISMATCH")) return "The selected photo could not be permanently deleted.";
  if (message.startsWith("PROTECTED_FIELDS_CHANGED")) return "Profile visibility or approval changed unexpectedly, so the save was stopped.";
  if (message.startsWith("PUBLIC_PROFILE_STATE_CHANGED")) return "Profile visibility or approval changed unexpectedly, so the save was stopped.";
  if (message === "Save stage name and city before publishing your profile.") return message;
  if (message === "Upload an avatar that passes moderation before submitting your profile.") return message;
  if (message === `At least ${MIN_DANCER_ONBOARDING_PHOTOS} profile photos must be approved before completing setup.`) return message;
  if (message === "Upload at least 3 photos, including a main photo, and 1 video before continuing."
    || message === "At least 1 profile video must be approved before completing setup.") return message;
  if (message === "Sign in required." || message === "Dancer profile not found.") return message;

  const stageMessages: Record<ProfileSaveStage, string> = {
    authenticate: "Unable to verify the signed-in dancer profile.",
    update_social_links: "Social links could not be saved.",
    delete_photos: "The selected profile photo could not be deleted.",
    update_profile_fields: "Profile details could not be updated.",
    update_primary_photo: "The primary photo could not be updated.",
    insert_new_photos: "New profile photos could not be saved.",
    persist_photo_order: "The profile photo order could not be saved.",
    submit_for_review: "The profile could not be submitted for review.",
    verify_saved_profile: "The saved profile could not be verified.",
  };
  return stageMessages[stage];
}

type ProfilePhotoStorageValue = {
  storagePath: string;
  publicUrl?: string;
  fromApprovedBucket: boolean;
  isPrimary: boolean;
  sortOrder: number;
};

export async function GET(request: Request) {
  if (new URL(request.url).searchParams.get("profile-save-version") === "1") {
    return withProfileSaveVersion(NextResponse.json({ ok: true, profileSaveVersion: PROFILE_SAVE_VERSION }));
  }

  try {
    const { client, user } = await createRequestSupabaseContext(request, { role: "dancer" });
    const { data, error } = await loadDancerProfile(createAdminSupabaseClient(), user.id);

    if (error) throw error;
    if (!data) {
      return withProfileSaveVersion(NextResponse.json({ ok: false, error: "Dancer profile not found." }, { status: 404 }));
    }

    const profileWithPhotos = withoutDancerBio(withPhotoUrls(client, data));
    const [pendingPhotoReviews, pendingAvatarReview, latestAvatarReview, rejectedPhotoReviews, onboardingVideoCount, reviewOutcome] = await Promise.all([
      loadPendingPhotoReviews(user.id, profileWithPhotos.dancer_photos),
      loadPendingAvatarReview(user.id),
      loadLatestAvatarReview(user.id),
      loadRejectedPhotoReviews(user.id, data.dancer_photos),
      loadOnboardingVideoCount(data.id),
      createAdminSupabaseClient().rpc("get_dancer_media_review_outcome", { p_user: user.id }),
    ]);
    if (reviewOutcome.error) throw reviewOutcome.error;

    return withProfileSaveVersion(NextResponse.json({
      ok: true,
      profile: {
        ...profileWithPhotos,
        pending_photo_reviews: pendingPhotoReviews,
        rejected_photo_reviews: rejectedPhotoReviews,
        onboarding_video_count: onboardingVideoCount,
        pending_avatar_review: pendingAvatarReview,
        avatar_review: latestAvatarReview,
        media_review_outcome: reviewOutcome.data,
      },
    }));
  } catch (error) {
    return withProfileSaveVersion(apiError(error, "Unable to load dancer profile."));
  }
}

async function loadOnboardingVideoCount(dancerId: string) {
  const { data, error } = await createAdminSupabaseClient().rpc("dancer_submission_media", { p_dancer_id: dancerId });
  if (error) throw error;
  const count = Number(data?.videoCount || 0);
  return Number.isSafeInteger(count) && count > 0 ? count : 0;
}

async function loadPendingPhotoReviews(userId: string, occupiedPhotos: any[] = []) {
  const admin = createAdminSupabaseClient() as any;
  const { data, error } = await admin
    .from("image_moderation_records")
    .select("id, club_reviewed_at, image_id, final_storage_path, decision, status, reason_codes, category_flags, review_notes, upload_context, temporary_storage_path, photo_publication_mode, replacement_photo_id, created_at")
    .eq("user_id", userId)
    .eq("decision", "review")
    .neq("upload_context", PROFILE_AVATAR_CONTEXT)
    .in("status", ACTIVE_IMAGE_MODERATION_STATUSES)
    .order("created_at", { ascending: false })
    .limit(MAX_DANCER_PROFILE_PHOTOS);

  if (error) throw error;
  const occupiedSlots = new Set(occupiedPhotos.map((photo: any) => profilePhotoSlotKey(photo)));
  const pendingSlots = new Set<string>();
  const slottedReviews = (data || []).flatMap((review: any) => {
    // A linked, saved approval wins over a stale review of that exact upload.
    // Sharing a position alone is insufficient: a new replacement still needs review.
    if (occupiedPhotos.some((photo: any) => photo.review_status === "approved" && (
      (review.image_id && review.image_id === photo.id)
      || (review.final_storage_path && review.final_storage_path === photo.storage_path)
    ))) return [];
    let slot = profilePhotoSlotFromUploadContext(review.upload_context);
    if (!slot.isPrimary && slot.sortOrder === null) {
      let fallbackSortOrder = 0;
      for (let sortOrder = 1; sortOrder <= MAX_DANCER_PROFILE_PHOTOS; sortOrder += 1) {
        if (!occupiedSlots.has(`gallery:${sortOrder}`) && !pendingSlots.has(`gallery:${sortOrder}`)) {
          fallbackSortOrder = sortOrder;
          break;
        }
      }
      if (!fallbackSortOrder) {
        for (let sortOrder = 1; sortOrder <= MAX_DANCER_PROFILE_PHOTOS; sortOrder += 1) {
          if (!pendingSlots.has(`gallery:${sortOrder}`)) {
            fallbackSortOrder = sortOrder;
            break;
          }
        }
      }
      slot = profilePhotoSlotFromUploadContext(review.upload_context, fallbackSortOrder || 1);
    }
    // Positions are provisional until publication. Distinct review IDs must
    // remain visible even when simultaneous uploads requested the same slot.
    pendingSlots.add(slot.key);
    return [{ ...review, slot }];
  }).slice(0, MAX_DANCER_PROFILE_PHOTOS);

  return Promise.all(slottedReviews.map(async ({ slot, ...review }: any) => {
    const storagePath = String(review.temporary_storage_path || "").trim();
    const slotFields = {
      isPrimary: slot.isPrimary,
      is_primary: slot.isPrimary,
      sortOrder: slot.isPrimary ? 0 : slot.sortOrder,
      sort_order: slot.isPrimary ? 0 : slot.sortOrder,
      reviewStatus: "pending",
      review_status: "pending",
      message: mediaReviewExplanation("photo", "pending", { moderationStatus: review.club_reviewed_at ? "staff_review" : review.status, reasonCodes: review.reason_codes, message: review.review_notes }),
    };
    // A checked main photo already has a face-cropped derivative. Preview it only
    // for its owner; publication references stay unchanged until MyDancr final approval.
    const finalPath = String(review.final_storage_path || "").trim();
    const flags = review.category_flags || {};
    const canPreviewAvatar = slot.isPrimary && review.decision === "review" && review.status === "pending_review"
      && flags.file_checks_passed === true && flags.publication_prepared === true
      && finalPath.startsWith(`${userId}/`) && !finalPath.includes("\\")
      && finalPath.split("/").every(part => part && part !== "." && part !== "..");
    const signPreview = async (bucket: string, path: string) => {
      if (!path) return "";
      try {
        const { data: signed, error: signedError } = await admin.storage.from(bucket).createSignedUrl(path, 60 * 60);
        return signedError ? "" : String(signed?.signedUrl || "");
      } catch { return ""; }
    };
    const bucket = review.status === "pending_review" ? MODERATION_REVIEW_BUCKET : MODERATION_TEMP_BUCKET;
    const [previewUrl, avatarPreviewUrl] = await Promise.all([
      signPreview(bucket, storagePath),
      canPreviewAvatar ? signPreview(APPROVED_PHOTO_BUCKET, `${finalPath}.avatar.jpg`) : "",
    ]);
    return { ...review, ...slotFields, previewUrl, avatarPreviewUrl };
  }));
}

async function loadLatestAvatarReview(userId: string) {
  const { data, error } = await createAdminSupabaseClient()
    .from("image_moderation_records")
    .select("id, decision, status, created_at")
    .eq("user_id", userId)
    .eq("upload_context", PROFILE_AVATAR_CONTEXT)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data;
}

async function loadPendingAvatarReview(userId: string) {
  const admin = createAdminSupabaseClient() as any;
  const { data, error } = await admin
    .from("image_moderation_records")
    .select("id, club_reviewed_at, decision, status, upload_context, temporary_storage_path, created_at")
    .eq("user_id", userId)
    .eq("upload_context", PROFILE_AVATAR_CONTEXT)
    .eq("decision", "review")
    .in("status", ACTIVE_IMAGE_MODERATION_STATUSES)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;

  const storagePath = String(data.temporary_storage_path || "").trim();
  if (!storagePath) return { ...data, previewUrl: "" };
  const bucket = data.status === "pending_review" ? MODERATION_REVIEW_BUCKET : MODERATION_TEMP_BUCKET;
  const { data: signed, error: signedError } = await admin.storage.from(bucket).createSignedUrl(storagePath, 60 * 60);
  return {
    ...data,
    previewUrl: signedError ? "" : String(signed?.signedUrl || ""),
  };
}

async function loadRejectedPhotoReviews(userId: string, profilePhotos: any[] = []) {
  const admin = createAdminSupabaseClient();
  const reviews: any[] = [];
  // Rejections do not consume published slots. Do not truncate older feedback
  // when a dancer has made more attempts than the active-photo limit.
  const pageSize = 100;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await admin.from("image_moderation_records")
      .select("id, image_id, decision, status, review_decision, reviewed_by, upload_context, temporary_storage_path, final_storage_path, created_at")
      .eq("user_id", userId).eq("decision", "rejected").eq("status", "rejected")
      .like("upload_context", "profile_%").neq("upload_context", PROFILE_AVATAR_CONTEXT)
      .order("created_at", { ascending: false }).order("id", { ascending: false })
      .range(offset, offset + pageSize - 1);
    if (error) throw error;
    reviews.push(...(data || []));
    if (!data || data.length < pageSize) break;
  }
  const savedPhotos = Array.isArray(profilePhotos) ? profilePhotos : [];
  const rejected = reviews.flatMap(review => {
    const saved = savedPhotos.find(photo => photo.id === review.image_id
      || (review.final_storage_path && photo.storage_path === review.final_storage_path));
    if (saved && saved.review_status !== "rejected") return [];
    const slot = profilePhotoSlotFromUploadContext(review.upload_context);
    const removed = Boolean(saved || review.reviewed_by || review.review_decision === "rejected");
    return [{ id: review.id, removed, isPrimary: slot.isPrimary, sortOrder: slot.sortOrder,
      sourcePath: review.temporary_storage_path, preparedPath: review.final_storage_path }];
  });
  // Keep IDs so an open uploader can discard its local copy after final review.
  rejected.push(...savedPhotos.filter(photo => photo.review_status === "rejected").map(photo => ({
    id: photo.id, removed: true, isPrimary: Boolean(photo.is_primary), sortOrder: photo.sort_order,
    sourcePath: null, preparedPath: photo.storage_path,
  })));
  return Promise.all(rejected.map(async photo => {
    if (photo.removed) return { id: photo.id, removed: true };
    let previewUrl = "";
    // Older rejections already lost their review copy; the prepared private
    // image can still restore the thumbnail without republishing the upload.
    for (const [bucket, path] of [
      [MODERATION_REVIEW_BUCKET, photo.sourcePath],
      [APPROVED_PHOTO_BUCKET, photo.preparedPath],
      [MODERATION_TEMP_BUCKET, photo.sourcePath],
    ]) {
      if (typeof path !== "string" || !path.startsWith(`${userId}/`) || path.includes("\\")
        || path.split("/").some(part => !part || part === "." || part === "..")) continue;
      try {
        const { data, error } = await admin.storage.from(bucket).createSignedUrl(path, 3600);
        if (!error && data?.signedUrl) { previewUrl = data.signedUrl; break; }
      } catch { /* Keep the rejected card even if its preview is unavailable. */ }
    }
    return { id: photo.id, status: "rejected", isPrimary: photo.isPrimary, sortOrder: photo.sortOrder,
      previewUrl, message: mediaRejectionLabel("photo") };
  }));
}

function withPhotoUrls(client: any, profile: any) {
  const photos = Array.isArray(profile?.dancer_photos) ? profile.dancer_photos : [];
  const bySlot = new Map<string, any>();
  photos
    .slice()
    .sort((left: any, right: any) => {
      const createdOrder = String(right.created_at || "").localeCompare(String(left.created_at || ""));
      if (createdOrder) return createdOrder;
      if (Boolean(left.is_primary) !== Boolean(right.is_primary)) return left.is_primary ? -1 : 1;
      return Number(left.sort_order || 0) - Number(right.sort_order || 0);
    })
    .filter((photo: any) => ["approved", "pending"].includes(String(photo.review_status || "pending")))
    .forEach((photo: any) => {
      const key = photoSlotKey(photo);
      if (!photo.id || !photo.storage_path || bySlot.has(key)) return;
      bySlot.set(key, photo);
    });
  const activePhotos = Array.from(bySlot.values()).sort((left: any, right: any) => {
    if (Boolean(left.is_primary) !== Boolean(right.is_primary)) return left.is_primary ? -1 : 1;
    return Number(left.sort_order || 0) - Number(right.sort_order || 0);
  });
  const avatar = responsivePublicImage(
    client,
    APPROVED_PHOTO_BUCKET,
    profile?.avatar_storage_path, { preview: true });
  return {
    ...profile,
    avatarPhotoUrl: avatar?.imageUrl || "",
    avatarPhotoSrcSet: avatar?.imageSrcSet || null,
    avatarPhotoWidth: avatar?.imageWidth || null,
    avatarPhotoHeight: avatar?.imageHeight || null,
    avatarPhotoFocalX: avatar?.imageFocalX ?? 50,
    avatarPhotoFocalY: avatar?.imageFocalY ?? 50,
    dancer_photos: activePhotos
      .slice(0, MAX_DANCER_PROFILE_PHOTOS)
      .map((photo: any) => {
        const image = responsivePublicImage(
          client,
          "dancer-photos",
          photo.storage_path, { preview: true });
        return {
          ...photo,
          focalX: image?.imageFocalX ?? 50,
          focalY: image?.imageFocalY ?? 50,
          imageHeight: image?.imageHeight || null,
          imageSrcSet: image?.imageSrcSet || null,
          imageUrl: image?.imageUrl || "",
          imageWidth: image?.imageWidth || null,
        };
      }),
  };
}

export async function PATCH(request: Request) {
  let saveStage: ProfileSaveStage = "authenticate";
  const setSaveStage = (stage: ProfileSaveStage) => {
    saveStage = stage;
    logProfileSaveStage(stage);
  };

  try {
    setSaveStage("authenticate");
    const { client, user } = await createRequestSupabaseContext(request, { role: "dancer", allowProfileSetup: true });
    const body = await readBoundedJsonObject(request, {
      maxBytes: MAX_DANCER_PROFILE_BODY_BYTES,
      invalidMessage: "Invalid dancer profile request.",
      tooLargeMessage: "Dancer profile request is too large.",
    });
    validateProfilePhotoDeletionInput(body);
    if (typeof body.isPublic === "boolean") await requireDancerAgreementAcceptance(client);
    // Owner and identity columns are private to the server. Resolve the profile
    // only with the user verified by the dancer account check above.
    const db = createAdminSupabaseClient() as any;
    const { profile, error: profileError, supportsIsPublic } = await loadProfileForSave(db, user.id);

    if (profileError) throw profileError;
    if (!profile) {
      return withProfileSaveVersion(NextResponse.json({ ok: false, error: "Dancer profile not found." }, { status: 404 }));
    }
    await validateProfilePhotoSnapshot(db, profile.id, body);
    const protectedFieldsBefore = publicProfileState(profile);
    console.log("PROTECTED_FIELDS_BEFORE_SAVE", {
      fields: Object.keys(protectedFieldsBefore),
    });

    const update: Record<string, string | boolean> = {};
    if (Object.prototype.hasOwnProperty.call(body, "stageName")) {
      update.stage_name = normalizeDancerStageName(body.stageName);
      // Record the explicit name choice even when city is saved separately.
      // Publishing still requires both identity fields and the existing reviews.
      update.identity_saved_at = new Date().toISOString();
    }
    if (typeof body.city === "string") {
      try {
        update.city = await requireDancerSignupCity(createAdminSupabaseClient(), body.city);
      } catch (error) {
        if (error instanceof DancerSignupCityInputError) throw new ProfileInputError(error.message);
        throw error;
      }
    }
    if (typeof body.isPublic === "boolean") {
      if (!supportsIsPublic) {
        setSaveStage("update_profile_fields");
        const visibilityError = new Error("PROFILE_VISIBILITY_SCHEMA_UNAVAILABLE") as Error & { code?: string };
        visibilityError.code = "PGRST204";
        throw visibilityError;
      }
    }
    const cleanProfilePayload = Object.fromEntries(
      Object.entries(update).filter(([, value]) => value !== undefined),
    ) as Record<string, string | boolean>;
    console.log("PROFILE_SAVE_PAYLOAD_KEYS", {
      keys: Object.keys(cleanProfilePayload),
    });

    setSaveStage("update_social_links");
    await saveSubmittedSocialLinks(db, profile.id, user.id, body);

    const deletedPhotoIds = readDeletedPhotoIds(body);
    console.log("PROFILE_SAVE_PAYLOAD", {
      hasMainPhotoUrl: typeof body?.mainPhotoUrl === "string" && Boolean(body.mainPhotoUrl.trim()),
      galleryPhotoUrlCount: Array.isArray(body?.galleryPhotoUrls) ? body.galleryPhotoUrls.length : 0,
      deletedPhotoCount: deletedPhotoIds.length,
      fields: {
        stageName: typeof body.stageName === "string",
        city: typeof body.city === "string",
        socials: Array.isArray(body.socials),
      },
    });
    const adminDb = db;
    const { data: editorProfileBeforeSave, error: editorProfileBeforeSaveError } = await loadDancerProfile(createAdminSupabaseClient(), user.id);
    if (editorProfileBeforeSaveError) throw editorProfileBeforeSaveError;
    const editorProfileWithPhotosBeforeSave = editorProfileBeforeSave
      ? withPhotoUrls(client, editorProfileBeforeSave)
      : null;
    const pendingPhotoReviewsBeforeSave = await loadPendingPhotoReviews(
      user.id,
      editorProfileWithPhotosBeforeSave?.dancer_photos || [],
    );
    const expectedRemainingPhotoIds = new Set([
      ...((editorProfileWithPhotosBeforeSave?.dancer_photos || []).map((photo: any) => String(photo.id || ""))),
      ...pendingPhotoReviewsBeforeSave.map((photo: any) => String(photo.id || "")),
    ].filter((id) => id && !deletedPhotoIds.includes(id)));
    console.log("EDIT_PROFILE_EXPECTED_PHOTOS_AFTER_SAVE", {
      expectedPhotoCount: expectedRemainingPhotoIds.size,
      deletedPhotoCount: deletedPhotoIds.length,
    });
    setSaveStage("delete_photos");
    const confirmedDeletedPhotoIds: string[] = [];
    const expectedProtectedChanges = new Set<ProtectedProfileKey>();
    if (typeof body.isPublic === "boolean") expectedProtectedChanges.add("isPublic");
    if (body.submitForReview === true) {
      expectedProtectedChanges.add("status");
      expectedProtectedChanges.add("verificationStatus");
      expectedProtectedChanges.add("photoReviewStatus");
    }
    if (deletedPhotoIds.length) {
      for (const photoId of deletedPhotoIds) {
        try {
          const result = await deleteOwnDancerPhoto(client, user.id, photoId, adminDb);
          confirmedDeletedPhotoIds.push(...(result.deletedIds || []).map((id: unknown) => String(id)));
          if (result.photoReviewStatusMayChange) expectedProtectedChanges.add("photoReviewStatus");
        } catch (error) {
          if (!isAlreadyDeletedPhotoError(error)) throw error;
          confirmedDeletedPhotoIds.push(photoId);
          console.log("PROFILE_PHOTO_DELETE_ALREADY_GONE", { photoId });
        }
      }
    }
    setSaveStage("update_profile_fields");
    if (Object.keys(cleanProfilePayload).length) {
      const { data: updatedProfile, error } = await db
        .from("dancer_profiles")
        .update(cleanProfilePayload)
        .eq("id", profile.id)
        .eq("user_id", user.id)
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (!updatedProfile?.id) throw new Error("PROFILE_UPDATE_NOT_APPLIED");
    }
    if (typeof body.isPublic === "boolean") {
      const visibilityState = await transitionDancerPublication(
        adminDb,
        profile.id,
        body.isPublic ? "set_public" : "set_private",
        { actorUserId: user.id },
      );
      if (visibilityState.isPublic !== body.isPublic) {
        throw new Error("PROFILE_VISIBILITY_UPDATE_NOT_APPLIED");
      }
    }

    setSaveStage("update_primary_photo");
    setSaveStage("insert_new_photos");
    setSaveStage("persist_photo_order");
    setSaveStage("submit_for_review");
    let submissionAgreement;
    if (body.submitForReview === true && profile.status !== "approved") {
      submissionAgreement = await submitProfileForReview(adminDb, user.id, profile.id, {
        stageName: String(cleanProfilePayload.stage_name || profile.stage_name || ""),
        city: String(cleanProfilePayload.city || profile.city || ""),
        identitySavedAt: String(cleanProfilePayload.identity_saved_at || profile.identity_saved_at || ""),
        status: profile.status,
      }, client, body);
    } else if (body.submitForReview === true) {
      await requireDancerAgreementAcceptance(client);
      await submitPendingApprovedContentForReview(db, profile.id, user.id);
      const mediaBatch = await adminDb.rpc("submit_dancer_media_batch", { p_actor: user.id });
      if (mediaBatch.error) throw mediaBatch.error;
    }

    setSaveStage("verify_saved_profile");
    const { data: databasePhotosAfterSave, error: databasePhotosAfterSaveError } = await db
      .from("dancer_photos")
      .select("id, is_primary, sort_order, review_status")
      .eq("dancer_id", profile.id)
      .order("is_primary", { ascending: false })
      .order("sort_order", { ascending: true });
    if (databasePhotosAfterSaveError) throw databasePhotosAfterSaveError;
    console.log("EDIT_PROFILE_DATABASE_PHOTOS_AFTER_SAVE", {
      photoCount: (databasePhotosAfterSave || []).length,
    });

    const {
      profile: protectedProfileAfter,
      error: protectedProfileAfterError,
      supportsIsPublic: supportsIsPublicAfter,
    } = await loadProfileForSave(db, user.id);
    if (protectedProfileAfterError) throw protectedProfileAfterError;
    if (!protectedProfileAfter) throw new Error("Dancer profile not found.");

    const protectedFieldsAfter = publicProfileState(protectedProfileAfter);
    console.log("PROTECTED_FIELDS_AFTER_SAVE", {
      fields: Object.keys(protectedFieldsAfter),
    });

    if (
      body.submitForReview === true
      && !["pending_review", "approved"].includes(String(protectedProfileAfter.status || ""))
    ) {
      throw new Error("PROFILE_SUBMISSION_NOT_APPLIED");
    }

    const comparableProtectedKeys = PROTECTED_PROFILE_KEYS.filter(
      (key) => key !== "isPublic" || (supportsIsPublic && supportsIsPublicAfter),
    );
    const allProtectedChanges = protectedFieldChanges(
      protectedFieldsBefore,
      protectedFieldsAfter,
      comparableProtectedKeys,
    );
    const unexpectedProtectedChanges = allProtectedChanges.filter(
      (change) => !expectedProtectedChanges.has(change.field),
    );
    if (allProtectedChanges.length && !unexpectedProtectedChanges.length) {
      console.log("EXPECTED_PROTECTED_FIELD_CHANGES", {
        fields: allProtectedChanges.map((change) => change.field),
      });
    }
    if (unexpectedProtectedChanges.length) {
      console.error("UNEXPECTED_PROTECTED_FIELD_CHANGES", {
        fields: unexpectedProtectedChanges.map((change) => change.field),
      });
      const protectedError = new Error(
        `PROTECTED_FIELDS_CHANGED: ${unexpectedProtectedChanges.map((change) => change.field).join(",")}`,
      ) as Error & { code?: string };
      protectedError.code = "PROTECTED_FIELDS_CHANGED";
      throw protectedError;
    }

    const { data: refreshedProfile, error: refreshedProfileError } = await loadDancerProfile(createAdminSupabaseClient(), user.id);
    if (refreshedProfileError) throw refreshedProfileError;

    const refreshedProfileWithPhotos = refreshedProfile
      ? withoutDancerBio(withPhotoUrls(client, refreshedProfile))
      : null;
    const refreshedPendingPhotoReviews = await loadPendingPhotoReviews(
      user.id,
      refreshedProfileWithPhotos?.dancer_photos || [],
    );
    const remainingPhotoIds = new Set([
      ...((refreshedProfileWithPhotos?.dancer_photos || []).map((photo: any) => String(photo.id || ""))),
      ...refreshedPendingPhotoReviews.map((photo: any) => String(photo.id || "")),
    ].filter(Boolean));
    const incorrectlyRestoredIds = deletedPhotoIds.filter((id) => remainingPhotoIds.has(id));
    if (incorrectlyRestoredIds.length) {
      throw new Error(`DELETED_PHOTO_RETURNED_AFTER_SAVE: ${incorrectlyRestoredIds.join(",")}`);
    }
    const missingNonDeletedPhotoIds = Array.from(expectedRemainingPhotoIds)
      .filter((id) => !remainingPhotoIds.has(id));
    if (missingNonDeletedPhotoIds.length) {
      throw new Error(`NON_DELETED_PHOTO_MISSING_AFTER_SAVE: ${missingNonDeletedPhotoIds.join(",")}`);
    }

    const confirmedIds = [...new Set(confirmedDeletedPhotoIds)];
    console.log("EDIT_PROFILE_SAVE_DELETION_CONFIRMED", {
      requestedCount: deletedPhotoIds.length,
      deletedCount: confirmedIds.length,
      remainingPhotoCount: remainingPhotoIds.size,
    });

    return withProfileSaveVersion(NextResponse.json({
      ok: true,
      deletedPhotoIds: confirmedIds,
      ...(submissionAgreement && { agreement: submissionAgreement }),
      profile: refreshedProfileWithPhotos
        ? {
            ...refreshedProfileWithPhotos,
            pending_photo_reviews: refreshedPendingPhotoReviews,
            rejected_photo_reviews: await loadRejectedPhotoReviews(user.id, refreshedProfile?.dancer_photos),
            onboarding_video_count: await loadOnboardingVideoCount(refreshedProfile.id),
          }
        : null,
    }));
  } catch (error: any) {
    console.error("DANCER_PROFILE_SAVE_ERROR", {
      stage: saveStage,
      ...safeErrorMetadata(error),
    });
    if (error instanceof Error && (error.message === "Sign in required." || error.message === "Dancer profile not found.")) {
      return withProfileSaveVersion(apiError(error, "Unable to update dancer profile."));
    }
    if (error instanceof PublicApiError) {
      return withProfileSaveVersion(apiError(error, "Unable to update dancer profile."));
    }
    const status = error instanceof ProfileInputError ? 400 : 500;
    return withProfileSaveVersion(NextResponse.json({
      ok: false,
      error: error instanceof ProfileInputError ? error.message : safeProfileSaveError(saveStage, error),
      saveStage,
    }, { status }));
  }
}

function normalizeSubmittedSocial(dancerId: string, social: any) {
  const platform = social.platform as SocialPlatform;
  const isActive = social.isActive !== false;
  const submittedValue = String(social.url || social.handle || "").trim();
  if (!isActive || !submittedValue) {
    return { dancer_id: dancerId, platform, handle: "", url: "", is_active: isActive };
  }

  const url = safeSocialProfileUrl(platform, submittedValue);
  if (!url) {
    throw new ProfileInputError(`${socialPlatformLabel(platform)} must be a valid profile link or username.`);
  }

  return {
    dancer_id: dancerId,
    platform,
    handle: socialProfileHandle(platform, url),
    url,
    is_active: true,
  };
}

function socialPlatformLabel(platform: SocialPlatform) {
  if (platform === "tiktok") return "TikTok";
  if (platform === "snapchat") return "Snapchat";
  if (platform === "onlyfans") return "OnlyFans";
  if (platform === "x") return "X";
  return "Instagram";
}

function loadDancerProfile(client: any, userId: string) {
  return client
    .from("dancer_profiles")
    .select("*, social_links(*), dancer_photos(*)")
    .eq("user_id", userId)
    .maybeSingle();
}

function withoutDancerBio<T extends Record<string, any>>(profile: T): Omit<T, "bio"> {
  const profileWithoutBio: Record<string, any> = { ...profile };
  delete profileWithoutBio.bio;
  if (Array.isArray(profileWithoutBio.social_links)) {
    profileWithoutBio.social_links = profileWithoutBio.social_links.map((link: any) => {
      const platform = link.platform as SocialPlatform;
      const url = safeSocialProfileUrl(platform, link.url);
      return url
        ? { ...link, handle: socialProfileHandle(platform, url), url }
        : { ...link, handle: "", url: "", is_active: false };
    });
  }
  return profileWithoutBio as Omit<T, "bio">;
}

async function saveSubmittedSocialLinks(db: any, dancerId: string, actorUserId: string, body: any) {
  if (!Array.isArray(body.socials)) return;
  const rows = body.socials
    .filter((social: any) => SOCIAL_PLATFORMS.has(social?.platform))
    .map((social: any) => normalizeSubmittedSocial(dancerId, social))
    .map((social: ReturnType<typeof normalizeSubmittedSocial>) => ({
      ...social, is_active: Boolean(social.is_active && (social.handle || social.url)),
    }));
  const platforms = Array.isArray(body.submittedSocialPlatforms)
    ? body.submittedSocialPlatforms.filter((platform: any) => SOCIAL_PLATFORMS.has(platform)) as SocialPlatform[]
    : [];
  return saveDancerSocialLinks(db, dancerId, actorUserId, rows, platforms);
}

async function submitPendingApprovedContentForReview(db: any, dancerId: string, actorUserId: string) {
  const { data: photos, error } = await db
    .from("dancer_photos")
    .select("id")
    .eq("dancer_id", dancerId)
    .eq("review_status", "pending");

  if (error) throw error;

  return enqueueDancerContentReviews(db, dancerId, actorUserId, "photo", (photos || []).map((photo: any) => photo.id));
}

async function markApprovedProfileContentPending(db: any, dancerId: string) {
  const { error } = await db
    .from("dancer_profiles")
    .update({ photo_review_status: "pending" })
    .eq("id", dancerId);

  if (error) throw error;
}

async function submitProfileForReview(
  db: any,
  userId: string,
  dancerId: string,
  profile: { stageName?: string; city?: string; identitySavedAt?: string; status?: string },
  client: Parameters<typeof acceptDancerProfileSubmissionAgreement>[0],
  input: Record<string, unknown>,
) {
  if (!profile.identitySavedAt?.trim() || !profile.stageName?.trim() || !profile.city?.trim()) {
    throw new Error("Save stage name and city before publishing your profile.");
  }

  const adminDb = createAdminSupabaseClient() as any;
  const { data: media, error: mediaError } = await adminDb.rpc("dancer_submission_media", { p_dancer_id: dancerId });
  if (mediaError) throw mediaError;
  if (!media?.hasMain || Number(media.count) < MIN_DANCER_ONBOARDING_PHOTOS) {
    throw new ProfileInputError(`Upload a main photo and at least ${MIN_DANCER_ONBOARDING_PHOTOS} profile photos before continuing.`);
  }
  const videoCount = Number(media.videoCount || 0);
  if (profile.status !== "approved" && (!Number.isSafeInteger(videoCount) || videoCount < MIN_DANCER_ONBOARDING_VIDEOS)) {
    throw new ProfileInputError("Upload at least 1 video (1–30 seconds) and wait for file processing to finish before continuing.");
  }

  const submission = await onboardingMediaSubmission(adminDb, dancerId);
  if (!submission.submitted) {
    throw new ProfileInputError("Submit your required photos and video for approval before continuing to the Dancer Agreement.");
  }
  const agreement = await acceptDancerProfileSubmissionAgreement(client, input);
  const submittedProfile = await transitionDancerPublication(
    db,
    dancerId,
    "submit_for_venue_review",
    { actorUserId: userId },
  );
  if (submittedProfile.status !== "pending_review") {
    throw new Error("PROFILE_SUBMISSION_NOT_APPLIED");
  }
  return agreement;
}

function photoSlotKey(photo: any) {
  return `${photo?.is_primary ? "main" : "gallery"}:${Number(photo?.sort_order || 0)}`;
}

async function validateProfilePhotoSnapshot(db: any, dancerId: string, body: any) {
  const snapshots = readProfilePhotoUrls(body);
  if (!snapshots.length) return;
  const { data, error } = await db.from("dancer_photos").select("storage_path").eq("dancer_id", dancerId);
  if (error) throw error;
  const ownedPaths = new Set((data || []).map((photo: any) => normalizeStorageKey(photo.storage_path)));
  if (snapshots.some((photo) => !ownedPaths.has(normalizeStorageKey(photo.storagePath)))) {
    throw new PublicApiError(
      "CONFLICT",
      "Your photos have changed. Refresh your profile and use Add photo to upload a new picture.",
      409,
    );
  }
  // Compatibility snapshots never authorize publication, ordering or deletion.
}

function readProfilePhotoUrls(body: any) {
  const urls: ProfilePhotoStorageValue[] = [];
  const seen = new Set<string>();
  const mainPhotoUrl = readPhotoStorageValue(body?.mainPhotoUrl);

  if (mainPhotoUrl) {
    urls.push({ ...mainPhotoUrl, isPrimary: true, sortOrder: 0 });
    seen.add(mainPhotoUrl.storagePath);
  }

  const galleryUrls = Array.isArray(body?.galleryPhotoUrls) ? body.galleryPhotoUrls : [];
  for (const value of galleryUrls) {
    const url = readPhotoStorageValue(value);
    if (!url || seen.has(url.storagePath)) continue;

    urls.push({ ...url, isPrimary: !mainPhotoUrl && urls.length === 0, sortOrder: urls.length + 1 });
    seen.add(url.storagePath);
  }

  return urls.slice(0, MAX_DANCER_PROFILE_PHOTOS);
}

function readDeletedPhotoIds(body: any): string[] {
  if (!Array.isArray(body?.deletedPhotoIds)) return [];
  return [...new Set<string>(
    body.deletedPhotoIds
      .map((id: any) => String(id || "").trim())
      .filter(Boolean),
  )];
}

function isAlreadyDeletedPhotoError(error: unknown) {
  return error instanceof Error && error.message === "Photo not found.";
}

function readPhotoStorageValue(value: unknown): Omit<ProfilePhotoStorageValue, "isPrimary" | "sortOrder"> | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text) return null;

  try {
    const url = new URL(text);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    const approvedStoragePath = approvedBucketPathFromPublicUrl(url);
    return {
      storagePath: approvedStoragePath || url.toString(),
      publicUrl: url.toString(),
      fromApprovedBucket: Boolean(approvedStoragePath),
    };
  } catch {
    return {
      storagePath: text.replace(/^\/+/, ""),
      fromApprovedBucket: false,
    };
  }
}

function normalizeStorageKey(value: unknown) {
  const text = String(value || "").trim();
  if (!text) return "";

  try {
    const url = new URL(text);
    const approvedStoragePath = approvedBucketPathFromPublicUrl(url);
    return (approvedStoragePath || url.toString()).replace(/^\/+/, "");
  } catch {
    return text.replace(/^\/+/, "");
  }
}

function approvedBucketPathFromPublicUrl(url: URL) {
  if (url.pathname === "/api/media/dancer-photo") return url.searchParams.get("path") || "";
  const marker = `/storage/v1/object/public/${APPROVED_PHOTO_BUCKET}/`;
  const index = url.pathname.indexOf(marker);
  if (index === -1) return "";
  return decodeURIComponent(url.pathname.slice(index + marker.length));
}
