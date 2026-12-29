import "server-only";
import { createHash, createHmac } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getServerEnv } from "../server-env";
import { getBearerToken } from "../supabase/request";
import { PublicApiError } from "../api-error-policy";
import { pinGridProfile, rankDiscovery, type RankingCandidate, type RankingSurface } from "./discovery-ranking";
import { isAllMyDancrCities } from "./markets";
import { enforcePublicRequestRateLimit } from "./public-request-rate-limit";
import { getDirectoryCandidates, getTvRankingCandidates } from "./directory-candidates";
import { getPerformancePlacementScores, orderByPerformance, PLACEMENT_VERSION } from "./performance-placement";

export const DISCOVERY_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export type DiscoveryContext = { viewerHash: string; userId: string | null; visitId: string; request: Request };
export type DiscoveryPlacement = { session: string; position: number };
type Scope = { surface: RankingSurface; city: string; venueId?: string; dancerIds?: string[]; filter?: string; selectedVideoId?: string; gridPage?: string; directory?: boolean; venueEmbed?: boolean };
type Snapshot = { id: string; ordered_ids: string[]; expires_at: string };

export function directoryStatusCounts(candidates: Pick<RankingCandidate,"venueId"|"availableUntil">[], venueId?: string, now = Date.now()) {
  const counts = { now: 0, not_now: 0, nowByVenue: {} as Record<string, number> };
  for (const row of candidates) {
    const working = Date.parse(row.availableUntil || "") > now;
    // Navigation follows the city/club/radius selection, independently of the
    // status list or club profile whose cards are currently being paged.
    if (working) {
      const id = row.venueId || "";
      counts.nowByVenue[id] = (counts.nowByVenue[id] || 0) + 1;
    }
    if (venueId && row.venueId !== venueId) continue;
    counts[working ? "now" : "not_now"] += 1;
  }
  return counts;
}

function directoryEligibleCandidates(candidates: RankingCandidate[], scope: Scope, now: number) {
  return candidates.filter(row => (!scope.venueId || row.venueId === scope.venueId)
    && (scope.filter !== "now" || Date.parse(row.availableUntil || "") > now)
    && (scope.filter !== "not_now" || !(Date.parse(row.availableUntil || "") > now)));
}

export async function discoveryContext(admin: SupabaseClient, request: Request, anonymousSession?: string): Promise<DiscoveryContext | null> {
  const hasHeaders = request.headers.has("x-discovery-session") || request.headers.has("x-discovery-visit");
  const session = request.headers.get("x-discovery-session") || (!hasHeaders ? anonymousSession : "") || "";
  const visitId = request.headers.get("x-discovery-visit") || (!hasHeaders ? anonymousSession : "") || "";
  if (!session && !visitId) return null;
  if (!DISCOVERY_UUID.test(session) || !DISCOVERY_UUID.test(visitId)) throw new PublicApiError("INVALID_REQUEST", "Invalid discovery session.", 400);
  const token = getBearerToken(request);
  let userId: string | null = null;
  if (token) {
    const { data, error } = await admin.auth.getUser(token);
    // Public browsing must still work if a stored login has expired. Only a
    // verified token can select account preferences or count a follow action.
    if (!error && data.user) userId = data.user.id;
  }
  const viewerHash = createHmac("sha256", process.env.DANCR_PUBLIC_RATE_LIMIT_SECRET || getServerEnv("SUPABASE_SERVICE_ROLE_KEY"))
    .update(userId ? `user:${userId}` : `guest:${session}`).digest("hex");
  return { viewerHash, userId, visitId, request };
}

export function parseRankedCursor(value: string) {
  const parts = value.split(":");
  if (parts.length !== 3 || parts[0] !== "rank1" || !DISCOVERY_UUID.test(parts[1]) || !/^\d+$/.test(parts[2])) return null;
  const offset = Number(parts[2]);
  return Number.isSafeInteger(offset) ? { id: parts[1], offset } : null;
}

export async function discoverySnapshot(admin: SupabaseClient, context: DiscoveryContext, scope: Scope, cursor = "") {
  const workingNow = scope.directory === true && scope.surface === "grid" && scope.filter === "now";
  const scopeHash = createHash("sha256").update(JSON.stringify([PLACEMENT_VERSION, scope.surface, scope.city.toLowerCase(), scope.venueId || "", scope.filter || "for-you", scope.selectedVideoId || "", ...(scope.directory || scope.surface === "tv" ? ["global-discovery-v1"] : []), ...(scope.gridPage ? [scope.gridPage] : []), ...(scope.surface === "grid" ? ["grid-star-pin-v1"] : []), ...(workingNow ? ["working-now-demo-v1"] : [])])).digest("hex");
  const parsed = cursor ? parseRankedCursor(cursor) : null;
  if (cursor && !parsed) throw new PublicApiError("INVALID_REQUEST", "Invalid discovery cursor.", 400);
  const followingTv = scope.surface === "tv" && scope.filter === "following";
  const followed = followingTv && context.userId ? await getFollowingDancers(admin, context.userId) : [];
  // Refresh membership on every opening-page request, including background polls.
  // Keep old snapshots immutable so in-flight pages and analytics retain their positions.
  const directoryCandidates = scope.directory && !parsed
    ? await getDirectoryCandidates(admin, scope.city, scope.venueEmbed ? scope.venueId : undefined)
    : null;
  const now = Date.now();
  const directoryEligible = directoryCandidates ? directoryEligibleCandidates(directoryCandidates, scope, now) : null;
  // New posts and changed follows must take effect on a fresh first page even
  // during the same visit. Existing cursors retain their original positions.
  const followingIds = followingTv && !parsed
    ? (await getFollowingTvPublications(admin, followed)).map(row => row.id) : null;
  const membership = followingIds ?? directoryEligible?.map(row => row.id).sort();
  const visitId = membership
    ? `${context.visitId}:${createHash("sha256").update(JSON.stringify(membership)).digest("hex").slice(0, 40)}`
    : context.visitId;
  let query = admin.from("discovery_sessions").select("id,ordered_ids,expires_at")
    .eq("viewer_hash", context.viewerHash).eq("scope_hash", scopeHash);
  // A continuation can use an older membership, but only within this exact visit and scope.
  query = (scope.directory || followingTv) && parsed ? query.like("visit_id", `${context.visitId}:%`) : query.eq("visit_id", visitId);
  if (parsed) query = query.eq("id", parsed.id);
  const existing = await query.maybeSingle();
  if (existing.error) throw existing.error;
  if (existing.data && Date.parse(existing.data.expires_at) > Date.now()) {
    if (parsed && parsed.offset > existing.data.ordered_ids.length) throw new PublicApiError("INVALID_REQUEST", "Invalid discovery cursor.", 400);
    return { snapshot: existing.data as Snapshot, offset: parsed?.offset || 0, directoryCandidates, followed };
  }
  if (parsed) throw new PublicApiError("INVALID_REQUEST", "This feed has expired. Refresh to continue browsing.", 409);
  await enforcePublicRequestRateLimit(admin,{namespace:"discovery_snapshot",request:context.request,subject:context.viewerHash,
    windowSeconds:60,ipLimit:90,subjectLimit:30});
  const orderedIds = followingIds ?? await rankedDiscoveryIds(admin, scope, directoryEligible, workingNow, now);
  const expiresAt = new Date(now + 2*3600000).toISOString();
  // Concurrent preloads share the first committed snapshot rather than replace it.
  if (existing.data) {
    const deleted = await admin.from("discovery_sessions").delete().eq("id",existing.data.id).lte("expires_at",new Date(now).toISOString());
    if (deleted.error) throw deleted.error;
  }
  const insert = admin.from("discovery_sessions").upsert({ viewer_hash: context.viewerHash, visit_id: visitId,
    scope_hash: scopeHash, surface: scope.surface, ordered_ids: orderedIds, expires_at: expiresAt },
    { onConflict: "viewer_hash,visit_id,scope_hash", ignoreDuplicates: true });
  const inserted = await insert.select("id,ordered_ids,expires_at").maybeSingle();
  if (inserted.error) throw inserted.error;
  if (inserted.data) return { snapshot: inserted.data as Snapshot, offset: 0, directoryCandidates, followed };
  // ON CONFLICT DO NOTHING returns no representation. Read only the winner
  // for this same viewer, visit and filter, on both grid and TV.
  const saved = await admin.from("discovery_sessions").select("id,ordered_ids,expires_at")
    .eq("viewer_hash",context.viewerHash).eq("visit_id",visitId).eq("scope_hash",scopeHash).single();
  if (saved.error) throw saved.error;
  return { snapshot: saved.data as Snapshot, offset: 0, directoryCandidates, followed };
}

async function rankedDiscoveryIds(admin: SupabaseClient, scope: Scope, directoryEligible: RankingCandidate[] | null, workingNow: boolean, now: number) {
  let candidates = directoryEligible;
  if (!candidates && scope.surface === "tv") candidates = await getTvRankingCandidates(admin, scope.city, scope.venueId);
  if (!candidates) {
    const result = await admin.rpc("get_discovery_candidates", { p_surface: scope.surface, p_city: isAllMyDancrCities(scope.city) ? "" : scope.city,
      p_venue: scope.venueId || null, p_dancer_ids: scope.dancerIds || null, p_seed: PLACEMENT_VERSION,
      p_selected_video: scope.selectedVideoId || null });
    if (result.error) throw result.error;
    candidates = readRankingCandidates(result.data);
  }
  const eligible = candidates.filter(row => scope.filter !== "tonight" || Date.parse(row.availableUntil || "") > now
    || (Date.parse(row.nextShiftEndsAt || "") > now && Date.parse(row.nextShiftAt || "") <= now + 86400000));
  // The grid needs only an order. A single eligible card has no competitors,
  // so a cold club report cannot affect its placement.
  if (scope.directory && eligible.length <= 1) return eligible.map(row => row.id);
  const scores = await getPerformancePlacementScores(admin, eligible, now);
  const ranked = rankDiscovery(eligible.map((row, index) => ({ ...row, performanceScore: scores[index] })),
    { surface: scope.surface, selectedId: scope.selectedVideoId, workingNow });
  let orderedIds = ranked.map(row=>row.id);
  // Explicit newest sorting and direct links retain their meaning.
  if (scope.filter === "new") orderedIds = [...ranked].sort((a,b)=>Date.parse(b.freshAt || "1970-01-01")-Date.parse(a.freshAt || "1970-01-01")).map(row=>row.id);
  if (scope.filter === "new" && scope.selectedVideoId && orderedIds.includes(scope.selectedVideoId)) orderedIds = [scope.selectedVideoId,...orderedIds.filter(id=>id!==scope.selectedVideoId)];
  return orderedIds;
}

export function readRankingCandidates(value: unknown): RankingCandidate[] {
  if (!Array.isArray(value)) throw new Error("Discovery ranking could not be confirmed.");
  return value.map(row => {
    if (!row || !DISCOVERY_UUID.test(row.id) || !DISCOVERY_UUID.test(row.dancerId) || typeof row.city !== "string"
      || !Array.isArray(row.buckets) || row.buckets.length !== 3 || row.buckets.some((bucket: Record<string,unknown>) =>
        !bucket || ["impressions","actions","engaged","completed"].some(key=>typeof bucket[key] !== "number" || !Number.isFinite(bucket[key]) || (bucket[key] as number)<0))) {
      throw new Error("Discovery ranking could not be confirmed.");
    }
    return row as RankingCandidate;
  });
}

export function followingVersion(ids: string[]) {
  return createHash("sha256").update(ids.join(",")).digest("hex").slice(0, 24);
}

export async function getFollowingDancers(admin: SupabaseClient, userId: string) {
  const ids: string[] = [];
  let after: string | null = null;
  for (;;) {
    let query = admin.from("follows").select("dancer_id").eq("customer_id", userId)
      .order("dancer_id", { ascending: true }).limit(1000);
    if (after) query = query.gt("dancer_id", after);
    const result = await query;
    if (result.error) throw result.error;
    if (!result.data?.length) return ids;
    ids.push(...result.data.map(row => row.dancer_id));
    if (result.data.length < 1000) return ids;
    after = result.data.at(-1)!.dancer_id;
  }
}

// Following needs no performance scores or shift joins. Read just the public
// video IDs and dates for this account, in batches small enough for PostgREST.
export async function getFollowingTvPublications(admin: SupabaseClient, ids: string[], latestOnly = false) {
  const now = new Date().toISOString();
  const rows: { id: string; published_at: string }[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    let after: string | undefined;
    for (;;) {
      let query = admin.from("mydancr_tv_videos")
        .select("id,published_at,dancer_profiles!inner(id)").in("dancer_id", ids.slice(i, i + 100))
        .eq("status", "approved").gte("duration_seconds", 1).lte("duration_seconds", 30)
        .lte("published_at", now).or(`expires_at.is.null,expires_at.gt.${now}`)
        .eq("dancer_profiles.status", "approved").eq("dancer_profiles.verification_status", "approved")
        .eq("dancer_profiles.is_public", true).is("dancer_profiles.disabled_at", null);
      if (after) query = query.gt("id", after);
      const { data, error } = await (latestOnly
        ? query.order("published_at", { ascending: false }).limit(1)
        : query.order("id").limit(1000));
      if (error) throw error;
      if (!data?.length) break;
      rows.push(...data);
      if (latestOnly || data.length < 1000) break;
      after = data.at(-1)!.id;
    }
  }
  return rows.sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at) || b.id.localeCompare(a.id));
}

export async function rankPublicGrid<T extends { id: string; venueId?: string | null }>(admin: SupabaseClient, context: DiscoveryContext | null, city: string, rows: T[], pageKey?: string): Promise<(T & { discovery?: DiscoveryPlacement })[]> {
  if (!context) return pinGridProfile(await orderByPerformance(admin, rows, row => ({ dancerId: row.id, venueId: row.venueId }), row => row.id));
  if (!rows.length) return [];
  // A batch must never reuse another page's IDs or exclude newly eligible rows.
  const gridPage = pageKey === undefined ? undefined : createHash("sha256")
    .update(JSON.stringify([pageKey, rows.map(row => row.id).sort()])).digest("hex");
  const { snapshot } = await discoverySnapshot(admin,context,{surface:"grid",city,dancerIds:rows.map(row=>row.id),gridPage});
  const byId = new Map(rows.map(row=>[row.id,row]));
  const ordered = snapshot.ordered_ids.flatMap((id,position)=>{
    const row=byId.get(id); return row ? [{...row,discovery:{session:snapshot.id,position}}] : [];
  });
  // New approvals enter on the next visit to preserve the current ordering.
  return ordered;
}
