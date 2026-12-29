import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { DancerPerformance } from "./venue-analytics";
import type { DancerPlacementScorecard } from "./dancer-analytics-types";
import { DANCER_PLACEMENT_DAYS, DANCER_PLACEMENT_PERIOD, DANCER_SCORE_CATEGORIES, DANCER_SCORE_VERSION, scoreVenueDancers } from "./venue-dancer-scores";
import { readPerformanceScoreCache, storePerformanceScoreCache } from "./performance-score-cache";

export const PLACEMENT_PERIOD = DANCER_PLACEMENT_PERIOD;
export const PLACEMENT_VERSION = `performance-${DANCER_SCORE_VERSION}-${PLACEMENT_PERIOD}`;
type Identity = { dancerId: string; venueId?: string | null };
const DAY = 86_400_000;
// Cache only calculated score summaries, never names or the raw report. Concurrent public
// requests share one report per club; a new visit sees updates within a minute.
const scoreCache = new Map<string, { expires: number; scores: Promise<Map<string, DancerPlacementScorecard>> }>();

async function loadVenueScores(admin: SupabaseClient, venueIds: string[], now: number, refreshAhead = false) {
  const threshold = now + (refreshAhead ? 30_000 : 0);
  const pending = new Map<string, Promise<Map<string, DancerPlacementScorecard>>>();
  const missing = venueIds.filter(id => {
    const cached = scoreCache.get(PLACEMENT_VERSION + ":" + id);
    if (!cached || cached.expires <= threshold) return true;
    pending.set(id, cached.scores);
    return false;
  });
  if (missing.length) {
    const batch = readPerformanceScoreCache(admin, missing, PLACEMENT_VERSION, now);
    // Reserve each promise before yielding so overlapping grids share the work.
    for (const id of missing) pending.set(id, venueScores(admin, id, now, threshold, batch));
  }
  return Promise.all(venueIds.map(id => pending.get(id)!));
}

function venueScores(admin: SupabaseClient, venueId: string, now: number, threshold: number,
  batch: ReturnType<typeof readPerformanceScoreCache>) {
  const key = PLACEMENT_VERSION + ":" + venueId;
  const periodStart = new Date(now - DANCER_PLACEMENT_DAYS * DAY).toISOString();
  const scores = Promise.resolve().then(async () => {
    const persisted = (await batch).get(venueId);
    if (persisted && persisted.computedAt + 60_000 > threshold) {
      entry.expires = persisted.computedAt + 60_000;
      return persisted.scores;
    }
    const { data, error } = await admin.rpc("get_venue_performance_analytics", {
      p_venue_id: venueId,
      p_since: periodStart,
      p_until: new Date(now).toISOString(),
      p_tonight_since: new Date(now - DAY).toISOString(),
      p_tonight_until: new Date(now).toISOString(),
    });
    if (error) throw error;
    if (!Array.isArray(data?.performance?.dancers)) throw new Error("Dancer performance could not be confirmed.");
    // Score the full cohort, exactly as the venue dashboard does, before
    // applying public eligibility, filters or pagination.
    const computed = new Map(scoreVenueDancers(data.performance.dancers as DancerPerformance[], PLACEMENT_PERIOD)
      .map(row => [row.dancer.id, { venueId, periodStart, periodEnd: new Date(now).toISOString(),
        externalHours: typeof row.dancer.internal.rosterExternalHours === "number"
          && Number.isFinite(row.dancer.internal.rosterExternalHours) && row.dancer.internal.rosterExternalHours >= 0
          && Number(row.dancer.internal.rosterExternalTrackedHours) > 0
          ? row.dancer.internal.rosterExternalHours : null,
        scores: Object.fromEntries(Object.entries(row.scores).map(([key, score]) => [key,
          { value: score.value, reason: score.reason, confidence: score.confidence, evidence: score.evidence }])) as DancerPlacementScorecard["scores"],
      }]));
    await storePerformanceScoreCache(admin, venueId, PLACEMENT_VERSION, now, computed);
    return computed;
  });
  const entry = { expires: now + 60_000, scores };
  scoreCache.delete(key);
  scoreCache.set(key, entry);
  if (scoreCache.size > 256) scoreCache.delete(scoreCache.keys().next().value!);
  void scores.catch(() => { if (scoreCache.get(key) === entry) scoreCache.delete(key); });
  return scores;
}

// Grid snapshots live for two hours. Use the expiry index to skip idle
// periods, then refresh a bounded set of recently requested score summaries.
// Never cache eligibility, club permissions, check-ins or a visitor's order.
export async function warmDirectoryScores(admin: SupabaseClient, now = Date.now()) {
  const recent = await admin.from("discovery_sessions").select("id")
    .gt("expires_at", new Date(now + 117 * 60_000).toISOString()).eq("surface", "grid").limit(1);
  if (recent.error) throw recent.error;
  if (!recent.data?.length) return 0;
  const due = await admin.from("venue_performance_score_cache").select("venue_id")
    .eq("score_version", PLACEMENT_VERSION)
    .gt("computed_at", new Date(now - 3 * 60_000).toISOString())
    .lte("computed_at", new Date(now - 30_000).toISOString())
    .order("computed_at").limit(8);
  if (due.error) throw due.error;
  const venues = due.data || [];
  for (let start = 0; start < venues.length; start += 2) {
    await loadVenueScores(admin, venues.slice(start, start + 2).map(row => row.venue_id), now, true);
  }
  return venues.length;
}

// Only authenticated owner routes may return these summaries to clients.
export async function getPerformancePlacementScorecards(admin: SupabaseClient, identities: readonly Identity[], now = Date.now()) {
  const venues = identities.map(row => row.venueId || null);
  const missing = [...new Set(identities.filter(row => !row.venueId).map(row => row.dancerId))];
  const affiliations = new Map<string, string>();
  for (let start = 0; start < missing.length; start += 200) {
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await admin.from("venue_dancer_affiliations").select("id,dancer_id,venue_id,approved_at")
        .in("dancer_id", missing.slice(start, start + 200)).eq("status", "active")
        .order("approved_at", { ascending: false, nullsFirst: false }).order("id", { ascending: true }).range(offset, offset + 999);
      if (error) throw error;
      for (const row of data || []) if (!affiliations.has(row.dancer_id)) affiliations.set(row.dancer_id, row.venue_id);
      if ((data || []).length < 1000) break;
    }
  }
  identities.forEach((row, index) => { venues[index] ||= affiliations.get(row.dancerId) || null; });
  const clubIds = [...new Set(venues.filter((id): id is string => Boolean(id)))];
  const reports = new Map<string, Map<string, DancerPlacementScorecard>>();
  // Bound database concurrency even for all-city grids.
  for (let start = 0; start < clubIds.length; start += 4) {
    const ids = clubIds.slice(start, start + 4);
    const batch = await loadVenueScores(admin, ids, now);
    ids.forEach((id, index) => reports.set(id, batch[index]));
  }
  return identities.map((row, index) => {
    const venue = venues[index];
    return venue ? reports.get(venue)?.get(row.dancerId) ?? null : null;
  });
}

export async function getPerformancePlacementScores(admin: SupabaseClient, identities: readonly Identity[], now = Date.now()) {
  return (await getPerformancePlacementScorecards(admin, identities, now)).map(card => card?.scores.overall.value ?? null);
}

// Club Results receive display values. The underlying scorecards stay on the server.
export async function attachWeeklyDancerScores(admin: SupabaseClient, venueId: string, dancers: DancerPerformance[], now: number, alreadyWeekly: boolean) {
  if (!dancers.length) return;
  const weekly = alreadyWeekly
    ? scoreVenueDancers(dancers, PLACEMENT_PERIOD)
    : await getPerformancePlacementScorecards(admin, dancers.map(dancer => ({ dancerId: dancer.id, venueId })), now);
  dancers.forEach((dancer, index) => {
    const scores = weekly[index]?.scores;
    dancer.dancerScore = scores?.overall.value ?? null;
    dancer.categoryScores = Object.fromEntries(DANCER_SCORE_CATEGORIES.map(key => [key, scores?.[key]?.value ?? null]));
    delete dancer.media;
  });
}

export async function orderByPerformance<T>(admin: SupabaseClient, rows: readonly T[], identity: (row: T) => Identity, id: (row: T) => string) {
  const scores = await getPerformancePlacementScores(admin, rows.map(identity));
  return rows.map((row, index) => ({ row, score: scores[index] ?? -1 }))
    .sort((a, b) => b.score - a.score || id(a.row).localeCompare(id(b.row)))
    .map(entry => entry.row);
}
