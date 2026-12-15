import { toPublicClubDeal } from "@/src/lib/dancr/public-club-deal";
import { createDancerDealAttributionToken } from "@/src/lib/dancr/deal-attribution";
import { getActiveClubDealsForVenue } from "@/src/lib/dancr/deals";
import { MAX_DANCER_PROFILE_VIDEOS } from "@/src/lib/dancr/media-limits";
import { getVenueProfile } from "@/src/lib/dancr/public";
import { getPublicMyDancrTvFeed } from "@/src/lib/dancr/tv";
import { isActiveNfcPresence } from "@/src/lib/dancr/shift-presence";
import { dancerProfileMediaVenue } from "./dancer-profile-media-scope";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { DancerProfile, VenueSummary } from "./types";

// Start the same venue-scoped TV read alongside the portrait actions. The
// opening page can stream it to the gallery without blocking the photo tab.
export async function loadPublicDancerOpening(client: SupabaseClient, profile: DancerProfile, venueId?: string, loadedVenue?: VenueSummary) {
  const activeShift = profile.upcomingShifts.find(shift => isActiveNfcPresence(shift));
  let secondaryUnavailable = false;
  const optionalFailure = () => {
    if (!secondaryUnavailable) console.warn("PUBLIC_PROFILE_SECONDARY_CONTENT_UNAVAILABLE");
    secondaryUnavailable = true;
  };
  const pendingVideos = getPublicMyDancrTvFeed(client, {
    city: profile.city,
    dancerId: profile.id,
    venueId: dancerProfileMediaVenue(profile, venueId),
    includeDeals: false,
    limit: MAX_DANCER_PROFILE_VIDEOS,
  }).then(videos => ({
    tvVideos: videos.map(({ id, videoUrl, posterUrl, durationSeconds, likeCount, isPinned, publishedAt, mobilePlaybackAvailable }) =>
      ({ id, videoUrl, posterUrl, durationSeconds, likeCount, isPinned, publishedAt, mobilePlaybackAvailable })),
    unavailable: false,
  })).catch(() => {
    console.warn("PUBLIC_PROFILE_VIDEOS_UNAVAILABLE");
    return { tvVideos: [], unavailable: true };
  });
  const [activeDeals, actionVenue] = await Promise.all([
    activeShift?.venueId
      ? getActiveClubDealsForVenue(client, activeShift.venueId).catch(() => { optionalFailure(); return []; })
      : Promise.resolve([]),
    loadedVenue && loadedVenue.id === activeShift?.venueId && loadedVenue.slug === activeShift.venueSlug
      ? loadedVenue
      : activeShift?.venueSlug
        ? getVenueProfile(client, activeShift.venueSlug).catch(() => { optionalFailure(); return null; })
        : null,
  ]);
  const dancerAttributionEligible = Boolean(
    activeShift && activeShift.shiftSource !== "demo_locked",
  );
  const dealAttributionTokens = activeShift && dancerAttributionEligible
    ? Object.fromEntries(activeDeals.map((deal) => [deal.id, createDancerDealAttributionToken({
        dancerId: profile.id,
        venueId: activeShift.venueId,
        dealId: deal.id,
        shiftId: activeShift.id,
      })]))
    : {};

  return { activeDeals: activeDeals.map(toPublicClubDeal), pendingVideos, actionVenue, dealAttributionTokens, secondaryUnavailable };
}

// Presence checks must still verify the complete media set before responding.
export async function loadPublicDancerContent(...args: Parameters<typeof loadPublicDancerOpening>) {
  const { pendingVideos, ...content } = await loadPublicDancerOpening(...args);
  const { tvVideos, unavailable } = await pendingVideos;
  return { ...content, tvVideos, secondaryUnavailable: unavailable || content.secondaryUnavailable };
}
