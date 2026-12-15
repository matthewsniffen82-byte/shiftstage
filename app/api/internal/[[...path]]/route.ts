import { clubMediaPermissions } from "@/src/lib/dancr/club-media-permissions";
import { recordRequestTerms } from "@/src/lib/dancr/request-terms-server";
import { after, NextResponse } from "next/server";
import { orderByPerformance } from "@/src/lib/dancr/performance-placement";
import { cancelInternalRequest } from "@/src/lib/dancr/internal-request-cancel";
import { deliverInternalCancellationPush } from "@/src/lib/dancr/internal-request-cancellation-push";
import { deliverInternalRequestAlerts } from "@/src/lib/dancr/internal-request-alerts";
import { internalAvatarPath, internalAvatarPaths, internalGalleryPhotos, internalMainPhotos } from "@/src/lib/dancr/internal-main-photo";
import { getVenueGuestColors } from "@/src/lib/dancr/venue-guest-colors";
import { serveInternalMedia } from "@/src/lib/dancr/internal-media-delivery";
import { internalOpenRequests, internalRequestShift, internalRequestsTonight, internalTableRequestStates } from "@/src/lib/dancr/internal-request-activity";
import { createHash } from "node:crypto";
import { createAdminSupabaseClient } from "@/src/lib/supabase/admin";
import { readBoundedJsonObject } from "@/src/lib/bounded-json-body";
import { resolveApiError, PublicApiError } from "@/src/lib/api-error-policy";
import { INTERNAL_HEADERS, internalError, internalMembers, internalScope, isInternalUuid, venueRosterMembers } from "@/src/lib/dancr/internal-roster";
import { safeSocialProfileUrl } from "@/src/lib/dancr/social-profile-url";
import { MYDANCR_TV_POSTER_BUCKET, myDancrTvPosterStoragePath } from "@/src/lib/dancr/media-watermark";
import { parseResponsiveImageManifest, responsiveImageStoragePaths } from "@/src/lib/dancr/responsive-image";
import type { SocialPlatform } from "@/src/lib/dancr/types";
import { vipProfileMembers, vipProfileScope } from "@/src/lib/dancr/vip-profile";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;
type Context = { params: Promise<{ path?: string[] }> };
const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: INTERNAL_HEADERS });

function internalAvatarMetadata(storagePath: string) {
  const framing = parseResponsiveImageManifest(storagePath);
  return {
    avatarRevision: createHash("sha256").update(storagePath).digest("hex").slice(0, 16),
    ...(framing && { avatarPhotoFocalX: framing.focalX, avatarPhotoFocalY: framing.focalY }),
  };
}

function videoPosterStoragePath(video: { storage_path: string; moderation_details?: unknown }) {
  try {
    const expected = myDancrTvPosterStoragePath(video.storage_path);
    const details = video.moderation_details;
    return details && typeof details === "object" && "posterStoragePath" in details
      && details.posterStoragePath === expected ? expected : null;
  } catch { return null; }
}

function photoVariant(storagePath: string, width: number) {
  return responsiveImageStoragePaths(storagePath).slice(1)
    .find(candidate => Number(candidate.match(/\.w(\d+)\.webp$/)?.[1]) >= width) || storagePath;
}

export async function GET(request: Request, context: Context) {
  try {
    const { path = [] } = await context.params;
    const url = new URL(request.url);
    const admin = createAdminSupabaseClient();
    const token = path[0] === "link" ? path[1] : url.searchParams.get("token") ?? undefined;
    const vipVenueId = url.searchParams.get("vipVenueId");
    const photoRow = path[0] === "photo-row";
    if (photoRow && (vipVenueId === null || !isInternalUuid(path[1]) || request.headers.has("range") || request.method !== "GET")) {
      return json({ ok: false, error: "Not found." }, 404);
    }
    if (path.length > 2 || ![undefined, "link", "requests", "avatar", "profile", "photo", "photo-row", "video", "video-poster"].includes(path[0]) || (path[0] === "link" && !token)
      || (path[0] === "requests" && (path.length !== 1 || token !== undefined))) return json({ ok: false, error: "Not found." }, 404);
    // VIP sessions can read customer-facing profiles/media only, never staff data or table capabilities.
    if (vipVenueId !== null && (token !== undefined || path.length !== 2 || !["profile", "avatar", "photo", "photo-row", "video", "video-poster"].includes(path[0]))) {
      return json({ ok: false, error: "Not found." }, 404);
    }
    const scope = vipVenueId !== null ? await vipProfileScope(admin, request, vipVenueId) : await internalScope(admin, request, token);
    if (path[0] === "requests") {
      return json({ ok: true, requests: await internalOpenRequests(admin, scope.venueId), session: scope.session });
    }
    const media = ["avatar", "photo", "video", "video-poster"].includes(path[0]);
    const width = media && url.searchParams.has("width") ? Number(url.searchParams.get("width")) : null;
    if (media && width !== null && (![320, 480, 640, 1280].includes(width) || !["avatar", "photo"].includes(path[0]))) return json({ ok: false, error: "Invalid image size." }, 400);
    const poster = path[0] === "video-poster";
    const video = path[0] === "video" || poster;
    // A VIP gallery can narrow the roster lookup to one dancer. The media
    // ownership check below must still match that dancer and the club.
    const vipDancer = vipVenueId !== null && media && path[0] !== "avatar" ? url.searchParams.get("dancerId") : null;
    if (vipDancer !== null && !isInternalUuid(vipDancer)) return json({ ok: false, error: "Media unavailable." }, 404);
    let mediaQuery = null;
    if (media && path[0] !== "avatar") {
      if (!isInternalUuid(path[1])) return json({ ok: false, error: "Media unavailable." }, 404);
      mediaQuery = (video
        ? admin.from("mydancr_tv_videos").select("dancer_id,storage_path,moderation_details")
        : admin.from("dancer_photos").select("dancer_id,storage_path"))
        .eq("id", path[1]).eq(video ? "status" : "review_status", "approved");
      if (video) mediaQuery = mediaQuery.lte("published_at", new Date().toISOString()).or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`);
    }
    // Media ownership and current roster eligibility can be read together after scope authorization.
    const byDancer = photoRow || path[0] === "profile" || path[0] === "avatar";
    const [rawMembers, mediaResult] = await Promise.all([
      vipVenueId !== null ? vipProfileMembers(admin, scope.venueId, byDancer ? path[1] : vipDancer ?? undefined, !media && !photoRow)
        : scope.link ? internalMembers(admin, scope.venueId) : venueRosterMembers(admin, scope.venueId),
      mediaQuery?.maybeSingle() ?? null,
    ]);
    if (mediaResult?.error) throw mediaResult.error;
    // A single profile/image must not expand media for every dancer at the club.
    // Still check fresh roster membership before looking up its approved media.
    const targetDancer = byDancer ? path[1] : mediaResult?.data?.dancer_id;
    if (vipDancer && vipDancer !== targetDancer) return json({ ok: false, error: "Media unavailable." }, 404);
    const scopedMembers = media || byDancer ? rawMembers.filter(member => member.id === targetDancer) : rawMembers;
    if ((media || byDancer) && !scopedMembers.length) return json({ ok: false, error: "Profile or media unavailable." }, 404);
    const ids = scopedMembers.map(member => member.id);
    const permissionRead = clubMediaPermissions(admin, scope.venueId, ids);
    // The shift window only needs roster access. Defer the actual request
    // count until media eligibility passes, alongside the other details.
    const [permissions, scopedMainPhotos, requestShift] = await Promise.all([
      permissionRead, internalMainPhotos(admin, ids, scope.venueId, permissionRead, photoRow),
      path[0] === "profile" && vipVenueId === null ? internalRequestShift(admin, scope.venueId, path[1]) : null,
    ]);
    const eligible = scopedMembers.filter(member => !(scope.link || vipVenueId !== null) || scopedMainPhotos.has(member.id));
    if (photoRow) {
      // One membership, roster and permission check for this dancer's first
      // row. The server selects the images and never exposes storage URLs.
      const row = scopedMainPhotos.get(path[1])?.previewPhotos;
      if (!row?.length) return json({ ok: false, error: "Media unavailable." }, 404);
      const form = new FormData();
      // One failed stream must not discard the other ready thumbnails.
      await Promise.allSettled(row.map(async photo => {
        const image = await serveInternalMedia(request, {
          kind: "image", path: photoVariant(photo.storage_path, 640), fallbackPath: photo.storage_path,
          sign: async path => (await admin.storage.from("dancer-photos").createSignedUrl(path, 30)).data?.signedUrl || null,
        });
        // Oversized or missing variants retry through individual streaming reads.
        if (!image.ok || Number(image.headers.get("content-length")) > 1024 * 1024) {
          await image.body?.cancel();
          return;
        }
        const blob = await image.blob();
        if (blob.size && blob.size <= 1024 * 1024) form.append(photo.id, blob, photo.id);
      }));
      return new Response(form, { headers: INTERNAL_HEADERS });
    }
    if (path[0] === "profile") {
      const member = eligible.find(item => item.id === path[1]);
      if (!member) return json({ ok: false, error: "This profile is no longer on the club roster." }, 404);
      // The roster and club media checks have passed. Read the remaining
      // details together, including the avatar source on the identity row.
      const [identity, photos, links, clips, requestsTonight, tableRequests, colors] = await Promise.all([
        admin.from("dancer_profiles").select("id,slug,stage_name,city,is_public,avatar_storage_path,avatar_source_photo_id,avatar_source_storage_path").eq("id", path[1]).single(),
        admin.from("dancer_photos").select("id,is_primary,is_pinned,sort_order,like_count").eq("dancer_id", path[1]).eq("review_status", "approved")
          .order("is_primary", { ascending: false, nullsFirst: false }).order("is_pinned", { ascending: false, nullsFirst: false })
          .order("sort_order", { nullsFirst: true }).order("id").limit(50),
        admin.from("social_links").select("platform,handle,url").eq("dancer_id", path[1]).eq("is_active", true),
        admin.from("mydancr_tv_videos").select("id,caption,duration_seconds,like_count,is_pinned,published_at,storage_path,moderation_details").eq("dancer_id", path[1]).eq("status", "approved").lte("published_at", new Date().toISOString()).or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`).order("published_at", { ascending: false }).limit(12),
        vipVenueId !== null ? 0 : internalRequestsTonight(admin, scope.venueId, path[1], requestShift),
        scope.link ? internalTableRequestStates(admin, scope.venueId, scope.link.id) : null,
        // Staff profiles use the club accent only for the Dancer label.
        // An unavailable color must not block a staff profile from opening.
        vipVenueId === null ? getVenueGuestColors(admin, scope.venueId).catch(error => {
          if (scope.link) throw error;
          return null;
        }) : null,
      ]);
      for (const result of [identity, photos, links, clips]) if (result.error) throw result.error;
      const socials = (links.data || []).flatMap(link => {
        const url = safeSocialProfileUrl(link.platform as SocialPlatform, link.url);
        return url ? [{ platform: link.platform, handle: link.handle, url }] : [];
      });
      const videos = (clips.data || []).filter(video => permissions.get(path[1])?.videoIds.has(video.id)).map(({ storage_path, moderation_details, ...video }) => ({
        ...video, is_pinned: permissions.get(path[1])?.pins?.get(video.id) ?? video.is_pinned, has_poster: Boolean(videoPosterStoragePath({ storage_path, moderation_details })),
      }));
      const { id, slug, stage_name, city, is_public } = identity.data!;
      const avatarPath = internalAvatarPath(scopedMainPhotos.get(id), identity.data!);
      return json({ ok: true, profile: {
        id, slug, stage_name, city, ...(vipVenueId !== null ? { is_public } : {}),
        internalAccent: scope.link ? colors?.internalAccent ?? null : null,
        ...(!scope.link && colors?.internalAccent ? { labelAccent: colors.internalAccent } : {}),
        venueSlug: scope.venueSlug, ...internalAvatarMetadata(avatarPath),
        workingUntil: member.working_until, venueName: scope.venueName, requestsTonight,
        requestStatus: tableRequests?.get(id)?.status || null, requestId: tableRequests?.get(id)?.id || null,
        photos: internalGalleryPhotos((photos.data || []).filter(photo => permissions.get(id)?.photoIds.has(photo.id)),
          scopedMainPhotos.get(id)?.id, permissions.get(id)),
        socialLinks: socials, videos,
      }, session: scope.session });
    }
    const avatarPaths = !media || path[0] === "avatar" ? await internalAvatarPaths(admin, scopedMainPhotos) : null;
    const members = eligible.map(member => ({ ...member, avatar_storage_path: avatarPaths?.get(member.id) || scopedMainPhotos.get(member.id)?.storage_path || "" }));
    if (media) {
      let storagePath = members.find(item => item.id === path[1])?.avatar_storage_path;
      if (path[0] !== "avatar") {
        const data = mediaResult?.data;
        storagePath = data && (video ? permissions.get(data.dancer_id)?.videoIds.has(path[1]) : permissions.get(data.dancer_id)?.photoIds.has(path[1])) && members.some(member => member.id === data.dancer_id)
          ? poster ? videoPosterStoragePath(data) : data.storage_path : null;
      }
      if (!storagePath) return json({ ok: false, error: "Media unavailable." }, 404);
      // Select only a pre-generated, watermarked variant of the authorized photo.
      // Full-profile media without a requested width keeps its original source.
      // Like Home, the club dashboard uses the approved main image with its
      // saved focal point when a matching dancer-selected crop is unavailable.
      const useMainPhotoCrop = (scope.link || vipVenueId !== null) && path[0] === "avatar"
        && storagePath === scopedMainPhotos.get(path[1])?.storage_path;
      const imagePath = useMainPhotoCrop ? `${storagePath}.avatar.jpg` : width === null ? storagePath : photoVariant(storagePath, width);
      const bucket = poster ? MYDANCR_TV_POSTER_BUCKET : video ? "mydancr-tv-videos" : "dancer-photos";
      return serveInternalMedia(request, {
        kind: video && !poster ? "video" : "image", path: imagePath, fallbackPath: storagePath,
        sign: async (objectPath) => {
          const { data, error } = await admin.storage.from(bucket).createSignedUrl(objectPath, 30);
          return error ? null : data?.signedUrl || null;
        },
      });
    }
    const key = url.searchParams.get("requestKey");
    // These reads share the authorized scope and do not depend on each other.
    const [mainPhotos, orderedMembers, tableRequests, colors, receiptResult, linksResult, requests] = await Promise.all([
      Promise.resolve(scopedMainPhotos),
      orderByPerformance<(typeof members)[number]>(admin, members, item => ({ dancerId: item.id, venueId: scope.venueId }), item => item.id),
      scope.link ? internalTableRequestStates(admin, scope.venueId, scope.link.id) : null,
      scope.link ? getVenueGuestColors(admin, scope.venueId) : null,
      scope.link?.kind === "table" && key && isInternalUuid(key)
        ? admin.from("internal_roster_requests").select("status,dancer_id,created_at").eq("link_id", scope.link.id).eq("request_key", key).maybeSingle() : null,
      !scope.link ? admin.from("internal_roster_links").select("id,label").eq("venue_id", scope.venueId).eq("active", true).eq("kind", "table").order("created_at") : null,
      !scope.link ? internalOpenRequests(admin, scope.venueId) : null,
    ]);
    if (receiptResult?.error) throw receiptResult.error;
    if (linksResult?.error) throw linksResult.error;
    const dancers = orderedMembers.map(item => {
      const photo = mainPhotos.get(item.id);
      return {
        id: item.id, stageName: item.stage_name, workingUntil: item.working_until,
        ...internalAvatarMetadata(item.avatar_storage_path),
        mainPhotoId: photo?.id || null,
        mainPhotoRevision: photo ? createHash("sha256").update(photo.storage_path).digest("hex").slice(0, 16) : "",
      };
    });
    if (scope.link) {
      let receipt = null;
      const data = receiptResult?.data;
      if (data) receipt = { status: Date.parse(data.created_at) > Date.now() - 6 * 3600000 && members.some(d => d.id === data.dancer_id) ? data.status : "cancelled" };
      return json({ ok: true, accessExpiresAt: "accessExpiresAt" in scope ? scope.accessExpiresAt : undefined, serverNow: Date.now(), preview: "preview" in scope && scope.preview, venueName: scope.venueName, venueCity: scope.venueCity, venueSlug: scope.venueSlug, venueLogoUrl: scope.venueLogoUrl, internalAccent: colors?.internalAccent ?? null, kind: scope.link.kind, label: scope.link.label, dancers: dancers.map(dancer => ({ ...dancer, requestStatus: tableRequests?.get(dancer.id)?.status || null, requestId: tableRequests?.get(dancer.id)?.id || null })), receipt });
    }
    const links = linksResult?.data || [];
    return json({ ok: true, venueName: scope.venueName, venueSlug: scope.venueSlug, dancers, links, requests, role: scope.role, session: scope.session });
  } catch (error) {
    const resolved = resolveApiError(internalError(error), "Unable to load the club roster.");
    return json(resolved.body, resolved.status);
  }
}

export async function POST(request: Request, context: Context) {
  const deliveryDeadline = performance.now() + 50_000;
  try {
    const { path = [] } = await context.params;
    const body = await readBoundedJsonObject(request, { maxBytes: 4096, invalidMessage: "Invalid roster request.", tooLargeMessage: "Roster request is too large." });
    const admin = createAdminSupabaseClient();
    if (path.length === 2 && path[0] === "link") {
      const scope = await internalScope(admin, request, path[1]);
      if (scope.preview) throw new PublicApiError("FORBIDDEN", "This is a preview. Tap a table sticker to send a real request.", 403);
      if (body.action === "cancel_request") {
        if (scope.link?.kind !== "table" || !isInternalUuid(body.dancerId) || !isInternalUuid(body.requestId)) throw new PublicApiError("INVALID_REQUEST", "Choose the request to cancel.", 400);
        const receipt = await cancelInternalRequest(admin, scope.venueId, scope.link.id, body.dancerId, body.requestId);
        after(async () => {
          try { await deliverInternalCancellationPush(createAdminSupabaseClient(), receipt.id, { deadline: deliveryDeadline }); }
          catch { console.warn("INTERNAL_REQUEST_CANCELLATION_ALERT_FAILED"); }
        });
        return json({ ok: true, receipt });
      }
      if (body.action !== undefined) throw new PublicApiError("INVALID_REQUEST", "Invalid table action.", 400);
      if (scope.link?.kind !== "table" || !isInternalUuid(body.dancerId) || !isInternalUuid(body.requestKey)) throw new PublicApiError("INVALID_REQUEST", "Choose an available dancer before sending a request.", 400);
      const acceptance = await recordRequestTerms(admin, body.termsAcceptance, { flow: "table", action: "submit", reference: `${scope.link.id}:${body.dancerId}:${body.requestKey}` });
      const { data, error } = await admin.rpc("internal_roster_request", { p_token: path[1], p_dancer: body.dancerId, p_key: body.requestKey });
      if (error) throw error;
      if (isInternalUuid(data?.id)) after(async () => {
        try { await deliverInternalRequestAlerts(createAdminSupabaseClient(), data.id, { deadline: deliveryDeadline }); }
        catch { console.warn("INTERNAL_REQUEST_PUSH_DEFERRED_TO_WORKER"); }
      });
      return json({ ok: true, receipt: data, acceptance });
    }
    if (path.length) return json({ ok: false, error: "Not found." }, 404);
    const scope = await internalScope(admin, request);
    // Venue sessions manage requests; NFC programming belongs to Admin.
    if (["link_create", "link_update", "link_revoke"].includes(String(body.action))) {
      throw new PublicApiError("FORBIDDEN", "Table NFC setup is managed by MyDancr Admin.", 403);
    }
    if (body.action === "request_attendance") {
      if (!isInternalUuid(body.id) || !["arrived", "no_show"].includes(String(body.attendance)) || body.expectedStatus !== "acknowledged") {
        throw new PublicApiError("INVALID_REQUEST", "Mark the request seen before recording attendance.", 400);
      }
      const { data, error } = await admin.rpc("record_internal_request_attendance", { p_actor: scope.userId, p_venue: scope.venueId,
        p_request: body.id, p_expected_status: body.expectedStatus, p_attendance: body.attendance });
      if (error) throw error;
      return json({ ok: true, result: data, session: scope.session });
    }
    const { data, error } = await admin.rpc("internal_roster_manage", { p_actor: scope.userId, p_venue: scope.venueId, p_action: body.action, p_data: body });
    if (error) throw error;
    return json({ ok: true, result: data, session: scope.session });
  } catch (error) {
    const resolved = resolveApiError(internalError(error), "Unable to update the club roster.");
    return json(resolved.body, resolved.status);
  }
}
