import { NextResponse } from "next/server";
import { apiError } from "@/src/lib/api";
import { getVenueProfile } from "@/src/lib/dancr/public";
import { getActiveClubDealForVenue } from "@/src/lib/dancr/deals";
import { getRankedDirectoryPage } from "@/src/lib/dancr/public-directory";
import { parseDiscoveryCursor } from "@/src/lib/dancr/discovery-pagination";
import { PublicRequestRateLimitError } from "@/src/lib/dancr/public-request-rate-limit";
import { createAdminSupabaseClient } from "@/src/lib/supabase/admin";
import { venueEmbedMediaUrl, venueEmbedMediaSrcSet } from "@/src/lib/dancr/venue-embed-media.mjs";
import { getVenueGuestColors } from "@/src/lib/dancr/venue-guest-colors";

export const runtime = "nodejs";
export const preferredRegion = "pdx1";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };

// Only a single small variant is needed for the opening row. The scoped
// profile supplies the full sources when it takes over from the grid.
function thumbnailSource(srcSet?: string | null) {
  const variants = (srcSet || "").split(",").flatMap((source) => {
    const match = source.trim().match(/^(\S+)\s+(\d+)w$/);
    return match ? [{ url: match[1], width: Number(match[2]) }] : [];
  }).sort((a, b) => a.width - b.width);
  return variants.find(source => source.width >= 320)?.url || variants.at(-1)?.url;
}

function thumbnail(url: string, srcSet?: string | null) {
  return thumbnailSource(venueEmbedMediaSrcSet(srcSet, url)) || venueEmbedMediaUrl(url);
}

export async function GET(request: Request, context: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await context.params;
    const client = createAdminSupabaseClient();
    const venue = await getVenueProfile(client, slug);
    if (!venue) return NextResponse.json({ ok: false, error: "This club is unavailable." }, { status: 404, headers });
    let cursor: string;
    try { cursor = parseDiscoveryCursor(new URL(request.url).searchParams.get("cursor"), venue.city); }
    catch { return NextResponse.json({ ok: false, error: "Invalid discovery cursor." }, { status: 400, headers }); }
    // City, venue and Working Now are derived here, never from iframe query options.
    const [page, { embedAccent, configured }, activeDeal] = await Promise.all([
      getRankedDirectoryPage(client, request, { city: venue.city, venueId: venue.id, filter: "now", cursor, venueEmbed: true }),
      getVenueGuestColors(client, venue.id),
      // The opening card only needs availability. The profile owns the offer and attribution.
      getActiveClubDealForVenue(client, venue.id).catch(() => null),
    ]);
    const workingIds = new Set(page.tonightDancers.map(dancer => dancer.id));
    const dancers = page.dancers.filter(dancer => dancer.venueId === venue.id && workingIds.has(dancer.id)).map(dancer => {
      const gallery = dancer.galleryPhotoUrls || [];
      const others = gallery.map((url, index) => ({ url, index })).filter(photo => photo.url !== dancer.primaryPhotoUrl);
      return {
        id: dancer.id, slug: dancer.slug, stageName: dancer.stageName,
        identityVerified: dancer.identityVerified === true,
        primaryPhotoUrl: venueEmbedMediaUrl(dancer.primaryPhotoUrl), primaryPhotoSrcSet: venueEmbedMediaSrcSet(dancer.primaryPhotoSrcSet, dancer.primaryPhotoUrl),
        ...(dancer.avatarPhotoUrl && {
          avatarUrl: thumbnail(dancer.avatarPhotoUrl, dancer.avatarPhotoSrcSet),
          avatarFocalX: dancer.avatarPhotoFocalX ?? 50, avatarFocalY: dancer.avatarPhotoFocalY ?? 50,
        }),
        ...(gallery.length && {
          photoCount: gallery.length,
          nextThumbnails: others.slice(0, 2).map(({ url, index }) => thumbnail(url, dancer.galleryPhotoSrcSets?.[index])),
        }),
        ...(!dancer.metricsUnavailable && { goingCount: dancer.goingCount, profileViewsToday: dancer.profileViewsToday }),
      };
    });
    return NextResponse.json({ ok: true, venue: {
      id: venue.id, slug: venue.slug, name: venue.name, city: venue.city,
      // The embed header displays the public club logo at 56 CSS pixels.
      logoImageUrl: venue.logoImageUrl ? thumbnailSource(venue.logoImageSrcSet) || venue.logoImageUrl : null,
      hasActiveDeal: !!activeDeal,
      embedAccent: configured ? embedAccent || "#6d28ff" : null,
    }, dancers, nextCursor: page.nextCursor }, { headers });
  } catch (error) {
    if (error instanceof PublicRequestRateLimitError) return NextResponse.json({ ok: false, error: "Please wait before refreshing." },
      { status: 429, headers: { ...headers, "Retry-After": String(error.retryAfterSeconds) } });
    return apiError(error, "Unable to load working dancers.", 500);
  }
}
