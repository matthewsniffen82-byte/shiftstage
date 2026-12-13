import { restrictClubProfile } from "@/src/lib/dancr/club-media-permissions";
import { NextResponse } from "next/server";
import { apiError } from "@/src/lib/api";
import { getDancerProfile, getVenueProfile } from "@/src/lib/dancr/public";
import { loadPublicDancerContent } from "@/src/lib/dancr/public-dancer-content";
import { isActiveNfcPresence } from "@/src/lib/dancr/shift-presence";
import { createAdminSupabaseClient } from "@/src/lib/supabase/admin";
import { venueEmbedMediaUrl, venueEmbedMediaSrcSet, venueEmbedMediaRevision, venueEmbedMediaSnapshot } from "@/src/lib/dancr/venue-embed-media.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };

export async function GET(_request: Request, context: { params: Promise<{ slug: string; dancerSlug: string }> }) {
  try {
    const { slug, dancerSlug } = await context.params;
    if (![slug, dancerSlug].every(value => value.length <= 160 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value))) {
      return NextResponse.json({ ok: false, error: "Profile unavailable." }, { status: 404, headers });
    }
    const client = createAdminSupabaseClient();
    const [venue, unscoped] = await Promise.all([
      getVenueProfile(client, slug), getDancerProfile(client, dancerSlug),
    ]);
    const profile = venue && unscoped ? await restrictClubProfile(client, unscoped, venue.id) : null;
    if (!venue || !profile || profile.venueId !== venue.id || !isActiveNfcPresence(profile)) {
      return NextResponse.json({ ok: false, error: "This dancer is no longer working here or their profile is unavailable." }, { status: 404, headers });
    }
    const query = _request ? new URL(_request.url).searchParams : null;
    const presenceOnly = query?.get("presence") === "1";
    if (presenceOnly && query?.get("media") !== "1") {
      return NextResponse.json({ ok: true }, { headers });
    }
    const content = await loadPublicDancerContent(client, profile, venue.id, venue);
    if (presenceOnly) {
      // A failed media read cannot confirm that already displayed media is safe.
      if (content.secondaryUnavailable) {
        return NextResponse.json({ ok: false, error: "Unable to confirm profile media." }, { status: 503, headers });
      }
      return NextResponse.json({ ok: true, mediaRevision: venueEmbedMediaRevision(profile, content.tvVideos),
        media: venueEmbedMediaSnapshot(profile, content.tvVideos) }, { headers });
    }
    return NextResponse.json({ ok: true, venue: { id: venue.id, slug: venue.slug, name: venue.name }, profile: {
      id: profile.id, slug: profile.slug, stageName: profile.stageName, city: profile.city,
      primaryPhotoUrl: venueEmbedMediaUrl(profile.primaryPhotoUrl),
      photos: profile.photos.map(photo => ({ id: photo.id, imageUrl: venueEmbedMediaUrl(photo.imageUrl), imageSrcSet: venueEmbedMediaSrcSet(photo.imageSrcSet) })),
      videos: content.tvVideos.map(video => ({ id: video.id, videoUrl: venueEmbedMediaUrl(video.videoUrl), posterUrl: venueEmbedMediaUrl(video.posterUrl) })),
      secondaryUnavailable: content.secondaryUnavailable,
    } }, { headers });
  } catch (error) { return apiError(error, "Unable to load this profile.", 500); }
}
