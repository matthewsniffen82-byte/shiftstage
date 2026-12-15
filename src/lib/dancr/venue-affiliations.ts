import "server-only";

import { createHash, createHmac, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireVenueAccess } from "./venue-access";
import { deliverNotificationRows } from "./notification-delivery";
import { parseResponsiveImageManifest, responsivePublicImage } from "./responsive-image";
import { safeErrorMetadata } from "../security/safe-error-metadata";
import { venueRosterMembers } from "./internal-roster";
import { mainPhotoPreviews, rejectedClubPhotoKeys } from "./media-review-main-photo";
import { venueRosterPhotoSources } from "./venue-roster-photos";
import { internalAvatarPath } from "./internal-main-photo";

type DancrClient = SupabaseClient;

const TOKEN_TTL_MS = 10 * 60 * 1000;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const DANCER_PHOTO_BUCKET = "dancer-photos";

export class VenueAffiliationUserError extends Error {}

export function venueAffiliationRequestIp(request: Request) {
  return request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim()
    || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
    || request.headers.get("x-real-ip")?.trim()
    || "unknown";
}

export function hashVenueAffiliationRequestIp(requestIp: string) {
  const secret = process.env.DANCR_IP_HASH_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new Error("Club verification IP hashing is not configured.");
  return createHmac("sha256", secret).update(requestIp || "unknown").digest("hex");
}

export async function getDancerVenueVerificationState(
  client: DancrClient,
  userId: string,
) {
  const dancer = await requireVenueApprovalCandidate(client, userId);
  const dancerCity = String(dancer.city).trim();
  const [{ data: venues, error: venuesError }, { data: affiliations, error: affiliationsError }] = await Promise.all([
    (client as any)
      .from("venues")
      .select("id, slug, name, city, state, owner_user_id")
      .eq("is_active", true)
      .eq("city", dancerCity)
      .order("name", { ascending: true }),
    (client as any)
      .from("venue_dancer_affiliations")
      .select(AFFILIATION_COLUMNS)
      .eq("dancer_id", dancer.id)
      .order("updated_at", { ascending: false }),
  ]);
  if (venuesError) throw venuesError;
  if (affiliationsError) throw affiliationsError;

  const venueRows = venues || [];
  const ownerUserIds = Array.from(new Set(
    venueRows.map((venue: any) => String(venue.owner_user_id || "")).filter(Boolean),
  ));
  const readyOwnerUserIds = new Set<string>();
  if (ownerUserIds.length) {
    const { data: readyManagers, error: readyManagersError } = await (client as any)
      .from("app_users")
      .select("id")
      .in("id", ownerUserIds)
      .eq("role", "venue")
      .eq("account_state", "active");
    if (readyManagersError) throw readyManagersError;
    (readyManagers || []).forEach((manager: any) => readyOwnerUserIds.add(String(manager.id)));
  }

  const verificationVenues = venueRows.map((venue: any) => ({
    ...mapVenue(venue),
    managerReady: readyOwnerUserIds.has(String(venue.owner_user_id || "")),
  }));

  console.info("DANCER_VENUE_VERIFICATION_OPTIONS_LOADED", {
    dancerId: dancer.id,
    city: dancerCity,
    venueCount: verificationVenues.length,
    managerReadyCount: verificationVenues.filter((venue: any) => venue.managerReady).length,
  });

  return {
    dancer: {
      id: dancer.id,
      stageName: dancer.stage_name,
      city: dancerCity,
      onboardingRequired: dancer.status !== "approved" || dancer.verification_status !== "approved",
      profileLive: dancer.verification_status === "approved"
        && dancer.status === "approved"
        && dancer.is_public === true
        && dancer.disabled_at === null,
    },
    venues: verificationVenues,
    affiliations: (affiliations || []).map((row: any) => mapAffiliation(client, row)),
  };
}

export async function issueDancerVenueVerification(
  client: DancrClient,
  input: {
    userId: string;
    venueId: string;
    requestIpHash: string;
  },
) {
  const dancer = await requireVenueApprovalCandidate(client, input.userId);
  const dancerCity = String(dancer.city).trim();
  const venueId = requiredUuid(input.venueId, "Choose a club to verify.");
  const { data: venue, error: venueError } = await (client as any)
    .from("venues")
    .select("id, slug, name, city, state, owner_user_id")
    .eq("id", venueId)
    .eq("city", dancerCity)
    .eq("is_active", true)
    .maybeSingle();
  if (venueError) throw venueError;
  if (!venue) {
    throw new VenueAffiliationUserError(`Choose an active club in ${dancerCity}.`);
  }
  if (!venue.owner_user_id) {
    throw new VenueAffiliationUserError(`${venue.name}'s club manager account is not activated yet.`);
  }
  const { data: readyManager, error: readyManagerError } = await (client as any)
    .from("app_users")
    .select("id")
    .eq("id", venue.owner_user_id)
    .eq("role", "venue")
    .eq("account_state", "active")
    .maybeSingle();
  if (readyManagerError) throw readyManagerError;
  if (!readyManager) {
    throw new VenueAffiliationUserError(`${venue.name}'s club manager account is not activated yet.`);
  }

  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + TOKEN_TTL_MS).toISOString();
  const { data, error } = await (client as any).rpc("issue_dancer_venue_verification_token", {
    p_dancer_id: dancer.id,
    p_user_id: input.userId,
    p_venue_id: venueId,
    p_token_digest: hashVenueAffiliationToken(token),
    p_request_ip_hash: input.requestIpHash,
    p_expires_at: expiresAt,
  });
  if (error) throw toVenueAffiliationError(error);

  console.info("DANCER_VENUE_VERIFICATION_ISSUED", {
    tokenId: data?.id || null,
    dancerId: dancer.id,
    venueId,
    expiresAt,
  });
  return {
    tokenId: String(data.id),
    token,
    expiresAt,
    venue: mapVenue(venue),
  };
}

export async function rotateDancerVenueVerification(
  client: DancrClient,
  input: {
    userId: string;
    venueId: string;
    tokenId: string;
    currentToken: string;
    requestIpHash: string;
  },
) {
  const dancer = await requireVenueApprovalCandidate(client, input.userId);
  const venueId = requiredUuid(input.venueId, "Choose a club to verify.");
  const tokenId = requiredUuid(input.tokenId, "This dancer verification link is invalid or expired.");
  const currentDigest = hashVenueAffiliationToken(input.currentToken);
  const { data: current, error: currentError } = await (client as any)
    .from("venue_dancer_verification_tokens")
    .select(`
      id,
      venue_id,
      dancer_id,
      created_by_user_id,
      token_digest,
      used_at,
      revoked_at,
      venues!inner(id, slug, name, city, state, owner_user_id, is_active)
    `)
    .eq("id", tokenId)
    .eq("venue_id", venueId)
    .eq("dancer_id", dancer.id)
    .eq("created_by_user_id", input.userId)
    .eq("token_digest", currentDigest)
    .is("used_at", null)
    .is("revoked_at", null)
    .maybeSingle();
  if (currentError) throw currentError;

  const venue = Array.isArray(current?.venues) ? current.venues[0] : current?.venues;
  if (!current || !venue || venue.is_active === false || !venue.owner_user_id) {
    throw new VenueAffiliationUserError("This dancer verification link is invalid or expired.");
  }
  const { data: owner, error: ownerError } = await (client as any)
    .from("app_users")
    .select("id, role, account_state")
    .eq("id", venue.owner_user_id)
    .maybeSingle();
  if (ownerError) throw ownerError;
  if (!owner || owner.role !== "venue" || owner.account_state !== "active") {
    throw new VenueAffiliationUserError("This club does not have a verified manager yet.");
  }

  const token = randomBytes(32).toString("base64url");
  const tokenDigest = hashVenueAffiliationToken(token);
  const createdAt = new Date().toISOString();
  const expiresAt = new Date(Date.now() + TOKEN_TTL_MS).toISOString();
  const { data: rotated, error: rotateError } = await (client as any)
    .from("venue_dancer_verification_tokens")
    .update({
      token_digest: tokenDigest,
      request_ip_hash: input.requestIpHash,
      created_at: createdAt,
      expires_at: expiresAt,
    })
    .eq("id", tokenId)
    .eq("token_digest", currentDigest)
    .is("used_at", null)
    .is("revoked_at", null)
    .select("id")
    .maybeSingle();
  if (rotateError) throw rotateError;
  if (!rotated) {
    throw new VenueAffiliationUserError("This dancer verification link is invalid or expired.");
  }

  const { error: eventError } = await (client as any)
    .from("venue_dancer_affiliation_events")
    .insert({
      venue_id: venueId,
      dancer_id: dancer.id,
      actor_user_id: input.userId,
      event_type: "token_issued",
      event_payload: {
        tokenId,
        expiresAt,
        rotated: true,
      },
    });
  if (eventError) {
    console.warn("DANCER_VENUE_VERIFICATION_ROTATION_AUDIT_FAILED", {
      tokenId,
      dancerId: dancer.id,
      venueId,
      ...safeErrorMetadata(eventError),
    });
  }

  console.info("DANCER_VENUE_VERIFICATION_ROTATED", {
    tokenId,
    dancerId: dancer.id,
    venueId,
    expiresAt,
  });
  return {
    tokenId,
    token,
    expiresAt,
    venue: mapVenue(venue),
  };
}

export async function getVenueDancerVerificationState(
  client: DancrClient,
  managerUserId: string,
  rawToken?: string | null,
) {
  const { venue, access } = await requireManagedVenue(client, managerUserId);
  // Read every affiliation using a stable cursor; Supabase otherwise caps a roster at 1,000 rows.
  const affiliations: any[] = [];
  let afterId: string | null = null;
  while (true) {
    let query = (client as any)
      .from("venue_dancer_affiliations")
      .select(AFFILIATION_COLUMNS)
      .eq("venue_id", venue.id)
      .order("id", { ascending: true })
      .limit(500);
    if (afterId) query = query.gt("id", afterId);
    const { data, error } = await query;
    if (error) throw error;
    const page = data || [];
    affiliations.push(...page);
    if (page.length < 500) break;
    afterId = String(page[page.length - 1].id);
  }
  affiliations.sort((a, b) => String(b.updated_at || "").localeCompare(String(a.updated_at || "")));
  const members = new Map((await venueRosterMembers(client, String(venue.id))).map(member => [member.id, member]));
  const avatarOwners = affiliations.filter((row: any) => {
    const dancer = Array.isArray(row.dancer_profiles) ? row.dancer_profiles[0] : row.dancer_profiles;
    return dancer?.avatar_storage_path;
  }).map((row: any) => row.dancer_id);
  let rejectedPhotos: Set<string> | null = null;
  try {
    rejectedPhotos = await rejectedClubPhotoKeys(client, String(venue.id), avatarOwners);
  } catch (error) {
    console.warn("VENUE_ROSTER_AVATARS_UNAVAILABLE", safeErrorMetadata(error));
  }
  const roster = affiliations.map((row: any) => {
    const member = members.get(String(row.dancer_id));
    return { ...mapAffiliation(client, row, rejectedPhotos), canViewProfile: Boolean(member),
      workingUntil: member?.working_until || null, internalVisible: member?.internal_visible === true,
      externalVisible: member?.external_visible === true };
  });

  const activeDancers = roster.filter(row => row.status === "active" && !row.revokedAt && row.dancer?.id);
  const mainPhotos = await venueRosterPhotoSources(client, String(venue.id), activeDancers.map(row => String(row.dancer!.id)));
  for (const row of activeDancers) {
    row.dancer = { ...row.dancer!, mainPhotoUrl: mainPhotos.get(String(row.dancer!.id))?.url || null };
  }

  // Active, unrevoked affiliations are also in this club's media review scope.
  // Only reviewers may see a private main-photo preview before avatar publication.
  if (access.permissions.includes("manage_roster")) {
    const missingPhotos = roster.filter(row => row.status === "active" && !row.revokedAt
      && row.dancer?.id && !row.dancer.mainPhotoUrl && !row.dancer.avatarUrl);
    for (let offset = 0; offset < missingPhotos.length; offset += 24) {
      const batch = missingPhotos.slice(offset, offset + 24);
      try {
        const previews = await mainPhotoPreviews(client, batch.map(row => String(row.dancer!.id)), String(venue.id));
        for (const row of batch) {
          const preview = previews.get(String(row.dancer!.id));
          if (preview) row.dancer = { ...row.dancer!, mainPhotoUrl: preview };
        }
      } catch (error) {
        console.warn("VENUE_ROSTER_PHOTO_PREVIEWS_UNAVAILABLE", safeErrorMetadata(error));
      }
    }
  }

  return {
    venue: mapVenue(venue),
    affiliations: roster.map((row, index) => {
      if (!row.canViewProfile || row.status !== "active" || row.revokedAt || !row.dancer) return row;
      const main = mainPhotos.get(String(row.dancer.id));
      const source = affiliations[index].dancer_profiles;
      const identity = Array.isArray(source) ? source[0] : source;
      if (!main || !identity) return row;
      const path = internalAvatarPath(main.photo, identity);
      const framing = parseResponsiveImageManifest(path);
      return { ...row, profileAvatar: {
        useMainPhoto: path === main.photo.storage_path,
        focalX: framing?.focalX ?? 50, focalY: framing?.focalY ?? 50,
      } };
    }),
    verification: rawToken
      ? await previewDancerVenueVerification(client, managerUserId, rawToken, venue.id)
      : null,
  };
}

export async function approveDancerVenueVerification(
  client: DancrClient,
  input: { managerUserId: string; token: string },
) {
  const digest = hashVenueAffiliationToken(input.token);
  const { data, error } = await (client as any).rpc("approve_dancer_venue_affiliation", {
    p_token_digest: digest,
    p_manager_user_id: input.managerUserId,
  });
  if (error) throw toVenueAffiliationError(error);

  const profileActivated = data.profileActivated === true;
  const notification = {
    id: venueAffiliationApprovalNotificationId(String(data.id), String(data.approvedAt)),
    recipient_id: String(data.dancerUserId),
    notification_type: "venue_affiliation_status" as const,
    channel: "in_app" as const,
    title: "Club affiliation approved",
    body: profileActivated
      ? `${String(data.venueName)} approved your club affiliation. Your profile is now live and you can check in there for Working Now.`
      : `${String(data.venueName)} approved your club affiliation. You can now check in there for Working Now and Club Deal attribution.`,
    payload: {
      affiliationId: data.id,
      venueId: data.venueId,
      venueSlug: data.venueSlug,
      status: "active",
    },
    sent_at: new Date().toISOString(),
  };
  await persistVenueAffiliationApprovalNotification(client, notification);
  await deliverNotificationRows(client, [notification]).catch((notificationError) => {
    console.warn("DANCER_VENUE_APPROVAL_NOTIFICATION_FAILED", {
      affiliationId: data.id,
      ...safeErrorMetadata(notificationError),
    });
  });

  console.info("DANCER_VENUE_AFFILIATION_APPROVED", {
    affiliationId: data.id,
    dancerId: data.dancerId,
    venueId: data.venueId,
    managerUserId: input.managerUserId,
  });
  return data;
}

async function persistVenueAffiliationApprovalNotification(
  client: DancrClient,
  notification: {
    id: string;
    recipient_id: string;
    notification_type: "venue_affiliation_status";
    channel: "in_app";
    title: string;
    body: string;
    payload: Record<string, unknown>;
    sent_at: string;
  },
) {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const { error } = await (client as any)
      .from("notifications")
      .upsert(notification, { onConflict: "id", ignoreDuplicates: true });
    if (!error) return;
    lastError = error;
  }

  console.error("DANCER_VENUE_APPROVAL_IN_APP_NOTIFICATION_FAILED", {
    affiliationId: notification.payload.affiliationId,
    notificationId: notification.id,
    ...safeErrorMetadata(lastError),
  });
  throw new Error("Club affiliation was approved, but the dancer notification could not be saved.");
}

function venueAffiliationApprovalNotificationId(affiliationId: string, approvedAt: string) {
  const digest = createHash("sha256")
    .update(`mydancr:venue-affiliation-approved:${affiliationId}:${approvedAt}`)
    .digest();
  digest[6] = (digest[6] & 0x0f) | 0x50;
  digest[8] = (digest[8] & 0x3f) | 0x80;
  const hex = digest.subarray(0, 16).toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export async function revokeDancerVenueAffiliation(
  client: DancrClient,
  input: { actorUserId: string; affiliationId: string; reason?: string | null },
) {
  const actorAccess = await requireVenueAccess(client, input.actorUserId, "manage_roster").catch(() => null);
  const affiliationId = requiredUuid(input.affiliationId, "Club affiliation is required.");
  const reason = typeof input.reason === "string" ? input.reason.trim().slice(0, 500) : "";
  const { data, error } = await (client as any).rpc("revoke_dancer_venue_affiliation", {
    p_affiliation_id: affiliationId,
    p_actor_user_id: input.actorUserId,
    p_reason: reason || null,
  });
  if (error) throw toVenueAffiliationError(error);
  if (actorAccess && String(data.venueId) !== actorAccess.venueId) {
    throw new VenueAffiliationUserError("This dancer is not affiliated with your club.");
  }

  if (String(data.dancerUserId) !== input.actorUserId) {
    await deliverNotificationRows(client, [{
      recipient_id: String(data.dancerUserId),
      notification_type: "venue_affiliation_status" as const,
      title: `${String(data.venueName)} verification ended`,
      body: `Your affiliation with ${String(data.venueName)} was removed. Club check-ins and scheduled appearances have ended. Your account and profile media remain available. Ask the club to allow a new tap before reconnecting.`,
      payload: {
        affiliationId: data.id,
        venueId: data.venueId,
        venueSlug: data.venueSlug,
        status: "revoked",
      },
    }]).catch((notificationError) => {
      console.warn("DANCER_VENUE_REVOCATION_NOTIFICATION_FAILED", {
        affiliationId,
        ...safeErrorMetadata(notificationError),
      });
    });
  }

  console.info("DANCER_VENUE_AFFILIATION_REVOKED", {
    affiliationId,
    dancerId: data.dancerId,
    venueId: data.venueId,
    actorUserId: input.actorUserId,
  });
  return data;
}

export async function assertDancerVenueAffiliationForShift(
  client: DancrClient,
  userId: string,
  shiftId: string,
) {
  const { data, error } = await (client as any)
    .from("shifts")
    .select("id, venue_id, dancer_profiles!inner(id, user_id)")
    .eq("id", requiredUuid(shiftId, "Shift is required."))
    .eq("dancer_profiles.user_id", userId)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new VenueAffiliationUserError("Shift not found.");

  const dancer = Array.isArray(data.dancer_profiles) ? data.dancer_profiles[0] : data.dancer_profiles;
  const { data: active, error: activeError } = await (client as any)
    .from("venue_dancer_affiliations")
    .select("id, status")
    .eq("venue_id", data.venue_id)
    .eq("dancer_id", dancer.id)
    .eq("status", "active")
    .maybeSingle();
  if (activeError) throw activeError;
  if (!active) {
    throw new VenueAffiliationUserError(
      "Tap this club's official MyDancr dancer check-in tag with your signed-in phone before checking in.",
    );
  }
  return active;
}

export async function dancerHasActiveVenueAffiliation(
  client: DancrClient,
  dancerId: string,
  venueId: string,
) {
  const { data, error } = await (client as any)
    .from("venue_dancer_affiliations")
    .select("id")
    .eq("dancer_id", dancerId)
    .eq("venue_id", venueId)
    .eq("status", "active")
    .maybeSingle();
  if (error) throw error;
  return Boolean(data);
}

async function previewDancerVenueVerification(
  client: DancrClient,
  managerUserId: string,
  rawToken: string,
  managedVenueId: string,
) {
  const digest = hashVenueAffiliationToken(rawToken);
  const { data, error } = await (client as any)
    .from("venue_dancer_verification_tokens")
    .select(`
      id,
      venue_id,
      dancer_id,
      expires_at,
      used_at,
      revoked_at,
      venues!inner(id, slug, name, city, state, owner_user_id, is_active),
      dancer_profiles!inner(id, user_id, stage_name, slug, city, status, disabled_at, avatar_storage_path, photo_review_status)
    `)
    .eq("token_digest", digest)
    .maybeSingle();
  if (error) throw error;

  const venue = Array.isArray(data?.venues) ? data.venues[0] : data?.venues;
  const dancer = Array.isArray(data?.dancer_profiles) ? data.dancer_profiles[0] : data?.dancer_profiles;
  if (
    !data
    || data.used_at
    || data.revoked_at
    || new Date(data.expires_at).getTime() <= Date.now()
    || !venue
    || venue.id !== managedVenueId
    || venue.owner_user_id !== managerUserId
    || venue.is_active === false
    || !dancer
    || dancer.status === "rejected"
    || dancer.status === "disabled"
    || dancer.disabled_at
    || !String(dancer.stage_name || "").trim()
    || !String(dancer.city || "").trim()
    || !String(dancer.avatar_storage_path || "").trim()
    || dancer.photo_review_status !== "approved"
  ) {
    throw new VenueAffiliationUserError("This dancer verification link is invalid or expired.");
  }

  const existing = await activeAffiliation(client, String(data.venue_id), String(data.dancer_id));
  const avatar = responsivePublicImage(client, DANCER_PHOTO_BUCKET, dancer.avatar_storage_path, { preview: true });
  return {
    tokenExpiresAt: data.expires_at,
    alreadyVerified: Boolean(existing),
    dancer: {
      id: dancer.id,
      stageName: dancer.stage_name,
      slug: dancer.slug,
      city: dancer.city,
      avatarUrl: avatar?.imageUrl || null,
      avatarSrcSet: avatar?.imageSrcSet || null,
    },
    venue: mapVenue(venue),
  };
}

async function activeAffiliation(client: DancrClient, venueId: string, dancerId: string) {
  const { data, error } = await (client as any)
    .from("venue_dancer_affiliations")
    .select("id, status")
    .eq("venue_id", venueId)
    .eq("dancer_id", dancerId)
    .eq("status", "active")
    .maybeSingle();
  if (error) throw error;
  return data;
}

async function requireVenueApprovalCandidate(client: DancrClient, userId: string) {
  const { data, error } = await (client as any)
    .from("dancer_profiles")
    .select("id, user_id, stage_name, slug, city, status, verification_status, disabled_at, avatar_storage_path, photo_review_status, venue_approved_at, is_public")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  if (!data || data.status === "rejected" || data.status === "disabled" || data.disabled_at) {
    throw new VenueAffiliationUserError("An active dancer account is required for club affiliation.");
  }
  if (!String(data.stage_name || "").trim() || !String(data.city || "").trim()) {
    throw new VenueAffiliationUserError("Save your stage name and city before club affiliation.");
  }
  if (!String(data.avatar_storage_path || "").trim()) {
    throw new VenueAffiliationUserError("Upload a profile avatar before club affiliation.");
  }
  if (data.photo_review_status !== "approved") {
    throw new VenueAffiliationUserError("Your avatar must pass automated moderation before club affiliation.");
  }
  return data;
}

async function requireManagedVenue(client: DancrClient, managerUserId: string) {
  const access = await requireVenueAccess(client, managerUserId, "view_roster");
  const { data, error } = await (client as any)
    .from("venues")
    .select("id, slug, name, city, state, owner_user_id, is_active")
    .eq("id", access.venueId)
    .maybeSingle();
  if (error) throw error;
  if (!data) {
    throw new VenueAffiliationUserError("An assigned club workspace is required.");
  }
  return { venue: data, access };
}

const AFFILIATION_COLUMNS = `
  id,
  venue_id,
  dancer_id,
  status,
  approved_at,
  revoked_at,
  revoke_reason,
  reentry_blocked,
  updated_at,
  venues!inner(id, slug, name, city, state),
  dancer_profiles!inner(id, user_id, stage_name, slug, city, avatar_storage_path, avatar_source_photo_id, avatar_source_storage_path)
`;

function mapAffiliation(client: DancrClient, row: any, rejectedPhotos?: Set<string> | null) {
  const venue = Array.isArray(row.venues) ? row.venues[0] : row.venues;
  const dancer = Array.isArray(row.dancer_profiles) ? row.dancer_profiles[0] : row.dancer_profiles;
  const avatar = rejectedPhotos === null || rejectedPhotos?.has(dancer?.avatar_storage_path) || rejectedPhotos?.has(dancer?.avatar_source_photo_id)
    ? null : responsivePublicImage(client, DANCER_PHOTO_BUCKET, dancer?.avatar_storage_path, { preview: true });
  return {
    id: row.id,
    venueId: row.venue_id,
    dancerId: row.dancer_id,
    status: row.status,
    approvedAt: row.approved_at,
    revokedAt: row.revoked_at || null,
    revokeReason: row.revoke_reason || null,
    reentryBlocked: row.reentry_blocked === true,
    updatedAt: row.updated_at,
    venue: venue ? mapVenue(venue) : null,
    dancer: dancer
      ? {
          id: dancer.id,
          stageName: dancer.stage_name,
          slug: dancer.slug,
          city: dancer.city,
          mainPhotoUrl: null as string | null,
          avatarUrl: avatar?.imageUrl || null,
          avatarSrcSet: avatar?.imageSrcSet || null,
        }
      : null,
  };
}

function mapVenue(row: any) {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    city: row.city,
    state: row.state || null,
  };
}

function hashVenueAffiliationToken(value: unknown) {
  const token = typeof value === "string" ? value.trim() : "";
  if (!TOKEN_PATTERN.test(token)) {
    throw new VenueAffiliationUserError("This dancer verification link is invalid or expired.");
  }
  const secret = process.env.DANCER_VENUE_VERIFICATION_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new Error("Dancer club verification hashing is not configured.");
  return createHmac("sha256", secret).update(token).digest("hex");
}

function requiredUuid(value: unknown, message: string) {
  const text = typeof value === "string" ? value.trim() : "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(text)) {
    throw new VenueAffiliationUserError(message);
  }
  return text;
}

function toVenueAffiliationError(error: { message?: string }) {
  const message = String(error?.message || "");
  if (/automated media moderation|has not completed profile setup/i.test(message)) {
    return new VenueAffiliationUserError("Finish profile setup and wait for every uploaded picture and video to pass moderation.");
  }
  if (/profile setup|stage name|city/i.test(message)) {
    return new VenueAffiliationUserError("Finish your profile details before club affiliation.");
  }
  if (/avatar|photo moderation|moderation-safe/i.test(message)) {
    return new VenueAffiliationUserError("Your avatar must pass automated moderation before club affiliation.");
  }
  if (/verified manager|manager can approve|does not have a verified manager/i.test(message)) {
    return new VenueAffiliationUserError(
      /approve/i.test(message)
        ? "Only this club's verified manager can approve the dancer."
        : "This club does not have a verified manager yet.",
    );
  }
  if (/too many verification/i.test(message)) {
    return new VenueAffiliationUserError("Too many verification links were created. Try again later.");
  }
  if (/invalid|expired|verification link/i.test(message)) {
    return new VenueAffiliationUserError("This dancer verification link is invalid or expired.");
  }
  if (/affiliation not found/i.test(message)) {
    return new VenueAffiliationUserError("Club affiliation not found.");
  }
  if (/only the dancer|remove this affiliation/i.test(message)) {
    return new VenueAffiliationUserError("You are not allowed to remove this club affiliation.");
  }
  return error;
}
