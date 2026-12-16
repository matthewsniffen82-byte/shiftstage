import { NextResponse } from "next/server";
import { apiError } from "@/src/lib/api";
import { restrictClubProfile } from "@/src/lib/dancr/club-media-permissions";
import { dancerProfileMediaVenue } from "@/src/lib/dancr/dancer-profile-media-scope";
import { MYDANCR_ALL_CITIES } from "@/src/lib/dancr/markets";
import { getDancerProfile, getLiveDancerDiscovery } from "@/src/lib/dancr/public";
import { PRIVATE_NO_STORE_CACHE_CONTROL, PUBLIC_DYNAMIC_CACHE_CONTROL } from "@/src/lib/dancr/public-cache-policy";
import { createAdminSupabaseClient } from "@/src/lib/supabase/admin";
import type { DancerProfile, ShiftSummary } from "@/src/lib/dancr/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const PUBLIC_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

type RouteContext = {
  params: Promise<{ slug: string }>;
};

export async function GET(_request: Request, context: RouteContext) {
  try {
    const { slug } = await context.params;
    if (!PUBLIC_SLUG_PATTERN.test(slug) || slug.length > 100) {
      return NextResponse.json({ ok: false, error: "Dancer profile not found." }, { status: 404 });
    }
    const client = createAdminSupabaseClient();
    const requestedVenueId = new URL(_request.url).searchParams.get("venue");
    if (requestedVenueId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestedVenueId)) {
      return NextResponse.json({ ok: false, error: "Invalid club." }, { status: 400 });
    }
    const galleryId = new URL(_request.url).searchParams.get("gallery");
    if (galleryId !== null) {
      if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(galleryId)) {
        return NextResponse.json({ ok: false }, { status: 400 });
      }
      // Re-run the same public eligibility and club media checks as the grid.
      // Never substitute a different club or the personal gallery after a move.
      const { dancers: [card] } = await getLiveDancerDiscovery(client, MYDANCR_ALL_CITIES, null, [galleryId], { includeMetrics: false });
      if (!card || card.slug !== slug || (card.venueId || null) !== requestedVenueId) {
        return NextResponse.json({ ok: false }, { status: 404, headers: { "Cache-Control": PRIVATE_NO_STORE_CACHE_CONTROL } });
      }
      const { id, venueId, primaryPhotoUrl, galleryPhotoUrls, galleryPhotoSrcSets, galleryPhotoIds, galleryPhotoLikeCounts, galleryPhotoPins } = card;
      return NextResponse.json({ ok: true, gallery: {
        id, venueId, primaryPhotoUrl, galleryPhotoUrls, galleryPhotoSrcSets, galleryPhotoIds, galleryPhotoLikeCounts, galleryPhotoPins,
      } }, { headers: { "Cache-Control": PRIVATE_NO_STORE_CACHE_CONTROL } });
    }
    const personalProfile = await getDancerProfile(client, slug);
    const venueId = dancerProfileMediaVenue(personalProfile, requestedVenueId);
    const profile = personalProfile && venueId ? await restrictClubProfile(client, personalProfile, venueId) : personalProfile;

    if (!profile) {
      return NextResponse.json({ ok: false, error: "Dancer profile not found." }, { status: 404 });
    }

    return NextResponse.json(
      { ok: true, profile: toPublicDancerProfile(profile) },
      { headers: { "Cache-Control": profile.metricsUnavailable ? PRIVATE_NO_STORE_CACHE_CONTROL : PUBLIC_DYNAMIC_CACHE_CONTROL } },
    );
  } catch (error) {
    return apiError(error, "Unable to load dancer profile.", 500);
  }
}

function toPublicDancerProfile(profile: DancerProfile) {
  const { shiftEndsAt, upcomingShifts, ...publicProfile } = profile;
  return {
    ...publicProfile,
    upcomingShifts: upcomingShifts.map(toPublicShiftSummary),
  };
}

function toPublicShiftSummary(shift: ShiftSummary) {
  const { endsAt, ...publicShift } = shift;
  return publicShift;
}
