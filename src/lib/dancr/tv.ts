import { internalMainPhotos } from "./internal-main-photo";
import { clubMediaPermissions } from "./club-media-permissions";
import { editedVideoDimensions, normalizeVideoUploadEdit, videoUploadSourcePath, VIDEO_UPLOAD_MAX_BYTES } from "./video-upload-edit-policy.ts";
import { dancerVideoDeliveryUrl } from './media-delivery-url';
import { mediaReviewExplanation } from "./media-review-label";
import { adaptiveVideoPath, parseAdaptiveVideoManifest } from './adaptive-video-manifest';
import { mobileVideoStoragePath, parseMobileVideoPlayback, type MobileVideoPlayback } from './video-mobile-playback';
import { toPublicClubDeal } from "./public-club-deal";
import { isPublicVenueRow } from "./venue-public-visibility";
import { isAllMyDancrCities } from "./markets";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createDancerDealAttributionToken } from "./deal-attribution";
import { getActiveClubDealListsForVenues } from "./deals";
import { isPublicDancerProfileEligible } from "./profile-approval";
import { getVerifiedDancerUserIds } from "./public";
import { responsivePublicImage } from "./responsive-image";
import { MAX_DANCER_PROFILE_VIDEOS } from "./media-limits";
import type { PublicClubDeal } from "./types";
import { orderByPerformance } from "./performance-placement";
import { isActiveNfcPresence } from "./shift-presence";
import { requireVenueAccess } from "./venue-access";
import {
  MYDANCR_TV_POSTER_BUCKET,
  myDancrTvPosterStoragePath,
  archivedOriginalStoragePath,
  prepareStoredVideo,
} from "./media-watermark";
import { inspectStoredMyDancrTvVideo } from "./video-upload-validation";
import { safeErrorMetadata } from "../security/safe-error-metadata";
import { getManagedVideoMetricCounts } from "./tv-metric-counts";
import { timeMediaStage, type MediaTimingContext } from "./media-processing-timing";
import { PublicApiError } from "../api-error-policy";
import { assertServerJobActive, runWithServerJob, ServerJobTimeoutError, VIDEO_PROCESSING_JOB_TIMEOUT_MS } from "../server-job.ts";

export const MYDANCR_TV_BUCKET = "mydancr-tv-videos";
export const MYDANCR_TV_MAX_BYTES = VIDEO_UPLOAD_MAX_BYTES;
export const MYDANCR_TV_MAX_DURATION_SECONDS = 30;
export const MYDANCR_TV_SIGNED_URL_SECONDS = 60 * 60;
export const MYDANCR_TV_PROFILE_VIDEO_LIMIT = MAX_DANCER_PROFILE_VIDEOS;
export const MYDANCR_TV_MIME_TYPES = new Set(["video/mp4", "video/webm", "video/quicktime"]);

export const MYDANCR_TV_PROFILE_SLOT_STATUSES = [
  "uploading",
  "moderating",
  "submitted",
  "approved",
  "rejected",
] as const;

export const MYDANCR_TV_FILTERS = new Set(["for-you", "following", "tonight", "new"]);
export const MYDANCR_TV_EVENT_TYPES = new Set([
  "impression",
  "engaged_view",
  "completed",
  "profile_click",
  "venue_click",
  "shift_click",
  "follow",
  "going",
  "reminder",
  "applause",
  "share",
  "report",
]);
export const MYDANCR_TV_EVENT_SOURCES = new Set([
  "tv_feed",
  "home",
  "dancer_profile",
  "venue_page",
  "shared_link",
]);

const IDENTITY_PROFILE_FIELDS = ", venue_approved_at";
const VIDEO_WORKER_FIELDS = "moderation_attempt_count, moderation_started_at, moderation_details, updated_at, dancer_id, file_size_bytes, upload_edit, upload_validation_pending";
const VIDEO_WORKER_STALE_AFTER_MS = 5 * 60 * 1000;
const VIDEO_WORKER_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PUBLIC_TV_SELECT =
  `id, storage_path, duration_seconds, width, height, published_at, expires_at, like_count, distribution_scope, is_pinned, moderation_details, dancer_profiles!inner(id, slug, stage_name, city, avatar_storage_path, user_id, status, verification_status${IDENTITY_PROFILE_FIELDS}, photo_review_status, approved_at, disabled_at, is_public)`;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type AdminClient = SupabaseClient<any, any, any>;

type FeedOptions = {
  includeDeals?: boolean;
  candidateVideoIds?: string[];
  city?: string;
  filter?: string;
  followingDancerIds?: string[];
  selectedVideoId?: string;
  dancerId?: string;
  venueId?: string;
  preferredVenueId?: string;
  limit?: number;
};

export type MyDancrTvVideo = {
  discovery?: { session: string; position: number };
  id: string;
  isPinned?: boolean;
  likeCount: number;
  videoUrl: string;
  mobilePlaybackAvailable?: boolean;
  posterUrl?: string | null;
  durationSeconds: number;
  width: number;
  height: number;
  publishedAt: string;
  expiresAt: string | null;
  distributionScope: "profile_and_feed" | "feed_only";
  dancer: {
    id: string;
    slug: string;
    stageName: string;
    identityVerified?: boolean;
    city: string;
    primaryPhotoUrl: string | null;
    primaryPhotoFocalX: number;
    primaryPhotoFocalY: number;
    avatarPhotoUrl: string | null;
    avatarPhotoSrcSet?: string | null;
    avatarPhotoFocalX: number;
    avatarPhotoFocalY: number;
  };
  venue: {
    id: string;
    slug: string;
    name: string;
    city: string;
  } | null;
  shift: {
    id: string;
    startsAt: string;
    endsAt: string;
    shiftDate: string | null;
    timezone: string;
    status: string;
    isActive: boolean;
    isStartingSoon: boolean;
  } | null;
  deal: PublicClubDeal | null;
  deals: PublicClubDeal[];
  dealAttributionToken: string | null;
  dealAttributionTokens: Record<string, string>;
};

export async function getPublicMyDancrTvVenue(
  admin: AdminClient,
  venueId: string | undefined,
): Promise<MyDancrTvVideo["venue"]> {
  if (!venueId || !UUID_PATTERN.test(venueId)) return null;
  const { data, error } = await admin
    .from("venues")
    .select("id, slug, name, city")
    .eq("id", venueId)
    .eq("is_active", true)
    .eq("has_active_club_deal", true)
    .maybeSingle();

  if (error) throw error;
  if (!data) return null;
  return {
    id: String(data.id),
    slug: String(data.slug || ""),
    name: String(data.name || "Club"),
    city: String(data.city || ""),
  };
}

export async function getPublicMyDancrTvVideoCount(
  admin: AdminClient,
  options: Pick<FeedOptions, "city" | "venueId"> = {},
): Promise<{ approvedVideoCount: number; latestPublishedAt: string | null }> {
  const now = new Date();
  const nowIso = now.toISOString();
  const city = normalizeTvCity(options.city);
  const venueId = options.venueId && UUID_PATTERN.test(options.venueId)
    ? options.venueId
    : "";
  const venueScope = venueId
    ? await getPublicTvVenueScope(admin, venueId, now.getTime())
    : null;
  const venueDancerIds = venueScope?.dancerIds || [];
  if (venueId && !venueDancerIds.length) return { approvedVideoCount: 0, latestPublishedAt: null };
  // Return one timestamp with the total so a new post is visible even if
  // another video expired between checks. No media is loaded by the poll.
  const countPage = async (allowedIds?: string[]) => {
    let query = admin
      .from("mydancr_tv_videos")
      .select("published_at, dancer_profiles!inner(id)", { count: "exact" })
      .eq("status", "approved")
      .lte("duration_seconds", MYDANCR_TV_MAX_DURATION_SECONDS)
      .lte("published_at", nowIso)
      .or(`expires_at.is.null,expires_at.gt.${nowIso}`)
      .eq("dancer_profiles.status", "approved")
      .eq("dancer_profiles.verification_status", "approved")
      .is("dancer_profiles.disabled_at", null)
      .eq("dancer_profiles.is_public", true);

    if (city) query = query.ilike("dancer_profiles.city", city);
    if (allowedIds) query = query.in("id", allowedIds);
    const { count, data, error } = await query.order("published_at", { ascending: false }).limit(1);
    if (error) throw error;
    return { approvedVideoCount: Math.max(0, Number(count || 0)), latestPublishedAt: data?.[0]?.published_at ?? null };
  };
  if (!venueId) return countPage();

  // Count exactly the videos approved for each working dancer at this club.
  const total: { approvedVideoCount: number; latestPublishedAt: string | null } =
    { approvedVideoCount: 0, latestPublishedAt: null };
  for (let start = 0; start < venueDancerIds.length; start += 40) {
    const dancers = venueDancerIds.slice(start, start + 40);
    const allowed = await clubMediaPermissions(admin, venueId, dancers);
    const ids = dancers.flatMap(id => Array.from(allowed.get(id)?.videoIds || []));
    for (let index = 0; index < ids.length; index += 80) {
      const page = await countPage(ids.slice(index, index + 80));
      total.approvedVideoCount += page.approvedVideoCount;
      if (page.latestPublishedAt && (!total.latestPublishedAt || Date.parse(page.latestPublishedAt) > Date.parse(total.latestPublishedAt))) {
        total.latestPublishedAt = page.latestPublishedAt;
      }
    }
  }
  return total;
}

type TvFeedPageOptions = FeedOptions & { page: { cursor?: string } };
export type MyDancrTvFeedPage = { videos: MyDancrTvVideo[]; nextCursor: string | null };

export function parseTvFeedCursor(value: string) {
  const [publishedAt, id, extra] = value.split("|");
  if (extra !== undefined || !id || !UUID_PATTERN.test(id) ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(publishedAt) ||
      !Number.isFinite(Date.parse(publishedAt))) return null;
  return { publishedAt, id };
}

export function getPublicMyDancrTvFeed(admin: AdminClient, options: TvFeedPageOptions): Promise<MyDancrTvFeedPage>;
export function getPublicMyDancrTvFeed(admin: AdminClient, options?: FeedOptions): Promise<MyDancrTvVideo[]>;
export async function getPublicMyDancrTvFeed(
  admin: AdminClient,
  options: FeedOptions | TvFeedPageOptions = {},
): Promise<MyDancrTvVideo[] | MyDancrTvFeedPage> {
  const page = "page" in options ? options.page : null;
  const cursor = page?.cursor ? parseTvFeedCursor(page.cursor) : null;
  if (page?.cursor && !cursor) throw new Error("Invalid TV cursor.");
  const result = (videos: MyDancrTvVideo[], nextCursor: string | null = null) =>
    page ? { videos, nextCursor } : videos;
  const now = new Date();
  const nowIso = now.toISOString();
  const city = normalizeTvCity(options.city);
  const filter = MYDANCR_TV_FILTERS.has(options.filter || "") ? options.filter || "for-you" : "for-you";
  const pageLimit = Math.min(24, Math.max(1, options.limit || 12));
  const queryLimit = page ? pageLimit : Math.min(120, Math.max(20, (options.limit || 12) * 5));
  const selectedVideoId = options.selectedVideoId && UUID_PATTERN.test(options.selectedVideoId)
    ? options.selectedVideoId
    : "";
  const venueId = options.venueId && UUID_PATTERN.test(options.venueId)
    ? options.venueId
    : "";
  // Ranked pages already identify their videos. Recheck those dancers
  // directly so a separate club-wide shortlist cannot hide a ranked video.
  const venueScope = venueId && !options.candidateVideoIds
    ? await getPublicTvVenueScope(admin, venueId, now.getTime())
    : null;
  const venueDancerIds = venueScope?.dancerIds || [];
  if (venueId && !options.candidateVideoIds && !venueDancerIds.length) return result([]);
  if (venueId && options.dancerId && !venueDancerIds.includes(options.dancerId)) return result([]);
  const preferredVenueId =
    !venueId && options.preferredVenueId && UUID_PATTERN.test(options.preferredVenueId)
      ? options.preferredVenueId
      : "";
  const preferredVenueScope = preferredVenueId
    ? await getPublicTvVenueScope(admin, preferredVenueId, now.getTime())
    : null;
  const preferredVenueDancerIds = preferredVenueScope?.dancerIds || [];
  const query = publicTvRowsQuery(admin, {
    nowIso,
    city,
    dancerId: options.dancerId,
    dancerIds: options.dancerId || options.candidateVideoIds ? undefined : venueDancerIds,
    limit: queryLimit,
    cursor,
    paginated: Boolean(page),
    videoIds: options.candidateVideoIds,
  });
  const preferredVenueQuery = preferredVenueId &&
    preferredVenueDancerIds.length &&
    (!options.dancerId || preferredVenueDancerIds.includes(options.dancerId))
    ? publicTvRowsQuery(admin, {
        nowIso,
        city,
        dancerId: options.dancerId,
        dancerIds: options.dancerId ? undefined : preferredVenueDancerIds,
        limit: queryLimit,
      })
    : Promise.resolve({ data: [], error: null });

  const selectedQuery = selectedVideoId
    ? admin
        .from("mydancr_tv_videos")
        .select(PUBLIC_TV_SELECT)
        .eq("id", selectedVideoId)
        .eq("status", "approved")
        .lte("duration_seconds", MYDANCR_TV_MAX_DURATION_SECONDS)
        .lte("published_at", nowIso)
        .or(`expires_at.is.null,expires_at.gt.${nowIso}`)
        .maybeSingle()
    : Promise.resolve({ data: null, error: null });
  const [{ data, error }, selectedResult, preferredVenueResult] = await Promise.all([
    query,
    selectedQuery,
    preferredVenueQuery,
  ]);
  if (error) throw error;
  if (selectedResult.error) throw selectedResult.error;
  if (preferredVenueResult.error) throw preferredVenueResult.error;

  const following = new Set(options.followingDancerIds || []);
  const tonightEndsAt = now.getTime() + 24 * 60 * 60 * 1000;
  const selectedRowCandidate = normalizeFeedRow(selectedResult.data, now.getTime());
  const preferredRows = (preferredVenueResult.data || []) as any[];
  const cityRows = (data || []) as any[];
  // Advance by the raw database boundary, even when visibility/shift checks
  // remove a whole page. Preserve timestamp precision and break ties by ID.
  const lastRow = cityRows.at(-1);
  const nextCursor = page && cityRows.length === queryLimit && lastRow
    ? `${lastRow.published_at}|${lastRow.id}` : null;
  const mergedRowsById = new Map<string, any>();
  for (const row of [...preferredRows, ...cityRows]) {
    if (row?.id && !mergedRowsById.has(row.id)) mergedRowsById.set(row.id, row);
  }
  const mergedRows = [...mergedRowsById.values()];
  const normalizedRows = mergedRows
    .map((row: any) => normalizeFeedRow(row, now.getTime()))
    .filter((row: NormalizedFeedRow | null): row is NormalizedFeedRow => Boolean(row));
  const shiftContexts = await getPublicTvShiftContexts(
    admin,
    [...normalizedRows, ...(selectedRowCandidate ? [selectedRowCandidate] : [])].map((row) => row.dancer.id),
    now.getTime(),
    venueId,
  );
  let rows = normalizedRows
    .map((row) => applyPublicTvShiftContext(row, shiftContexts))
    .filter((row) => !city || tvCitiesMatch(row.dancer.city, city))
    .filter((row) => {
      if (venueId && row.venue?.id !== venueId) return false;
      if (filter === "following") return following.has(row.dancer.id);
      if (filter === "tonight") {
        if (!row.shift || row.shift.status !== "posted") return false;
        const start = new Date(row.shift.startsAt).getTime();
        const end = new Date(row.shift.endsAt).getTime();
        return end > now.getTime() && start <= tonightEndsAt;
      }
      return true;
    });

  const selectedRowWithShift = selectedRowCandidate
    ? applyPublicTvShiftContext(selectedRowCandidate, shiftContexts)
    : null;
  const selectedRow = selectedRowWithShift &&
    (!city || tvCitiesMatch(selectedRowWithShift.dancer.city, city)) &&
    (!venueId || venueDancerIds.includes(selectedRowWithShift.dancer.id)) &&
    (!venueId || selectedRowWithShift.venue?.id === venueId)
    ? selectedRowWithShift
    : null;
  if (selectedRow && !rows.some((row) => row.id === selectedRow.id)) {
    rows.unshift(selectedRow);
  } else if (selectedVideoId) {
    rows = rows.sort((left, right) =>
      left.id === selectedVideoId ? -1 : right.id === selectedVideoId ? 1 : 0,
    );
  }

  if (venueId) {
    const allowed = await clubMediaPermissions(admin, venueId, rows.map(row => row.dancer.id));
    rows = rows.filter(row => allowed.get(row.dancer.id)?.videoIds.has(row.id))
      .map(row => ({ ...row, isPinned: allowed.get(row.dancer.id)?.pins?.get(row.id) ?? row.isPinned }));
  }
  const performanceOrdered = options.dancerId || options.candidateVideoIds ? rows
    : await orderByPerformance(admin, rows, row => ({ dancerId: row.dancer.id, venueId: row.venue?.id }), row => `${row.dancer.id}:${row.id}`);
  const profileOrdered = [...performanceOrdered].sort((a, b) => {
    if (a.id === selectedVideoId) return -1;
    if (b.id === selectedVideoId) return 1;
    return options.dancerId
      ? Number(Boolean(b.isPinned)) - Number(Boolean(a.isPinned)) || b.publishedAt.localeCompare(a.publishedAt) || a.id.localeCompare(b.id)
      : 0;
  });
  const deduped = profileOrdered.slice(
    0,
    page ? pageLimit + Number(Boolean(selectedRow))
      : Math.min(MYDANCR_TV_PROFILE_VIDEO_LIMIT, Math.max(1, options.limit || 12)),
  );
  const activeVenueIds = options.includeDeals === false ? [] : deduped
    .filter((video) => video.shift?.isActive && video.venue)
    .map((video) => video.venue?.id || "");
  const [signedVideos, deals] = await Promise.all([
    signPublicVideos(admin, deduped, venueId),
    getActiveClubDealListsForVenues(admin, activeVenueIds),
  ]);
  return result(signedVideos.map((video) => {
    const venueDeals = (video.shift?.isActive && video.venue ? deals.get(video.venue.id) || [] : []).map(toPublicClubDeal);
    const deal = venueDeals[0] || null;
    const dealAttributionTokens = video.shift && video.venue
      ? Object.fromEntries(venueDeals.map((offer) => [offer.id, createDancerDealAttributionToken({
          dancerId: video.dancer.id,
          venueId: video.venue!.id,
          dealId: offer.id,
          shiftId: video.shift!.id,
        })]))
      : {};
    return {
      ...video,
      deal,
      deals: venueDeals,
      dealAttributionTokens,
      dealAttributionToken: deal && video.shift && video.venue
        ? dealAttributionTokens[deal.id]
        : null,
    };
  }), nextCursor);
}

function publicTvRowsQuery(
  admin: AdminClient,
  options: {
    nowIso: string;
    city: string;
    dancerId?: string;
    dancerIds?: string[];
    limit: number;
    cursor?: { publishedAt: string; id: string } | null;
    paginated?: boolean;
    videoIds?: string[];
  },
) {
  let query = admin
    .from("mydancr_tv_videos")
    .select(PUBLIC_TV_SELECT)
    .eq("status", "approved")
    .lte("duration_seconds", MYDANCR_TV_MAX_DURATION_SECONDS)
    .lte("published_at", options.nowIso)
    .or(`expires_at.is.null,expires_at.gt.${options.nowIso}`)
    .limit(options.limit);

  if (options.city) query = query.ilike("dancer_profiles.city", options.city);
  if (options.videoIds) query = query.in("id", options.videoIds);
  if (options.paginated) {
    query = query.eq("dancer_profiles.status", "approved")
      .eq("dancer_profiles.verification_status", "approved")
      .eq("dancer_profiles.is_public", true).is("dancer_profiles.disabled_at", null);
  }
  if (options.cursor) {
    const { publishedAt, id } = options.cursor;
    query = query.or(`published_at.lt.${publishedAt},and(published_at.eq.${publishedAt},id.lt.${id})`);
  }
  if (options.dancerId) {
    query = query
      .eq("dancer_id", options.dancerId)
      .eq("distribution_scope", "profile_and_feed")
      .order("is_pinned", { ascending: false });
  } else if (options.dancerIds?.length) {
    query = query.in("dancer_id", options.dancerIds);
  }
  query = query.order("published_at", { ascending: false });
  return options.paginated ? query.order("id", { ascending: false }) : query;
}

function normalizeTvCity(value: string | undefined) {
  return isAllMyDancrCities(value) ? "" : String(value || "").trim().slice(0, 80);
}

function tvCitiesMatch(left: string, right: string) {
  return left.trim().toLowerCase() === right.trim().toLowerCase();
}

type NormalizedFeedRow = Omit<MyDancrTvVideo, "videoUrl"> & {
  dancerUserId: string | null;
  storagePath: string;
  posterStoragePath: string | null;
  dancerPhotoPath: string | null;
  dancerAvatarPath: string | null;
};

function normalizeFeedRow(row: any, _now: number): NormalizedFeedRow | null {
  if (!row) return null;
  const dancer = one(row.dancer_profiles);
  if (!dancer || !isPublicDancerProfileEligible(dancer)) return null;

  return {
    id: row.id,
    isPinned: row.is_pinned === true,
    likeCount: safePublicCount(row.like_count),
    storagePath: row.storage_path,
    mobilePlaybackAvailable: Boolean(parseMobileVideoPlayback(row.moderation_details?.mobilePlayback)),
    posterStoragePath: normalizedVideoPosterStoragePath(row),
    durationSeconds: Number(row.duration_seconds || 0),
    width: Number(row.width || 0),
    height: Number(row.height || 0),
    publishedAt: row.published_at,
    expiresAt: row.expires_at || null,
    distributionScope: row.distribution_scope === "feed_only" ? "feed_only" : "profile_and_feed",
    dancerPhotoPath: null,
    dancerAvatarPath: dancer.avatar_storage_path || null,
    dancerUserId: dancer.user_id || null,
    dancer: {
      id: dancer.id,
      slug: dancer.slug,
      stageName: dancer.stage_name,
      city: dancer.city,
      primaryPhotoUrl: null,
      primaryPhotoFocalX: 50,
      primaryPhotoFocalY: 50,
      avatarPhotoUrl: null,
      avatarPhotoFocalX: 50,
      avatarPhotoFocalY: 50,
    },
    venue: null,
    shift: null,
    deal: null,
    deals: [],
    dealAttributionToken: null,
    dealAttributionTokens: {},
  };
}

function safePublicCount(value: unknown) {
  const count = Number(value);
  return Number.isSafeInteger(count) && count >= 0 ? count : 0;
}

type PublicTvShiftContext = Pick<NormalizedFeedRow, "venue" | "shift">;

type PublicTvVenueScope = {
  dancerIds: string[];
};

async function getPublicTvVenueScope(
  admin: AdminClient,
  venueId: string,
  now: number,
): Promise<PublicTvVenueScope> {
  const ids = new Set<string>();
  for (let offset = 0; ; offset += 200) {
    const shiftResult = await admin
      .from("shifts")
      .select(
        "dancer_id, shift_date, shift_source, starts_at, ends_at, status, location_status, checked_in_at, checked_out_at, location_verification_expires_at, venues!inner(id, is_active, has_active_club_deal)",
      )
      .eq("venue_id", venueId)
      .eq("status", "posted")
      .eq("venues.is_active", true)
      .eq("venues.has_active_club_deal", true)
      .is("checked_out_at", null)
      .gt("location_verification_expires_at", new Date(now).toISOString())
      .order("starts_at", { ascending: true })
      .order("id").range(offset, offset + 199);

    if (shiftResult.error) throw shiftResult.error;
    for (const shift of shiftResult.data || []) {
      if (shift.dancer_id && isConfirmedActiveTvShift(shift, now)) ids.add(shift.dancer_id);
    }
    if ((shiftResult.data?.length ?? 0) < 200) break;
  }
  const candidateDancerIds = [...ids];
  const resolvedContexts = await getPublicTvShiftContexts(admin, candidateDancerIds, now);

  return {
    dancerIds: candidateDancerIds.filter(
      (dancerId) => resolvedContexts.get(dancerId)?.venue?.id === venueId,
    ),
  };
}

async function getPublicTvShiftContexts(
  admin: AdminClient,
  dancerIds: string[],
  now: number,
  venueId = "",
): Promise<Map<string, PublicTvShiftContext>> {
  const uniqueDancerIds = [...new Set(dancerIds.filter(Boolean))];
  if (!uniqueDancerIds.length) return new Map();
  if (uniqueDancerIds.length > 20) {
    const merged = new Map<string, PublicTvShiftContext>();
    for (let i = 0; i < uniqueDancerIds.length; i += 20) {
      const part = await getPublicTvShiftContexts(admin, uniqueDancerIds.slice(i, i + 20), now, venueId);
      for (const [key, context] of part) merged.set(key, context);
    }
    return merged;
  }

  let query = admin
    .from("shifts")
    .select(
      "id, dancer_id, shift_date, shift_source, starts_at, ends_at, timezone, status, location_status, checked_in_at, checked_out_at, location_verification_expires_at, venues!inner(id, slug, name, city, is_active, has_active_club_deal)",
    )
    .in("dancer_id", uniqueDancerIds)
    .eq("status", "posted")
    .eq("venues.is_active", true)
    .eq("venues.has_active_club_deal", true)
    .is("checked_out_at", null)
    .gt("location_verification_expires_at", new Date(now).toISOString())
    .order("starts_at", { ascending: true })
    .limit(Math.min(240, uniqueDancerIds.length * 12));

  if (venueId) query = query.eq("venue_id", venueId);
  const { data, error } = await query;

  if (error) throw error;

  const contexts = new Map<string, PublicTvShiftContext>();
  for (const row of data || []) {
    const venue = one(row.venues);
    const isActive = isConfirmedActiveTvShift(row, now);
    if (!venue || !isPublicVenueRow(venue) || !isActive) continue;

    const candidate: PublicTvShiftContext = {
      venue: {
        id: venue.id,
        slug: venue.slug,
        name: venue.name,
        city: venue.city,
      },
      shift: {
        id: row.id,
        startsAt: row.starts_at,
        endsAt: row.ends_at,
        shiftDate: row.shift_date || null,
        timezone: row.timezone || "UTC",
        status: row.status,
        isActive,
        isStartingSoon: false,
      },
    };
    const current = contexts.get(row.dancer_id);
    if (!current || (!current.shift?.isActive && candidate.shift?.isActive)) {
      contexts.set(row.dancer_id, candidate);
    }
  }

  return contexts;
}

function applyPublicTvShiftContext(
  row: NormalizedFeedRow,
  contexts: Map<string, PublicTvShiftContext>,
): NormalizedFeedRow {
  const context = contexts.get(row.dancer.id);
  return context
    ? { ...row, venue: context.venue, shift: context.shift }
    : { ...row, venue: null, shift: null };
}

function isConfirmedActiveTvShift(shift: any, now: number) {
  return isActiveNfcPresence(shift, now);
}

async function signPublicVideos(
  admin: AdminClient,
  rows: NormalizedFeedRow[],
  venueId?: string,
): Promise<MyDancrTvVideo[]> {
  if (!rows.length) return [];
  const dancerIds = [...new Set(rows.map((row) => row.dancer.id))];
  // The feed already joined each eligible profile. Reuse its avatar instead
  // of issuing a second profile query after feed selection.
  const [{ data: photos, error: photoError }, verifiedUsers] = await Promise.all([
    admin
      .from("dancer_photos")
      .select("dancer_id, storage_path")
      .in("dancer_id", dancerIds)
      .eq("is_primary", true)
      .eq("review_status", "approved"),
    getVerifiedDancerUserIds(admin, rows.map(row => row.dancerUserId)),
  ]);
  if (photoError) throw photoError;

  const clubPhotos = venueId ? await internalMainPhotos(admin, dancerIds, venueId) : null;
  const photoByDancer = new Map(
    (photos || []).map((photo: any) => [photo.dancer_id, photo.storage_path]),
  );

  return rows.map((row) => {
    const videoUrl = dancerVideoDeliveryUrl(row.id);
    if (!videoUrl) throw new Error("Unable to prepare MyDancr TV playback.");
    const photoPath = clubPhotos ? clubPhotos.get(row.dancer.id)?.storage_path : photoByDancer.get(row.dancer.id);
    const primaryPhoto = photoPath
      ? responsivePublicImage(admin, "dancer-photos", photoPath)
      : null;
    const avatarPath = venueId ? photoPath : row.dancerAvatarPath;
    const avatarPhoto = avatarPath
      ? responsivePublicImage(admin, "dancer-photos", avatarPath, { avatar: true })
      : primaryPhoto;
    const {
      storagePath: _storagePath,
      posterStoragePath: _posterStoragePath,
      dancerPhotoPath: _dancerPhotoPath,
      dancerAvatarPath: _dancerAvatarPath,
      dancerUserId,
      ...publicVideo
    } = row;
    return {
      ...publicVideo,
      videoUrl,
      posterUrl: row.posterStoragePath
        ? dancerVideoDeliveryUrl(row.id, true)
        : null,
      dancer: {
        ...publicVideo.dancer,
        identityVerified: Boolean(dancerUserId && verifiedUsers.has(dancerUserId)),
        primaryPhotoUrl: primaryPhoto?.imageUrl || null,
        primaryPhotoFocalX: primaryPhoto?.imageFocalX ?? 50,
        primaryPhotoFocalY: primaryPhoto?.imageFocalY ?? 50,
        avatarPhotoUrl: avatarPhoto?.imageUrl || null,
        avatarPhotoSrcSet: avatarPhoto?.imageSrcSet || null,
        avatarPhotoFocalX: avatarPhoto?.imageFocalX ?? 50,
        avatarPhotoFocalY: avatarPhoto?.imageFocalY ?? 50,
      },
    };
  });
}

export function normalizedVideoPosterStoragePath(row: any) {
  const configuredPath = String(
    row?.moderation_details?.posterStoragePath || "",
  ).trim();
  if (!configuredPath) return null;
  try {
    const expectedPath = myDancrTvPosterStoragePath(String(row.storage_path || ""));
    return configuredPath === expectedPath ? expectedPath : null;
  } catch {
    return null;
  }
}

async function signManagedVideoUrls(_admin: AdminClient, videos: any[]) {
  // These rows were selected by the authorized owner/admin workspace query.
  // The delivery endpoint rechecks account state and never releases a Storage token.
  return new Map<string, string>(videos.filter(video => video.id && video.storage_path && !(video.status === "rejected" && video.reviewed_at))
    .map(video => [video.id, dancerVideoDeliveryUrl(video.id, false, true)]));
}

export async function getDancerMyDancrTvWorkspace(admin: AdminClient, userId: string, statusOnly = false) {
  const { data: dancer, error: dancerError }: any = await admin
    .from("dancer_profiles")
    .select(`id, user_id, stage_name, slug, city, status, verification_status${IDENTITY_PROFILE_FIELDS}, photo_review_status, approved_at, disabled_at, is_public`)
    .eq("user_id", userId)
    .maybeSingle();
  if (dancerError) throw dancerError;
  if (!dancer) throw new Error("Dancer profile required.");

  const { data: videos, error: videoError } = await admin
    .from("mydancr_tv_videos")
    .select(statusOnly ? "id, status, reviewed_at, created_at, is_pinned, club_reviewed_at, upload_validation_pending, moderation_attempt_count, moderation_started_at, file_checks:moderation_details->fileChecksPassed" : "id, upload_validation_pending, updated_at, club_reviewed_at, club_reviewed_by, caption, storage_path, storage_mime, file_size_bytes, duration_seconds, width, height, status, distribution_scope, review_notes, moderation_decision, moderation_reason_codes, moderation_provider_flagged, moderation_frame_count, moderation_model, moderation_details, moderation_attempt_count, moderation_started_at, moderation_completed_at, submitted_at, reviewed_at, published_at, expires_at, created_at, is_pinned")
    .eq("dancer_id", dancer.id)
    .eq("distribution_scope", "profile_and_feed")
    .in("status", [...MYDANCR_TV_PROFILE_SLOT_STATUSES])
    .order("is_pinned", { ascending: false })
    .order("created_at", { ascending: false });
  if (videoError) throw videoError;

  const visibleVideos = (videos || []).filter((video: any) => !(video.status === "rejected" && video.reviewed_at));
  const removedVideoIds = (videos || []).filter((video: any) => video.status === "rejected" && video.reviewed_at).map((video: any) => video.id);
  if (statusOnly) {
    return {
      videos: visibleVideos.map((video: any) => ({
        id: video.id, status: video.status, clubReviewedAt: video.club_reviewed_at,
        uploadValidationPending: video.upload_validation_pending === true,
        moderationAttemptCount: Number(video.moderation_attempt_count || 0), moderationStartedAt: video.moderation_started_at,
        moderationDetails: { fileChecksPassed: video.file_checks === true },
      })),
      removedVideoIds,
    };
  }
  const videoIds = visibleVideos.map((video: any) => video.id);
  const [metrics, signedByPath] = await Promise.all([
    getVideoMetrics(admin, videoIds),
    signManagedVideoUrls(admin, visibleVideos),
  ]);
  const signedVideos = visibleVideos.map((video: any) =>
    mapManagedVideo(admin, video, signedByPath.get(video.id) || "", metrics[video.id] || emptyMetrics()),
  );

  return {
    profile: {
      id: dancer.id,
      stageName: dancer.stage_name,
      slug: dancer.slug,
    },
    profileEligible: isPublicDancerProfileEligible(dancer),
    profileVisible: dancer.is_public !== false,
    maxVideos: MYDANCR_TV_PROFILE_VIDEO_LIMIT,
    remainingVideoSlots: Math.max(0, MYDANCR_TV_PROFILE_VIDEO_LIMIT - signedVideos.length),
    videos: signedVideos,
    removedVideoIds,
  };
}

export async function createMyDancrTvUpload(
  admin: AdminClient,
  userId: string,
  input: {
    mimeType: string;
    fileSize: number;
    durationSeconds: number;
    width: number;
    height: number;
    consentConfirmed: boolean;
    rightsConfirmed: boolean;
    uploadId?: string;
    edit?: unknown;
    distributionScope?: "profile_and_feed" | "feed_only";
    editorVenueId?: string | null;
  },
) {
  const { data: dancer, error }: any = await admin
    .from("dancer_profiles")
    .select(`id, user_id, stage_name, city, status, verification_status${IDENTITY_PROFILE_FIELDS}, photo_review_status, approved_at, disabled_at, is_public`)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  if (dancer?.disabled_at || String(dancer?.status || "").toLowerCase() === "disabled") {
    throw new PublicApiError("FORBIDDEN", "Your profile is disabled. Contact support before uploading videos.", 403);
  }
  if (String(dancer?.status || "").toLowerCase() === "rejected") {
    throw new PublicApiError("FORBIDDEN", "Your profile needs changes before you can upload videos. Review the feedback in your dashboard.", 403);
  }
  if (!isDancerMediaOnboardingEligible(dancer)) {
    throw new PublicApiError("INVALID_REQUEST", "Unable to find your dancer profile. Refresh your dashboard and try again.", 400);
  }

  if (!MYDANCR_TV_MIME_TYPES.has(input.mimeType)) throw new PublicApiError("INVALID_REQUEST", "Upload an MP4, WebM, or MOV video.", 400);
  if (!Number.isSafeInteger(input.fileSize) || input.fileSize < 1 || input.fileSize > MYDANCR_TV_MAX_BYTES) {
    throw new PublicApiError("INVALID_REQUEST", `Video files must be ${MYDANCR_TV_MAX_BYTES / (1024 * 1024)} MB or smaller.`, 400);
  }
  const edit = input.edit == null ? null : normalizeVideoUploadEdit(input.edit);
  if (edit && (edit.source.mimeType !== input.mimeType || edit.source.fileSize !== input.fileSize
    || edit.source.durationSeconds !== input.durationSeconds || edit.source.width !== input.width || edit.source.height !== input.height)) {
    throw new PublicApiError("INVALID_REQUEST", "The video selection does not match its crop. Remove it and choose the video again.", 400);
  }
  const prepared = edit ? { ...editedVideoDimensions(edit), durationSeconds: Number((edit.endSeconds - edit.startSeconds).toFixed(3)) } : input;
  if (!Number.isFinite(prepared.durationSeconds) || prepared.durationSeconds < 1 || prepared.durationSeconds > MYDANCR_TV_MAX_DURATION_SECONDS) {
    throw new PublicApiError("INVALID_REQUEST", Number.isFinite(prepared.durationSeconds) && prepared.durationSeconds > MYDANCR_TV_MAX_DURATION_SECONDS
      ? "Over 30 seconds" : "Videos must be between 1 and 30 seconds.", 400);
  }
  if (!Number.isSafeInteger(prepared.width) || !Number.isSafeInteger(prepared.height)
    || prepared.width < 240 || prepared.height < prepared.width || prepared.height > 7680) {
    throw new PublicApiError("INVALID_REQUEST", "Upload a vertical or square video at least 240 pixels wide.", 400);
  }
  if (!input.consentConfirmed || !input.rightsConfirmed) {
    throw new PublicApiError("INVALID_REQUEST", "Confirm consent and content rights before uploading.", 400);
  }

  const distributionScope = input.distributionScope === "feed_only" ? "feed_only" : "profile_and_feed";
  const requestedVideoId = String(input.uploadId || "").trim();
  if (requestedVideoId && !MYDANCR_TV_VIDEO_ID_PATTERN.test(requestedVideoId)) {
    throw new PublicApiError("INVALID_REQUEST", "Invalid video upload identity. Remove it and choose the video again.", 400);
  }
  if (requestedVideoId) {
    const { data: existing, error: existingError } = await admin
      .from("mydancr_tv_videos")
      .select("id, dancer_id, submitted_by, storage_path, storage_mime, file_size_bytes, duration_seconds, width, height, status, distribution_scope, upload_edit, editor_venue_id")
      .eq("id", requestedVideoId)
      .eq("submitted_by", userId)
      .maybeSingle();
    if (existingError) throw existingError;
    if (existing) {
      if ((existing.editor_venue_id || null) !== (input.editorVenueId || null)) throw new PublicApiError("CONFLICT", "Return to the club where you started this upload.", 409);
      assertMatchingMyDancrTvUpload(existing, dancer.id, input, distributionScope);
      if (existing.status !== "uploading") {
        if (MYDANCR_TV_COMPLETED_UPLOAD_STATUSES.has(String(existing.status))) {
          return {
            videoId: existing.id,
            path: existing.storage_path,
            token: "",
            uploadUrl: "",
            uploadComplete: true,
            alreadySubmitted: true,
          };
        }
        throw new PublicApiError("CONFLICT", "This video upload is no longer active. Choose the video again.", 409);
      }

      const uploadComplete = await myDancrTvUploadObjectExists(admin, existing);
      if (uploadComplete) {
        return {
          videoId: existing.id,
          path: existing.storage_path,
          token: "",
          uploadUrl: "",
          uploadComplete: true,
          alreadySubmitted: false,
        };
      }
      const { data: resumedUpload, error: resumedUploadError } = await admin.storage
        .from(MYDANCR_TV_BUCKET)
        .createSignedUploadUrl(existing.storage_path);
      if (resumedUploadError || !usableSignedUpload(resumedUpload, existing.storage_path)) {
        throw resumedUploadError || new Error("Unable to resume the video upload.");
      }
      return {
        videoId: existing.id,
        path: resumedUpload.path || existing.storage_path,
        token: resumedUpload.token,
        uploadUrl: resumedUpload.signedUrl,
        uploadComplete: false,
        alreadySubmitted: false,
      };
    }
  }

  if (distributionScope === "profile_and_feed") {
    const { count: activeVideoCount, error: countError } = await admin
      .from("mydancr_tv_videos")
      .select("id", { count: "exact", head: true })
      .eq("dancer_id", dancer.id)
      .eq("distribution_scope", "profile_and_feed")
      .in("status", [...MYDANCR_TV_PROFILE_SLOT_STATUSES])
      .or("status.neq.rejected,reviewed_at.is.null");
    if (countError) throw countError;
    if (Number(activeVideoCount || 0) >= MYDANCR_TV_PROFILE_VIDEO_LIMIT) {
      throw new PublicApiError("INVALID_REQUEST", "Your profile video library is full. Remove a video before adding another.", 400);
    }
  }

  const videoId = requestedVideoId || crypto.randomUUID();
  const extension = input.mimeType === "video/webm" ? "webm" : input.mimeType === "video/quicktime" ? "mov" : "mp4";
  const storagePath = edit
    ? videoUploadSourcePath({ submitted_by: userId, dancer_id: dancer.id, id: videoId }, edit)
    : `${userId}/${dancer.id}/${videoId}.${extension}`;
  const { data: video, error: insertError } = await admin
    .from("mydancr_tv_videos")
    .insert({
      id: videoId,
      dancer_id: dancer.id,
      submitted_by: userId,
      venue_id: null,
      editor_venue_id: input.editorVenueId || null,
      shift_id: null,
      venue_tag_status: "unlinked",
      venue_featured: false,
      caption: videoId,
      storage_path: storagePath,
      storage_mime: input.mimeType,
      file_size_bytes: input.fileSize,
      duration_seconds: prepared.durationSeconds,
      width: prepared.width,
      height: prepared.height,
      // Pin the encoder when reserving the upload. A retry must reproduce the
      // exact bytes if an earlier attempt saved the edit before its DB update.
      upload_edit: edit && (prepared.width < edit.crop.width || prepared.height < edit.crop.height)
        ? { ...edit, encodingRevision: 2 } : edit,
      status: "uploading",
      distribution_scope: distributionScope,
      consent_confirmed: true,
      rights_confirmed: true,
    })
    .select("id, storage_path")
    .single();
  if (insertError) throw insertError;
  if (video?.id !== videoId || video.storage_path !== storagePath) {
    throw new Error("Video upload reservation could not be confirmed.");
  }

  const { data: upload, error: uploadError } = await admin.storage
    .from(MYDANCR_TV_BUCKET)
    .createSignedUploadUrl(storagePath);
  if (uploadError || !usableSignedUpload(upload, storagePath)) {
    // A parallel request may already be resuming this upload. Retain its record
    // so the same upload identity can recover without losing incoming media.
    throw uploadError || new Error("Unable to prepare the video upload.");
  }

  return {
    videoId: video.id,
    path: upload.path || storagePath,
    token: upload.token,
    uploadUrl: upload.signedUrl,
    uploadComplete: false,
    alreadySubmitted: false,
  };
}

const MYDANCR_TV_VIDEO_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function usableSignedUpload(upload: { token?: unknown; path?: unknown } | null, expectedPath: string): upload is { token: string; path?: string } {
  return typeof upload?.token === "string" && Boolean(upload.token.trim())
    && (upload.path === undefined || upload.path === expectedPath);
}

const MYDANCR_TV_COMPLETED_UPLOAD_STATUSES = new Set([
  "moderating",
  "submitted",
  "approved",
  "rejected",
]);

function assertMatchingMyDancrTvUpload(
  existing: any,
  dancerId: string,
  input: {
    mimeType: string;
    fileSize: number;
    durationSeconds: number;
    width: number;
    height: number;
    edit?: unknown;
  },
  distributionScope: "profile_and_feed" | "feed_only",
) {
  if (input.edit != null || existing.upload_edit != null) {
    if (!input.edit || !existing.upload_edit || existing.dancer_id !== dancerId
      || existing.distribution_scope !== distributionScope
      || JSON.stringify(normalizeVideoUploadEdit(input.edit)) !== JSON.stringify(normalizeVideoUploadEdit(existing.upload_edit))) {
      throw new PublicApiError("CONFLICT", "This video retry does not match the original upload. Remove it and choose the video again.", 409);
    }
    return;
  }
  const durationMatches = Math.abs(Number(existing.duration_seconds) - input.durationSeconds) < 0.05;
  if (
    existing.dancer_id !== dancerId ||
    existing.storage_mime !== input.mimeType ||
    Number(existing.file_size_bytes) !== input.fileSize ||
    !durationMatches ||
    Number(existing.width) !== input.width ||
    Number(existing.height) !== input.height ||
    existing.distribution_scope !== distributionScope
  ) {
    throw new PublicApiError("CONFLICT", "This video retry does not match the original upload. Remove it and choose the video again.", 409);
  }
}

async function myDancrTvUploadObjectExists(admin: AdminClient, video: any) {
  assertMyDancrTvStoragePath(video);
  const lastSlash = String(video.storage_path).lastIndexOf("/");
  const directory = String(video.storage_path).slice(0, lastSlash);
  const filename = String(video.storage_path).slice(lastSlash + 1);
  const { data: objects, error } = await admin.storage
    .from(MYDANCR_TV_BUCKET)
    .list(directory, { search: filename, limit: 10 });
  if (error) throw error;
  if (!Array.isArray(objects)) throw new Error("Video upload storage state could not be confirmed.");
  const object = objects.find((item: any) => item.name === filename);
  if (!object) return false;
  const storedSize = Number(object.metadata?.size || 0);
  const storedMime = String(object.metadata?.mimetype || object.metadata?.contentType || "");
  if (storedSize && storedSize !== Number(video.file_size_bytes)) {
    throw new Error("The uploaded video size could not be verified.");
  }
  if (storedMime && storedMime !== video.storage_mime) {
    throw new Error("The uploaded video type could not be verified.");
  }
  return true;
}

export async function publishPlatformMyDancrTvUpload(
  admin: AdminClient,
  adminId: string,
  videoId: string,
) {
  const { data: video, error } = await admin
    .from("mydancr_tv_videos")
    .select(`id, dancer_id, submitted_by, storage_path, storage_mime, file_size_bytes, duration_seconds, width, height, status, distribution_scope, review_notes, dancer_profiles(stage_name, city, status, verification_status${IDENTITY_PROFILE_FIELDS}, photo_review_status, approved_at, disabled_at, is_public)`)
    .eq("id", videoId)
    .maybeSingle();
  if (error) throw error;
  if (!video) throw new Error("Video upload not found.");
  if (video.status !== "uploading") throw new Error("This platform video has already been published.");
  assertMyDancrTvStoragePath(video);
  if (!isDancerMediaOnboardingEligible(one(video.dancer_profiles))) {
    throw new Error("The dancer profile is not eligible for media onboarding.");
  }
  if (
    !Number.isFinite(Number(video.duration_seconds)) ||
    Number(video.duration_seconds) < 1 ||
    Number(video.duration_seconds) > MYDANCR_TV_MAX_DURATION_SECONDS
  ) {
    throw new Error("Only videos that are 30 seconds or shorter can be published.");
  }

  const lastSlash = video.storage_path.lastIndexOf("/");
  const directory = video.storage_path.slice(0, lastSlash);
  const filename = video.storage_path.slice(lastSlash + 1);
  const { data: objects, error: listError } = await admin.storage
    .from(MYDANCR_TV_BUCKET)
    .list(directory, { search: filename, limit: 10 });
  if (listError) throw listError;
  const object = (objects || []).find((item: any) => item.name === filename);
  if (!object) throw new Error("The video file did not finish uploading. Try again.");
  const storedSize = Number(object.metadata?.size || 0);
  const storedMime = String(object.metadata?.mimetype || object.metadata?.contentType || "");
  if (storedSize && storedSize !== Number(video.file_size_bytes)) {
    throw new Error("The uploaded video size could not be verified.");
  }
  if (storedMime && storedMime !== video.storage_mime) {
    throw new Error("The uploaded video type could not be verified.");
  }

  // Platform imports use the same file checks and private human-review queue as dancer uploads.
  console.info(JSON.stringify({ event: "mydancr_tv.platform_video_submitted", videoId: video.id, adminId }));
  return submitMyDancrTvUpload(admin, video.submitted_by, video.id);
}

export async function submitMyDancrTvUpload(
  admin: AdminClient,
  userId: string,
  videoId: string,
  options: { deferModeration?: boolean } = {},
) {
  const { data: video, error } = await admin
    .from("mydancr_tv_videos")
    .select(`id, dancer_id, submitted_by, storage_path, storage_mime, file_size_bytes, caption, duration_seconds, width, height, status, upload_edit, dancer_profiles(stage_name, city, status, verification_status${IDENTITY_PROFILE_FIELDS}, photo_review_status, approved_at, disabled_at, is_public)`)
    .eq("id", videoId)
    .eq("submitted_by", userId)
    .maybeSingle();
  if (error) throw error;
  if (!video) throw new Error("Video upload not found.");
  if (video.status !== "uploading") {
    if (MYDANCR_TV_COMPLETED_UPLOAD_STATUSES.has(String(video.status))) {
      return { ...video, submissionAlreadyAccepted: true };
    }
    throw new Error("This video has already been submitted.");
  }
  assertMyDancrTvStoragePath(video);

  const lastSlash = video.storage_path.lastIndexOf("/");
  const directory = video.storage_path.slice(0, lastSlash);
  const filename = video.storage_path.slice(lastSlash + 1);
  const { data: objects, error: listError } = await admin.storage
    .from(MYDANCR_TV_BUCKET)
    .list(directory, { search: filename, limit: 10 });
  if (listError) throw listError;
  const object = (objects || []).find((item: any) => item.name === filename);
  if (!object) throw new Error("The video file did not finish uploading. Try again.");
  const storedSize = Number(object.metadata?.size || 0);
  const storedMime = String(object.metadata?.mimetype || object.metadata?.contentType || "");
  if (storedSize && storedSize !== Number(video.file_size_bytes)) {
    throw new Error("The uploaded video size could not be verified.");
  }
  if (storedMime && storedMime !== video.storage_mime) {
    throw new Error("The uploaded video type could not be verified.");
  }

  const deferModeration = options.deferModeration === true;
  const verified = deferModeration ? { durationSeconds: video.duration_seconds, fileSizeBytes: video.file_size_bytes, width: video.width, height: video.height, storagePath: video.storage_path, mimeType: video.storage_mime } : await inspectStoredMyDancrTvVideo(admin, {
    bucket: MYDANCR_TV_BUCKET,
    expectedBytes: Number(video.file_size_bytes),
    maxBytes: MYDANCR_TV_MAX_BYTES,
    maxDurationSeconds: MYDANCR_TV_MAX_DURATION_SECONDS,
    mimeType: video.storage_mime,
    storagePath: video.storage_path,
    edit: video.upload_edit ? normalizeVideoUploadEdit(video.upload_edit) : null,
    fastDownscale: video.upload_edit?.encodingRevision === 2,
    editedStoragePath: `${video.submitted_by}/${video.dancer_id}/${video.id}.mp4`,
  });

  const submittedStoragePath = "storagePath" in verified ? verified.storagePath : video.storage_path;
  const submittedMime = "mimeType" in verified ? verified.mimeType : video.storage_mime;
  const submittedAt = new Date().toISOString();
  const workerId = deferModeration ? null : crypto.randomUUID();
  const { data: moderating, error: updateError } = await admin
    .from("mydancr_tv_videos")
    .update({
      status: "moderating",
      upload_validation_pending: deferModeration,
      storage_path: submittedStoragePath,
      storage_mime: submittedMime,
      submitted_at: submittedAt,
      review_notes: null,
      moderation_decision: null,
      moderation_reason_codes: [],
      moderation_category_scores: {},
      moderation_provider_flagged: false,
      moderation_frame_count: 0,
      moderation_model: null,
      moderation_details: workerId ? { workerId } : {},
      moderation_attempt_count: deferModeration ? 0 : 1,
      // Timestamp deferred work as queued so the existing stale-job cron can
      // recover it if the post-response worker is interrupted before claiming it.
      moderation_started_at: submittedAt,
      moderation_completed_at: null,
      duration_seconds: verified.durationSeconds,
      file_size_bytes: verified.fileSizeBytes,
      width: verified.width,
      height: verified.height,
    })
    .eq("id", video.id)
    .eq("submitted_by", userId)
    .eq("status", "uploading")
    .select(`id, submitted_by, storage_path, storage_mime, caption, duration_seconds, width, height, status, submitted_at, ${VIDEO_WORKER_FIELDS}, dancer_profiles(stage_name, city, status, verification_status${IDENTITY_PROFILE_FIELDS}, photo_review_status, approved_at, disabled_at, is_public)`)
    .single();
  if (updateError) throw updateError;
  assertVideoWorkerClaim(moderating, { ...video, storage_path: submittedStoragePath }, workerId, deferModeration ? 0 : 1, submittedAt);
  if (video.upload_edit && !deferModeration) {
    const { error: cleanupError } = await admin.storage.from(MYDANCR_TV_BUCKET).remove([video.storage_path]);
    if (cleanupError) console.warn(JSON.stringify({ event: "mydancr_tv.crop_source_cleanup_pending", videoId: video.id }));
  }
  console.info(JSON.stringify({
    event: deferModeration
      ? "mydancr_tv.video_moderation_queued"
      : "mydancr_tv.video_moderation_started",
    videoId: video.id,
    userId,
  }));
  if (deferModeration) return moderating;
  return finalizeMyDancrTvAutomatedModeration(admin, moderating);
}

export async function retryMyDancrTvAutomatedModeration(admin: AdminClient, videoId: string) {
  const { data: video, error } = await admin
    .from("mydancr_tv_videos")
    .select(`id, submitted_by, storage_path, storage_mime, caption, duration_seconds, width, height, status, submitted_at, ${VIDEO_WORKER_FIELDS}, dancer_profiles(stage_name, city, status, verification_status${IDENTITY_PROFILE_FIELDS}, photo_review_status, approved_at, disabled_at, is_public)`)
    .eq("id", videoId)
    .eq("status", "moderating")
    .maybeSingle();
  if (error) throw error;
  if (!video) return null;

  const previous = videoWorkerState(video);
  const queued = previous.attempt === 0 && previous.workerId === null;
  if (!queued && (previous.startedAt === null || Date.parse(previous.startedAt) >= Date.now() - VIDEO_WORKER_STALE_AFTER_MS)) return null;
  if (previous.attempt >= 3) {
    // A terminated final attempt cannot write its own failure. Return only the
    // same expired worker to a retryable failure; never publish unchecked media.
    const update = admin.from("mydancr_tv_videos").update({
      status: "submitted",
      moderation_decision: "review",
      moderation_reason_codes: ["video_moderation_attempts_exhausted"],
      moderation_details: { errorCode: "video_moderation_attempts_exhausted" },
      moderation_completed_at: new Date().toISOString(),
      review_notes: "Automatic processing was interrupted. Retry the check or replace the video.",
      reviewed_by: null,
      reviewed_at: null,
      published_at: null,
      expires_at: null,
      venue_featured: false,
    });
    const { data, error: recoveryError } = await matchVideoWorkerSnapshot(update, video, "moderating")
      .select("id, status, submitted_at, moderation_decision, moderation_reason_codes")
      .maybeSingle();
    if (recoveryError) throw recoveryError;
    if (!data) return null;
    return videoWorkerOutcome(data, null, video.id, "submitted");
  }
  const startedAt = new Date().toISOString();
  const workerId = crypto.randomUUID();
  const attempt = previous.attempt + 1;
  const claim = admin
    .from("mydancr_tv_videos")
    .update({
      moderation_attempt_count: attempt,
      moderation_started_at: startedAt,
      moderation_details: { workerId },
    });
  const { data: claimed, error: claimError } = await matchVideoWorkerSnapshot(claim, video, "moderating")
    .select(`id, submitted_by, storage_path, storage_mime, caption, duration_seconds, width, height, status, submitted_at, ${VIDEO_WORKER_FIELDS}, dancer_profiles(stage_name, city, status, verification_status${IDENTITY_PROFILE_FIELDS}, photo_review_status, approved_at, disabled_at, is_public)`)
    .maybeSingle();
  if (claimError) throw claimError;
  if (!claimed) return null;
  assertVideoWorkerClaim(claimed, video, workerId, attempt, startedAt);
  if (queued && previous.startedAt) console.info(JSON.stringify({
    event: "media_processing.stage", media: "video", stage: "queue_wait", videoId: video.id, attempt,
    durationMs: Math.max(0, Date.parse(startedAt) - Date.parse(previous.startedAt)), succeeded: true,
  }));
  return finalizeMyDancrTvAutomatedModeration(admin, claimed);
}

export async function queueOwnMyDancrTvReviewRetry(admin: AdminClient, userId: string, videoId: string) {
  const { data: video, error } = await admin.from("mydancr_tv_videos")
    .select(`id, submitted_by, storage_path, storage_mime, caption, duration_seconds, width, height, status, reviewed_by, reviewed_at, club_reviewed_at, ${VIDEO_WORKER_FIELDS}`)
    .eq("id", videoId).eq("submitted_by", userId).maybeSingle();
  if (error) throw error;
  if (!video) throw new PublicApiError("NOT_FOUND", "Video not found.", 404);
  if (!["submitted", "moderating"].includes(video.status) || video.reviewed_by !== null || video.reviewed_at !== null || video.club_reviewed_at || video.moderation_details?.fileChecksPassed === true) {
    throw new PublicApiError("CONFLICT", "This video is no longer waiting for file preparation. Refresh its status.", 409);
  }
  const previous = videoWorkerState(video);
  const waitMs = video.status === "moderating" ? VIDEO_WORKER_STALE_AFTER_MS : 60_000;
  if (previous.startedAt && Date.parse(previous.startedAt) > Date.now() - waitMs) {
    throw new PublicApiError("CONFLICT", "This video was checked recently or is still processing. Please wait before retrying.", 409);
  }
  const now = new Date().toISOString();
  const update = admin.from("mydancr_tv_videos").update({
    status: "moderating", moderation_attempt_count: 0, moderation_started_at: now,
    moderation_details: {}, moderation_decision: null, moderation_completed_at: null,
    moderation_reason_codes: [], review_notes: "File preparation restarted.",
  });
  const { data: queued, error: claimError } = await matchVideoWorkerSnapshot(update, video, video.status)
    .is("reviewed_by", null).is("reviewed_at", null).is("club_reviewed_at", null)
    .select(`id, submitted_by, storage_path, storage_mime, caption, duration_seconds, width, height, status, ${VIDEO_WORKER_FIELDS}`)
    .maybeSingle();
  if (claimError) throw claimError;
  if (!queued) throw videoWorkerConflict();
  assertVideoWorkerClaim(queued, video, null, 0, now);
  return queued;
}

export async function retrySubmittedMyDancrTvAutomatedModeration(
  admin: AdminClient,
  adminId: string,
  videoId: string,
) {
  const { data: video, error } = await admin
    .from("mydancr_tv_videos")
    .select(`id, submitted_by, storage_path, storage_mime, caption, duration_seconds, width, height, status, moderation_reason_codes, ${VIDEO_WORKER_FIELDS}`)
    .eq("id", videoId)
    .maybeSingle();
  if (error) throw error;
  if (!video) throw new Error("Video not found.");
  if (video.status !== "submitted") {
    throw new Error("This video is no longer waiting for review.");
  }
  const reasonCodes = Array.isArray(video.moderation_reason_codes)
    ? video.moderation_reason_codes.map(String)
    : [];
  if (!reasonCodes.some((reason) => RETRYABLE_VIDEO_MODERATION_REASON_CODES.has(reason))) {
    throw new Error("Only file processing failures can restart file preparation.");
  }

  const previous = videoWorkerState(video);
  const startedAt = new Date().toISOString();
  const workerId = crypto.randomUUID();
  const attempt = previous.attempt + 1;
  if (!Number.isSafeInteger(attempt) || attempt > 2_147_483_647) throw videoWorkerUnavailable();
  const claim = admin
    .from("mydancr_tv_videos")
    .update({
      status: "moderating",
      review_notes: "File preparation restarted by MyDancr staff.",
      reviewed_by: null,
      reviewed_at: null,
      moderation_decision: null,
      moderation_reason_codes: [],
      moderation_category_scores: {},
      moderation_provider_flagged: false,
      moderation_frame_count: 0,
      moderation_model: null,
      moderation_details: { workerId },
      moderation_attempt_count: attempt,
      moderation_started_at: startedAt,
      moderation_completed_at: null,
    });
  const { data: claimed, error: claimError } = await matchVideoWorkerSnapshot(claim, video, "submitted")
    .select(`id, submitted_by, storage_path, storage_mime, caption, duration_seconds, width, height, status, submitted_at, ${VIDEO_WORKER_FIELDS}, dancer_profiles(stage_name, city, status, verification_status${IDENTITY_PROFILE_FIELDS}, photo_review_status, approved_at, disabled_at, is_public)`)
    .maybeSingle();
  if (claimError) throw claimError;
  if (!claimed) throw new Error("This video is no longer waiting for review.");
  assertVideoWorkerClaim(claimed, video, workerId, attempt, startedAt);
  console.info(JSON.stringify({
    event: "mydancr_tv.admin_automated_review_restarted",
    videoId: claimed.id,
    adminId,
  }));
  return finalizeMyDancrTvAutomatedModeration(admin, claimed);
}

/** Run inspection and editing under the same durable lease as moderation. */
async function validateQueuedVideo(admin: AdminClient, video: any, timingContext: MediaTimingContext) {
  if (video.upload_validation_pending !== true) return { video, verifiedEdit: undefined };
  await assertVideoWorkerCurrent(admin, video);
  assertMyDancrTvStoragePath(video);
  const verified = await inspectStoredMyDancrTvVideo(admin, {
    timingContext, bucket: MYDANCR_TV_BUCKET, expectedBytes: Number(video.file_size_bytes), maxBytes: MYDANCR_TV_MAX_BYTES,
    maxDurationSeconds: MYDANCR_TV_MAX_DURATION_SECONDS, mimeType: video.storage_mime, storagePath: video.storage_path,
    edit: video.upload_edit ? normalizeVideoUploadEdit(video.upload_edit) : null,
    fastDownscale: video.upload_edit?.encodingRevision === 2,
    editedStoragePath: `${video.submitted_by}/${video.dancer_id}/${video.id}.mp4`,
  });
  assertServerJobActive();
  const storagePath = "storagePath" in verified ? verified.storagePath : video.storage_path;
  const mimeType = "mimeType" in verified ? verified.mimeType : video.storage_mime;
  const update = admin.from("mydancr_tv_videos").update({
    storage_path: storagePath, storage_mime: mimeType, duration_seconds: verified.durationSeconds,
    file_size_bytes: verified.fileSizeBytes, width: verified.width, height: verified.height, upload_validation_pending: false,
  });
  const { data, error } = await matchVideoWorkerOwner(update, video).eq("upload_validation_pending", true)
    .select(`id, submitted_by, storage_path, storage_mime, caption, duration_seconds, width, height, status, submitted_at, ${VIDEO_WORKER_FIELDS}, dancer_profiles(stage_name, city, status, verification_status${IDENTITY_PROFILE_FIELDS}, photo_review_status, approved_at, disabled_at, is_public)`).maybeSingle();
  if (error) throw error;
  if (!data) throw videoWorkerConflict();
  const state = videoWorkerState(video);
  assertVideoWorkerClaim(data, { ...video, storage_path: storagePath }, state.workerId, state.attempt, state.startedAt!);
  if (data.upload_validation_pending !== false || data.storage_mime !== mimeType || data.file_size_bytes !== verified.fileSizeBytes
    || data.width !== verified.width || data.height !== verified.height || data.duration_seconds !== verified.durationSeconds) throw videoWorkerUnavailable();
  if (storagePath !== video.storage_path) {
    // A committed canonical path survives cleanup failures and worker restarts.
    try {
      const removed = await admin.storage.from(MYDANCR_TV_BUCKET).remove([video.storage_path]);
      if (removed.error) throw removed.error;
    } catch { console.warn(JSON.stringify({ event: "mydancr_tv.crop_source_cleanup_pending", videoId: video.id })); }
  }
  return { video: data, verifiedEdit: "verifiedEdit" in verified ? verified.verifiedEdit : undefined };
}

function videoWorkerUnavailable() {
  return new PublicApiError("UNAVAILABLE", "Video review could not be confirmed. Refresh the video before trying again.", 503);
}

function videoWorkerConflict() {
  return new PublicApiError("CONFLICT", "This video's review changed. Refresh the video before trying again.", 409);
}

function videoWorkerState(video: any) {
  const details = video?.moderation_details;
  const attempt = video?.moderation_attempt_count;
  const startedAt = video?.moderation_started_at;
  const updatedAt = video?.updated_at;
  if (typeof video?.id !== "string" || !video.id || !Number.isSafeInteger(attempt) || attempt < 0
    || typeof updatedAt !== "string" || !Number.isFinite(Date.parse(updatedAt))
    || (startedAt !== null && (typeof startedAt !== "string" || !Number.isFinite(Date.parse(startedAt))))
    || !details || typeof details !== "object" || Array.isArray(details)) throw videoWorkerUnavailable();
  const workerId = details.workerId ?? null;
  if (workerId !== null && (typeof workerId !== "string" || !VIDEO_WORKER_ID_PATTERN.test(workerId))) throw videoWorkerUnavailable();
  return { attempt: attempt as number, startedAt: startedAt as string | null, updatedAt, workerId: workerId as string | null };
}

function assertVideoWorkerInputs(video: any) {
  for (const field of ["submitted_by", "storage_path", "storage_mime", "caption"]) {
    if (typeof video[field] !== "string") throw videoWorkerUnavailable();
  }
  for (const field of ["duration_seconds", "width", "height"]) {
    if (typeof video[field] !== "number" || !Number.isFinite(video[field])) throw videoWorkerUnavailable();
  }
}

/** Compare the selected worker and media inputs in one write. */
function matchVideoWorkerSnapshot(query: any, video: any, status: string) {
  const state = videoWorkerState(video);
  assertVideoWorkerInputs(video);
  // The existing link trigger advances updated_at only for link changes.
  // Compare moderation inputs too; a caption or source change may retain it.
  let matched = query.eq("id", video.id).eq("status", status)
    .eq("updated_at", state.updatedAt).eq("moderation_attempt_count", state.attempt)
    .eq("submitted_by", video.submitted_by).eq("storage_path", video.storage_path)
    .eq("storage_mime", video.storage_mime).eq("caption", video.caption)
    .eq("duration_seconds", video.duration_seconds).eq("width", video.width).eq("height", video.height);
  if (typeof video.upload_validation_pending === "boolean") matched = matched.eq("upload_validation_pending", video.upload_validation_pending);
  matched = state.startedAt === null ? matched.is("moderation_started_at", null) : matched.eq("moderation_started_at", state.startedAt);
  return state.workerId === null ? matched.is("moderation_details->>workerId", null) : matched.eq("moderation_details->>workerId", state.workerId);
}

function matchVideoWorkerOwner(query: any, video: any, status = "moderating") {
  if (!videoWorkerState(video).workerId) throw videoWorkerUnavailable();
  return matchVideoWorkerSnapshot(query, video, status);
}

function assertVideoWorkerClaim(claimed: any, previous: any, workerId: string | null, attempt: number, startedAt: string) {
  const state = videoWorkerState(claimed);
  assertVideoWorkerInputs(claimed);
  if (claimed.id !== previous.id || claimed.submitted_by !== previous.submitted_by
    || claimed.storage_path !== previous.storage_path || claimed.status !== "moderating"
    || state.workerId !== workerId || state.attempt !== attempt
    || state.startedAt === null || Date.parse(state.startedAt) !== Date.parse(startedAt)) throw videoWorkerUnavailable();
}

async function assertVideoWorkerCurrent(admin: AdminClient, video: any, status = "moderating") {
  const { data, error } = await matchVideoWorkerOwner(admin.from("mydancr_tv_videos").select("id"), video, status)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw videoWorkerConflict();
  if (data.id !== video.id) throw videoWorkerUnavailable();
}

function videoWorkerOutcome(data: any, error: unknown, videoId: string, expectedStatus: string) {
  if (error) throw error;
  if (!data) throw videoWorkerConflict();
  if (data.id !== videoId || data.status !== expectedStatus) throw videoWorkerUnavailable();
  return data;
}

async function finalizeMyDancrTvAutomatedModeration(admin: AdminClient, video: any) {
  const processingStarted = Date.now();
  const processingStages: Record<string, number> = {};
  const processingTiming = () => ({ ...processingStages, totalMs: Math.max(0, Date.now() - processingStarted) });
  const timingContext = { videoId: video.id, attempt: video.moderation_attempt_count, stages: processingStages };
  return timeMediaStage("video", "processing_total", () => runWithServerJob(async () => {
  if (!videoWorkerState(video).workerId) throw videoWorkerUnavailable();
  let prepared: Awaited<ReturnType<typeof prepareStoredVideo>> | null = null;
  let preparingPublication = false;
  try {
    const validated = await timeMediaStage("video", "inspection_and_edit", () => validateQueuedVideo(admin, video, timingContext), timingContext);
    video = validated.video;
    await assertVideoWorkerCurrent(admin, video);
    preparingPublication = true;
    prepared = await timeMediaStage("video", "publication_preparation", () => prepareStoredVideo(admin, {
      publicBucket: MYDANCR_TV_BUCKET, storagePath: video.storage_path,
      storageMime: video.storage_mime === "video/webm" ? "video/webm" : "video/mp4",
      width: Number(video.width), height: Number(video.height),
      verifiedEdit: validated.verifiedEdit,
      alreadyMobileOptimized: Boolean(video.upload_edit && video.upload_validation_pending === false),
      timingContext,
    }), timingContext);
  } catch (error) {
    assertServerJobActive();
    const completedAt = new Date().toISOString();
    const errorCode = preparingPublication ? "public_watermark_processing_failed" : videoModerationErrorCode(error);
    console.error(JSON.stringify({
      event: "mydancr_tv.file_preparation_failed",
      videoId: video.id,
      errorCode,
      ...safeErrorMetadata(error),
    }));
    const update = admin
      .from("mydancr_tv_videos")
      .update({
        status: "submitted",
        moderation_decision: "review",
        moderation_reason_codes: [errorCode],
        moderation_provider_flagged: false,
        moderation_details: { errorCode, processingTiming: processingTiming() },
        moderation_completed_at: completedAt,
        review_notes: mediaReviewExplanation("video", "moderation_error", { reasonCodes: [errorCode] }),
      });
    const { data, error: updateError } = await matchVideoWorkerOwner(update, video)
      .select("id, status, submitted_at, moderation_decision, moderation_reason_codes")
      .maybeSingle();
    return videoWorkerOutcome(data, updateError, video.id, "submitted");
  }

  assertServerJobActive();
  const decision = "review" as const;
  const reasonCodes = ["human_review_required"];
  const completedAt = new Date().toISOString();
  // Prepared files remain private: only human approval changes publication status.
  const update = {
    moderation_decision: decision,
    moderation_reason_codes: reasonCodes,
    moderation_category_scores: {},
    moderation_provider_flagged: false,
    moderation_frame_count: 0,
    moderation_model: "human-review-v1",
    moderation_details: {
      fileChecksPassed: true,
      processingTiming: processingTiming(),
      ...(prepared ? {
        ...prepared,
        preparedPublication: { storagePath: video.storage_path, storageMime: video.storage_mime,
          width: video.width, height: video.height },
      } : {}),
    },
    moderation_completed_at: completedAt,
    status: "submitted",
    review_notes: "Waiting for club review, then MyDancr approval.",
    reviewed_by: null,
    reviewed_at: null,
    published_at: null,
    expires_at: null,
    venue_featured: false,
  };
  assertServerJobActive();
  const query = admin
    .from("mydancr_tv_videos")
    .update(update);
  const { data, error } = await matchVideoWorkerOwner(query, video)
    .select("id, status, submitted_at, reviewed_at, published_at, moderation_decision, moderation_reason_codes")
    .maybeSingle();
  const completed = videoWorkerOutcome(data, error, video.id, update.status);
  console.info(JSON.stringify({
    event: "mydancr_tv.file_preparation_persisted",
    videoId: video.id,
    decision,
    status: completed.status,
    frameCount: 0,
    reasonCodes,
  }));
  return completed;
  }, VIDEO_PROCESSING_JOB_TIMEOUT_MS).catch(async error => {
    if (!(error instanceof ServerJobTimeoutError)) throw error;
    // The video job has ended, but its route reserves time to save a retryable
    // result. Match the worker lease so late work cannot overwrite a newer review.
    assertServerJobActive();
    const errorCode = "video_moderation_timeout";
    const update = admin.from("mydancr_tv_videos").update({
      status: "submitted", moderation_decision: "review",
      moderation_reason_codes: [errorCode], moderation_details: { errorCode, processingTiming: processingTiming() },
      moderation_completed_at: new Date().toISOString(),
      review_notes: mediaReviewExplanation("video", "moderation_error", { reasonCodes: [errorCode] }),
    });
    const { data, error: updateError } = await matchVideoWorkerOwner(update, video)
      .select("id, status, submitted_at, moderation_decision, moderation_reason_codes").maybeSingle();
    return videoWorkerOutcome(data, updateError, video.id, "submitted");
  }), timingContext);
}

function myDancrTvExpiry() {
  return new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString();
}

function videoModerationReviewNotes(
  decision: "review" | "rejected",
  reasonCodes: string[],
) {
  return mediaReviewExplanation("video", decision, { reasonCodes });
}

function videoModerationErrorCode(error: unknown) {
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  if (message.includes("openai_api_key")) return "video_moderation_not_configured";
  if (message.includes("timed out")) return "video_moderation_timeout";
  if (message.includes("decode") || message.includes("ffmpeg")) return "video_decode_failed";
  if (message.includes("incomplete")) return "video_moderation_incomplete";
  return "video_moderation_provider_error";
}

const RETRYABLE_VIDEO_MODERATION_REASON_CODES = new Set([
  "video_moderation_attempts_exhausted",
  "video_moderation_not_configured",
  "video_moderation_timeout",
  "video_decode_failed",
  "video_moderation_incomplete",
  "video_moderation_provider_error",
  "public_watermark_processing_failed",
]);

export async function hideOwnMyDancrTvVideo(admin: AdminClient, userId: string, videoId: string, rejectedOnly = false) {
  const { data: video, error } = await admin
    .from("mydancr_tv_videos")
    .select("id, dancer_id, submitted_by, storage_path, storage_mime, status, updated_at, moderation_details, upload_edit")
    .eq("id", videoId)
    .eq("submitted_by", userId)
    .maybeSingle();
  if (error) throw error;
  if (!video) throw new Error("Video not found.");
  // Hidden is an already completed removal whose file cleanup may need retrying.
  if (rejectedOnly && video.status !== "rejected" && video.status !== "hidden") {
    throw new Error("This video is no longer rejected. Refresh your videos.");
  }
  if (video.id !== videoId || video.submitted_by !== userId
    || typeof video.dancer_id !== "string" || !MYDANCR_TV_VIDEO_ID_PATTERN.test(video.dancer_id)
    || typeof video.updated_at !== "string" || !Number.isFinite(Date.parse(video.updated_at))) {
    throw new Error("The video removal could not be confirmed.");
  }
  assertMyDancrTvStoragePath(video);
  const { data, error: updateError } = await admin
    .from("mydancr_tv_videos")
    .update({ status: "hidden", venue_featured: false })
    .eq("id", videoId)
    .eq("submitted_by", userId)
    .eq("dancer_id", video.dancer_id)
    .eq("storage_path", video.storage_path)
    .eq("storage_mime", video.storage_mime)
    .eq("status", video.status)
    .eq("updated_at", video.updated_at)
    .select("id, status, dancer_id, submitted_by, storage_path, storage_mime, venue_featured")
    .single();
  if (updateError) throw updateError;
  if (!data || Array.isArray(data) || data.id !== videoId || data.status !== "hidden"
    || data.submitted_by !== userId || data.dancer_id !== video.dancer_id
    || data.storage_path !== video.storage_path || data.storage_mime !== video.storage_mime
    || data.venue_featured !== false) {
    throw new Error("The video removal could not be confirmed.");
  }
  // Retain hidden metadata on cleanup failure; it is the receipt/path for an explicit retry.
  const adaptive = parseAdaptiveVideoManifest(video.moderation_details?.adaptiveStreaming);
  for (const [bucket, path] of [
    [MYDANCR_TV_BUCKET, video.storage_path],
    ...(video.upload_edit ? [[MYDANCR_TV_BUCKET, videoUploadSourcePath(video, normalizeVideoUploadEdit(video.upload_edit))], [MYDANCR_TV_BUCKET, `${video.submitted_by}/${video.dancer_id}/${video.id}.mp4`]] : []),
    [MYDANCR_TV_POSTER_BUCKET, myDancrTvPosterStoragePath(video.storage_path)],
    [MYDANCR_TV_BUCKET, archivedOriginalStoragePath(MYDANCR_TV_BUCKET, video.storage_path)],
    [MYDANCR_TV_BUCKET, mobileVideoStoragePath(video.storage_path)],
    ...(adaptive ? adaptive.renditions.map(row => [MYDANCR_TV_BUCKET, adaptiveVideoPath(video.storage_path, adaptive, row.name)]) : []),
  ]) {
    const { data: removed, error: removeError } = await admin.storage.from(bucket).remove([path]);
    if (removeError) throw removeError;
    // An empty array is the storage API's successful idempotent response for an absent object.
    if (!Array.isArray(removed) || removed.some((object: any) => !object || object.name !== path)) {
      throw new Error("The video is hidden, but file cleanup could not be confirmed. Retry the removal.");
    }
  }
  console.info(JSON.stringify({ event: "mydancr_tv.video_hidden", videoId }));
  return { id: data.id, status: data.status };
}

function assertMyDancrTvStoragePath(video: any) {
  const extension = video.storage_mime === "video/webm"
    ? "webm"
    : video.storage_mime === "video/quicktime"
      ? "mov"
      : video.storage_mime === "video/mp4"
        ? "mp4"
        : "";
  const expectedPath = extension
    ? `${video.submitted_by}/${video.dancer_id}/${video.id}.${extension}`
    : "";
  const sourcePath = video.upload_edit ? videoUploadSourcePath(video, normalizeVideoUploadEdit(video.upload_edit)) : null;
  if (!expectedPath || (video.storage_path !== expectedPath && video.storage_path !== sourcePath)) {
    throw new Error("The video storage path could not be verified.");
  }
}

export async function getAdminMyDancrTvVideos(admin: AdminClient, status = "submitted") {
  const allowedStatuses = new Set(["submitted", "approved", "rejected", "hidden", "all"]);
  const normalized = allowedStatuses.has(status) ? status : "submitted";
  let query = admin
    .from("mydancr_tv_videos")
    .select("id, updated_at, club_reviewed_at, caption, storage_path, duration_seconds, width, height, status, distribution_scope, review_notes, moderation_decision, moderation_reason_codes, moderation_category_scores, moderation_provider_flagged, moderation_frame_count, moderation_model, moderation_details, moderation_attempt_count, moderation_started_at, moderation_completed_at, submitted_at, reviewed_at, published_at, expires_at, created_at, dancer_profiles(id, stage_name, slug, city, status, is_public)")
    .order("submitted_at", { ascending: true, nullsFirst: false })
    .limit(100);
  if (normalized !== "all") query = query.eq("status", normalized);
  if (normalized === "submitted") query = query.not("club_reviewed_at", "is", null);
  const { data, error } = await query;
  if (error) throw error;

  const signedByPath = await signManagedVideoUrls(admin, data || []);
  return (data || []).map((video: any) =>
    mapManagedVideo(admin, video, signedByPath.get(video.id) || "", emptyMetrics()),
  );
}

export async function prepareVideoForBatch(admin: AdminClient, video: any) {
  const ready = video.moderation_details?.preparedPublication;
  if (ready?.storagePath === video.storage_path && ready?.storageMime === video.storage_mime
    && ready?.width === video.width && ready?.height === video.height
    && video.moderation_details?.posterStoragePath === myDancrTvPosterStoragePath(video.storage_path)) return;
  const media = await prepareStoredVideo(admin, { publicBucket: MYDANCR_TV_BUCKET, storagePath: video.storage_path,
    storageMime: video.storage_mime === "video/webm" ? "video/webm" : "video/mp4", width: Number(video.width), height: Number(video.height) });
  const { data, error } = await admin.from("mydancr_tv_videos").update({ moderation_details: {
    ...video.moderation_details, ...media, preparedPublication: { storagePath: video.storage_path,
      storageMime: video.storage_mime, width: video.width, height: video.height },
  } }).eq("id", video.id).eq("status", "submitted").eq("updated_at", video.updated_at).select("id").maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("This video changed. Refresh the batch before submitting.");
}

export async function reviewMyDancrTvVideo(
  admin: AdminClient,
  adminId: string,
  videoId: string,
  decision: "approved" | "rejected",
  notes: string,
  expectedVersion?: string,
) {
  return runWithServerJob(async () => {
  const { data: video, error } = await admin
    .from("mydancr_tv_videos")
    .select(`id, updated_at, status, submitted_by, club_reviewed_at, club_reviewed_by, storage_path, storage_mime, duration_seconds, width, height, moderation_details, upload_validation_pending, dancer_profiles(stage_name, city, status, verification_status${IDENTITY_PROFILE_FIELDS}, photo_review_status, approved_at, disabled_at, is_public)`)
    .eq("id", videoId)
    .maybeSingle();
  if (error) throw error;
  if (!video) throw new Error("Video not found.");
  if (expectedVersion && video.updated_at !== expectedVersion) throw new Error("This video changed. Refresh the queue before reviewing it.");
  if (video.status !== "submitted") throw new Error("This video is no longer waiting for review.");

  if (decision === "approved" && !video.club_reviewed_at) throw new PublicApiError("CONFLICT", "Club approval is required before MyDancr final approval.", 409);
  if (decision === "approved" && (video.upload_validation_pending || video.moderation_details?.fileChecksPassed !== true)) throw new Error("Finish file preparation before approving this video.");
  if (decision === "approved" && !isDancerMediaOnboardingEligible(one(video.dancer_profiles))) {
    throw new Error("The dancer profile is not eligible for media onboarding.");
  }
  if (decision === "approved" && Number(video.duration_seconds) > MYDANCR_TV_MAX_DURATION_SECONDS) {
    throw new Error("Only videos that are 30 seconds or shorter can be approved.");
  }
  let posterStoragePath: string | null = null;
  let mobilePlayback: MobileVideoPlayback | null = null;
  if (decision === "approved") {
    const ready = video.moderation_details?.preparedPublication;
    const alreadyPrepared = ready?.storagePath === video.storage_path && ready?.storageMime === video.storage_mime
      && ready?.width === video.width && ready?.height === video.height
      && video.moderation_details?.posterStoragePath === myDancrTvPosterStoragePath(video.storage_path);
    // Legacy queue entries are prepared once; new entries publish without encoding.
    const media = alreadyPrepared ? video.moderation_details : await prepareStoredVideo(admin, {
      publicBucket: MYDANCR_TV_BUCKET,
      storagePath: video.storage_path,
      storageMime: video.storage_mime === "video/webm" ? "video/webm" : "video/mp4",
      width: Number(video.width),
      height: Number(video.height),
    });
    posterStoragePath = media.posterStoragePath;
    mobilePlayback = media.mobilePlayback;
  }

  const reviewedAt = new Date().toISOString();
  const expiresAt = myDancrTvExpiry();
  const update = decision === "approved"
    ? {
        status: "approved",
        review_notes: notes.trim() || null,
        reviewed_by: adminId,
        reviewed_at: reviewedAt,
        published_at: reviewedAt,
        expires_at: expiresAt,
        moderation_details: {
          ...(video.moderation_details || {}),
          posterStoragePath,
          mobilePlayback,
        },
      }
    : {
        status: "rejected",
        review_notes: notes.trim() || null,
        reviewed_by: adminId,
        reviewed_at: reviewedAt,
        published_at: null,
        expires_at: null,
        venue_featured: false,
      };

  assertServerJobActive();
  const { data: updated, error: updateError } = await admin
    .from("mydancr_tv_videos")
    .update(update)
    .eq("id", videoId)
    .eq("status", "submitted")
    .eq("updated_at", video.updated_at)
    .select("id, status, review_notes, reviewed_at, published_at, expires_at")
    .single();
  if (updateError) throw updateError;

  console.info(JSON.stringify({ event: "mydancr_tv.human_decision", videoId, decision, adminId }));
  return updated;
  }, VIDEO_PROCESSING_JOB_TIMEOUT_MS);
}

export async function getVenueMyDancrTvVideos(admin: AdminClient, ownerUserId: string) {
  const access = await requireVenueAccess(admin, ownerUserId, "view_dashboard");
  const { data: venue, error: venueError } = await admin
    .from("venues")
    .select("id, name, slug, city")
    .eq("id", access.venueId)
    .maybeSingle();
  if (venueError) throw venueError;
  if (!venue) throw new Error("Club profile required.");

  const videos = await getPublicMyDancrTvFeed(admin, {
    city: venue.city,
    venueId: venue.id,
    limit: 24,
  });
  const ids = videos.map((video) => video.id);
  const metrics = await getVideoMetrics(admin, ids);

  return {
    venue,
    videos: videos.map((video) => ({
      id: video.id,
      videoUrl: video.videoUrl,
      posterUrl: video.posterUrl || null,
      status: "approved",
      dancer: video.dancer,
      shift: video.shift,
      metrics: metrics[video.id] || emptyMetrics(),
    })),
  };
}

export async function recordMyDancrTvEvent(
  admin: AdminClient,
  input: {
    videoId: string;
    viewerId?: string | null;
    sessionId: string;
    eventType: string;
    source: string;
  },
) {
  if (!MYDANCR_TV_EVENT_TYPES.has(input.eventType)) throw new Error("Invalid MyDancr TV event.");
  if (!MYDANCR_TV_EVENT_SOURCES.has(input.source)) throw new Error("Invalid MyDancr TV source.");
  if (input.sessionId.length < 8 || input.sessionId.length > 120) throw new Error("Invalid viewer session.");

  const { data: video, error: videoError } = await admin
    .from("mydancr_tv_videos")
    .select(`id, status, published_at, expires_at, dancer_profiles(status, verification_status${IDENTITY_PROFILE_FIELDS}, photo_review_status, approved_at, disabled_at, is_public)`)
    .eq("id", input.videoId)
    .maybeSingle();
  if (videoError) throw videoError;
  if (
    !video ||
    video.status !== "approved" ||
    !video.published_at ||
    (video.expires_at && new Date(video.expires_at).getTime() <= Date.now()) ||
    !isPublicDancerProfileEligible(one(video.dancer_profiles))
  ) {
    throw new Error("This MyDancr TV video is not available.");
  }

  const { data, error } = await admin
    .from("mydancr_tv_events")
    .upsert(
      {
        video_id: input.videoId,
        viewer_id: input.viewerId || null,
        session_id: input.sessionId,
        event_type: input.eventType,
        source: input.source,
        occurred_on: new Date().toISOString().slice(0, 10),
        occurred_at: new Date().toISOString(),
      },
      { onConflict: "video_id,event_type,session_id,occurred_on", ignoreDuplicates: true },
    )
    .select("id")
    .maybeSingle();
  if (error) throw error;
  return { recorded: Boolean(data?.id) };
}

async function getVideoMetrics(admin: AdminClient, videoIds: string[]) {
  return getManagedVideoMetricCounts(admin, videoIds, MYDANCR_TV_EVENT_TYPES);
}

function mapManagedVideo(
  admin: AdminClient,
  video: any,
  videoUrl: string,
  metrics: Record<string, number>,
) {
  const dancer = one(video.dancer_profiles);
  const posterStoragePath = normalizedVideoPosterStoragePath(video);
  return {
    id: video.id,
    isPinned: video.is_pinned === true,
    caption: video.caption,
    videoUrl,
    posterUrl: videoUrl && posterStoragePath
      ? dancerVideoDeliveryUrl(video.id, true, true)
      : null,
    durationSeconds: Number(video.duration_seconds || 0),
    width: Number(video.width || 0),
    height: Number(video.height || 0),
    status: video.status,
    updatedAt: video.updated_at,
    clubReviewedAt: video.club_reviewed_at || null,
    distributionScope: video.distribution_scope === "feed_only" ? "feed_only" : "profile_and_feed",
    reviewNotes: video.review_notes || null,
    moderationDecision: video.moderation_decision || null,
    moderationReasonCodes: Array.isArray(video.moderation_reason_codes) ? video.moderation_reason_codes : [],
    moderationCategoryScores: video.moderation_category_scores || {},
    moderationProviderFlagged: video.moderation_provider_flagged === true,
    moderationFrameCount: Number(video.moderation_frame_count || 0),
    moderationModel: video.moderation_model || null,
    moderationDetails: video.moderation_details || {},
    uploadValidationPending: video.upload_validation_pending === true,
    moderationAttemptCount: Number(video.moderation_attempt_count || 0),
    moderationStartedAt: video.moderation_started_at || null,
    moderationCompletedAt: video.moderation_completed_at || null,
    submittedAt: video.submitted_at || null,
    reviewedAt: video.reviewed_at || null,
    publishedAt: video.published_at || null,
    expiresAt: video.expires_at || null,
    createdAt: video.created_at,
    dancer: dancer
      ? { id: dancer.id, stageName: dancer.stage_name, slug: dancer.slug, city: dancer.city }
      : null,
    metrics,
  };
}

function emptyMetrics() {
  return {
    impression: 0,
    engaged_view: 0,
    completed: 0,
    profile_click: 0,
    venue_click: 0,
    shift_click: 0,
    follow: 0,
    going: 0,
    reminder: 0,
    applause: 0,
    share: 0,
    report: 0,
  };
}

function one<T>(value: T | T[] | null | undefined): T | null {
  return Array.isArray(value) ? value[0] || null : value || null;
}

function isDancerMediaOnboardingEligible(profile: any) {
  if (!profile || profile.disabled_at) return false;
  const status = String(profile.status || "").toLowerCase();
  if (status === "rejected" || status === "disabled") return false;
  // Media can be uploaded and reviewed while profile details are still a draft.
  // Public visibility is enforced separately by the profile publication checks.
  return true;
}
