import "server-only";
import { profileTimeZone } from "./markets";
import { profileViewsSince } from "./schedule";

import { internalMainPhotos } from "./internal-main-photo";
import { parseResponsiveImageManifest } from "./responsive-image";
import { createHash, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { PublicApiError } from "../api-error-policy";
import { requireVenueAccess } from "./venue-access";
import type { VipState, VenueVipState, VipInvitation, VipDancer, VipProfileImages, VipRequest } from "./vip-types";
import { dancerPhotoDeliveryUrl } from "./media-delivery-url";
import { withVenueVipDancerCards } from "./venue-vip-dancer-cards";

export const VIP_HEADERS = { "cache-control": "private, no-store, max-age=0", "referrer-policy": "no-referrer" };
const requestColumns = "id,venue_id,guest_name,starts_at,timezone,dancers,notes,status,response_note,created_at,updated_at";
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function vipId(value: unknown) {
  if (typeof value !== "string" || !uuidPattern.test(value)) throw new PublicApiError("INVALID_REQUEST", "Choose a valid club or request.", 400);
  return value;
}
export function vipTokenDigest(value: unknown) {
  if (typeof value !== "string" || !/^vip_[A-Za-z0-9_-]{48}$/.test(value)) throw new PublicApiError("NOT_FOUND", "This VIP invitation is unavailable.", 404);
  return createHash("sha256").update(value).digest("hex");
}
export function newVipToken() { return `vip_${randomBytes(36).toString("base64url")}`; }
export function vipPage(search: URLSearchParams, key = "page") {
  const page = Number(search.get(key) || 0);
  if (!Number.isInteger(page) || page < 0 || page > 1000) throw new PublicApiError("INVALID_REQUEST", "Invalid request page.", 400);
  return page;
}
export function vipNickname(value: unknown) {
  if (typeof value !== "string" || value.trim().length > 80 || /\p{Cc}/u.test(value)) {
    throw new PublicApiError("INVALID_REQUEST", "Use a nickname of 80 characters or fewer, without line breaks.", 400);
  }
  return value.trim();
}
export function vipError(error: unknown) {
  const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
  if (code === "40001" && error && typeof error === "object" && "message" in error && error.message === "ROSTER_CHANGED") {
    return new PublicApiError("CONFLICT", "Only dancers working now at this club can be requested. Refresh and review your selection.", 409);
  }
  if (code === "42501") return new PublicApiError("FORBIDDEN", "This account does not have VIP access for this club. Use the invited customer email.", 403);
  if (code === "P0002") return new PublicApiError("NOT_FOUND", "This invitation, club, or request is no longer available. Ask the club for a new invitation if needed.", 404);
  if (code === "40001") return new PublicApiError("CONFLICT", "The request or dancer roster changed. Refresh and try again.", 409);
  if (code === "P0001") return new PublicApiError("INVALID_REQUEST", "Too many requests. Please wait before trying again.", 429);
  if (["22023", "22007", "22008", "22P02", "23514"].includes(code)) return new PublicApiError("INVALID_REQUEST", "Check the details. Choose 1–10 dancers and a future time within one year in the club’s timezone.", 400);
  return error;
}

export async function requireVipManager(client: SupabaseClient, userId: string) {
  const access = await requireVenueAccess(client, userId, "manage_roster");
  const { data, error } = await client.rpc("vip_manager_access", { p_actor: userId, p_venue: access.venueId });
  if (error) throw error;
  if (data !== true) throw new PublicApiError("FORBIDDEN", "VIP management requires an active club and an owner or manager account.", 403);
  return access;
}

export async function resolveVipInvitation(client: SupabaseClient, token: unknown): Promise<VipInvitation> {
  const { data, error } = await client.from("venue_vip_invitations")
    .select("email,expires_at,venue:venues!inner(name,is_active,owner:app_users!venues_owner_user_id_fkey(role,account_state))")
    .eq("token_digest", vipTokenDigest(token)).is("accepted_at", null).is("revoked_at", null)
    .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`).maybeSingle();
  if (error) throw error;
  const venue = first(data?.venue);
  const owner = first(venue?.owner);
  if (!data || !venue?.is_active || owner?.role !== "venue" || owner.account_state !== "active") {
    throw new PublicApiError("NOT_FOUND", "This VIP invitation has expired, was used, or was revoked. Sign in to VIP or ask the club for a new link.", 404);
  }
  const [local, domain] = data.email.split("@");
  return { venueName: venue.name, maskedEmail: `${local.slice(0, 1)}•••@${domain}`, expiresAt: data.expires_at };
}

export async function getVipState(client: SupabaseClient, userId: string, search: URLSearchParams): Promise<VipState> {
  const view = search.get("view");
  const filter = search.get("status") || "all";
  if ((view && !["overview", "dancers", "plan", "requests", "account"].includes(view)) || !["all", "pending", "confirmed", "upcoming", "past", "declined", "cancelled"].includes(filter)) {
    throw new PublicApiError("INVALID_REQUEST", "Choose a valid dashboard section or request status.", 400);
  }
  const { data: memberships, error } = await client.from("venue_vip_members")
    .select("venue_id,display_name,venue:venues!inner(id,name,timezone,is_active,owner:app_users!venues_owner_user_id_fkey(role,account_state))")
    .eq("user_id", userId).eq("active", true).order("created_at");
  if (error) throw error;
  const venues = (memberships || []).flatMap(member => {
    const venue = first(member.venue); const owner = first(venue?.owner);
    return venue?.is_active && owner?.role === "venue" && owner.account_state === "active"
      ? [{ id: venue.id as string, name: venue.name as string, timezone: venue.timezone as string, guestName: member.display_name as string }] : [];
  });
  if (view === "requests" && search.has("requestId")) {
    const requestId = vipId(search.get("requestId"));
    const lookup = venues.length ? await client.from("venue_vip_requests").select(requestColumns)
      .eq("user_id", userId).eq("id", requestId).in("venue_id", venues.map(venue => venue.id)).maybeSingle() : null;
    if (lookup?.error) throw lookup.error;
    if (!lookup?.data) throw new PublicApiError("NOT_FOUND", "This request is unavailable for this VIP account.", 404);
    const { requests } = await vipVisitCards(client, lookup.data.venue_id, [lookup.data]);
    return { venues, selectedVenueId: lookup.data.venue_id, dancers: [], requests, hasMore: false, requestCount: 1 };
  }
  const requested = search.get("venueId");
  const selected = requested ? venues.find(v => v.id === requested) : venues[0];
  if (requested && !selected) throw new PublicApiError("FORBIDDEN", "You do not have VIP access to this club.", 403);
  if (!selected) return { venues, selectedVenueId: "", dancers: [], requests: [], hasMore: false };
  const base: VipState = { venues, selectedVenueId: selected.id, dancers: [], requests: [], hasMore: false };
  if (view === "account") return base;
  if (view === "dancers") return { ...base, dancers: await vipMyDancers(client, userId, selected.id) };
  if (view === "overview") {
    const now = new Date().toISOString();
    const [pending, pendingVisit, upcoming, nextVisit, follows] = await Promise.all([
      client.from("venue_vip_requests").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("venue_id", selected.id).eq("status", "pending"),
      client.from("venue_vip_requests").select("starts_at,timezone").eq("user_id", userId).eq("venue_id", selected.id).eq("status", "pending").gt("starts_at", now).order("starts_at").order("id").limit(1),
      client.from("venue_vip_requests").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("venue_id", selected.id).eq("status", "confirmed").gt("starts_at", now),
      client.from("venue_vip_requests").select(requestColumns).eq("user_id", userId).eq("venue_id", selected.id).eq("status", "confirmed").gt("starts_at", now)
        .order("starts_at").order("id").limit(1),
      followedDancerIds(client, userId),
    ]);
    for (const result of [pending, pendingVisit, upcoming, nextVisit]) if (result.error) throw result.error;
    const { dancers, requests } = await vipVisitCards(client, selected.id, nextVisit.data || [], follows);
    return { ...base, dancers, summary: { pending: pending.count || 0, pendingVisit: pendingVisit.data?.[0] || null, upcoming: upcoming.count || 0,
      nextVisit: requests[0] ?? null } };
  }
  if (view === "plan") {
    const { data, error } = await client.rpc("vip_eligible_dancers", { p_venue: selected.id });
    if (error) throw error;
    return { ...base, dancers: await vipDancerCards(client, (data || []).filter((dancer: VipDancer) => dancer.working_now === true), userId, selected.id) };
  }
  const page = vipPage(search);
  let requestQuery = client.from("venue_vip_requests").select(requestColumns, { count: "exact" }).eq("user_id", userId).eq("venue_id", selected.id);
  const upcoming = filter === "upcoming";
  const byVisit = upcoming || filter === "past";
  if (byVisit) {
    const now = new Date().toISOString();
    requestQuery = requestQuery.eq("status", "confirmed");
    requestQuery = upcoming ? requestQuery.gt("starts_at", now) : requestQuery.lte("starts_at", now);
  } else if (filter !== "all") requestQuery = requestQuery.eq("status", filter);
  const [roster, requests] = await Promise.all([
    view === "requests" ? Promise.resolve({ data: [], error: null }) : client.rpc("vip_eligible_dancers", { p_venue: selected.id }),
    requestQuery.order(byVisit ? "starts_at" : "created_at", { ascending: upcoming }).order("id", { ascending: upcoming }).range(page * 50, page * 50 + 50),
  ]);
  if (roster.error) throw roster.error; if (requests.error) throw requests.error;
  const requestPage = requests.data?.slice(0, 50) || [];
  const cards = view === "requests" ? await vipVisitCards(client, selected.id, requestPage) : {
    dancers: (roster.data || []).filter((dancer: VipDancer) => dancer.working_now === true).map((dancer: VipDancer) => ({ ...dancer, canRequest: true })),
    requests: requestPage,
  };
  return { ...base, ...cards, hasMore: (requests.data?.length || 0) > 50, requestCount: requests.count || 0 };
}

export async function getVenueVipState(client: SupabaseClient, userId: string, search: URLSearchParams): Promise<VenueVipState> {
  const access = await requireVipManager(client, userId); const page = vipPage(search);
  const status = search.get("status") || "all";
  if (!["all", "pending"].includes(status)) throw new PublicApiError("INVALID_REQUEST", "Choose a valid request status.", 400);
  const memberPage = vipPage(search, "memberPage");
  const memberSearch = vipNickname(search.get("memberSearch") || "");
  let requestQuery = client.from("venue_vip_requests").select(`${requestColumns},user_id`, { count: "exact" }).eq("venue_id", access.venueId);
  if (status === "pending") requestQuery = requestQuery.eq("status", "pending");
  const [invitations, members, requests] = await Promise.all([
    client.from("venue_vip_invitations").select("id,email,nickname,expires_at").eq("venue_id", access.venueId)
      .is("accepted_at", null).is("revoked_at", null).or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`).order("created_at", { ascending: false }),
    client.rpc("vip_search_members", { p_actor: userId, p_venue: access.venueId, p_search: memberSearch, p_offset: memberPage * 50 }),
    requestQuery
      .order("created_at", { ascending: false }).order("id", { ascending: false }).range(page * 50, page * 50 + 50),
  ]);
  for (const result of [invitations, members, requests]) if (result.error) throw result.error;
  const requestPage = requests.data?.slice(0, 50) || [];
  const userIds = [...new Set(requestPage.map(request => request.user_id))];
  const labels = userIds.length ? await client.from("venue_vip_members").select("user_id,nickname")
    .eq("venue_id", access.venueId).in("user_id", userIds) : { data: [], error: null };
  if (labels.error) throw labels.error;
  const nicknames = new Map((labels.data || []).map(member => [member.user_id, member.nickname]));
  const namedRequests = requestPage.map(({ user_id, ...request }) => ({ ...request, nickname: nicknames.get(user_id) || "" }));
  const requestCards = namedRequests.some(request => request.dancers?.length)
    ? await withVenueVipDancerCards(client, namedRequests, access.venueId) : namedRequests;
  return { invitations: invitations.data || [], members: members.data?.members || [], memberCount: members.data?.memberCount || 0,
    membersHasMore: members.data?.membersHasMore || false, requests: requestCards, hasMore: (requests.data?.length || 0) > 50, requestCount: requests.count || 0 };
}

// Use the discovery metric aggregation once for the eligible public cards.
// A metrics outage must not block the roster or invent zero counts.
async function vipPublicCounts(client: SupabaseClient, ids: string[], since: string) {
  const counts = new Map<string, { followerCount: number; profileViewsToday: number }>();
  if (!ids.length) return counts;
  try {
    const { data, error } = await client.rpc("get_public_dancer_metric_counts", {
      p_dancer_ids: ids, p_shift_ids: [], p_profile_views_since: since,
    });
    if (error || !Array.isArray(data)) return counts;
    for (const id of ids) counts.set(id, { followerCount: 0, profileViewsToday: 0 });
    for (const row of data) {
      const entry = counts.get(row.entity_id), total = Number(row.total);
      if (!entry || !Number.isSafeInteger(total) || total < 0) continue;
      if (row.metric === "followers") entry.followerCount = total;
      if (row.metric === "profile_views") entry.profileViewsToday = total;
    }
  } catch {
    counts.clear();
  }
  return counts;
}

async function vipCardPhotos(client: SupabaseClient, ids: string[], venueId: string, profileRead: Promise<Map<string, VipProfileRow>>) {
  const [mainPhotos, counts] = await Promise.all([
    internalMainPhotos(client, ids, venueId, undefined, true),
    profileRead.then(async profiles => {
      const zones = new Map<string, string[]>();
      for (const id of ids) {
        const profile = profiles.get(id);
        if (!profile?.is_public) continue;
        const zone = profileTimeZone(profile.city);
        if (!zones.has(zone)) zones.set(zone, []);
        zones.get(zone)!.push(id);
      }
      const now = new Date();
      const counts = await Promise.all([...zones].map(([zone, group]) =>
        vipPublicCounts(client, group, profileViewsSince(zone, now))));
      return new Map(counts.flatMap(group => [...group]));
    }),
  ]);
  // Keep storage paths server-side. Every preview still requires a scoped read.
  function summary(id: string) {
    const media = mainPhotos.get(id)?.mediaCounts;
    return media && { ...media, ...counts.get(id) };
  }
  return { mainPhotos, summary };
}

type VipProfileRow = {
  slug: string; stage_name: string; city: string | null; is_public: boolean;
  avatar_storage_path: string | null; avatar_source_photo_id: string | null; avatar_source_storage_path: string | null;
};

// Club cards and request thumbnails can show a different picture from the first
// gallery tile. Only use an approved public source for an early viewer image.
function vipProfileImages(profile: Omit<VipProfileRow, "stage_name"> | undefined,
  main: { id: string; storage_path: string; previewPhotos?: { storage_path: string }[] } | undefined): VipProfileImages {
  if (!profile?.is_public || !main) return { portraitUrl: "" };
  const portrait = main.previewPhotos?.[0]?.storage_path || main.storage_path;
  const portraitUrl = portrait && !/^https?:\/\//i.test(portrait) ? dancerPhotoDeliveryUrl(portrait, 320) : "";
  const crop = profile.avatar_storage_path;
  if (!crop || /^https?:\/\//i.test(crop) || profile.avatar_source_photo_id !== main.id
    || profile.avatar_source_storage_path !== main.storage_path) return { portraitUrl };
  const framing = parseResponsiveImageManifest(crop);
  return { portraitUrl, avatar: {
    url: dancerPhotoDeliveryUrl(crop, 320), revision: createHash("sha256").update(crop).digest("hex").slice(0, 16),
    focalX: framing?.focalX ?? 50, focalY: framing?.focalY ?? 50,
  } };
}

// Only resolve current portraits for the authorized page. A historical
// selection preserves the name but does not confer continuing profile access.
async function vipVisitCards(client: SupabaseClient, venueId: string, visits: VipRequest[], follows = new Set<string>()) {
  const requestedIds = new Set(visits.flatMap(visit => (visit.dancers || []).map(member => member.id)));
  if (!follows.size && !requestedIds.size) return { dancers: [], requests: visits };
  const { data: roster, error } = await client.rpc("vip_eligible_dancers", { p_venue: venueId });
  if (error) throw error;
  const eligible: VipDancer[] = roster || [];
  const dancers = eligible.filter(dancer => dancer.working_now && follows.has(dancer.id))
    .sort((a, b) => a.stage_name.localeCompare(b.stage_name, "en", { sensitivity: "base", numeric: true }) || a.id.localeCompare(b.id)).slice(0, 4);
  const visitRoster = new Map(eligible.filter(dancer => requestedIds.has(dancer.id)).map(dancer => [dancer.id, dancer]));
  const ids = [...new Set([...dancers.map(dancer => dancer.id), ...visitRoster.keys()])];
  const portraits = new Map<string, Pick<VipRequest["dancers"][number], "photoUrl" | "preview">>();
  const cards = new Map<string, Pick<VipDancer, "city" | "photoUrl" | "profileHref" | "previewPhotoIds" | "profileSummary" | "profileImages">>();
  // A page can contain up to 50 visits with 10 dancers each.
  for (let offset = 0; offset < ids.length; offset += 100) {
    const { profiles, mainPhotos, summary } = await vipRosterPortraits(client, ids.slice(offset, offset + 100), venueId);
    for (const [id, profile] of profiles) {
      const main = mainPhotos.get(id);
      if (!main) continue;
      const photoUrl = main.storage_path && !/^https?:\/\//i.test(main.storage_path)
        ? profile.is_public ? dancerPhotoDeliveryUrl(main.storage_path, 320) : `/api/internal/avatar/${id}?width=320&vipVenueId=${venueId}` : null;
      const preview = { city: profile.city, profileImages: vipProfileImages(profile, main), profileSummary: summary(id), previewPhotoIds: main.previewPhotos?.map(item => item.id) };
      cards.set(id, { ...preview, photoUrl, profileHref: profile.slug ? `/dancers/${encodeURIComponent(profile.slug)}?venue=${venueId}` : null });
      const member = visitRoster.get(id);
      if (!member || !photoUrl) continue;
      // A tall visit card needs the approved main image, not the square avatar crop.
      const portrait = profile.is_public ? photoUrl : `/api/internal/photo/${main.id}?width=320&vipVenueId=${venueId}&dancerId=${id}`;
      portraits.set(id, { photoUrl: portrait, preview: { ...preview, working_now: member.working_now } });
    }
  }
  const requests = visits.map(visit => ({ ...visit, dancers: (visit.dancers || []).map(({ id, stageName }) =>
    ({ id, stageName, photoUrl: null, ...portraits.get(id) })) }));
  return { requests, dancers: dancers.filter(dancer => cards.has(dancer.id))
    .map(dancer => ({ ...dancer, ...cards.get(dancer.id), following: true, canRequest: true })) };
}

async function vipRosterProfiles(client: SupabaseClient, ids: string[]) {
  const profiles = new Map<string, VipProfileRow>();
  // Bound URL size and avoid the database's default result limit.
  for (let offset = 0; offset < ids.length; offset += 200) {
    const { data, error } = await client.from("dancer_profiles").select("id,slug,stage_name,city,is_public,avatar_storage_path,avatar_source_photo_id,avatar_source_storage_path")
      .in("id", ids.slice(offset, offset + 200)).eq("status", "approved").eq("verification_status", "approved")
      .eq("is_incognito", false).is("disabled_at", null);
    if (error) throw error;
    for (const profile of data || []) profiles.set(profile.id, profile);
  }
  return profiles;
}

// Only called with IDs from this venue's eligible roster. Photo approval
// and profile visibility are independent. Metrics still require public IDs.
async function vipRosterPortraits(client: SupabaseClient, ids: string[], venueId: string) {
  const profileRead = vipRosterProfiles(client, ids);
  const [profiles, { mainPhotos, summary }] = await Promise.all([
    profileRead,
    vipCardPhotos(client, ids, venueId, profileRead),
  ]);
  return { profiles, mainPhotos, summary };
}

async function vipEligibleCards(client: SupabaseClient, venueId: string) {
  const roster = await client.rpc("vip_eligible_dancers", { p_venue: venueId });
  if (roster.error) throw roster.error;
  const eligible = new Map<string, VipDancer>((roster.data || []).map((dancer: VipDancer) => [dancer.id, dancer]));
  const ids = [...eligible.keys()];
  return { eligible, ids, ...await vipRosterPortraits(client, ids, venueId) };
}

async function vipMyDancers(client: SupabaseClient, userId: string, venueId: string): Promise<VipDancer[]> {
  // Membership is verified by getVipState before any private collection is read.
  const [follows, history, { eligible, ids, profiles, mainPhotos, summary }] = await Promise.all([
    followedDancerIds(client, userId),
    requestedDancerHistory(client, userId, venueId),
    vipEligibleCards(client, venueId),
  ]);
  return ids.filter(id => profiles.has(id) && mainPhotos.has(id)).map(id => {
    const profile = profiles.get(id), dancer = eligible.get(id), path = mainPhotos.get(id)?.storage_path;
    return { id, stage_name: profile?.stage_name || dancer?.stage_name || history.get(id) || "Unavailable dancer",
      city: profile?.city, profileImages: vipProfileImages(profile, mainPhotos.get(id)), profileSummary: summary(id), working_now: dancer?.working_now === true, canRequest: dancer?.working_now === true,
      following: follows.has(id), previouslyRequested: history.has(id), previewPhotoIds: mainPhotos.get(id)?.previewPhotos?.map(item => item.id),
      // Compatibility for cached VIP clients; Follow is the only subscription.
      workingAlertsEnabled: follows.has(id),
      profileHref: profile?.slug ? `/dancers/${encodeURIComponent(profile.slug)}?venue=${venueId}` : null,
      photoUrl: path && !/^https?:\/\//i.test(path) ? profile?.is_public ? dancerPhotoDeliveryUrl(path, 320) : `/api/internal/avatar/${id}?width=320&vipVenueId=${venueId}` : null };
  });
}

async function followedDancerIds(client: SupabaseClient, userId: string) {
  const ids = new Set<string>();
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await client.from("follows").select("dancer_id").eq("customer_id", userId)
      .order("dancer_id").range(offset, offset + 499);
    if (error) throw error;
    for (const row of data || []) ids.add(row.dancer_id);
    if (!data || data.length < 500) return ids;
  }
}

async function requestedDancerHistory(client: SupabaseClient, userId: string, venueId: string) {
  const dancers = new Map<string, string>();
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await client.from("venue_vip_requests").select("id,dancers")
      .eq("user_id", userId).eq("venue_id", venueId).order("created_at", { ascending: false }).order("id", { ascending: false }).range(offset, offset + 499);
    if (error) throw error;
    for (const request of data || []) for (const dancer of Array.isArray(request.dancers) ? request.dancers : []) {
      if (typeof dancer?.id === "string" && !dancers.has(dancer.id)) dancers.set(dancer.id, typeof dancer.stageName === "string" ? dancer.stageName : "Unavailable dancer");
    }
    if (!data || data.length < 500) return dancers;
  }
}

async function vipDancerCards(client: SupabaseClient, dancers: VipDancer[], userId: string, venueId: string): Promise<VipDancer[]> {
  if (!dancers.length) return [];
  const ids = dancers.map(dancer => dancer.id);
  const [{ profiles: authorizedProfiles, mainPhotos, summary }, follows, previous] = await Promise.all([
    vipRosterPortraits(client, ids, venueId),
    followedDancerIds(client, userId),
    previouslyRequestedDancers(client, userId, venueId, new Set(ids)),
  ]);
  return dancers.filter(dancer => authorizedProfiles.has(dancer.id) && mainPhotos.has(dancer.id)).map(dancer => {
    const profile = authorizedProfiles.get(dancer.id), path = mainPhotos.get(dancer.id)?.storage_path;
    // Public images use anonymous RLS; Internal-only images require the invited VIP session.
    return { ...dancer, city: profile?.city, canRequest: dancer.working_now === true, photoUrl: path && !/^https?:\/\//i.test(path) ? profile?.is_public ? dancerPhotoDeliveryUrl(path, 320) : `/api/internal/avatar/${dancer.id}?width=320&vipVenueId=${venueId}` : null,
      profileHref: profile?.slug ? `/dancers/${encodeURIComponent(profile.slug)}?venue=${venueId}` : null,
      profileImages: vipProfileImages(profile, mainPhotos.get(dancer.id)), profileSummary: summary(dancer.id), previewPhotoIds: mainPhotos.get(dancer.id)?.previewPhotos?.map(item => item.id), following: follows.has(dancer.id), previouslyRequested: previous.has(dancer.id) };
  });
}

async function previouslyRequestedDancers(client: SupabaseClient, userId: string, venueId: string, eligible: Set<string>) {
  const found = new Set<string>();
  // Read all history in bounded pages, including requests older than the first
  // dashboard page. Only the current venue's requestable roster is returned.
  for (let offset = 0; found.size < eligible.size; offset += 500) {
    const { data, error } = await client.from("venue_vip_requests").select("id,dancers")
      .eq("user_id", userId).eq("venue_id", venueId).order("created_at", { ascending: false }).order("id", { ascending: false }).range(offset, offset + 499);
    if (error) throw error;
    for (const request of data || []) for (const dancer of Array.isArray(request.dancers) ? request.dancers : []) {
      if (typeof dancer?.id === "string" && eligible.has(dancer.id)) found.add(dancer.id);
    }
    if (!data || data.length < 500) break;
  }
  return found;
}

// PostgREST represents to-one relationships as objects; test fixtures and some
// generated clients represent them as one-element arrays.
function first(value: unknown): Record<string, any> | null {
  return (Array.isArray(value) ? value[0] : value) as Record<string, any> | null;
}
