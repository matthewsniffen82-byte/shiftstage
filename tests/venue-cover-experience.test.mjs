import assert from "node:assert/strict";
import { readFile } from "./helpers/dashboard-test-fs-promises.mjs";
import test from "node:test";
import { clubBrandFixture } from "./helpers/club-brand-render.mjs";

const [
  migration,
  venueService,
  moderationService,
  adminMediaRoute,
  adminClient,
  dashboard,
  discoveryRoute,
  publicVenuesRoute,
  publicService,
  publicVenuePage,
  venueDirectory,
  homeSource,
  aestheticSource,
] = await Promise.all([
  readFile(new URL("../supabase/migrations/202607300001_venue_cover_images.sql", import.meta.url), "utf8"),
  readFile(new URL("../src/lib/dancr/venue.ts", import.meta.url), "utf8"),
  readFile(new URL("../src/lib/dancr/venue-media-review.ts", import.meta.url), "utf8"),
  readFile(new URL("../app/api/admin/venues/media/route.ts", import.meta.url), "utf8"),
  readFile(new URL("../app/admin/AdminClient.tsx", import.meta.url), "utf8"),
  readFile(new URL("../app/dashboard/DashboardClient.tsx", import.meta.url), "utf8"),
  readFile(new URL("../app/api/public/discovery/route.ts", import.meta.url), "utf8"),
  readFile(new URL("../app/api/public/venues/route.ts", import.meta.url), "utf8"),
  readFile(new URL("../src/lib/dancr/public.ts", import.meta.url), "utf8"),
  readFile(new URL("../app/venues/[slug]/page.tsx", import.meta.url), "utf8"),
  readFile(new URL("../app/venues/page.tsx", import.meta.url), "utf8"),
  readFile(new URL("../outputs/index.html", import.meta.url), "utf8"),
  readFile(new URL("../public/dancr-aesthetic.v1.css", import.meta.url), "utf8"),
]);

test("venue cover storage is owner-scoped and public only after publication", () => {
  assert.match(migration, /cover_image_storage_path text/);
  assert.match(migration, /cover_image_updated_at timestamptz/);
  assert.match(migration, /'venue-cover-images'[\s\S]*?true[\s\S]*?image\/jpeg[\s\S]*?image\/png[\s\S]*?image\/webp/);
  assert.match(migration, /public reads venue cover images/);
  assert.match(
    migration,
    /venue owners manage own cover images[\s\S]*?venue\.owner_user_id = auth\.uid\(\)[\s\S]*?storage\.foldername\(name\)/,
  );
});

test("admin-managed venue cover uploads are validated and moderated before confirmed publication", () => {
  assert.match(venueService, /uploadVenueCoverImageByAdmin/);
  assert.match(venueService, /validateAndPrepareDancrImage\(file\)/);
  assert.match(venueService, /image\.width < 720 \|\| image\.height < 720/);
  assert.match(venueService, /MODERATION_TEMP_BUCKET/);
  assert.match(venueService, /await evaluateVenueImage\(\)[\s\S]*?evaluation\.decision === "review"[\s\S]*?await queueVenueMediaReview\(client, \{ adminId, venue, kind: "cover", image, path: tempPath, evaluation \}\);[\s\S]*?return \{ \.\.\.venue, mediaReviewPending: true \}/);
  assert.match(venueService, /evaluation\.decision !== "approved"/);
  assert.match(venueService, /const COVER_BUCKET = "venue-cover-images"/);
  assert.match(venueService, /cover_image_storage_path: finalPath/);
  assert.match(venueService, /requireVenueMediaReceipt\(data, venue\.id, "cover_image_storage_path", finalPath\)/);
  assert.match(venueService, /getVenueById\(client, venueId\)/);
  assert.match(moderationService, /function evaluateVenueImage\(\)[\s\S]*?decision: "review".*human_review_required/);
  assert.match(moderationService, /provider: "human"[\s\S]*?status: "pending_review"/);
  assert.match(moderationService, /approveVenueMediaReview[\s\S]*?rpc\("publish_reviewed_venue_image"[\s\S]*?data\.decision !== "approved".*data\.final_storage_path !== uploaded\.storagePath/);
});

test("only a MyDancr administrator can publish or remove a cover image", () => {
  assert.match(adminMediaRoute, /createRequestSupabaseContext\(request\)/);
  assert.match(adminMediaRoute, /requireAdmin/);
  assert.match(adminMediaRoute, /uploadVenueCoverImageByAdmin/);
  assert.match(adminMediaRoute, /deleteVenueCoverImageByAdmin/);
});

test("the admin prepares media and the venue reviews facts with an optional canonical customer preview", () => {
  assert.match(adminClient, /Checking and uploading club \$\{kind\}/);
  assert.match(adminClient, /accept="image\/\*,\.heic,\.heif"/);
  assert.match(adminClient, /removeVenueImage/);
  assert.match(dashboard, /venueCustomerPreviewHref[\s\S]*?venue_preview=1/);
  assert.match(dashboard, /Preview customer experience/);
  assert.doesNotMatch(dashboard, /Venue review copy · managed by MyDancr|venue-cover-panel/);
  assert.match(dashboard, /className="venue-review-package"/);
  assert.match(dashboard, /Official club information/);
  assert.match(dashboard, /profile\?\.logoImageUrl/);
  assert.doesNotMatch(dashboard, /Venue card preview|openVenueCardPreview|venue-card-preview-/);
  assert.doesNotMatch(dashboard, /profile\?\.coverImageUrl/);
});

test("approved cover media remains available to the canonical live venue experience", () => {
  assert.match(discoveryRoute, /cover_image_storage_path/);
  assert.match(discoveryRoute, /responsivePublicImage\([\s\S]*?"venue-cover-images"[\s\S]*?coverImageUrl:/);
  assert.match(publicVenuesRoute, /responsivePublicImage\([\s\S]*?"venue-cover-images"[\s\S]*?coverImageUrl:/);
  assert.match(publicService, /coverImageUrl: image\?\.imageUrl/);
  assert.match(publicService, /responsivePublicImage\([\s\S]*?"venue-cover-images"/);
  assert.match(publicVenuePage, /permanentRedirect\([\s\S]*?venue=\$\{encodeURIComponent\(venue\.slug\)\}/);
  assert.match(
    venueDirectory,
    /permanentRedirect\(homeDiscoveryHref\("venues", params\.city\)\)/,
  );
  assert.doesNotMatch(venueDirectory, /cover_image_storage_path|backgroundImage:/);
  assert.match(
    homeSource,
    /function venueVisualAttrs\(venue\)[\s\S]*?const venueCoverUrl = String\(venue\.coverImageUrl \|\| ""\)\.trim\(\)[\s\S]*?customPhotoAttrs\(venueCoverUrl, venue\.coverImageSrcSet\)/,
  );
});

test("venue cards link to the club using its official logo or a monogram", () => {
  for (const logoImageUrl of ["/uploads/official.webp", ""]) {
    const { card, feed } = clubBrandFixture({ logoImageUrl });
    for (const render of [card, feed]) {
      const html = render();
      assert.match(html, /class="club-brand-visual venue-card-link".*data-open-venue-profile="club-one".*data-venue-visual-source="logo"/);
      assert.match(html, /class="club-logo-fallback" aria-hidden="true">TC<\/span>/);
      if (logoImageUrl) assert.match(html, /data-club-logo-fit="artwork".*src="\/uploads\/official\.webp"/);
      else assert.doesNotMatch(html, /data-club-logo-fit/);
      assert.doesNotMatch(html, /never-use-this-photo|has-lineup-photo|home-discovery-feed-profile-button/);
      assert.match(html, /club-brand-location[\s\S]*?venue-card-page-action[\s\S]*?data-open-venue-profile[\s\S]*?data-share-venue/);
    }
  }
});

test("venue lineups show only dancers working now as compact avatar stacks", () => {
  const lineupHelper = homeSource.match(
    /function venueLineupMarkup\(venue, city, options = \{\}\) \{[\s\S]*?(?=\n    function venueCardQrMarkup)/,
  )?.[0] || "";
  const venueSlide = homeSource.match(
    /function homeVenueDiscoveryFeedSlide\(venue, index, total, city\) \{[\s\S]*?\n    \}/,
  )?.[0] || "";

  assert.match(
    lineupHelper,
    /venueDancers\(city, venue\.name, venue\.id\)[\s\S]*?filter\(\(profile\) => isWorkingTonight\(profile, city\)\)/,
  );
  assert.match(lineupHelper, /const visibleLimit = 5/);
  assert.doesNotMatch(lineupHelper, /club-lineup-more|>\+</);
  assert.match(lineupHelper, /role="group" aria-label="\$\{liveLabel\}"/);
  assert.doesNotMatch(lineupHelper, /on the lineup/);
  assert.match(lineupHelper, /const total = hasSummary \? venue\.workingNowCount : liveProfiles\.length/);
  assert.match(lineupHelper, /<strong>\$\{total\}<\/strong><span>now<\/span><\/span>/);
  assert.match(venueSlide, /venueLineupMarkup\(venue, city, \{ mobile: true, profiles: workingNow, eager: index < 2 \}\)/);
  assert.match(venueSlide, /home-venue-discovery-slide club-brand-card\$\{workingNow\.length \? " has-live-lineup" : ""\}/);
  assert.doesNotMatch(venueSlide, /workingNowMarkup|home-discovery-feed-status is-now/);
  assert.match(
    aestheticSource,
    /home-venue-discovery-art \.home-venue-discovery-logo-shell \{[\s\S]*?top: 5%;[\s\S]*?right: 72px;[\s\S]*?left: 18px;[\s\S]*?height: 50%;[\s\S]*?pointer-events: none;/,
  );
});

test("venue detail heroes use the official logo with the club initials as a fallback", () => {
  const branded = clubBrandFixture({ logoImageUrl: "/uploads/official.webp" }).hero();
  assert.match(branded, /class="venue-detail-logo".*data-club-logo-fit="artwork".*src="\/uploads\/official\.webp".*loading="eager"/);
  const fallback = clubBrandFixture({ logoImageUrl: "" }).hero();
  assert.match(fallback, /data-venue-visual-source="logo" role="img" aria-label="Test Club logo"/);
  assert.match(fallback, /class="club-logo-fallback" aria-hidden="true">TC<\/span>/);
  assert.doesNotMatch(fallback, /data-club-logo-fit/);
  for (const html of [branded, fallback]) assert.doesNotMatch(html, /never-use-this-photo|--custom-photo|venue_cover/);
});
