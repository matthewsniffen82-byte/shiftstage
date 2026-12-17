import { NextResponse } from "next/server";
import { getDirectoryCandidates } from "@/src/lib/dancr/directory-candidates";
import { directoryStatusCounts } from "@/src/lib/dancr/discovery-service";
import { findAvailableMyDancrCity, isAllMyDancrCities } from "@/src/lib/dancr/markets";
import { apiError } from "@/src/lib/api";
import { getPublicMyDancrTvVideoCount } from "@/src/lib/dancr/tv";
import { PUBLIC_DYNAMIC_CACHE_CONTROL } from "@/src/lib/dancr/public-cache-policy";
import { createAdminSupabaseClient } from "@/src/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const requestedCity = (url.searchParams.get("city") || "").trim().slice(0, 80);
    const city = requestedCity || "Las Vegas";
    const venueId = cleanUuid(url.searchParams.get("venue"));
    const client = createAdminSupabaseClient();
    const market = findAvailableMyDancrCity(city);
    const includeNav = url.searchParams.get("nav") === "1" && !venueId
      && (market || isAllMyDancrCities(city));
    const [{ approvedVideoCount, latestPublishedAt }, counts] = await Promise.all([
      getPublicMyDancrTvVideoCount(client, { city, venueId }),
      includeNav ? navigationCounts(client, market || city) : null,
    ]);

    return NextResponse.json(
      { ok: true, city, approvedVideoCount, latestPublishedAt, ...counts },
      { headers: { "Cache-Control": PUBLIC_DYNAMIC_CACHE_CONTROL } },
    );
  } catch (error) {
    return apiError(error, "Unable to load the MyDancr TV video count.");
  }
}

// Standalone pages need the same city totals as discovery, without cards,
// ranking sessions or image URLs. A missing total must not become a false zero.
async function navigationCounts(client: ReturnType<typeof createAdminSupabaseClient>, city: string) {
  let clubs = client.from("venues").select("id", { head: true, count: "exact" })
    .eq("is_active", true).eq("has_active_club_deal", true);
  if (!isAllMyDancrCities(city)) clubs = clubs.eq("city", city);
  const [roster, venues] = await Promise.allSettled([getDirectoryCandidates(client, city), clubs]);
  return {
    workingCount: roster.status === "fulfilled" ? directoryStatusCounts(roster.value).now : null,
    clubCount: venues.status === "fulfilled" && !venues.value.error ? venues.value.count : null,
  };
}

function cleanUuid(value: string | null) {
  return value && UUID_PATTERN.test(value) ? value : undefined;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
