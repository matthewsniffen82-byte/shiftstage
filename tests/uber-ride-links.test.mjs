import assert from "node:assert/strict";
import { readFile } from "./helpers/dashboard-test-fs-promises.mjs";
import test from "node:test";

import {
  UBER_UNIVERSAL_LINK,
  buildUberRideUrl,
  formatPublicVenueAddress,
  publicVenueUberDestination,
} from "../src/lib/dancr/uber.ts";

function parameters(input) {
  return new URL(buildUberRideUrl(input)).searchParams;
}

function dropoff(input) {
  return JSON.parse(parameters(input).get("drop[0]"));
}

test("builds a complete Uber destination with a valid coordinate pair", () => {
  const url = buildUberRideUrl({
    name: "Sapphire Las Vegas",
    formattedAddress: "3025 S Sammy Davis Jr Dr, Las Vegas, NV 89109",
    latitude: 36.1352,
    longitude: -115.1716,
  });
  const params = new URL(url).searchParams;
  const destination = JSON.parse(params.get("drop[0]"));

  assert.equal(new URL(url).origin, "https://m.uber.com");
  assert.equal(new URL(url).pathname, "/looking");
  assert.equal(params.get("action"), "setPickup");
  assert.equal(params.get("pickup"), "my_location");
  assert.equal(destination.addressLine1, "Sapphire Las Vegas");
  assert.equal(
    destination.addressLine2,
    "3025 S Sammy Davis Jr Dr, Las Vegas, NV 89109",
  );
  assert.equal(destination.latitude, 36.1352);
  assert.equal(destination.longitude, -115.1716);
  assert.equal(params.get("dropoff[nickname]"), "Sapphire Las Vegas");
  assert.equal(
    params.get("dropoff[formatted_address]"),
    "3025 S Sammy Davis Jr Dr, Las Vegas, NV 89109",
  );
  assert.equal(params.get("dropoff[latitude]"), "36.1352");
  assert.equal(params.get("dropoff[longitude]"), "-115.1716");
});

test("allows an address-only Uber destination", () => {
  const destination = dropoff({
    name: "Sapphire",
    formattedAddress: "3025 S Sammy Davis Jr Dr, Las Vegas, NV 89109",
  });
  assert.equal(destination.addressLine2, "3025 S Sammy Davis Jr Dr, Las Vegas, NV 89109");
  assert.equal("latitude" in destination, false);
  assert.equal("longitude" in destination, false);
  assert.equal(
    parameters({
      name: "Sapphire",
      formattedAddress: "3025 S Sammy Davis Jr Dr, Las Vegas, NV 89109",
    }).has("dropoff[latitude]"),
    false,
  );
});

test("safely encodes special characters in venue names", () => {
  const url = buildUberRideUrl({
    name: "Jill's Rock & Roll Club + Lounge",
    formattedAddress: "1 Main St, Las Vegas, NV 89101",
  });
  assert.equal(
    JSON.parse(new URL(url).searchParams.get("drop[0]")).addressLine1,
    "Jill's Rock & Roll Club + Lounge",
  );
  assert.match(url, /%26/);
  assert.match(url, /%2B/);
});

test("preserves spaces, commas, and suite numbers in formatted addresses", () => {
  const address = "400 W Sunset Rd, Suite 210, Henderson, NV 89014";
  assert.equal(dropoff({ name: "Venue", formattedAddress: address }).addressLine2, address);
});

test("missing venue name returns the safe Uber fallback", () => {
  assert.equal(
    buildUberRideUrl({ name: "", formattedAddress: "1 Main St, Las Vegas, NV 89101" }),
    UBER_UNIVERSAL_LINK,
  );
});

test("missing venue address returns the safe Uber fallback", () => {
  assert.equal(
    buildUberRideUrl({ name: "Venue", formattedAddress: "" }),
    UBER_UNIVERSAL_LINK,
  );
});

test("invalid latitude suppresses the entire coordinate pair", () => {
  const destination = dropoff({
    name: "Venue",
    formattedAddress: "1 Main St, Las Vegas, NV 89101",
    latitude: 91,
    longitude: -115.1,
  });
  assert.equal("latitude" in destination, false);
  assert.equal("longitude" in destination, false);
});

test("invalid longitude suppresses the entire coordinate pair", () => {
  const destination = dropoff({
    name: "Venue",
    formattedAddress: "1 Main St, Las Vegas, NV 89101",
    latitude: 36.1,
    longitude: Number.NaN,
  });
  assert.equal("latitude" in destination, false);
  assert.equal("longitude" in destination, false);
});

test("a single supplied coordinate is never included", () => {
  const destination = dropoff({
    name: "Venue",
    formattedAddress: "1 Main St, Las Vegas, NV 89101",
    latitude: 36.1,
  });
  assert.equal("latitude" in destination, false);
  assert.equal("longitude" in destination, false);
});

test("no destination data returns the safe Uber fallback without throwing", () => {
  assert.doesNotThrow(() => buildUberRideUrl({}));
  assert.equal(buildUberRideUrl({}), UBER_UNIVERSAL_LINK);
});

test("public venue address fields form one postal destination when needed", () => {
  assert.equal(
    formatPublicVenueAddress({
      streetAddress: "123 Main St, Suite 4",
      city: "Las Vegas",
      state: "NV",
      postalCode: "89101",
    }),
    "123 Main St, Suite 4, Las Vegas, NV 89101",
  );
  assert.equal(
    formatPublicVenueAddress({
      address: "3025 S Sammy Davis Jr Dr, Las Vegas, NV 89109",
      city: "Las Vegas",
      state: "NV",
    }),
    "3025 S Sammy Davis Jr Dr, Las Vegas, NV 89109",
  );
});

test("fictional venues use the shared MyDancr destination without stale real coordinates", () => {
  const venue = {
    slug: "sapphire-las-vegas",
    name: "Blue Ember",
    address: "123 Previous Venue Address",
    city: "Las Vegas",
    state: "NV",
    latitude: 36.2,
    longitude: -115.1,
  };

  assert.equal(
    formatPublicVenueAddress(venue),
    "0000 MyDancr Ave, Las Vegas, NV 55555",
  );
  assert.deepEqual(publicVenueUberDestination(venue), {
    name: "Blue Ember",
    formattedAddress: "0000 MyDancr Ave, Las Vegas, NV 55555",
    latitude: null,
    longitude: null,
  });
  const retired = { ...venue, slug: "talk-of-the-town" };
  assert.equal(formatPublicVenueAddress(retired), "123 Previous Venue Address, Las Vegas, NV");
});

const [componentSource, componentStyles, dancerPageSource, eventRouteSource, liveShellSource, docsSource, sharedAesthetic] = await Promise.all([
  readFile(new URL("../app/components/UberRideButton.tsx", import.meta.url), "utf8"),
  readFile(new URL("../app/components/UberRideButton.module.css", import.meta.url), "utf8"),
  readFile(new URL("../app/dancers/[slug]/PublicDancerProfile.tsx", import.meta.url), "utf8"),
  readFile(new URL("../app/api/events/route.ts", import.meta.url), "utf8"),
  readFile(new URL("../outputs/index.html", import.meta.url), "utf8"),
  readFile(new URL("../docs/uber-universal-deep-links.md", import.meta.url), "utf8"),
  readFile(new URL("../public/dancr-aesthetic.v1.css", import.meta.url), "utf8"),
]);

test("the reusable control opens the free shuttle form with a destination-aware dancer CTA", () => {
  assert.match(componentSource, /function rideActionLabel\(source: UberRideSource, venueName: string\)/);
  assert.match(componentSource, /source === "dancer_profile" \? `Free Entry \+ Pickup at \$\{venueName\}` : "Free Ride \+ Entry"/);
  assert.match(componentSource, /const visibleLabel = source === "dancer_profile" && compact \? "Free Entry \+ Pickup" : compact \? "Free Ride \+ Entry" : label/);
  assert.doesNotMatch(componentSource, /"Request Uber"|`Ride to \$\{venueName\}`/);
  assert.match(componentSource, /const href = `\/rides\/\$\{encodeURIComponent\(venue.id\)\}/);
  assert.match(componentSource, /href=\{href\}/);
  assert.doesNotMatch(componentSource, /target="_blank"|buildUberRideUrl|Opens Uber/);
});

test("the reusable control hides private, unpublished, and invalid destinations", () => {
  assert.match(componentSource, /venue\.isActive === false \|\| venue\.isPublic === false/);
  assert.match(componentSource, /if \(!venue.id\) return null/);
  assert.match(dancerPageSource, /const activeShift = profile\.upcomingShifts\.find\(\(shift\) => isActiveNow\(shift\)\)/);
  assert.match(dancerPageSource, /const admissionAction = activeShift && activeDeal \? \([\s\S]*?inert=\{preview \|\| undefined\}[\s\S]*?<ClubDealCard[\s\S]*?venueId=\{activeShift\.venueId\}[\s\S]*?ctaLabel="Free Entry"/);
  assert.match(dancerPageSource, /dancerAttributionEligible \? "dancer_profile" : "club_page"/);
  assert.match(dancerPageSource, /dancerId=\{dancerAttributionEligible \? profile\.id : null\}/);
});

test("clicking the reusable free ride control isolates card navigation without recording an Uber booking", () => {
  assert.match(componentSource, /onClick=\{\(event\) => \{[\s\S]*?event\.stopPropagation\(\)/);
  assert.doesNotMatch(componentSource, /trackUberRideLinkClicked/);
  assert.match(eventRouteSource, /type === "uber_ride_link_clicked"/);
  assert.match(eventRouteSource, /const timestamp = optionalText\(body\.timestamp, "timestamp", 64\)/);
  assert.match(eventRouteSource, /session_id: uberAnalyticsSessionId\(source, sessionId, timestamp\)/);
});

test("live-shell cards gate admission on availability and isolate ride links from parent navigation", () => {
  assert.match(liveShellSource, /const fallback = "https:\/\/m\.uber\.com\/looking"/);
  assert.match(liveShellSource, /url\.searchParams\.set\("drop\[0\]", JSON\.stringify\(dropoff\)\)/);
  assert.match(liveShellSource, /function rideActionLabel\(source, venueName\)[\s\S]*?source === "dancer_profile" \? `Free Entry \+ Pickup at \$\{safeVenueName\}` : "Free Ride \+ Entry"/);
  assert.match(liveShellSource, /function homeDancerGridQrMarkup[\s\S]*?if \(!qr \|\| state\.key !== "available"\)[\s\S]*?is-unavailable[\s\S]*?is-available/);
  assert.match(liveShellSource, /function homeDancerGridActionsMarkup[\s\S]*?homeDancerGridQrMarkup\(profile\)/);
  assert.match(liveShellSource, /function homeVenueDiscoveryQrMarkup[\s\S]*?if \(venue\?\.id && venue\.activeDeal\?\.id\)[\s\S]*?is-available[\s\S]*?is-unavailable/);
  assert.match(liveShellSource, /function homeVenueDiscoveryFeedSlide[\s\S]*?homeVenueDiscoveryQrMarkup\(venue\)/);
  assert.doesNotMatch(liveShellSource, /label: "(?:Uber|Request Uber)"|label: `Ride to \$\{venue\.name\}`/);
  assert.match(liveShellSource, /document\.addEventListener\("click", \(event\) => \{[\s\S]*?\[data-free-ride-link\][\s\S]*?event\.stopPropagation\(\)[\s\S]*?\}, true\)/);
  assert.doesNotMatch(liveShellSource, /recordUberRideLinkClick|Opens Uber|Get a Ride/);
});

test("venue and dancer profiles offer entry through the club deal with touch-sized ride controls", () => {
  assert.match(liveShellSource, /function venueCardQrMarkup\(venue\)[\s\S]*?if \(venue\.activeDeal\?\.id\)[\s\S]*?venue-card-deal-action free-entry-cta[\s\S]*?data-club-deal-cta/);
  assert.match(liveShellSource, /function profileDealTileMarkup[\s\S]*?dancerProfileClubDealConfig\(profile\)[\s\S]*?profile-club-deal-qr-button free-entry-cta/);
  assert.match(componentStyles, /min-height: 44px/);
  assert.match(componentStyles, /\.venuePage[\s\S]*?width: 100%/);
  assert.match(componentStyles, /\.dancerProfile[\s\S]*?width: 100%[\s\S]*?height: 48px/);
});

test("Get a Ride stays neutral glass at rest and reserves violet fill for general interaction", () => {
  assert.match(componentStyles, /\.button \{[\s\S]*?var\(--dancr-color-avatar-ring-violet[\s\S]*?rgba\(17, 17, 24, 0\.82\)[\s\S]*?backdrop-filter: blur\(16px\)/);
  assert.match(componentStyles, /\.button:focus-visible[\s\S]*?brand-primary[\s\S]*?16%/);
  assert.match(componentStyles, /@media \(hover: hover\) and \(pointer: fine\)[\s\S]*?\.button:hover[\s\S]*?brand-primary[\s\S]*?16%/);
  assert.match(componentStyles, /-webkit-tap-highlight-color: transparent/);
  assert.match(componentStyles, /\.button:active[\s\S]*?brand-primary[\s\S]*?24%/);
  assert.match(componentStyles, /\.icon \{[\s\S]*?var\(--dancr-color-brand-core/);
  assert.doesNotMatch(componentStyles, /linear-gradient\(135deg, #6d28d9, #4c1d95\)/);
  assert.match(liveShellSource, /\.uber-ride-link \{[\s\S]*?var\(--dancr-color-brand-primary-medium\)[\s\S]*?rgba\(17,17,24,\.82\)[\s\S]*?backdrop-filter: blur\(16px\)/);
  assert.match(liveShellSource, /\.uber-ride-link:focus-visible[\s\S]*?brand-primary\) 16%/);
  assert.match(liveShellSource, /@media \(hover: hover\) and \(pointer: fine\)[\s\S]*?\.uber-ride-link:hover[\s\S]*?brand-primary\) 16%/);
  assert.match(liveShellSource, /\.uber-ride-link \{[\s\S]*?-webkit-tap-highlight-color: transparent/);
  assert.match(liveShellSource, /\.uber-ride-link:active[\s\S]*?brand-primary\) 24%/);
  assert.doesNotMatch(liveShellSource, /linear-gradient\(135deg, #6d28d9, #4c1d95\)/);
  assert.match(componentStyles, /\.dancerProfile \.icon \{[\s\S]*?rgba\(226, 232, 240, 0\.82\) !important/);
  assert.match(liveShellSource, /#profileBackdrop \.profile-uber-ride \.action-icon \{[\s\S]*?rgba\(226, 232, 240, \.82\) !important/);
  assert.match(liveShellSource, /\.profile-tonight-travel-actions > \.profile-primary-directions \{[\s\S]*?rgba\(226, 232, 240, \.18\) !important;[\s\S]*?rgba\(255, 255, 255, \.055\) !important/);
  assert.doesNotMatch(liveShellSource, /\.profile-tonight-travel-actions > \.profile-primary-directions \{[\s\S]*?rgba\(142, 226, 248/);
});

test("venue travel actions use the fictional destination while preserving true unavailable states", () => {
  assert.match(liveShellSource, /const FICTIONAL_DEMO_VENUE_TRAVEL_ADDRESS = "0000 MyDancr Ave, Las Vegas, NV 55555"/);
  assert.match(liveShellSource, /function fictionalDemoVenueTravelAddress\(venue\)[\s\S]*?isFictionalDemoVenue\(venue\) \? FICTIONAL_DEMO_VENUE_TRAVEL_ADDRESS : ""/);
  assert.match(liveShellSource, /function venueDirectionsMarkup[\s\S]*?const destinationAddress = fictionalDemoVenueTravelAddress\(venue\)[\s\S]*?https:\/\/maps\.google\.com\/\?q=\$\{encodeURIComponent\(destinationAddress\)\}/);
  assert.match(liveShellSource, /function publicVenueUberDestination[\s\S]*?const fictionalAddress = fictionalDemoVenueTravelAddress\(venue\)[\s\S]*?latitude: fictionalAddress \? null : venue\.latitude[\s\S]*?longitude: fictionalAddress \? null : venue\.longitude/);
  assert.doesNotMatch(liveShellSource, /data-demo-travel|isFictionalDemoTravelPreviewOnly/);
  assert.match(liveShellSource, /function venueDirectionsMarkup[\s\S]*?data-travel-unavailable="directions" disabled aria-disabled="true"[\s\S]*?actionButtonLabel\("pin", escapeHtml\(label\)\)/);
  assert.match(liveShellSource, /function uberRideLinkMarkup[\s\S]*?data-travel-unavailable="shuttle" disabled aria-disabled="true"[\s\S]*?actionButtonLabel\("car", escapeHtml\(label\)\)/);
  assert.match(liveShellSource, /Free ride requests are unavailable for this club\./);
  assert.match(liveShellSource, /Directions are unavailable because this club has not published a usable address\./);
  assert.match(liveShellSource, /\.venue-primary-actions[\s\S]*?grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/);
  assert.match(liveShellSource, /\.home-venue-discovery-context-actions \.home-discovery-feed-directions[\s\S]*?border-color: rgba\(226,232,240,\.28\)/);
  assert.match(liveShellSource, /\.home-venue-discovery-context-actions \{[\s\S]*?gap: 8px;/);
  assert.match(liveShellSource, /\.home-venue-discovery-context-actions > :is\(\.feed-card-action, \.home-discovery-feed-directions\) > span:not\(\.action-icon\) \{[\s\S]*?width: auto;[\s\S]*?flex: 0 1 auto;[\s\S]*?text-align: center/);
  assert.match(sharedAesthetic, /\.home-venue-discovery-context-actions > \.is-inactive-demo \{[\s\S]*?opacity: 1 !important;[\s\S]*?pointer-events: auto !important;/);
  assert.match(sharedAesthetic, /\.home-venue-discovery-context-actions > \.is-travel-unavailable \{[\s\S]*?opacity: 1 !important;[\s\S]*?pointer-events: none !important;/);
  assert.match(sharedAesthetic, /> \.home-discovery-feed-directions:is\(\.is-inactive-demo, \.is-travel-unavailable\) \{[\s\S]*?var\(--dancr-color-border-subtle\)[\s\S]*?var\(--dancr-color-text-primary\)[\s\S]*?var\(--dancr-color-surface-raised\)/);
  assert.match(sharedAesthetic, /> \.home-venue-discovery-uber:is\(\.is-inactive-demo, \.is-travel-unavailable\) \{[\s\S]*?var\(--dancr-color-brand-primary-medium\)[\s\S]*?var\(--dancr-color-surface-raised\) 82%[\s\S]*?backdrop-filter: blur\(16px\)/);
  assert.match(sharedAesthetic, /> \.home-venue-discovery-uber:is\(\.is-inactive-demo, \.is-travel-unavailable\)[\s\S]*?\.action-icon \{[\s\S]*?var\(--dancr-color-brand-core\)[\s\S]*?filter: none/);
  assert.match(sharedAesthetic, /\.venue-primary-actions > :is\(\.venue-address-directions, \.venue-detail-uber\) \{[\s\S]*?-webkit-tap-highlight-color: transparent !important;[\s\S]*?touch-action: manipulation/);
  assert.match(sharedAesthetic, /@media \(hover: hover\) and \(pointer: fine\)[\s\S]*?\.venue-primary-actions > :is\(\.venue-address-directions, \.venue-detail-uber\):hover/);
});

test("Uber ride analytics are first-party, constrained, and documented", () => {
  assert.match(eventRouteSource, /const uberRideSources = new Set\(\["venue_page", "dancer_profile", "tonight_feed"\]\)/);
  assert.match(eventRouteSource, /from\("direction_requests"\)\.insert/);
  assert.match(eventRouteSource, /uber_ride_link_clicked:\$\{source\}/);
  assert.match(docsSource, /does not select a ride, estimate a fare or pickup time/);
  assert.match(docsSource, /No Uber API key is required/);
  assert.match(docsSource, /does not imply a referral commission/);
});
