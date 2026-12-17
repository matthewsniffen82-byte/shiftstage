import assert from "node:assert/strict";
import { readFile } from "./helpers/dashboard-test-fs-promises.mjs";
import test from "node:test";

const [nightStyles, savedStyles, surfaces, tokens, backButton, controls] = await Promise.all([
  "dashboard/customer-night.css", "dashboard/customer-appearance.css", "components/dashboard-surfaces.css",
  "components/dashboard-tokens.css", "components/DashboardCloseButton.tsx", "../public/dancr-ui-consistency.v1.css",
].map(path => readFile(new URL("../app/" + path, import.meta.url), "utf8")));

const [dashboard, customerService, favoritesRoute, venueFollowsRoute, directionsRoute, customerPage, savedRoute, dealSavesRoute, dealSaveClient, clubDealCard, dealSaveMigration] = await Promise.all([
  readFile(new URL("../app/dashboard/DashboardClient.tsx", import.meta.url), "utf8"),
  readFile(new URL("../src/lib/dancr/customer.ts", import.meta.url), "utf8"),
  readFile(new URL("../app/api/customer/favorites/route.ts", import.meta.url), "utf8"),
  readFile(new URL("../app/api/customer/venue-follows/route.ts", import.meta.url), "utf8"),
  readFile(new URL("../app/api/customer/directions/route.ts", import.meta.url), "utf8"),
  readFile(new URL("../app/dashboard/customer/page.tsx", import.meta.url), "utf8"),
  readFile(new URL("../app/api/customer/saved/route.ts", import.meta.url), "utf8"),
  readFile(new URL("../app/api/customer/deal-saves/route.ts", import.meta.url), "utf8"),
  readFile(new URL("../src/lib/dancr/customer-deal-saves-client.ts", import.meta.url), "utf8"),
  readFile(new URL("../app/components/ClubDealCard.tsx", import.meta.url), "utf8"),
  readFile(new URL("../supabase/migrations/202608300009_customer_saved_club_deals.sql", import.meta.url), "utf8"),
]);

test("customer dashboard leads with My Night and four dedicated destinations", () => {
  assert.match(dashboard, /<CustomerPanel[\s\S]*?alertsContent=[\s\S]*?accountContent=/);
  assert.match(dashboard, /id: "night", label: "My Night"[\s\S]*?id: "saved", label: "Saved"[\s\S]*?id: "alerts", label: "Alerts"[\s\S]*?id: "account", label: "Account"/);
  assert.match(dashboard, /role === "customer" \? "Guest"/);
  assert.doesNotMatch(dashboard, /eyebrow="(?:Guest workspace|Your activity)"/);
  assert.match(dashboard, /const dashboardHeading = role === "customer" \? accountDisplayName \|\| "Guest dashboard"/);
  assert.doesNotMatch(dashboard, /Welcome back, \$\{displayName\}/);
  assert.match(dashboard, /<DashboardCloseButton[\s\S]*?label="Back to MyDancr"/);
  assert.match(dashboard, /<SupportInboxPanel initialThreads=\{state\.supportThreads \|\| \[\]\} panelId="customer-support" \/>/);
});

test("dancer dashboard header prefers the saved stage name and never the email-derived account name", () => {
  assert.match(dashboard, /const profileDisplayName = String\(\(role === "venue" \? state\.profile\?\.name : dashboardName\(state\.profile, role\)\) \|\| ""\)\.trim\(\)/);
  assert.match(dashboard, /const resolvedDisplayName = role === "dancer" \|\| role === "venue"[\s\S]*?\? profileDisplayName[\s\S]*?: accountDisplayName \|\| profileDisplayName/);
  assert.match(dashboard, /if \(role === "dancer"\) return persistedDancerStageName\(profile\)/);
  assert.match(dashboard, /function persistedDancerStageName[\s\S]*?identity_saved_at[\s\S]*?return ""/);
  assert.doesNotMatch(dashboard, /role === "dancer"[\s\S]{0,120}\? accountDisplayName/);
});

test("I’m Going and followed profile sections use live customer records and production actions", () => {
  assert.match(dashboard, /signals=\{night\.plans\}/);
  assert.match(dashboard, /item\.shift\?\.status === "posted"/);
  assert.match(dashboard, /customerShiftLabel\(shift\)/);
  assert.match(dashboard, /"Cancelling…" : "Cancel Going"/);
  assert.match(dashboard, /"\/api\/customer\/going"/);
  assert.match(dashboard, /"\/api\/customer\/venue-follows"/);
  assert.match(dashboard, /"\/api\/customer\/directions"/);
  assert.match(dashboard, /gridPhotoSources\(image\.imageUrl, image\.imageSrcSet \|\| undefined, deferred\)/);
  assert.match(dashboard, /customerDancerHref\(dancer\)/);
  assert.match(dashboard, /customerVenueHref\(venue\)/);
  assert.match(dashboard, /No plans yet[\s\S]*?Find dancers/);
  assert.match(dashboard, /function CustomerNightPanel[\s\S]*?<div className="customer-night-panel"[\s\S]*?<div className="customer-night-list" id="customer-plan-groups">/);
  assert.doesNotMatch(dashboard, /Plans you confirmed|Dancer shifts you chose|info-panel customer-night-panel/);
  assert.match(dashboard, /No followed dancers yet[\s\S]*?You’re not following any clubs yet/);
  for (const id of ["customer-followed-dancers", "customer-followed-clubs", "customer-saved-deals", "customer-going"]) {
    assert.ok(dashboard.includes(`id="${id}"`));
  }
});

test("followed dancers and clubs are grouped by city without location-based distance UI", () => {
  assert.match(dashboard, /function customerFollowedDancerCity[\s\S]*?dancer\?\.city \|\| dancer\?\.nextShift\?\.venue\.city[\s\S]*?City not listed/);
  assert.match(dashboard, /function groupFollowedDancersByCity[\s\S]*?customerDashboardCollator\.compare\(left\.city, right\.city\)/);
  assert.match(dashboard, /group\.follows\.slice\(\)\.sort[\s\S]*?left\.dancer\?\.stageName[\s\S]*?right\.dancer\?\.stageName/);
  assert.match(dashboard, /function customerFollowedVenueCity[\s\S]*?item\.venue\?\.city[\s\S]*?City not listed/);
  assert.match(dashboard, /function groupFollowedVenuesByCity[\s\S]*?left\.venue\?\.name[\s\S]*?right\.venue\?\.name[\s\S]*?customerDashboardCollator\.compare\(left\.city, right\.city\)/);
  assert.match(dashboard, /customer-followed-city-list[\s\S]*?customer-followed-city-heading[\s\S]*?customer-saved-card-grid customer-followed-dancer-grid/);
  assert.match(dashboard, /followedVenueCityGroups\.map[\s\S]*?customer-followed-city-heading[\s\S]*?group\.follows\.length === 1 \? "club" : "clubs"/);
  assert.match(nightStyles, /\.customer-followed-dancer-tile \{[^}]*aspect-ratio: 9 \/ 16;[^}]*overflow: hidden;/);
  assert.match(nightStyles, /\.customer-followed-dancer-tile > \.customer-saved-card-image \{[^}]*position: absolute;[^}]*height: 100%;[^}]*object-fit: cover;/);
  assert.doesNotMatch(dashboard, /navigator\.geolocation\.getCurrentPosition|customerVenueDistance|Refresh distance|Show distance|Distances updated from your current location/);
});

test("guest Saved gives populated dancer grids the full width and keeps framed empty states", () => {
  assert.match(dashboard, /id="customer-followed-dancers" hidden=\{noCityMatches \|\| savedFilter !== "dancers"\}/);
  assert.match(dashboard, /id="customer-followed-clubs" hidden=\{noCityMatches \|\| savedFilter !== "clubs"\}/);
  assert.doesNotMatch(dashboard, /<span>Your people<\/span>|<span>Your clubs<\/span>|className="customer-section-count"/);
  const dancers = dashboard.slice(dashboard.indexOf("function CustomerFollowedDancersPanel"), dashboard.indexOf("function CustomerFollowedClubsPanel"));
  assert.match(dancers, /if \(!followedDancers.length\)[\s\S]*?<div className="customer-saved-panel"/);
  assert.doesNotMatch(dancers.slice(dancers.indexOf("const followedDancerCityGroups")), /customer-saved-panel/);
  assert.match(dashboard, /function CustomerFollowedClubsPanel[\s\S]*?<div className="customer-saved-panel"/);
  const panel = surfaces.match(/\.vip-updates \.notification-panel,\s*#customer-view-saved :is\(\.customer-saved-panel, \.saved-deal-panel\) \{([^}]*)\}/)?.[1] || "";
  assert.match(panel, /padding: var\(--dash-pad\)/);
  assert.match(tokens, /--dash-pad: var\(--dancr-card-padding\)/);
  assert.match(panel, /border: 1px solid var\(--dash-divider\)/);
  assert.match(panel, /border-radius: var\(--dash-radius\)/);
  assert.match(panel, /background: var\(--dash-card\)/);
  assert.match(tokens, /--dash-radius: 16px/);
  assert.match(savedStyles, /\.customer-followed-city-heading span[^{}]*\{[^}]*white-space: nowrap/);
  assert.doesNotMatch(savedStyles, /customer-followed-dancer-grid:has\(> :only-child\)/);
});

test("followed dancer tiles keep the profile link separate from their unfollow button", () => {
  const cardStart = dashboard.indexOf("function FollowedDancerGridCard");
  const cardEnd = dashboard.indexOf("function SavedVenueCard", cardStart);
  const card = dashboard.slice(cardStart, cardEnd);
  assert.ok(cardStart >= 0 && cardEnd > cardStart);
  assert.match(card, /<Link[\s\S]*?className="customer-followed-dancer-tile"[\s\S]*?href=\{customerDancerHref\(dancer\)\}/);
  assert.match(card, /home-dancer-grid-card is-compact-directory/);
  assert.match(card, /sizes="\(max-width: 720px\) calc\(\(100vw - 20px\) \/ 3\)/);
  assert.doesNotMatch(card, /customer-card-actions|customer-dancer-menu|customer-followed-dancer-status|Directions|Alerts on|Alerts off/);
  assert.match(card, /<\/Link>[\s\S]*?<DancerIdentityBadge[\s\S]*?<button className="feed-card-action home-dancer-grid-quick-follow is-active"/);
  assert.match(card, /data-feed-action="follow" data-icon-only-action="true" data-profile=\{dancer.id\}[\s\S]*?disabled=\{pending\} onClick=\{onUnfollow\}/);
  assert.match(card, /<span className="action-icon action-icon-check" data-action-icon="check" aria-hidden="true">\s*<VenueCardIcon icon="check"/);
});

test("fictional club direction controls navigate to the shared MyDancr destination", () => {
  assert.match(dashboard, /import \{ fictionalVenueTravelAddress \}/);
  assert.match(dashboard, /import \{ verifiedVenueLogoUrl \}/);
  assert.doesNotMatch(dashboard, /isFictionalVenueTravelPreviewOnly|previewOnly/);
  assert.match(dashboard, /function CustomerDirectionsButton[\s\S]*?disabled=\{pending\}[\s\S]*?onClick=\{\(\) => void onDirections\(venue, dancerId\)\}/);
  assert.match(dashboard, /function customerDirectionsHref[\s\S]*?const fictionalAddress = fictionalVenueTravelAddress\(venue\)[\s\S]*?const query = fictionalAddress \|\|/);
});

test("saved customer data includes approved responsive imagery and the next real posted shift", () => {
  assert.match(customerService, /getSavedDancerSchedules\(publicMediaClient, dancerIds\)/);
  assert.match(customerService, /getSavedDancerImages\(publicMediaClient, dancerIds\)/);
  assert.match(savedRoute, /getCustomerSavedItems\(client, user\.id, admin\)/);
  assert.match(customerService, /const now = new Date\(\)\.toISOString\(\);[\s\S]*?\.from\("shifts"\)[\s\S]*?\.eq\("status", "posted"\)[\s\S]*?\.gt\("ends_at", now\)/);
  assert.match(customerService, /avatar_storage_path, dancer_photos\(storage_path, is_primary, review_status, sort_order\)/);
  assert.match(customerService, /function getSavedDancerImages[\s\S]*?\.from\("dancer_profiles"\)[\s\S]*?\.in\("id", dancerIds\)/);
  assert.match(customerService, /\.filter\(isApprovedPublicDancerRow\)[\s\S]*?getVerifiedDancerUserIds\(client, eligible\.map/);
  assert.match(customerService, /photo\.review_status === "approved"/);
  assert.match(customerService, /const primary = responsivePublicImage\(client, "dancer-photos", primaryPhoto\?\.storage_path, \{ avatar: true \}\)/);
  assert.match(customerService, /const avatar = responsivePublicImage\(client, "dancer-photos", dancer\.avatar_storage_path, \{ avatar: true \}\)/);
  assert.match(customerService, /const image = primary \|\| avatar/);
  assert.match(customerService, /goingSignals: goingSignals\.map\(attachGoingImage\)/);
  assert.match(customerService, /responsivePublicImage\(client, "venue-cover-images"/);
  assert.match(customerService, /nextShift: schedules\.get\(dancer\.id\) \|\| null/);
  assert.doesNotMatch(customerService, /sample|placeholder|mock/i);
});

test("Club Deal wallet and alerts expose real status, expiry, history, and direct destinations", () => {
  assert.match(dashboard, /item\.status === "generated" && new Date\(item\.expiresAt\)\.getTime\(\) > now/);
  assert.match(dashboard, /dealExpiryLabel\(item\.expiresAt, now\)/);
  assert.match(dashboard, /function useCustomerMinuteClock\(\)[\s\S]*?window\.setInterval\(update, 60_000\)/);
  assert.match(dashboard, /<details className="past-deal-history"[^>]*>/);
  assert.match(dashboard, /href=\{`\/deals\/pass\/\$\{encodeURIComponent\(item\.redemptionToken\)\}`\}/);
  assert.match(dashboard, /function customerNotificationHref/);
  assert.match(dashboard, /formatNotificationTimestamp\(notification\.createdAt\)/);
  assert.match(dashboard, /destination \? \([\s\S]*?<DestinationLink[\s\S]*?onClick=\{\(\) => void markRead\(notificationId\)\}/);
  assert.match(dashboard, /No alerts yet[\s\S]*?Browse dancers/);
  assert.match(dashboard, /Using your QR pass/);
  assert.match(dashboard, /Tap Show QR[\s\S]*?Choose Save to phone[\s\S]*?Club staff verifies/);
  assert.match(dashboard, /scans the QR to confirm one admission/);
});

test("guest dashboard opens without the account-ready notice and retains discovery actions", () => {
  assert.match(customerPage, /<DashboardClient role="customer" \/>/);
  assert.doesNotMatch(dashboard, /CustomerWelcomeCard|showCustomerWelcome|welcomeContent|mydancr:customer-welcome-dismissed:/);
  assert.doesNotMatch(dashboard, /Your account is ready|Your account and activity aren’t public/);
  assert.match(dashboard, /Plan your night/);
  assert.match(dashboard, /Choose a city/);
  assert.match(dashboard, /homeDiscoveryHref\("dancers", city\)/);
  assert.match(dashboard, /homeDiscoveryHref\("venues", city\)/);
});

test("Club Deals can be privately bookmarked without reserving or redeeming them", () => {
  assert.match(dealSaveMigration, /create table if not exists public\.customer_deal_saves/);
  assert.match(dealSaveMigration, /primary key \(customer_id, club_deal_id\)/);
  assert.match(dealSaveMigration, /enable row level security/);
  assert.match(dealSaveMigration, /customer_id = auth\.uid\(\)/);
  assert.match(dealSaveMigration, /Saving never reserves, selects, or redeems an offer/);
  assert.doesNotMatch(dealSaveMigration, /redemption_token|redeemed_at/);

  assert.match(dealSavesRoute, /createRequestSupabaseContext\(request\)/);
  assert.match(dealSavesRoute, /requireActiveCustomer/);
  assert.match(dealSavesRoute, /readBoundedJsonObject/);
  assert.match(dealSavesRoute, /enforcePublicRequestRateLimit/);
  assert.match(dealSavesRoute, /requirePublicClubDeal/);
  assert.match(dealSavesRoute, /saveCustomerClubDeal/);
  assert.match(dealSavesRoute, /removeCustomerClubDeal/);
  assert.match(dealSavesRoute, /persisted: false/);
  assert.match(dealSavesRoute, /ok: true, saved, persisted, session/);
  assert.match(savedRoute, /getCustomerSavedClubDeals/);
  assert.match(savedRoute, /dealSaves/);
  assert.match(customerService, /\.from\("customer_deal_saves"\)/);

  assert.match(dealSaveClient, /readBrowserAuthSession/);
  assert.match(dealSaveClient, /persistRefreshedBrowserAuthSession/);
  assert.match(dealSaveClient, /data\.persisted === true/);
  assert.match(clubDealCard, /setCustomerDealSavedInAccount/);
  assert.match(clubDealCard, /savedToAccount[\s\S]*?saved\.filter\(\(item\) => item\.id !== id\)/);
  assert.match(clubDealCard, /Saved to your account\./);
  assert.match(clubDealCard, /Saved on this device\./);
});

test("customer dashboard keeps saved deals separate from cashier redemption activity", () => {
  assert.match(dashboard, /<h2>Saved Club Deals<\/h2>/);
  assert.match(dashboard, /Saved deals are private bookmarks\. Saving does not reserve, select, or redeem an offer\./);
  assert.match(dashboard, /<CustomerPassWallet deals=\{saved\.dealRedemptions\}/);
  assert.match(dashboard, /id="customer-passes" title="My QR passes"/);
  assert.match(dashboard, /className="saved-deal-view" href=\{`\/deals\/transportation\/\$\{encodeURIComponent\(item\.dealId\)\}`\}><span>View deal<\/span>/);
  assert.match(dashboard, />\s*Remove\s*<\/button>/);
  assert.match(dashboard, /"\/api\/customer\/deal-saves"/);
  assert.match(dashboard, /CustomerDirectionsButton/);
  assert.match(dashboard, /No saved Club Deals yet/);
});

test("customer action endpoints reject malformed identifiers and oversized attribution input", () => {
  for (const route of [favoritesRoute, venueFollowsRoute, directionsRoute]) {
    assert.match(route, /const UUID_PATTERN/);
    assert.match(route, /UUID_PATTERN\.test/);
  }
  assert.match(directionsRoute, /MAX_ATTRIBUTED_DANCERS = 20/);
  assert.match(directionsRoute, /dancerIds\.length !== submittedDancerIds\.length/);
  assert.match(directionsRoute, /MAX_SESSION_ID_LENGTH = 160/);
});

test("customer dashboard remains touch-friendly and responsive without owning the global bottom navigation", () => {
  assert.match(nightStyles, /\.customer-workspace-nav \{[^}]*grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/);
  assert.match(nightStyles, /\.customer-card-actions a,\.customer-card-actions button,\.customer-empty-state a[^}]*min-height:44px/);
  assert.match(tokens, /@media \(max-width: 720px\)[\s\S]*?--dash-nav-height: 68px/);
  assert.match(savedStyles, /--saved-toolbar-top: calc\([^;]+var\(--dash-nav-height\)/);
  assert.match(savedStyles, /@media \(min-height: 501px\)[\s\S]*?\.customer-saved-toolbar \{[^}]*position: sticky;[^}]*var\(--saved-toolbar-top\)[^}]*padding-block: 8px/);
  assert.doesNotMatch(dashboard, /GlobalMobileBottomNav|home-mobile-bottom-nav/);
});

test("the guest dashboard keeps a labeled, round back control at every width", () => {
  assert.match(backButton, /aria-label=\{label\}\s+className="dancr-home-back"/);
  assert.match(controls, /\.dancr-home-back,[^{]*\[data-step-back\]\) \{[^}]*width: 44px[^}]*height: 44px[^}]*border-radius: 50%/);
  assert.match(controls, /\.dancr-home-back > span\[aria-hidden="true"\][^{]*\{[^}]*width: 22px[^}]*height: 22px/);
  assert.doesNotMatch(surfaces, /\.dancr-home-back/);
});
