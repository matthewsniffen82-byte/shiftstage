import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const [liveShell, aesthetic] = await Promise.all([
  readFile(new URL("../outputs/index.html", import.meta.url), "utf8"),
  readFile(new URL("../public/dancr-aesthetic.v1.css", import.meta.url), "utf8"),
]);

test("venue-card secondary actions use compact labels and retain accessible names", () => {
  const venueSlide = liveShell.match(/function homeVenueDiscoveryFeedSlide\([\s\S]*?(?=\n    function homeDancerGridActionsMarkup)/)?.[0] || "";
  const clubProfileIcon = liveShell.match(/clubProfile: '([^']+)'/)?.[1] || "";

  assert.match(venueSlide, /home-venue-discovery-profile-action[\s\S]*?aria-label="Open \$\{safeName\}'s full club profile"[\s\S]*?actionButtonLabel\("clubProfile", "Club Page"\)/);
  assert.match(clubProfileIcon, /M5 20V9l7-4 7 4v11/);
  assert.doesNotMatch(clubProfileIcon, /<circle|\.01/);
  assert.match(venueSlide, /venueDirectionsMarkup\(\{[\s\S]*?venue-card-directions-action[\s\S]*?\$\{directionsMarkup\}/);
  assert.match(venueSlide, /data-share-venue[^>]*aria-label="Share \$\{safeName\} club profile"[^>]*>\$\{actionButtonLabel\("share", "Share"\)\}/);
  assert.match(venueSlide, /data-venue-follow[\s\S]*?aria-label="\$\{followsVenue \? `Unfollow \$\{safeName\}` : `Follow \$\{safeName\}`\}"[\s\S]*?actionButtonLabel\(followsVenue \? "clubCheck" : "clubPlus", followsVenue \? "Following" : "Follow"\)/);
  assert.doesNotMatch(venueSlide, /actionIconMarkup\("clubProfile"\)|actionIconMarkup\("share"\)/);
});

test("venue cards retain Club Deal availability states while TV renders the action only when active", () => {
  const venueEntry = liveShell.match(/function homeVenueDiscoveryQrMarkup\(venue\)[\s\S]*?(?=\n    function homeVenueDiscoveryFeedSlide)/)?.[0] || "";
  assert.match(venueEntry, /is-available[\s\S]*?freeEntryButtonLabel\(\)[\s\S]*?is-unavailable[\s\S]*?freeEntryButtonLabel\(\)/);
  assert.match(liveShell, /function createHomeTvFeedDealButton\(item\)[\s\S]*?createHomeTvFeedActionButton\([\s\S]*?freeEntryButtonLabel\(\)/);
  assert.match(liveShell, /if \(dealState\.key === "available"\)/);
  assert.doesNotMatch(liveShell, /home-tv-feed-deal-count">Deals</);
});

test("mobile venue actions use a horizontal discovery row while TV keeps compact glass geometry", () => {
  assert.match(aesthetic, /\.home-tv-feed-profile-action \{[\s\S]*?width: 44px !important;[\s\S]*?height: 44px !important;[\s\S]*?border-radius: 999px !important;[\s\S]*?\.home-tv-feed-profile-action \.action-icon > svg \{[\s\S]*?width: 19px !important;[\s\S]*?height: 19px !important;/);
  assert.match(aesthetic, /\.home-venue-discovery-profile-action \{[\s\S]*?width: 52px !important;[\s\S]*?height: 52px !important;[\s\S]*?border-radius: 999px !important;[\s\S]*?\.home-venue-discovery-profile-action \.action-icon > svg \{[\s\S]*?width: 21px !important;[\s\S]*?height: 21px !important;/);
  assert.match(aesthetic, /Clubs card presentation repair[\s\S]*?grid-template-columns: repeat\(4, minmax\(0, 1fr\)\) !important;[\s\S]*?\.home-venue-discovery-action-rail \.feed-card-action,[\s\S]*?width: 100% !important;[\s\S]*?height: 44px !important;[\s\S]*?border-radius: 11px !important/);
  assert.match(aesthetic, /Clubs card presentation repair[\s\S]*?\.home-venue-discovery-rail-qr\.is-available \{[\s\S]*?rgba\(34, 197, 94, 0\.5\)/);
  assert.match(aesthetic, /Active cashier NFC availability keeps one identical emerald signal on TV[\s\S]*?home-venue-discovery-rail-qr\.is-available,[\s\S]*?home-tv-feed-deal-action\.is-available[\s\S]*?0 0 20px var\(--dancr-color-success-medium\)/);
});
