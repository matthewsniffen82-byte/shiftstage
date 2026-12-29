import { directoryFilter, directoryVenue, parseDiscoveryCursor } from "@/src/lib/dancr/discovery-pagination";
import { toPublicClubDeal } from "@/src/lib/dancr/public-club-deal";
import { getRankedDirectoryPage } from "@/src/lib/dancr/public-directory";
import { getPublicClubLineups } from "@/src/lib/dancr/public-club-lineups";
import type { DancerCard } from "@/src/lib/dancr/types";
import { PublicApiError } from "@/src/lib/api-error-policy";
import { enforcePublicRequestRateLimit, PublicRequestRateLimitError } from "@/src/lib/dancr/public-request-rate-limit";
import { requestClientAddress } from "@/src/lib/security/request-client-address";
import { findAvailableMyDancrCity, isAllMyDancrCities, MYDANCR_ALL_CITIES } from "@/src/lib/dancr/markets";
import { NextResponse } from "next/server";
import { createDancerDealAttributionToken } from "@/src/lib/dancr/deal-attribution";
import { getActiveClubDealListsForVenues } from "@/src/lib/dancr/deals";
import {
  formatVenueHours,
  getPublicVenuePopularity,
} from "@/src/lib/dancr/public";
import { PRIVATE_NO_STORE_CACHE_CONTROL, PUBLIC_DYNAMIC_CACHE_CONTROL } from "@/src/lib/dancr/public-cache-policy";
import { responsivePublicImage } from "@/src/lib/dancr/responsive-image";
import { verifiedVenueLogoUrl } from "@/src/lib/dancr/venue-branding";
import { createAdminSupabaseClient } from "@/src/lib/supabase/admin";
import { safeErrorMetadata } from "@/src/lib/security/safe-error-metadata";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VENUE_PAGE_SIZE = 200;

export async function GET(request: Request) {
  const startedAt = Date.now();
  let city = "Las Vegas";

  try {
    const url = new URL(request.url);
    city = (url.searchParams.get("city") ?? city).trim();
    const availableCity = findAvailableMyDancrCity(city);
    if (city.length > 80 || (!availableCity && !isAllMyDancrCities(city))) {
      return NextResponse.json(
        { ok: false, error: "Choose a valid city." },
        { status: 400, headers: { "cache-control": "private, no-store" } },
      );
    }
    city = availableCity || MYDANCR_ALL_CITIES;

    let cursor: string, filter: "all" | "now" | "not_now", venueId: string | undefined;
    try {
      cursor = parseDiscoveryCursor(url.searchParams.get("cursor"), city);
      filter = directoryFilter(url.searchParams.get("filter"));
      venueId = directoryVenue(url.searchParams.get("venue"));
    }
    catch {
      return NextResponse.json({ ok: false, error: "Invalid discovery cursor." },
        { status: 400, headers: { "cache-control": "private, no-store" } });
    }
    const part = url.searchParams.get("part") || "all";
    if (!["all", "dancers", "venues", "clubs"].includes(part)) return NextResponse.json(
      { ok: false, error: "Invalid discovery response." }, { status: 400, headers: { "cache-control": PRIVATE_NO_STORE_CACHE_CONTROL } });
    const client = createAdminSupabaseClient();
    if (part === "clubs") await enforcePublicRequestRateLimit(client, {
      namespace: "public_club_directory", request, subject: requestClientAddress(request),
      windowSeconds: 60, ipLimit: 90, subjectLimit: 90,
    });
    const pageDeals: Awaited<ReturnType<typeof getActiveClubDealListsForVenues>> = new Map();
    async function loadPageDeals(ids: string[]) {
      const deals = await getActiveClubDealListsForVenues(client, ids);
      // Remember empty results too. These reads are local to this request.
      for (const id of ids) pageDeals.set(id, deals.get(id) || []);
    }
    const discoveryPromise = part === "venues" || part === "clubs"
      ? Promise.resolve({ dancers: [] as DancerCard[], tonightDancers: [] as DancerCard[], nextCursor: null, statusCounts: undefined, cookie: null })
      : getRankedDirectoryPage(client, request, { city, cursor, filter, venueId,
          loadOpeningVenues: part === "dancers" ? loadPageDeals : undefined });
    const venueDataPromise = part === "dancers"
      ? Promise.resolve({ venueRows: [], activeDeals: new Map() as Awaited<ReturnType<typeof getActiveClubDealListsForVenues>>,
          venuePopularityById: new Map() as Awaited<ReturnType<typeof getPublicVenuePopularity>>, lineups: null })
      : (async () => {
      const page = async (start: number) => {
        let venueQuery = client
          .from("venues")
          .select(
            "id, slug, name, city, state, address, latitude, longitude, opens_at, closes_at, open_days, weekly_hours, cover_image_storage_path, logo_storage_path",
          )
          .eq("is_active", true)
          .eq("has_active_club_deal", true)
          .order("name", { ascending: true })
          .order("id").range(start, start + VENUE_PAGE_SIZE - 1);
        if (!isAllMyDancrCities(city)) venueQuery = venueQuery.eq("city", city);
        const { data, error } = await venueQuery;
        if (error) throw error;
        return data || [];
      };
      const venues = (async () => {
        const venueRows: Awaited<ReturnType<typeof page>> = [];
        for (;;) {
          const more = await page(venueRows.length);
          venueRows.push(...more);
          if (more.length < VENUE_PAGE_SIZE) break;
        }
        return { venueRows, venueIds: venueRows.map(venue => venue.id) };
      })();
      async function byClub<T>(ids: string[], load: (db: typeof client, ids: string[]) => Promise<Map<string, T>>) {
        const result = new Map<string, T>();
        for (let i = 0; i < ids.length; i += 80) {
          for (const [id, value] of await load(client, ids.slice(i, i + 80))) result.set(id, value);
        }
        return result;
      }
      // The club lineup can read city candidates while the venue query runs.
      // Only the resolved public venue IDs may be used for portrait selection.
      const [{ venueRows }, activeDeals, venuePopularityById, lineups] = await Promise.all([
        venues,
        venues.then(({ venueIds }) => byClub(venueIds, getActiveClubDealListsForVenues)),
        venues.then(({ venueIds }) => byClub(venueIds, getPublicVenuePopularity)),
        part === "clubs" ? getPublicClubLineups(client, city, venues.then(({ venueIds }) => venueIds)) : null,
      ]);
      return { venueRows, activeDeals, venuePopularityById, lineups };
    })();
    const [directory, venueData] = await Promise.all([
      discoveryPromise,
      venueDataPromise,
    ]);
    const discovery = venueData.lineups ? { ...directory, ...venueData.lineups } : directory;
    const { venueRows, venuePopularityById } = venueData;
    // The verified card always wins if a dancer changed clubs or a withdrawn
    // profile was backfilled. Never sign or publish from a ranking hint.
    if (part === "dancers") {
      const missing = new Set<string>();
      for (const { venueId } of [...discovery.dancers, ...discovery.tonightDancers]) {
        if (venueId && !pageDeals.has(venueId)) missing.add(venueId);
      }
      if (missing.size) await loadPageDeals([...missing]);
    }
    const activeDeals = part === "dancers" ? pageDeals : venueData.activeDeals;
    const rankedDancers = discovery.dancers;
    const rankedTonight = discovery.tonightDancers;

    const venues = venueRows.map((venue) => {
      const coverImage = responsivePublicImage(
        client,
        "venue-cover-images",
        venue.cover_image_storage_path,
      );
      const logoImage = responsivePublicImage(client, "venue-logo-images", venue.logo_storage_path);
      return {
        id: venue.id,
        ...(venueData.lineups ? { workingNowCount: venueData.lineups.statusCounts.nowByVenue[venue.id] || 0 } : {}),
        slug: venue.slug,
        name: venue.name,
        city: venue.city,
        state: venue.state,
        address: venue.address,
        latitude: venue.latitude,
        longitude: venue.longitude,
        openDays: venue.open_days,
        weeklyHours: venue.weekly_hours,
        hoursLabel: formatVenueHours(venue.opens_at, venue.closes_at),
        coverImageUrl: coverImage?.imageUrl || null,
        coverImageSrcSet: coverImage?.imageSrcSet || null,
        coverImageWidth: coverImage?.imageWidth || null,
        coverImageHeight: coverImage?.imageHeight || null,
        logoImageUrl: logoImage?.imageUrl || verifiedVenueLogoUrl(venue.slug),
        logoImageSrcSet: logoImage?.imageSrcSet || null,
        logoImageWidth: logoImage?.imageWidth || null,
        logoImageHeight: logoImage?.imageHeight || null,
        activeDeals: (activeDeals.get(venue.id) || []).map(toPublicClubDeal),
        activeDeal: activeDeals.get(venue.id)?.[0] ? toPublicClubDeal(activeDeals.get(venue.id)![0]) : null,
        popularity: venuePopularityById.get(venue.id) || {
          followerCount: 0,
          directionRequests30d: 0,
          profileViews30d: 0,
        },
      };
    });
    const compact = part === "dancers" && !venueId && filter !== "all" && url.searchParams.get("cards") === "1";
    const withActiveDeal = (dancer: (typeof discovery.dancers)[number]) => {
      const dancerDeals = (dancer.venueId ? activeDeals.get(dancer.venueId) || [] : []).map(toPublicClubDeal);
      const activeDeal = dancerDeals[0] || null;
      const commissionEligible = dancer.shiftSource !== "demo_locked";
      const dealAttributionTokens = commissionEligible && dancer.venueId && dancer.shiftId
        ? Object.fromEntries(dancerDeals.map((deal) => [
            deal.id,
            createDancerDealAttributionToken({
              dancerId: dancer.id,
              venueId: dancer.venueId as string,
              dealId: deal.id,
              shiftId: dancer.shiftId as string,
            }),
          ]))
        : {};
      // Compress only after club approval, pinning and main photo selection.
      // The grid already has the main URL and responsive sizes. Keep its like
      // metadata so the first thumbnail works even during a slow gallery read.
      const primary = dancer.galleryPhotoUrls?.indexOf(dancer.primaryPhotoUrl || "") ?? -1;
      const opening = compact && primary >= 0 && dancer.slug ? {
        galleryCount: dancer.galleryPhotoUrls!.length,
        galleryPhotoUrls: undefined, galleryPhotoSrcSets: undefined, galleryPhotoSortOrders: undefined,
        galleryPhotoIds: dancer.galleryPhotoIds?.slice(primary, primary + 1),
        galleryPhotoLikeCounts: dancer.galleryPhotoLikeCounts?.slice(primary, primary + 1),
        galleryPhotoPins: dancer.galleryPhotoPins?.slice(primary, primary + 1),
        ...(dancer.avatarPhotoUrl === dancer.primaryPhotoUrl ? { avatarPhotoSrcSet: undefined } : {}),
      } : {};
      return {
        ...dancer,
        ...opening,
        activeDeals: dancerDeals,
        activeDeal,
        dealAttributionTokens,
        dealAttributionToken: commissionEligible && activeDeal && dancer.venueId && dancer.shiftId
          ? dealAttributionTokens[activeDeal.id]
          : null,
      };
    };

    return NextResponse.json(
      {
        ok: true,
        city,
        ...(part !== "venues" ? {
          nextCursor: discovery.nextCursor,
          statusCounts: discovery.statusCounts,
          dancers: rankedDancers.map(withActiveDeal),
          tonightDancers: compact ? rankedTonight.map(({ id, city }) => ({ id, city })) : rankedTonight.map(withActiveDeal),
        } : {}),
        ...(part !== "dancers" ? { venues } : {}),
      },
      {
        headers: {
          "cache-control": discovery.dancers.some(dancer => dancer.metricsUnavailable)
            || [...venuePopularityById.values()].some(venue => venue.metricsUnavailable)
            ? PRIVATE_NO_STORE_CACHE_CONTROL : PUBLIC_DYNAMIC_CACHE_CONTROL,
          ...(discovery.cookie ? { "set-cookie": discovery.cookie } : {}),
          "server-timing": `discovery;dur=${Date.now() - startedAt}`,
        },
      },
    );
  } catch (error) {
    if (error instanceof PublicApiError) return NextResponse.json({ ok: false, error: error.message },
      { status: error.status, headers: { "cache-control": PRIVATE_NO_STORE_CACHE_CONTROL } });
    if (error instanceof PublicRequestRateLimitError) return NextResponse.json({ ok: false, error: "Please wait before refreshing discovery." },
      { status: 429, headers: { "cache-control": PRIVATE_NO_STORE_CACHE_CONTROL, "retry-after": String(error.retryAfterSeconds) } });
    console.error("PUBLIC_DISCOVERY_LOAD_FAILED", {
      ...safeErrorMetadata(error),
    });
    return NextResponse.json(
      { ok: false, error: "Unable to load live discovery." },
      { status: 500, headers: { "cache-control": "private, no-store" } },
    );
  }
}
