import { restrictClubProfile } from "@/src/lib/dancr/club-media-permissions";
import { notFound } from "next/navigation";
import { getDancerProfile, getVenueProfile } from "@/src/lib/dancr/public";
import { loadPublicDancerOpening } from "@/src/lib/dancr/public-dancer-content";
import { isActiveNfcPresence } from "@/src/lib/dancr/shift-presence";
import { canonicalVenueSlug } from "@/src/lib/dancr/venue-branding";
import { getVenueGuestColors } from "@/src/lib/dancr/venue-guest-colors";
import { venueEmbedMediaSnapshot } from "@/src/lib/dancr/venue-embed-media.mjs";
import { createAdminSupabaseClient } from "@/src/lib/supabase/admin";
import EmbeddedDancerProfile from "./EmbeddedDancerProfile";
import "@/public/profile-media-owner-controls.css";
import "@/public/profile-media-card-feed.css";
import "@/public/profile-actions-compact.css";
import "@/public/dancer-profile-layout.css";
import "@/public/dancer-profile-details.css";
import "@/public/venue-embed-profile.css";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const metadata = { title: "Dancer profile · MyDancr", robots: { index: false, follow: false } };

export default async function EmbeddedDancerPage({ params, searchParams }: {
  params: Promise<{ slug: string; dancerSlug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug: requestedSlug, dancerSlug } = await params;
  const slug = canonicalVenueSlug(requestedSlug);
  if (![slug, dancerSlug].every(value => value.length <= 160 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value))) notFound();
  const client = createAdminSupabaseClient();
  const [venue, unscoped] = await Promise.all([
    getVenueProfile(client, slug), getDancerProfile(client, dancerSlug),
  ]);
  const source = venue && unscoped ? await restrictClubProfile(client, unscoped, venue.id) : null;
  // Only publicly visible dancers currently working at this exact club.
  if (!venue || !source || source.venueId !== venue.id || !isActiveNfcPresence(source)) notFound();
  const query = await searchParams;
  const [{ pendingVideos, ...content }, colors] = await Promise.all([
    loadPublicDancerOpening(client, source, venue.id, venue),
    getVenueGuestColors(client, venue.id),
  ]);
  const media = venueEmbedMediaSnapshot(source, []);
  const profile = { ...source, ...media.profile };
  const returnQuery = new URLSearchParams();
  if (query.from === "club-dashboard") returnQuery.set("from", "club-dashboard");
  const returnHref = `/embed/venues/${slug}${returnQuery.size ? `?${returnQuery}` : ""}`;
  const destination = [venue.name, venue.address, venue.city, venue.state].filter(Boolean).join(", ");
  const venueDirectionsHref = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`;
  return <EmbeddedDancerProfile
    profile={profile}
    {...content}
    tvVideos={media.tvVideos}
    pendingVideos={pendingVideos.then(({ tvVideos, unavailable }) => ({
      tvVideos: venueEmbedMediaSnapshot(source, tvVideos).tvVideos, unavailable,
    }))}
    venueSlug={slug}
    returnHref={returnHref}
    venueDirectionsHref={venueDirectionsHref}
    accent={colors.embedAccent || "#6d28ff"}
  />;
}
