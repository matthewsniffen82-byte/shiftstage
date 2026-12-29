import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { DancerPlacementScorecard } from "./dancer-analytics-types";

function transientCacheFailure(error: { code?: string } | null) {
  return error && ["SUPABASE_UNAVAILABLE", "57014", "53300", "08006", "PGRST000", "PGRST001", "PGRST002"].includes(error.code || "");
}

type StoredScores = { computedAt: number; scores: Map<string, DancerPlacementScorecard> };

export async function readPerformanceScoreCache(admin: SupabaseClient, venueIds: string[], version: string, now: number) {
  const result = new Map<string, StoredScores>();
  if (!venueIds.length) return result;
  // Never transfer expired club reports. Keep the local expiry and scope checks
  // too, including when Postgres timestamps have sub-millisecond precision.
  const { data, error } = await admin.from("venue_performance_score_cache").select("venue_id,computed_at,scores")
    .in("venue_id", venueIds).eq("score_version", version)
    .gt("computed_at", new Date(now - 60_000).toISOString()).lte("computed_at", new Date(now).toISOString());
  if (error) {
    if (!transientCacheFailure(error)) throw error;
    console.warn("Performance score cache read unavailable", { code: error.code });
    return result;
  }
  for (const { venue_id: venueId, computed_at, scores } of data || []) {
    const computedAt = Date.parse(computed_at);
    if (!Number.isFinite(computedAt) || computedAt > now || computedAt + 60_000 <= now) continue;
    if (!venueIds.includes(venueId) || result.has(venueId) || !Array.isArray(scores)
      || scores.some(row => !Array.isArray(row) || row.length !== 2
        || typeof row[0] !== "string" || row[1]?.venueId !== venueId || !row[1]?.scores)) {
      throw new Error("Stored performance scores could not be confirmed.");
    }
    result.set(venueId, { computedAt, scores: new Map(scores) });
  }
  return result;
}

export async function storePerformanceScoreCache(admin: SupabaseClient, venueId: string, version: string,
  computedAt: number, scores: Map<string, DancerPlacementScorecard>) {
  const { error } = await admin.rpc("store_venue_performance_scores", {
    p_venue_id: venueId, p_version: version, p_computed_at: new Date(computedAt).toISOString(), p_scores: [...scores],
  });
  if (error) {
    if (!transientCacheFailure(error)) throw error;
    // The fresh full-cohort result is still valid. Do not repeat this write or
    // turn an optional cache outage into a public discovery outage.
    console.warn("Performance score cache write unavailable", { code: error.code });
  }
}
