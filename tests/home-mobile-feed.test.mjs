import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const homeSource = await readFile(new URL("../outputs/index.html", import.meta.url), "utf8");
const aesthetic = await readFile(new URL("../public/dancr-aesthetic.v1.css", import.meta.url), "utf8");
const gridSource = await readFile(new URL("../public/dancer-grid-card.js", import.meta.url), "utf8");

test("mobile discovery uses one consolidated Dancers destination beside TV and Venues", () => {
  const navigation = homeSource.match(
    /<nav class="tabs" id="discoveryTabs"[\s\S]*?<\/nav>/,
  )?.[0] || "";
  assert.match(
    navigation,
    /data-tab="dancers"[\s\S]*id="homeBottomTv"[\s\S]*data-tab="venues"/,
  );
  assert.match(
    navigation,
    /class="tab active" data-tab="dancers" data-tab-label="Dancers" aria-current="page"/,
  );
  assert.doesNotMatch(navigation, /data-tab="(?:tonight|trending)"/);
  assert.match(navigation, /id="homeBottomTv"[^>]*aria-controls="results"[^>]*aria-current="false"/);
  assert.doesNotMatch(navigation, /id="homeBottomTv"[^>]*href=/);
  assert.match(homeSource, /#discoveryTabs \{[\s\S]*position: fixed !important[\s\S]*grid-template-columns: repeat\(3/);
  assert.match(
    homeSource,
    /\.home-bottom-tv-icon \{[\s\S]*?border: 0 !important[\s\S]*?background: transparent !important/,
  );
  assert.match(homeSource, /@media \(max-width: 720px\)[\s\S]*?\.home-tv-launch \{\s*display: none !important/);
  assert.match(navigation, /id="homeTvMobileCount" aria-hidden="true"/);
  assert.match(homeSource, /#discoveryTabs \.home-tv-mobile-count,\s*#discoveryTabs \.tab-count \{/);
  assert.match(homeSource, /const label = `Show MyDancr TV \$\{scopeLabel\} videos in the Home feed`/);
  assert.match(homeSource, /bottomTv\?\.setAttribute\("aria-label", `\$\{label\}, \$\{count\.textContent\}`\)/);
});

test("the Home TV button renders a larger mobile snap-scroll feed without leaving Home", () => {
  assert.match(
    homeSource,
    /name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content"/,
  );
  assert.match(
    homeSource,
    /#results\.home-tv-feed \{[\s\S]*?max-width: 720px[\s\S]*?display: grid[\s\S]*?overflow: visible[\s\S]*?scroll-snap-type: none[\s\S]*?\.home-tv-feed-slide \{[\s\S]*?height: var\(--dancr-scroll-card-height\)[\s\S]*?border-radius: 18px/,
  );
  assert.match(
    homeSource,
    /#results\.home-tv-feed \{[\s\S]*?overscroll-behavior-y: auto[\s\S]*?touch-action: pan-y/,
  );
  assert.match(
    homeSource,
    /@media \(max-width: 720px\) \{[\s\S]*?html\.home-tv-page-snap \{[\s\S]*?scroll-snap-type: y proximity;[\s\S]*?#results\.home-tv-feed \{[\s\S]*?width: var\(--home-tv-feed-width\) !important;[\s\S]*?height: auto !important;[\s\S]*?margin-block: 0 calc\(112px \+ env\(safe-area-inset-bottom, 0px\)\) !important;[\s\S]*?grid-auto-rows: auto;[\s\S]*?overflow: visible !important;[\s\S]*?scroll-snap-type: none;[\s\S]*?#results\.home-tv-feed > \.home-tv-feed-loading,[\s\S]*?#results\.home-tv-feed > \.home-tv-feed-slide \{[\s\S]*?height: var\(--dancr-scroll-card-height\) !important;[\s\S]*?scroll-snap-align: start;[\s\S]*?scroll-snap-stop: normal;/,
  );
  assert.match(
    homeSource,
    /function activateHomeDestination\(nextTab, options = \{\}\) \{[\s\S]*?activeTab = nextTab;[\s\S]*?render\(\);[\s\S]*?options\.scroll !== false[\s\S]*?focusHomeResults\(\)/,
  );
  assert.doesNotMatch(homeSource, /home-tv-feed-locked|home-destination-immersive|requestHomeDestinationFullscreen|focusAndLockHomeTvFeed/);
  assert.match(
    homeSource,
    /const params = new URLSearchParams\(\{ city, limit: "24" \}\);[^]*?if \(venueId\) params\.set\("venue", venueId\);[^]*?fetchJson\(`\/api\/public\/tv\?\$\{params\.toString\(\)\}`[^]*?payload\.videos\.filter\(\(item\) => \([^]*?item\?\.id[^]*?item\?\.videoUrl[^]*?item\?\.dancer\?\.stageName[^]*?!venueId \|\| item\?\.venue\?\.id === venueId/,
  );
  assert.match(
    homeSource,
    /const profileHref = dancerSlug[\s\S]*?`\/\?city=\$\{encodeURIComponent\(dancerCity\)\}&profile=\$\{encodeURIComponent\(dancerSlug\)\}`[\s\S]*?: "#"[\s\S]*?const profileLink = [\s\S]*?link\.href = profileHref/,
  );
  assert.match(
    homeSource,
    /const openDancerProfile = \(event\) => \{[\s\S]*?discoveryMarket\(selectedCity\(\)\)\?\.dancers\.find[\s\S]*?profileItem\.slug === dancerSlug && isApprovedPublicProfile\(profileItem\)[\s\S]*?event\.preventDefault\(\);[\s\S]*?openProfileModal\(profileReferenceValue\(profile\), \{ sourceCard: copy \}\)[\s\S]*?link\.addEventListener\("click", openDancerProfile\)/,
  );
  assert.match(homeSource, /profileLink\("home-tv-feed-dancer-name",/);
  assert.match(homeSource, /profileLink\("home-tv-feed-live-profile",/);
  assert.match(homeSource, /venue\.href = venueExperienceHref\([\s\S]*?\{ slug: venueSlug, name: venueName \}[\s\S]*?item\?\.dancer\?\.city \|\| citySelect\.value/);
  assert.match(homeSource, /"Working Now"[\s\S]*?dateLabel \? `Upcoming · \$\{dateLabel\}` : "Upcoming"/);
  assert.match(
    homeSource,
    /new IntersectionObserver\([\s\S]*?activateHomeTvFeedVideo/,
  );
  assert.match(
    homeSource,
    /class="home-feed-return-home"[\s\S]*?id="homeFeedReturnHomeBtn"[\s\S]*?aria-label="Return to the main city screen"[\s\S]*?<svg viewBox="0 0 24 24"/,
  );
  assert.match(
    homeSource,
    /results\.replaceChildren\(\s*\.\.\.homeTvFeedVideos\.map\(\(item, index\) => \{\s*if \(index < 3\) \{\s*const slide = createHomeTvFeedSlide\(item, index, homeTvFeedVideos\.length\)/,
  );
  assert.doesNotMatch(homeSource, /groupHomeTvFeedVideos/);
  assert.match(
    homeSource,
    /function renderHomeTvFeedLoading\(\) \{[\s\S]*?loading\.className = "home-tv-feed-loading"[\s\S]*?loading\.setAttribute\("role", "status"\)[\s\S]*?loading\.setAttribute\("aria-label", "Loading MyDancr TV"\)[\s\S]*?results\.replaceChildren\(loading\)/,
  );
  assert.match(
    homeSource,
    /\.home-feed-return-home \{[\s\S]*?position: fixed[\s\S]*?z-index: 110[\s\S]*?width: 46px[\s\S]*?height: 46px[\s\S]*?touch-action: manipulation/,
  );
  assert.match(
    homeSource,
    /homeTvFeedStatus === "loading"[\s\S]*?results\.setAttribute\("aria-busy", "true"\)[\s\S]*?renderHomeTvFeedLoading\(\)[\s\S]*?results\.removeAttribute\("aria-busy"\)/,
  );
  assert.match(
    homeSource,
    /\.home-tv-feed-loading \{[\s\S]*?min-height: var\(--dancr-scroll-card-height\)[\s\S]*?radial-gradient[\s\S]*?\.home-tv-feed-loading::before \{[\s\S]*?animation: homeTvFeedLoadingSweep 1\.6s ease-in-out infinite[\s\S]*?\.home-tv-feed-loading-copy span:first-child/,
  );
  assert.doesNotMatch(homeSource, /Loading approved MyDancr TV videos/);
  assert.doesNotMatch(homeSource, /homeTvDrawer|openHomeTvDrawer|closeHomeTvDrawer/);
});

test("the homepage selects Dancers on first load and keeps destination navigation authoritative", () => {
  assert.match(homeSource, /let activeTab = "dancers";[\s\S]*?let dancerDirectoryFilter = "now";[\s\S]*?let homeDiscoveryFeedOpen = false;/);
  assert.match(
    homeSource,
    /<button class="tab active" data-tab="dancers" data-tab-label="Dancers" aria-current="page">Dancers<\/button>/,
  );
  assert.match(
    homeSource,
    /function returnToHomeDiscoveryMain\(\) \{\s*if \(profileBackdrop\.classList\.contains\("show"\)\) return false;[\s\S]*?activateHomeDestination\("dancers", \{ dancerFilter: "now", scroll: false \}\);[\s\S]*?window\.scrollTo\(\{ top: 0, left: 0, behavior: "smooth" \}\)/,
  );
  assert.match(
    homeSource,
    /homeFeedReturnHomeBtn\?\.addEventListener\("click", returnToHomeDiscoveryMain\);[\s\S]*?brandHome\.addEventListener\("click", returnToHomeDiscoveryMain\)/,
  );
  assert.match(
    homeSource,
    /function homeDestinationFromLocation\(\) \{[\s\S]*?requestedView === "tonight" \|\| requestedView === "trending"[\s\S]*?return "dancers"[\s\S]*?homeDestinationOrder\.includes\(requestedView\) \? requestedView : "dancers"[\s\S]*?const initialHomeDestinationRequested = homeDestinationWasRequested\(\);[\s\S]*?const initialHomeDestination = homeDestinationFromLocation\(\);[\s\S]*?const isActive = item\.dataset\.tab === initialHomeDestination;[\s\S]*?setAttribute\("aria-current", isActive \? "page" : "false"\)/,
  );
  assert.match(
    homeSource,
    /document\.querySelectorAll\("\.tab"\)\.forEach\(\(item\) => \{[\s\S]*?const isActive = item\.dataset\.tab === nextTab;[\s\S]*?classList\.toggle\("active", isActive\);[\s\S]*?setAttribute\("aria-current", isActive \? "page" : "false"\)/,
  );
  assert.doesNotMatch(
    homeSource,
    /function returnToHomeDiscoveryMain\(\) \{[\s\S]*?document\.querySelectorAll\("\.tab"\)[\s\S]*?classList\.remove\("active"\)/,
  );
});

test("all three destinations land at the city filters before the title and cards", () => {
  assert.match(
    homeSource,
    /const homeDestinationOrder = \["dancers", "tv", "venues"\];/,
  );
  assert.match(
    homeSource,
    /function homeResultsDocumentTop\(element\) \{[\s\S]*?Number\(node\.offsetTop\)[\s\S]*?node = node\.offsetParent[\s\S]*?function alignHomeDiscoveryStart\(behavior = "auto"\) \{[\s\S]*?tabTitle\?\.closest\("\.content-head"\)[\s\S]*?getComputedStyle\(destinationStart\)\.scrollMarginTop[\s\S]*?homeResultsDocumentTop\(destinationStart\) - landingTop[\s\S]*?window\.scrollTo\(\{ top: targetTop, left: 0, behavior \}\)/,
  );
  assert.match(
    homeSource,
    /function cancelHomeResultsFocus\(\{ releaseTvLanding = false \} = \{\}\) \{[\s\S]*?cancelAnimationFrame\(homeResultsFocusFrame\)[\s\S]*?clearTimeout\(homeResultsFocusTimer\)[\s\S]*?homeResultsFocusRun \+= 1[\s\S]*?releaseTvLanding\) homeTvFeedLandingPending = false;[\s\S]*?function focusHomeResults\(\) \{[\s\S]*?cancelHomeResultsFocus\(\);[\s\S]*?const focusRun = homeResultsFocusRun[\s\S]*?alignHomeDiscoveryStart\(\)[\s\S]*?requestAnimationFrame\(\(\) => settle\(remainingFrames - 1\)\)[\s\S]*?setTimeout\(\(\) => \{[\s\S]*?alignHomeDiscoveryStart\(\)[\s\S]*?160/,
  );
  assert.match(
    homeSource,
    /function activateHomeDestination\(nextTab, options = \{\}\)[\s\S]*?activeTab = nextTab;[\s\S]*?homeTvFeedLandingPending = nextTab === "tv" && options\.scroll !== false;[\s\S]*?render\(\);[\s\S]*?if \(options\.scroll !== false\) \{[\s\S]*?focusHomeResults\(\)/,
  );
  assert.match(homeSource, /let homeTvFeedLandingPending = false;/);
  assert.match(
    homeSource,
    /function settleHomeTvFeedLanding\(\{ complete = false \} = \{\}\) \{[\s\S]*?if \(!homeTvFeedLandingPending\) return;[\s\S]*?focusHomeResults\(\);[\s\S]*?if \(complete\) homeTvFeedLandingPending = false;/,
  );
  assert.match(
    homeSource,
    /homeTvFeedStatus === "loading"[\s\S]*?renderHomeTvFeedLoading\(\);[\s\S]*?settleHomeTvFeedLanding\(\);[\s\S]*?results\.replaceChildren\([\s\S]*?settleHomeTvFeedLanding\(\{ complete: true \}\);/,
  );
  assert.match(
    homeSource,
    /homeTvFeedLandingPending = initialHomeDestinationRequested && initialHomeDestination === "tv";[\s\S]*?render\(\);[\s\S]*?if \(initialHomeDestinationRequested\) \{[\s\S]*?focusHomeResults\(\)/,
  );
  assert.match(
    homeSource,
    /\.content-head \{[\s\S]*?scroll-margin-top: calc\(14px \+ env\(safe-area-inset-top\)\)/,
  );
  assert.match(
    homeSource,
    /@media \(max-width: 720px\) \{[\s\S]*?html\.home-tv-page-snap \{[\s\S]*?scroll-snap-type: y proximity;[\s\S]*?scroll-padding-top: calc\(var\(--mydancr-preview-banner-offset, env\(safe-area-inset-top, 0px\)\) \+ 12px\);[\s\S]*?#results\.home-tv-feed \{[\s\S]*?margin-block: 0 calc\(112px \+ env\(safe-area-inset-bottom, 0px\)\) !important;[\s\S]*?scroll-snap-type: none;/,
  );
  assert.doesNotMatch(homeSource, /home-tv-feed-locked|home-destination-immersive/);
});

test("manual scrolling releases the initial filters landing without disabling page snap", () => {
  assert.match(
    homeSource,
    /const homeResultsScrollIntentKeys = new Set\(\[[\s\S]*?"ArrowUp"[\s\S]*?"ArrowDown"[\s\S]*?"PageUp"[\s\S]*?"PageDown"[\s\S]*?"Home"[\s\S]*?"End"[\s\S]*?" "[\s\S]*?"Spacebar"[\s\S]*?\]\);/,
  );
  assert.match(
    homeSource,
    /function releaseHomeResultsLandingForUser\(event\) \{[\s\S]*?event\.type === "keydown"[\s\S]*?homeResultsScrollIntentKeys\.has\(event\.key\)[\s\S]*?cancelHomeResultsFocus\(\{ releaseTvLanding: true \}\);/,
  );
  assert.match(
    homeSource,
    /window\.addEventListener\("touchstart", releaseHomeResultsLandingForUser, \{ passive: true, capture: true \}\);[\s\S]*?window\.addEventListener\("wheel", releaseHomeResultsLandingForUser, \{ passive: true, capture: true \}\);[\s\S]*?window\.addEventListener\("keydown", releaseHomeResultsLandingForUser, \{ capture: true \}\);/,
  );
  assert.match(homeSource, /html\.home-tv-page-snap \{[\s\S]*?scroll-snap-type: y proximity;/);
});

test("mobile discovery keeps the active title and destination dock visible while results scroll", () => {
  assert.match(
    homeSource,
    /<div class="content-head discovery-sticky-head">\s*<h2 id="tabTitle">/,
  );
  assert.match(
    homeSource,
    /@media \(max-width: 720px\) \{[\s\S]*?\.app \{\s*overflow: visible !important;[\s\S]*?\.discovery-sticky-head \{[\s\S]*?position: sticky;[\s\S]*?top: calc\(18px \+ env\(safe-area-inset-top, 0px\)\);[\s\S]*?z-index: 70;[\s\S]*?scroll-margin-top: 0;/,
  );
  assert.match(
    homeSource,
    /\.discovery-sticky-head \+ #results \{[\s\S]*?min-height: calc\(100svh - 112px\) !important;[\s\S]*?align-content: start;/,
  );
  assert.match(
    homeSource,
    /#discoveryTabs \{[\s\S]*?position: fixed !important;[\s\S]*?bottom: calc\(8px \+ env\(safe-area-inset-bottom\)\);/,
  );
  assert.doesNotMatch(
    homeSource,
    /\.discovery-sticky-head \{[^}]*position: fixed;/,
  );
});

test("Dancers uses grouped grid browsing while Venues retains its inline feed", () => {
  assert.match(
    homeSource,
    /activeTab = nextTab;[\s\S]*?homeDiscoveryFeedOpen =\s*nextTab === "venues" &&\s*homeDiscoveryFeedUsesInlineLayout\(\)/,
  );
  assert.match(
    homeSource,
    /const usesDiscoveryFeed =\s*activeTab === "venues" &&\s*!selectedVenue &&\s*homeDiscoveryFeedUsesInlineLayout\(\);[\s\S]*?homeDiscoveryFeedOpen = usesDiscoveryFeed;\s*if \(usesDiscoveryFeed && !\(unavailableDiscovery && !items\.length\)\) \{\s*renderHomeDiscoveryFeed/,
  );
  assert.match(
    homeSource,
    /if \(activeTab === "dancers"\) \{\s*const changed = renderHomeDancerGrid\(city, items\);\s*observeDiscoveryPagination\(\);\s*if \(changed !== false\) observeDiscoveryGrid\(\);\s*return;/,
  );
  assert.match(
    homeSource,
    /function dancerDirectorySections\(profiles, city\)[\s\S]*?label: "Working Now"[\s\S]*?label: "Not Working Now"/,
  );
});

test("mobile venue filters cannot flash the retired venue grid before the inline feed settles", () => {
  const renderSource = homeSource.match(
    /function render\(\) \{[\s\S]*?(?=\n    async function renderHomeTvLaunch)/,
  )?.[0] || "";

  assert.match(
    renderSource,
    /const usesDiscoveryFeed =\s*activeTab === "venues" &&\s*!selectedVenue &&\s*homeDiscoveryFeedUsesInlineLayout\(\);/,
  );
  assert.match(
    renderSource,
    /homeDiscoveryFeedOpen = usesDiscoveryFeed;\s*if \(usesDiscoveryFeed && !\(unavailableDiscovery && !items\.length\)\) \{\s*renderHomeDiscoveryFeed\(city, items,/,
  );
  assert.ok(
    renderSource.indexOf("homeDiscoveryFeedOpen = usesDiscoveryFeed;") <
      renderSource.indexOf('results.classList.toggle("venue-card-grid"'),
    "mobile venue rendering must select the inline feed before the legacy grid branch",
  );
});

test("empty club discovery distinguishes an empty city from filtered results and provides working recovery actions", () => {
  assert.match(
    homeSource,
    /function homeClubEmptyStateMarkup\(city, noOpenClubs = false\) \{[\s\S]*?publicClubs[\s\S]*?hasPublicClubs[\s\S]*?No clubs match these filters[\s\S]*?No clubs \$\{locationPhrase\} yet/,
  );
  assert.match(homeSource, /data-home-empty-action="choose-city">Choose another city/);
  assert.match(homeSource, /data-home-empty-action="expand-radius"[\s\S]*?>Expand radius/);
  assert.match(homeSource, /data-home-empty-action="clear-filters">Clear filters/);
  assert.match(
    homeSource,
    /emptyStateAction[\s\S]*?action === "choose-city"[\s\S]*?openCityPicker\(\)[\s\S]*?action === "expand-radius"[\s\S]*?distanceSelect\.dispatchEvent\(new Event\("change"[\s\S]*?action === "clear-filters"[\s\S]*?venueSelect\.value = "all"[\s\S]*?render\(\)/,
  );
  assert.match(
    homeSource,
    /#results \.home-results-empty \{[\s\S]*?grid-template-columns: minmax\(0, 1fr\)[\s\S]*?padding: 24px 16px[\s\S]*?white-space: normal[\s\S]*?overflow-wrap: anywhere/,
  );
});

test("Dancers uses extra-tall portrait tiles with ten-pixel gaps in a three-column grid", () => {
  assert.match(
    homeSource,
    /#results\.home-dancer-grid\.home-dancer-three-column \{[\s\S]*?grid-template-columns: repeat\(3, minmax\(0, 1fr\)\) !important;[\s\S]*?gap: 10px !important;/,
  );
  assert.match(
    homeSource,
    /#results\.home-dancer-grid\.home-dancer-three-column > \.home-dancer-grid-card \{[\s\S]*?height: auto !important;[\s\S]*?min-height: 0 !important;[\s\S]*?max-height: none !important;[\s\S]*?aspect-ratio: 9 \/ 16 !important;[\s\S]*?border: 0 !important;[\s\S]*?border-radius: 2px !important;[\s\S]*?box-shadow: none !important;/,
  );
  assert.match(
    homeSource,
    /phone grid inherits the same content boundary[\s\S]*?trailing clearance only[\s\S]*?lifts the final row above the fixed discovery dock[\s\S]*?@media \(max-width: 420px\) \{[\s\S]*?#results\.home-dancer-grid\.home-dancer-three-column \{[\s\S]*?width: 100% !important;[\s\S]*?margin-inline: 0 !important;[\s\S]*?padding-right: 0 !important;[\s\S]*?padding-bottom: calc\(68px \+ env\(safe-area-inset-bottom, 0px\)\) !important;[\s\S]*?gap: 10px !important;[\s\S]*?scroll-padding-bottom: calc\(68px \+ env\(safe-area-inset-bottom, 0px\)\);/,
  );
  assert.match(
    homeSource,
    /function homeDancerGridCard\([^)]*\)[\s\S]*?MydancrDancerGrid\.render\([\s\S]*?href: profileHref,[\s\S]*?actionsMarkup: compactDirectory \? "" : homeDancerGridActionsMarkup\(profile, city\)/,
  );
  assert.match(gridSource, /class="home-dancer-grid-link" \$\{linkAttributes\}/);
  assert.match(
    homeSource,
    /function renderHomeDancerGrid\(city, profiles\)[\s\S]*?homeDancerGridSectionMarkup\([\s\S]*?section\.label,[\s\S]*?section\.className,[\s\S]*?section\.profiles,[\s\S]*?city,[\s\S]*?true,[\s\S]*?imageOffset[\s\S]*?results\.classList\.add\("home-dancer-three-column"\)/,
  );
  assert.match(
    homeSource,
    /#results\.home-dancer-grid\.home-dancer-three-column \.home-dancer-grid-venue \{[\s\S]*?gap: 2px;[\s\S]*?#results\.home-dancer-grid\.home-dancer-three-column \.home-dancer-grid-venue > \.venue-dot \{[\s\S]*?width: 10px;[\s\S]*?flex: 0 0 10px;[\s\S]*?margin-right: 0;/,
  );
  assert.match(
    homeSource,
    /#results\.home-dancer-grid\.home-dancer-three-column \.home-dancer-grid-photo::after \{[\s\S]*?background: linear-gradient\(180deg,transparent 46%,rgba\(5,5,8,\.16\) 59%,rgba\(5,5,8,\.96\) 100%\);/,
  );
  assert.match(
    homeSource,
    /#results\.home-dancer-grid\.home-dancer-three-column \.home-dancer-grid-copy \{[\s\S]*?background: linear-gradient\(180deg,transparent,rgba\(5,5,8,\.94\) 48%\);[\s\S]*?text-shadow: 0 2px 7px rgba\(0,0,0,\.96\);/,
  );
  assert.match(
    homeSource,
    /Compact dancer directories end with their final row[\s\S]*?\.discovery-sticky-head \+ #results\.home-dancer-grid\.home-dancer-three-column \{[\s\S]*?min-height: 0 !important;/,
  );
});

test("incomplete dancer rows start from the left edge of the three-card directory", () => {
  assert.doesNotMatch(homeSource, /is-centered-(?:single|pair-start|pair-end)/);
  assert.doesNotMatch(homeSource, /homeDancerGridPlacementClass/);
  assert.match(
    homeSource,
    /spreadDancerGridPhotos\(profiles\)\.map\(\(profile, index\) => homeDancerGridCard\(profile, city, compactDirectory, startIndex \+ index\)\)/,
  );
});

test("Dancers reuses unchanged grid cards and prioritizes the first row of photos", () => {
  const contentKey = homeSource.match(
    /function homeDancerGridContentKey\(city, markup\) \{[\s\S]*?(?=\n    function renderHomeDancerGrid)/,
  )?.[0] || "";
  const renderer = homeSource.match(
    /function renderHomeDancerGrid\(city, profiles\) \{[\s\S]*?(?=\n    function homeDiscoveryFeedSlide)/,
  )?.[0] || "";
  const compactCardRule = homeSource.match(
    /#results\.home-dancer-grid\.home-dancer-three-column > \.home-dancer-grid-card \{[^}]*\}/,
  )?.[0] || "";

  assert.match(contentKey, /city,/);
  assert.match(contentKey, /filter: dancerDirectoryFilter/);
  assert.match(contentKey, /venueFilter: selectedVenueFilter\(\)/);
  assert.match(contentKey, /markup/);
  assert.match(renderer, /const gridMarkup = `/);
  assert.match(renderer, /const pagedMarkup = gridMarkup \+ discoveryPaginationMarkup\(city\);/);
  assert.match(renderer, /const nextRenderKey = homeDancerGridContentKey\(city, pagedMarkup\)/);
  assert.match(
    renderer,
    /homeDancerGridRenderKey === nextRenderKey[\s\S]*?results\.querySelector\(":scope > \.dancer-directory-filters"\)[\s\S]*?return false;/,
  );
  assert.match(renderer, /homeDancerGridRenderKey = nextRenderKey;[\s\S]*?renderStableMediaMarkup\(results, pagedMarkup\);/);
  assert.match(compactCardRule, /contain: layout style;/);
  assert.doesNotMatch(compactCardRule, /contain: layout paint style;/);
  assert.match(
    homeSource,
    /Keep compact directory tiles in the normal mobile paint flow[\s\S]*?@media \(hover: none\) and \(pointer: coarse\)[\s\S]*?#results\.home-dancer-grid\.home-dancer-three-column > \.home-dancer-grid-card,[\s\S]*?#results\.home-dancer-grid\.home-dancer-three-column \.home-dancer-grid-link,[\s\S]*?#results\.home-dancer-grid\.home-dancer-three-column \.home-dancer-grid-photo \{[\s\S]*?animation: none !important;[\s\S]*?will-change: auto !important;[\s\S]*?-webkit-backface-visibility: visible !important;[\s\S]*?backface-visibility: visible !important;/,
  );
  assert.match(
    homeSource,
    /function nativeResponsivePhotoAttrs\(url, srcSet = "", fallbackWidth = 320\) \{[\s\S]*?safeExternalHref\(match\[1\]\)[\s\S]*?sort\(\(left, right\) => left\.width - right\.width\)[\s\S]*?srcset="\$\{safeSrcSet\}"/,
  );
  assert.match(
    homeSource,
    /const imageLoading = imageIndex < 6 \? "eager" : "lazy";[\s\S]*?const imageFetchPriority = imageIndex < 3 \? "high" : "auto";[\s\S]*?compactDirectory && nativePhotoAttrs[\s\S]*?<img class="home-dancer-grid-photo has-custom-photo" \$\{nativePhotoAttrs\} sizes="\(max-width: 720px\) calc\(\(100vw - 20px\) \/ 3\)[\s\S]*?loading="\$\{imageLoading\}" fetchpriority="\$\{imageFetchPriority\}" decoding="async" draggable="false"/,
  );
  assert.match(renderer, /let imageOffset = 0;[\s\S]*?startIndex|let imageOffset = 0;[\s\S]*?imageOffset \+= section\.profiles\.length/);
  assert.match(renderer, /renderStableMediaMarkup\(results, pagedMarkup\);/);
  assert.match(
    homeSource,
    /#results\.home-dancer-grid\.home-dancer-three-column img\.home-dancer-grid-photo \{[\s\S]*?display: block !important;[\s\S]*?object-fit: cover;[\s\S]*?object-position: center top;[\s\S]*?background: var\(--dancr-color-surface-card\) !important;/,
  );
  assert.match(
    homeSource,
    /A translate3d on the complete photo grid turns the full directory[\s\S]*?#results\.home-dancer-grid \{[\s\S]*?transform: none;[\s\S]*?transition: opacity 170ms ease;[\s\S]*?will-change: auto;/,
  );
  assert.doesNotMatch(homeSource, /home-dancer-three-column > \.home-dancer-grid-card \{[^}]*isolation: isolate;/);
  assert.match(
    homeSource,
    /body\.home-destination-swipe-active #results \{[\s\S]*?transform: translate3d\(var\(--home-destination-swipe-offset, 0px\), 0, 0\);[\s\S]*?will-change: transform;/,
  );
});

test("Venues uses natural one-column cards with a visible next-card continuation", () => {
  assert.match(
    homeSource,
    /#results\.home-discovery-feed\.home-venue-discovery-feed \{[\s\S]*?display: grid !important[\s\S]*?grid-template-columns: minmax\(0, 1fr\) !important[\s\S]*?overflow: visible !important[\s\S]*?scroll-snap-type: none[\s\S]*?touch-action: pan-y/,
  );
  assert.match(
    aesthetic,
    /Clubs card presentation repair[\s\S]*?#results\.home-discovery-feed\.home-venue-discovery-feed[\s\S]*?> \.home-venue-discovery-slide \{[\s\S]*?height: clamp\(320px, 84vw, 348px\) !important;[\s\S]*?min-height: 320px !important;[\s\S]*?max-height: 348px !important;/,
  );
  assert.match(
    homeSource,
    /#results\.home-discovery-feed \{[\s\S]*?position: relative !important[\s\S]*?height: auto !important[\s\S]*?scroll-margin-top: 72px/,
  );
  assert.doesNotMatch(homeSource, /home-discovery-feed-locked|homeDiscoveryFeedPageLockY/);
  assert.match(
    homeSource,
    /activeTab = nextTab;[\s\S]*?homeDiscoveryFeedOpen =\s*nextTab === "venues" &&\s*homeDiscoveryFeedUsesInlineLayout\(\)[\s\S]*?render\(\)[\s\S]*?focusHomeResults/,
  );
  assert.match(
    homeSource,
    /function renderHomeDiscoveryFeed\(city, items, options = \{\}\)[\s\S]*?activeTab === "venues"[\s\S]*?homeVenueDiscoveryFeedSlide\(item, index, items\.length, city\)/,
  );
  assert.match(
    homeSource,
    /root: null,[\s\S]*?rootMargin: "-72px 0px -88px"[\s\S]*?activateHomeDiscoveryFeedItem/,
  );
  assert.match(
    homeSource,
    /homeDiscoveryFeedPositions\.set\(homeDiscoveryFeedPositionKey\(\), itemKey\)/,
  );
  assert.doesNotMatch(
    homeSource,
    /home-discovery-feed-close|data-home-discovery-close|closeHomeDiscoveryFeed/,
  );
  assert.match(
    homeSource,
    /const isVenueFeed = activeTab === "venues";[\s\S]*?classList\.toggle\("home-venue-discovery-feed", isVenueFeed\)[\s\S]*?"club profiles"[\s\S]*?const locationPhrase = discoveryLocationPhrase\(city\);[\s\S]*?`Scroll through \$\{discoveryLabel\} \$\{locationPhrase\}`/,
  );
  assert.match(
    homeSource,
    /if \(!items\.length\)[\s\S]*?activeTab === "venues"[\s\S]*?homeClubEmptyStateMarkup\(city, options.noOpenClubs\)[\s\S]*?No dancers working now[\s\S]*?No dancers \$\{locationPhrase\} yet/,
  );
  assert.doesNotMatch(homeSource, /No upcoming shifts are posted for tonight|Now and Next appearances/);
});

test("a hard refresh keeps Clubs in a truthful loading state until discovery is ready", () => {
  assert.match(
    homeSource,
    /function getItems\(city, tab\) \{[\s\S]*?\["tonight", "dancers", "venues"\]\.includes\(tab\)[\s\S]*?liveMarketState\[city\] !== "ready"[\s\S]*?return \[\];/,
  );
  assert.match(
    homeSource,
    /const loadingDiscovery = liveDiscoveryIsLoading\(city\);[\s\S]*?const unavailableDiscovery = liveMarketState\[city\] === "error";[\s\S]*?setHomeTvFeedCount\(unavailableDiscovery[\s\S]*?loadingDiscovery[\s\S]*?activeTab === "venues" \? "Clubs" : "Dancers"/,
  );
  assert.match(
    homeSource,
    /renderHomeDiscoveryFeed\(city, items, \{ loading: loadingDiscovery, noOpenClubs \}\);/,
  );
  assert.match(
    homeSource,
    /if \(options\.loading && !items\.length\) \{[\s\S]*?results\.innerHTML = homeDiscoveryLoadingStateMarkup\(city, activeTab\);/,
  );
  assert.match(
    homeSource,
    /if \(loadingDiscovery && !items\.length\) \{[\s\S]*?results\.innerHTML = homeDiscoveryLoadingStateMarkup\(city, activeTab\);[\s\S]*?return;[\s\S]*?if \(activeTab === "venues" && !items\.length\)/,
  );
  assert.match(
    homeSource,
    /function homeDiscoveryLoadingStateMarkup\(city, tabName = activeTab\)[\s\S]*?Loading clubs in \$\{safeCity\}[\s\S]*?class="home-discovery-loading is-venues" role="status" aria-label="\$\{loadingLabel\}" aria-live="polite" aria-busy="true"/,
  );
  assert.match(
    homeSource,
    /\.home-discovery-loading \{[\s\S]*?min-height: 0;[\s\S]*?grid-template-columns: repeat\(3, minmax\(0, 1fr\)\)[\s\S]*?\.home-discovery-loading\.is-venues \{ grid-template-columns: minmax\(0, 1fr\)/,
  );
  assert.doesNotMatch(homeSource, /<div class="locked" role="status">\$\{escapeHtml\(loadingLabel\)\}<\/div>/);
  assert.match(
    homeSource,
    /const liveTab = \["tonight", "dancers", "venues"\]\.includes\(tabName\);[\s\S]*?const count = liveTab && \(loading \|\| unavailable \|\| counts\[tabName\] === null\) \? "\.\.\."/,
  );
});

test("venue cards put the largest dancer counts first and keep randomized ties fixed during browsing", () => {
  const source = ["orderedVenueDiscoveryCards", "getItems"].map(name => {
    const start = homeSource.indexOf(`    function ${name}(`);
    assert.ok(start >= 0);
    return homeSource.slice(start, homeSource.indexOf("\n    }", start) + "\n    }".length);
  }).join("\n");
  const original = [{id:"low",now:2,activeDeal:{id:"deal"}}, {id:"high-a",now:100}, {id:"high-b",now:100}, {id:"mid",now:50}, {id:"empty",now:0}];
  const market = {venues:original};
  const hidden = new Set();
  let randomCalls = 0;
  const context = vm.createContext({
    venueDiscoveryOrderByCity:new Map(), discoveryMarket:()=>market,
    liveMarketState:{"Las Vegas":"loading"}, userLocationOutsideMarkets:false,
    venueMatchesCurrentFilter:venue=>!hidden.has(venue.id), venueWorkingNowCount:venue=>venue.now,
    Math:{random:()=>[0.9,0.8,0.1,0.7,0.2][randomCalls++ % 5]},
  });
  vm.runInContext(source,context);
  const items = () => context.getItems("Las Vegas","venues");
  const ids = rows => Array.from(rows,venue=>venue.id);
  assert.deepEqual(ids(items()),[]);
  assert.equal(randomCalls,0,"loading cannot lock in empty counts");
  context.liveMarketState["Las Vegas"]="ready";
  const expected=["high-b","high-a","mid","low","empty"];
  assert.deepEqual(ids(items()),expected);
  assert.equal(market.venues,original,"sorting does not mutate the source roster");
  hidden.add("high-b");
  assert.deepEqual(ids(items()),expected.slice(1));
  hidden.clear();
  market.venues=[...original].reverse().map(venue=>({...venue,now:venue.id==="low"?200:1}));
  assert.deepEqual(ids(items()),expected,"refreshes and filter changes retain the initial order");
  assert.equal(items().find(venue=>venue.id==="low").now,200,"displayed counts still update");
  assert.equal(randomCalls,5,"refreshes never reshuffle ties");
  market.venues=market.venues.filter(venue=>venue.id!=="empty");
  market.venues.push({id:"new",now:300});
  assert.deepEqual(ids(items()),[...expected.slice(0,-1),"new"],"removed venues disappear and new ones do not move existing cards");
  context.venueDiscoveryOrderByCity.clear();
  market.venues=original;
  context.Math.random=()=>[0.9,0.1,0.8,0.7,0.2][randomCalls++ % 5];
  randomCalls=0;
  assert.deepEqual(ids(items()).slice(0,2),["high-a","high-b"],"a new page load can show a different order among the highest counts");
});

test("TV uses document-level mobile snapping while discovery cards keep natural page scrolling", () => {
  assert.match(
    homeSource,
    /#results\.home-tv-feed \{[\s\S]*?display: grid;[\s\S]*?overflow: visible;[\s\S]*?scroll-snap-type: none;/,
  );
  assert.match(
    homeSource,
    /#results\.home-discovery-feed \{[\s\S]*?display: grid[\s\S]*?overflow: visible[\s\S]*?scroll-snap-type: none[\s\S]*?scroll-margin-top: 72px/,
  );
  assert.match(
    homeSource,
    /\.home-tv-feed-slide \{[\s\S]*?box-sizing: border-box;[\s\S]*?height: var\(--dancr-scroll-card-height\);[\s\S]*?min-height: var\(--dancr-scroll-card-height\);[\s\S]*?max-height: var\(--dancr-scroll-card-height\);[\s\S]*?contain: layout paint style;/,
  );
  assert.match(
    homeSource,
    /\.home-discovery-feed-slide \{[\s\S]*?box-sizing: border-box;[\s\S]*?height: clamp\(420px, calc\(100vh - 230px\), 540px\);[\s\S]*?height: clamp\(420px, calc\(100svh - 230px\), 540px\);[\s\S]*?min-height: 420px;[\s\S]*?max-height: 540px;[\s\S]*?contain: layout paint style;/,
  );
  assert.match(
    homeSource,
    /html\.home-tv-page-snap \{[\s\S]*?scroll-snap-type: y proximity;[\s\S]*?scroll-padding-bottom: calc\(80px \+ env\(safe-area-inset-bottom, 0px\)\);[\s\S]*?#results\.home-tv-feed \{[\s\S]*?height: auto !important;[\s\S]*?overflow: visible !important;[\s\S]*?overscroll-behavior-y: auto;[\s\S]*?scroll-snap-type: none;/,
  );
  assert.match(
    homeSource,
    /#results\.home-tv-feed > \.home-tv-feed-loading,[\s\S]*?#results\.home-tv-feed > \.home-tv-feed-slide \{[\s\S]*?height: var\(--dancr-scroll-card-height\) !important;[\s\S]*?min-height: var\(--dancr-scroll-card-height\) !important;[\s\S]*?max-height: var\(--dancr-scroll-card-height\) !important;[\s\S]*?scroll-snap-align: start;[\s\S]*?scroll-snap-stop: normal;/,
  );
  assert.match(homeSource, /const homeTvFeedSnapMedia = window\.matchMedia\("\(max-width: 720px\)"\)/);
  assert.match(homeSource, /root: null,[\s\S]*?rootMargin: "-72px 0px -88px"/);
  assert.match(homeSource, /function showRelativeHomeTvFeedSlide[\s\S]*?nextSlide\.scrollIntoView\(\{ block: "start", behavior: "smooth" \}\)/);
  assert.doesNotMatch(homeSource, /results\.scrollTo\(\{ top: nextSlide\.offsetTop/);
  assert.doesNotMatch(homeSource, /function syncHomeDiscoveryFeedViewport\(\)/);
  assert.doesNotMatch(
    homeSource,
    /homeSnapFeedSettleTimer|settleHomeSnapFeed|queueHomeSnapFeedSettle/,
  );
  assert.doesNotMatch(
    homeSource,
    /visualViewport\?\.addEventListener\("scroll", queueHomeTvFeedViewportSync/,
  );
});

test("mobile TV uses a quiet page-scroll thumb at the true viewport edge", () => {
  assert.match(
    homeSource,
    /html\.home-page-scroll-indicator,[\s\S]*?html\.home-page-scroll-indicator body \{[\s\S]*?scrollbar-width: none !important;[\s\S]*?html\.home-page-scroll-indicator::-webkit-scrollbar,[\s\S]*?html\.home-page-scroll-indicator body::-webkit-scrollbar \{[\s\S]*?width: 0 !important;[\s\S]*?display: none !important;/,
  );
  assert.match(
    homeSource,
    /\.home-tv-page-scroll-rail \{[\s\S]*?position: fixed;[\s\S]*?right: 1px;[\s\S]*?width: 2px;[\s\S]*?pointer-events: none;[\s\S]*?opacity: 0;[\s\S]*?transition: opacity \.2s ease;/,
  );
  assert.match(
    homeSource,
    /\.home-tv-page-scroll-thumb \{[\s\S]*?width: 2px;[\s\S]*?min-height: 48px;[\s\S]*?background: var\(--mydancr-scrollbar-thumb-active, #808080\);[\s\S]*?box-shadow: none;/,
  );
  assert.match(
    homeSource,
    /\.home-tv-page-scroll-rail\.is-scrolling \{\s+opacity: \.6;/,
  );
  assert.match(
    homeSource,
    /function syncHomeTvPageScrollIndicator\(\) \{[\s\S]*?document\.scrollingElement \|\| document\.documentElement;[\s\S]*?scroller\.scrollHeight[\s\S]*?scroller\.scrollTop \/ maxScroll[\s\S]*?translate3d\(0, \$\{thumbOffset\}px, 0\)/,
  );
  assert.match(
    homeSource,
    /function markHomeTvPageScrollIndicatorActive\(\) \{[\s\S]*?classList\.add\("is-scrolling"\)[\s\S]*?window\.setTimeout\([\s\S]*?classList\.remove\("is-scrolling"\);[\s\S]*?\}, 700\);[\s\S]*?window\.addEventListener\("scroll", markHomeTvPageScrollIndicatorActive, \{ passive: true \}\);[\s\S]*?window\.visualViewport\?\.addEventListener\("resize", queueHomeTvPageScrollIndicatorSync, \{ passive: true \}\);/,
  );
});

test("venue inline cards use production venue, schedule, revenue, and customer action data", () => {
  assert.match(
    homeSource,
    /function mergePublicVenueRecords\(preferred, alternate\)[\s\S]*?hours: preferred\?\.hours \|\| alternate\?\.hours \|\| ""[\s\S]*?popularity:[\s\S]*?Math\.max\(Number\(preferredPopularity\.profileViews30d\)[\s\S]*?function dedupePublicVenues\(venues\)[\s\S]*?const preferred = publicVenueRecordScore\(venue\) > publicVenueRecordScore\(current\)[\s\S]*?mergePublicVenueRecords\(preferred, alternate\)[\s\S]*?return \[\.\.\.uniqueVenues\.values\(\)\]/,
  );
  const venueDedupeSource = homeSource.match(
    /function publicVenueRecordScore\(venue\) \{[\s\S]*?(?=\n    function mergeLiveVenues)/,
  )?.[0] || "";
  assert.ok(venueDedupeSource, "the production venue dedupe helpers must exist");
  const dedupeVenueRecords = new Function(
    "slugify",
    `${venueDedupeSource}; return dedupePublicVenues;`,
  )((value) => String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""));
  const mergedVenue = dedupeVenueRecords([
    {
      id: "canonical",
      slug: "little-darlings-las-vegas",
      name: "Little Darlings Las Vegas",
      address: "1514 Western Ave, Las Vegas, NV 89102",
      hours: "",
      popularity: { followerCount: 0, directionRequests30d: 4, profileViews30d: 18 },
    },
    {
      id: "legacy",
      slug: "little-darlings",
      name: "Little Darlings Las Vegas",
      address: "1514 Western Ave, Las Vegas, NV",
      hours: "8:00p - 4:00a",
      popularity: { followerCount: 0, directionRequests30d: 1, profileViews30d: 0 },
    },
  ])[0];
  assert.equal(mergedVenue.id, "canonical", "the canonical production record remains authoritative");
  assert.equal(mergedVenue.hours, "8:00p - 4:00a", "missing canonical hours are restored from the duplicate record");
  assert.equal(mergedVenue.popularity.directionRequests30d, 4, "real engagement is retained during deduplication");
  assert.equal(mergedVenue.popularity.profileViews30d, 18, "real profile views are retained during deduplication");
  assert.match(
    homeSource,
    /function publicVenueRecordScore\(venue\)[\s\S]*?venue\?\.slug === canonicalSlug \? 32 : 0[\s\S]*?venue\?\.activeDeal\?\.id/,
  );
  assert.match(
    homeSource,
    /function mergeLiveVenues\(existingVenues, liveVenues\)[\s\S]*?return dedupePublicVenues\(merged\)/,
  );
  assert.match(
    homeSource,
    /function applyLiveMarket\(city, dancers, tonightDancers, venues\)[\s\S]*?privatePreviewVenues = venuePreviewRequested\(\)[\s\S]*?market\.venues = dedupePublicVenues\(\[\.\.\.liveVenues, \.\.\.privatePreviewVenues\]\)/,
  );
  assert.match(
    homeSource,
    /function homeVenueDiscoveryFeedSlide\(venue, index, total, city\)[\s\S]*?venueDetails\(venue, city\)[\s\S]*?venueDancers\(city, venue\.name, venue\.id\)/,
  );
  assert.match(
    homeSource,
    /const workingNow = localProfiles[\s\S]*?isWorkingTonight\(profile, city\)[\s\S]*?venueLineupMarkup\(venue, city, \{ mobile: true, profiles: workingNow, eager: index < 2 \}\)[\s\S]*?const workingLabel = `\$\{workingCount\} working now`[\s\S]*?home-venue-discovery-slide club-brand-card\$\{workingNow\.length \? " has-live-lineup" : ""\}/,
  );
  assert.match(
    homeSource,
    /const operatingStatus = venueOperatingStatus\(details\.hours, city, undefined, details\.openDays, details\.weeklyHours\)[\s\S]*?operatingStatus\.cardHoursLabel[\s\S]*?accessibilityLabel = workingCount[\s\S]*?\$\{operatingStatusMarkup\}\$\{hoursMarkup\}[\s\S]*?club-brand-location[\s\S]*?details\.distanceLabel/,
  );
  assert.match(
    homeSource,
    /function homeVenueDiscoveryQrMarkup\(venue\)[\s\S]*?venue\?\.id && venue\.activeDeal\?\.id[\s\S]*?data-card-action-slot="qr"[\s\S]*?data-club-deal-state="available"[\s\S]*?data-club-deal-cta[\s\S]*?freeEntryButtonLabel\(\)[\s\S]*?data-club-deal-state="unavailable"[\s\S]*?data-card-qr-label="Free Entry unavailable"[\s\S]*?freeEntryButtonLabel\(\)/,
  );
  const venueQrHelper = homeSource.match(
    /function homeVenueDiscoveryQrMarkup\(venue\) \{[\s\S]*?(?=\n    function homeVenueDiscoveryFeedSlide)/,
  )?.[0] || "";
  assert.doesNotMatch(
    venueQrHelper,
    /data-external-venue-qr|data-venue-profile-qr|home-venue-discovery-profile-qr/,
  );
  assert.doesNotMatch(homeSource, /publishedVenueQrPass/);
  const venueSlide = homeSource.match(
    /function homeVenueDiscoveryFeedSlide\(venue, index, total, city\) \{[\s\S]*?\n    \}/,
  )?.[0] || "";
  assert.doesNotMatch(venueSlide, /home-discovery-feed-open-profile/);
  assert.doesNotMatch(venueSlide, /home-discovery-feed-position|\$\{index \+ 1\} \/ \$\{total\}/);
  assert.doesNotMatch(venueSlide, /const upcoming|nextProfile|nextShiftMarkup|No upcoming dancer shifts posted/);
  assert.match(venueSlide, /const railQrMarkup = homeVenueDiscoveryQrMarkup\(venue\)/);
  assert.doesNotMatch(venueSlide, /activeDealCount|dealIndicatorMarkup|home-venue-discovery-deal-indicator/);
  assert.match(
    venueSlide,
    /club-brand-location[\s\S]*?club-card-entry[\s\S]*?\$\{railQrMarkup\}[\s\S]*?club-secondary-actions[\s\S]*?\$\{directionsMarkup\}[\s\S]*?data-open-venue-profile="\$\{venueValue\}"[\s\S]*?actionButtonLabel\("clubProfile", "Club Page"\)[\s\S]*?data-venue-follow="\$\{venueValue\}"/,
  );
  assert.doesNotMatch(venueSlide, /home-venue-discovery-name-row/);
  assert.match(venueSlide, /<h3 class="club-brand-name">\$\{safeName\}<\/h3>/);
  assert.doesNotMatch(venueSlide, /home-venue-discovery-profile-cta/);
  assert.match(
    venueSlide,
    /club-card-lineup[\s\S]*?\$\{lineupMarkup\}/,
  );
  assert.doesNotMatch(
    venueSlide,
    /home-venue-discovery-club-deal|home-venue-discovery-deal-panel|Mydancr venue|home-venue-discovery-identity|MYDANCR VENUE/,
  );
  assert.doesNotMatch(venueSlide, /const accent|--venue-accent/);
  assert.match(venueSlide, /const directionsMarkup[\s\S]*?venue-directions-btn/);
  assert.match(
    homeSource,
    /const followVenueButton = event\.target\.closest\("\[data-venue-follow\]"\)[\s\S]*?requireCustomerAccountForProfileAction\(followVenueButton\)[\s\S]*?await postAuthenticatedJson\("\/api\/customer\/venue-follows"/,
  );
  assert.match(
    homeSource,
    /data-feed-venue-qr[\s\S]*?eventType: "qr_impression"[\s\S]*?"venue_page" : "dancer_profile"/,
  );
  assert.match(
    homeSource,
    /function runVenueShareAction\(venueName, city = selectedCity\(\), trigger = null\)[\s\S]*?venueShareUrl\(venue, city\)[\s\S]*?navigator\.share\(shareData\)[\s\S]*?copyText\(url, "Club link copied"\)/,
  );
  assert.match(
    homeSource,
    /const venueButton = event\.target\.closest\("\[data-share-venue\]"\)[\s\S]*?openVenueShareChoice\([\s\S]*?venueButton\.dataset\.shareVenue/,
  );
  const venueArtRule = homeSource.match(
    /\.home-venue-discovery-art \{[\s\S]*?\n        \}/,
  )?.[0] || "";
  assert.match(venueArtRule, /repeating-linear-gradient\(115deg/);
  assert.match(venueArtRule, /linear-gradient\(145deg, #1d1e22 0%, #090a0c 48%, #131418 100%\)/);
  assert.doesNotMatch(venueArtRule, /--venue-accent|109,40,255/);
  assert.match(
    aesthetic,
    /Mobile Clubs is a fast discovery list[\s\S]*?\.home-venue-discovery-context-actions \{[\s\S]*?grid-row: 3 !important;[\s\S]*?height: 46px !important;[\s\S]*?\.home-venue-discovery-context-actions[\s\S]*?> :is\(\.home-discovery-feed-directions, \.home-venue-discovery-uber\) \{[\s\S]*?height: 44px !important;/,
  );
  assert.match(
    aesthetic,
    /Final mobile Clubs geometry[\s\S]*?\.home-venue-discovery-action-rail \{[\s\S]*?grid-row: 4 !important;[\s\S]*?height: 48px !important;[\s\S]*?grid-template-columns: repeat\(4, minmax\(0, 1fr\)\) !important;/,
  );
  assert.match(
    aesthetic,
    /\.home-discovery-feed-copy \{[\s\S]*?grid-row: 2 !important;[\s\S]*?grid-template-columns: minmax\(0, 1fr\) auto !important;[\s\S]*?padding: 7px 12px 6px !important;/,
  );
  assert.match(
    aesthetic,
    /\.home-venue-discovery-name \{[\s\S]*?overflow: hidden !important;[\s\S]*?text-overflow: ellipsis !important;[\s\S]*?white-space: nowrap !important;/,
  );
  assert.match(
    aesthetic,
    /Clubs card presentation repair[\s\S]*?\.home-venue-discovery-deal-indicator \{[\s\S]*?display: none !important;/,
  );
  assert.match(
    homeSource,
    /\.home-venue-discovery-lineup-slot \{[\s\S]*?min-height: 34px;[\s\S]*?\.home-venue-discovery-lineup \{[\s\S]*?padding: 0;[\s\S]*?overflow: visible;[\s\S]*?\.home-venue-discovery-lineup-count \{[\s\S]*?border-radius: 50%;[\s\S]*?font-size: 9px;/,
  );
  assert.match(
    homeSource,
    /\.home-venue-discovery-lineup-slot:empty \{[\s\S]*?display: none;[\s\S]*?\.home-venue-discovery-meta:empty \{[\s\S]*?display: none;/,
  );
});

test("Now grid cards keep production actions while Dancers directory cards link to profiles", () => {
  assert.match(
    homeSource,
    /function homeDancerGridCard\([^)]*\)[\s\S]*?publicProfilePhotoUrl\(profile\)[\s\S]*?MydancrDancerGrid\.render\([\s\S]*?href: profileHref,[\s\S]*?compactDirectory \? "" : homeDancerGridActionsMarkup\(profile, city\)/,
  );
  assert.match(
    homeSource,
    /let photoMarkup = photoUrl[\s\S]*?home-dancer-grid-photo\$\{photoAttrs\.className\}[\s\S]*?aria-hidden="true"[\s\S]*?String\(profile\.name\)\.trim\(\)\.charAt\(0\)/,
  );
  assert.match(
    homeSource,
    /function homeDancerGridActionsMarkup\(profile, city\)[\s\S]*?const profileReference = escapeOptionValue\(profileReferenceValue\(profile\)\)[\s\S]*?data-grid-profile-action="\$\{profileReference\}"[\s\S]*?homeDancerGridQrMarkup\(profile\)[\s\S]*?data-native-share="\$\{escapeOptionValue\(profile\.name\)\}" data-profile-slug=[\s\S]*?data-feed-action="follow"[\s\S]*?data-feed-action="notify"/,
  );
  const dancerGridActions = homeSource.match(
    /function homeDancerGridActionsMarkup\(profile, city\) \{[\s\S]*?(?=\n    function homeDancerGridCard)/,
  )?.[0] || "";
  assert.match(
    dancerGridActions,
    /const profileActionVisual = actionIconMarkup\("profile"\)/,
  );
  assert.doesNotMatch(dancerGridActions, /publicProfilePhotoUrl|customPhotoAttrs|home-dancer-grid-profile-avatar/);
  assert.doesNotMatch(dancerGridActions, /data-profile-qr|home-dancer-grid-profile-qr/);
  assert.match(
    homeSource,
    /function homeDancerGridActionsMarkup\(profile, city\)[\s\S]*?resolveVenueByName\(venueName, city\)[\s\S]*?data-card-venue="\$\{venueValue\}"[\s\S]*?venue-directions-btn[\s\S]*?const goingMarkup = canMarkGoing[\s\S]*?data-feed-action="going"/,
  );
  assert.match(
    homeSource,
    /results\.addEventListener\("click", async \(event\) => \{[\s\S]*?handleQrClick\(event\)[\s\S]*?handleShareClick\(event\)[\s\S]*?data-grid-profile-action[\s\S]*?openProfileModal\(gridProfileButton\.dataset\.gridProfileAction, \{\s*sourceCard: gridProfileButton\.closest\("\.dancer-card"\) \|\| gridProfileButton\s*\}\)[\s\S]*?const card = event\.target\.closest\("\.dancer-card"\);[\s\S]*?openProfileModal\(card\.dataset\.profileReference \|\| card\.dataset\.profile, \{ sourceCard: card \}\);/,
  );
  const dancers = [{ name: "star" }, { id: "one", slug: "star", name: "Aster" }];
  const lookup = homeSource.slice(homeSource.indexOf("    function findDirectoryProfile("), homeSource.indexOf("    function modalVideoPlaybackIcon("));
  const { findProfile } = vm.runInNewContext(lookup + "\n({ findProfile })", {
    discoveryMarket: () => ({ dancers }), citySelect: { value: "Las Vegas" }, internalProfileMatches: () => null,
    isApprovedPublicProfile: dancer => !dancer.hidden, withTrendingRank: dancer => dancer,
  });
  assert.equal(findProfile(" one "), dancers[1]);
  assert.equal(findProfile("star"), dancers[1], "slug takes precedence over another dancer's stage name");
  dancers[1].hidden = true;
  assert.equal(findProfile("star"), dancers[0], "unavailable matches are excluded before the name fallback");
  assert.match(
    homeSource,
    /function homeDancerGridCard\([^)]*\)[\s\S]*?reference: profileReferenceValue\(profile\)/,
  );
  assert.match(gridSource, /data-profile-reference="\$\{escape\(card.reference\)\}"/);
  assert.match(
    homeSource,
    /#results\.home-dancer-grid > \.home-dancer-grid-card::before,[\s\S]*?#results\.home-dancer-grid > \.home-dancer-grid-card::after \{[\s\S]*?content: none !important;[\s\S]*?display: none !important;/,
  );
  assert.match(
    homeSource,
    /\.home-dancer-grid-action-rail \{[\s\S]*?position: absolute;[\s\S]*?right: 10px;[\s\S]*?width: 48px;[\s\S]*?grid-template-columns: minmax\(0,1fr\)[\s\S]*?background: transparent !important;[\s\S]*?\.home-dancer-grid-context-actions \{[\s\S]*?repeat\(auto-fit,minmax\(104px,1fr\)\)/,
  );
  assert.match(
    homeSource,
    /\.dancr-button-system \.home-dancer-grid-action-rail \.feed-card-action,[\s\S]*?border: 1px solid rgba\(248,250,252,.18\) !important;[\s\S]*?background: rgba\(8,8,13,.68\) !important;[\s\S]*?-webkit-appearance: none;[\s\S]*?backdrop-filter: blur\(14px\) saturate\(1.08\) !important;/,
  );
  assert.match(
    homeSource,
    /@media \(max-width: 679px\) \{[\s\S]*?\.home-dancer-grid-link \{[\s\S]*?position: relative;[\s\S]*?display: block;[\s\S]*?\.home-dancer-grid-copy \{[\s\S]*?position: absolute;[\s\S]*?right: 64px;[\s\S]*?bottom: 58px;[\s\S]*?background: transparent;/,
  );
  assert.match(
    homeSource,
    /@media \(max-width: 679px\) \{[\s\S]*?\.home-dancer-grid-context-actions \{[\s\S]*?position: absolute;[\s\S]*?right: 64px;[\s\S]*?bottom: 0;[\s\S]*?background: linear-gradient\(180deg,transparent,rgba\(5,5,8,.94\) 34%\);/,
  );
  assert.match(
    homeSource,
    /#profileBackdrop \.profile-modal \{[\s\S]*?overflow-y: auto !important[\s\S]*?touch-action: pan-y !important/,
  );
});

test("mobile venue cards use a compact discovery footprint while dancer cards keep their media canvas", () => {
  assert.match(
    aesthetic,
    /Clubs card presentation repair[\s\S]*?#results\.home-discovery-feed\.home-venue-discovery-feed[\s\S]*?> \.home-venue-discovery-slide \{[\s\S]*?height: clamp\(320px, 84vw, 348px\) !important;[\s\S]*?min-height: 320px !important;[\s\S]*?max-height: 348px !important;[\s\S]*?border-radius: 20px !important;/,
  );
  assert.match(
    homeSource,
    /@media \(max-width: 679px\) \{[\s\S]*?#results\.home-dancer-grid > \.home-dancer-grid-card,[\s\S]*?height: clamp\(420px, calc\(100svh - 230px\), 540px\) !important;[\s\S]*?min-height: 420px !important;[\s\S]*?max-height: 540px !important;/,
  );
  assert.match(
    aesthetic,
    /Clubs card presentation repair[\s\S]*?grid-template-rows: 112px minmax\(0, 1fr\) 52px 58px !important;[\s\S]*?\.home-venue-discovery-art \{[\s\S]*?height: 112px !important;/,
  );
});

test("mobile Dancers and Venues share the same scrollbar-safe results track", () => {
  assert.match(
    homeSource,
    /@media \(max-width: 679px\) \{[\s\S]*?#results\.home-dancer-grid,[\s\S]*?#results\.home-discovery-feed\.home-venue-discovery-feed \{[\s\S]*?position: relative !important;[\s\S]*?box-sizing: border-box !important;[\s\S]*?width: 100% !important;[\s\S]*?min-width: 0 !important;[\s\S]*?max-width: none !important;[\s\S]*?margin: 0 !important;[\s\S]*?padding: 0 0 calc\(116px \+ env\(safe-area-inset-bottom, 0px\)\) !important;[\s\S]*?overflow: visible !important;[\s\S]*?scroll-padding-bottom: calc\(116px \+ env\(safe-area-inset-bottom, 0px\)\);/,
  );
});

test("mobile discovery cards use neutral edges while TV is completely borderless", () => {
  assert.match(
    homeSource,
    /@media \(max-width: 679px\) \{[\s\S]*?#results\.home-dancer-grid,[\s\S]*?#results\.home-discovery-feed\.home-venue-discovery-feed \{[\s\S]*?display: grid !important;[\s\S]*?grid-template-columns: minmax\(0, 1fr\) !important;[\s\S]*?justify-items: stretch !important;[\s\S]*?#results\.home-dancer-grid > \.home-dancer-grid-card,[\s\S]*?#results\.home-discovery-feed\.home-venue-discovery-feed > \.home-venue-discovery-slide \{[\s\S]*?width: 100% !important;[\s\S]*?max-width: 100% !important;[\s\S]*?margin: 0 !important;[\s\S]*?justify-self: center !important;/,
  );
  assert.match(
    homeSource,
    /@media \(max-width: 679px\) \{[\s\S]*?#results \{[\s\S]*?--home-card-edge-neutral: rgba\(248,250,252,.15\);[\s\S]*?--home-card-inner-edge: rgba\(255,255,255,.035\);[\s\S]*?--home-card-drop-shadow: rgba\(0,0,0,.32\);/,
  );
  assert.doesNotMatch(homeSource, /#results\.home-tv-feed \{[\s\S]{0,240}--home-card-(?:edge|inner|glow)/);
  assert.doesNotMatch(
    homeSource,
    /@supports \(-webkit-touch-callout: none\) \{[\s\S]{0,500}--home-card-/,
  );
  assert.match(
    homeSource,
    /#results\.home-dancer-grid > \.home-dancer-grid-card,[\s\S]*?#results\.home-discovery-feed\.home-venue-discovery-feed > \.home-venue-discovery-slide,[\s\S]*?#results\.card-grid > \.dancer-card\.trending-card,[\s\S]*?#results\.venue-card-grid > \.venue\.venue-card \{[\s\S]*?linear-gradient\(145deg,var\(--home-card-edge-neutral\),var\(--home-card-edge-neutral\)\) border-box !important;[\s\S]*?0 10px 24px var\(--home-card-drop-shadow\) !important;/,
  );
  assert.doesNotMatch(homeSource, /--home-card-glow/);
  assert.match(
    homeSource,
    /#results\.home-tv-feed > \.home-tv-feed-loading,[\s\S]*?#results\.home-tv-feed > \.home-tv-feed-slide \{[\s\S]*?border: 0 !important;[\s\S]*?background: #000 !important;[\s\S]*?box-shadow: 0 14px 32px rgba\(0,0,0,.38\) !important;/,
  );
  assert.doesNotMatch(homeSource, /--home-card-edge-violet/);
  assert.doesNotMatch(homeSource, /--home-card-edge-cyan/);
  assert.doesNotMatch(homeSource, /--home-card-edge-pink/);
  assert.match(
    homeSource,
    /#results\.home-tv-feed:fullscreen > \.home-tv-feed-slide,[\s\S]*?#results\.home-tv-feed:-webkit-full-screen > \.home-tv-feed-slide,[\s\S]*?#results\.home-tv-feed\.is-fullscreen-feed > \.home-tv-feed-slide \{[\s\S]*?border: 0 !important;[\s\S]*?box-shadow: none !important;/,
  );
  const dancerShellOverride = homeSource.match(
    /#results\.home-dancer-grid > \.home-dancer-grid-card \{\s*border: 1px solid transparent !important;[\s\S]*?\n          \}/,
  )?.[0] || "";
  assert.doesNotMatch(dancerShellOverride, /justify-self: start/);
  assert.doesNotMatch(dancerShellOverride, /width: calc\(100% - 8px\)/);
});

test("Working Now dancer grid cards expose a functional admission-pass Club Deal action", () => {
  assert.match(
    homeSource,
    /function dancerProfileClubDealConfig\(profile\)[\s\S]*?!isWorkingTonight\(profile\)[\s\S]*?!profile\.venueId[\s\S]*?!profile\.activeDeal\?\.id[\s\S]*?return null;/,
  );
  assert.match(
    homeSource,
    /function homeDiscoveryFeedLiveQrData\(profile\)[\s\S]*?dancerProfileClubDealConfig\(profile\)[\s\S]*?data-club-deal-cta[\s\S]*?return null;/,
  );
  assert.match(
    homeSource,
    /function homeDancerGridQrMarkup\(profile\)[\s\S]*?dancerClubDealState\(profile\)[\s\S]*?homeDiscoveryFeedLiveQrData\(profile\)[\s\S]*?state\.key !== "available"[\s\S]*?class="feed-card-action home-card-qr-rail-action is-unavailable is-\$\{state\.key\}"[\s\S]*?data-card-qr-label[\s\S]*?data-card-qr-message[\s\S]*?actionButtonLabel\("qr", "Free Entry"\)[\s\S]*?class="feed-card-action home-card-qr-rail-action is-available"[\s\S]*?data-feed-live-qr[\s\S]*?actionButtonLabel\("qr", "Free Entry"\)/,
  );
  assert.match(
    homeSource,
    /results\.addEventListener\("click", async \(event\) => \{[\s\S]*?event\.target\.closest\("\[data-club-deal-cta\], \[data-deal-pass\]"\)[\s\S]*?await handleDealPassClick\(event\);[\s\S]*?return;/,
  );
  assert.match(homeSource, /mydancrPendingNfcDealV2/);
  assert.match(homeSource, /data-select-deal-pass aria-pressed="false">Use this deal/);
  assert.match(homeSource, /primaryDock\.hidden = false/);
  assert.match(homeSource, /selectButton\.textContent = "Show admission pass"/);
  assert.match(homeSource, /titleElement\.textContent = state === "ready" \? "Your admission pass is ready" : customerFacingDealTitle\(pass\.title\)/);
  assert.match(homeSource, /\.deal-pass-primary-dock \{[^}]*position: static;[^}]*width: 100%;[^}]*margin-top: 10px;[^}]*transform: none;/);
  assert.doesNotMatch(homeSource, /Preview only—select this deal before tapping the cashier NFC sticker/);
  assert.match(
    homeSource,
    /\.deal-pass-action\.primary \{[^}]*min-height: 52px !important;[^}]*background: linear-gradient\(135deg, #5b21b6 0%, #6d28ff 52%, #8b5cf6 100%\) !important;[^}]*0 0 26px rgba\(109, 40, 255, \.42\)/,
  );
  assert.match(
    homeSource,
    /@media \(hover: hover\) and \(pointer: fine\) \{\s*\.deal-pass-action\.primary:hover:not\(:disabled\)/,
  );
  assert.match(
    homeSource,
    /@supports \(-webkit-touch-callout: none\) \{\s*\.deal-pass-action\.primary:not\(\.is-ready\) \{[^}]*background: #32009c !important;[^}]*filter: none !important;/,
  );
  assert.match(
    homeSource,
    /\.deal-pass-action\.primary\.is-ready \{[^}]*opacity: 1 !important;[^}]*background: linear-gradient\(135deg, #087443 0%, #0f9f5b 58%, #16a34a 100%\) !important;[^}]*0 0 24px rgba\(34, 197, 94, \.34\)/,
  );
  assert.match(
    aesthetic,
    /Final mobile Clubs geometry[\s\S]*?\.home-venue-discovery-action-rail \.home-venue-discovery-rail-qr,[\s\S]*?width: 100% !important;[\s\S]*?height: 47px !important;[\s\S]*?border-radius: 0 !important;[\s\S]*?\.home-venue-discovery-rail-qr\.is-available \{[\s\S]*?var\(--dancr-color-success\)/,
  );
  assert.match(
    homeSource,
    /\.home-venue-discovery-rail-qr\.is-unavailable \{[\s\S]*?border-color: rgba\(248,250,252,\.2\) !important;[\s\S]*?box-shadow: inset 0 1px 0 rgba\(255,255,255,\.06\),0 7px 18px rgba\(0,0,0,\.28\) !important;[\s\S]*?\.home-venue-discovery-rail-qr\.is-unavailable \.action-icon,[\s\S]*?\.home-venue-discovery-rail-qr\.is-unavailable > span:not\(\.action-icon\) \{[\s\S]*?opacity: \.62;/,
  );
  const dancerQrMarkup = homeSource.match(
    /function homeDancerGridQrMarkup\(profile\) \{[\s\S]*?(?=\n    function homeVenueDiscoveryQrMarkup)/,
  )?.[0] || "";
  assert.match(
    dancerQrMarkup,
    /state\.key === "available-when-working" \? "Unlocks when working" : state\.label/,
  );
  assert.match(dancerQrMarkup, /aria-disabled="true"[\s\S]*?aria-expanded="false"/);
  assert.match(
    homeSource,
    /function showCardQrNotice\(trigger, label, message\)[\s\S]*?closest\("\.home-dancer-grid-card, \.home-venue-discovery-slide, \.home-tv-feed-slide"\)[\s\S]*?triggerCenter[\s\S]*?noticeCenter[\s\S]*?role", "status"[\s\S]*?--home-card-qr-notice-top[\s\S]*?--home-card-qr-notice-right[\s\S]*?aria-expanded", "true"/,
  );
  assert.match(
    homeSource,
    /const unavailableCardQr = event\.target\.closest[\s\S]*?showCardQrNotice\([\s\S]*?unavailableCardQr\.dataset\.cardQrLabel[\s\S]*?unavailableCardQr\.dataset\.cardQrMessage/,
  );
  assert.match(
    homeSource,
    /\.home-card-qr-notice \{[\s\S]*?position: absolute[\s\S]*?right: var\(--home-card-qr-notice-right, 72px\)[\s\S]*?width: min\(280px,[\s\S]*?transform: translate\(8px, -50%\) scale\(\.98\)[\s\S]*?pointer-events: none/,
  );
  assert.doesNotMatch(homeSource, /fetch\("\/api\/deals\/redemptions",\s*\{\s*method:\s*"POST"/);
  assert.doesNotMatch(homeSource, /unavailableCardQr\.title/);
  assert.doesNotMatch(homeSource, /\.home-dancer-grid-qr \{[\s\S]*?position: absolute/);
});

test("dancer grid hierarchy stays readable without changing the production card footprint", () => {
  assert.match(
    homeSource,
    /function homeDancerGridScheduleLabel\(profile, city = selectedCity\(\)\) \{\s*return isWorkingTonight\(profile, profileDiscoveryCity\(profile, city\)\) \? "Working Now" : "Not working now";/,
  );
  assert.match(
    homeSource,
    /function homeDancerGridCard\([^)]*\)[\s\S]*?const scheduleLabel = homeDancerGridScheduleLabel\(profile, city\);[\s\S]*?MydancrDancerGrid\.render\([\s\S]*?scheduleLabel, photoMarkup/,
  );
  assert.match(gridSource, /home-dancer-grid-status \$\{group\}">\$\{escape\(card.scheduleLabel\)\}/);
  assert.match(
    homeSource,
    /const hasPublishedVenue = Boolean\(\s*isWorkingTonight\(profile, city\) &&\s*venueName &&\s*venueName\.toLowerCase\(\) !== "venue pending"[\s\S]*?const venueMarkup = hasPublishedVenue/,
  );
  assert.doesNotMatch(homeSource, /home-dancer-grid-venue\$\{venueStateClass\}/);
  assert.match(
    homeSource,
    /const resultCountLabel = activeTab === "venues"[\s\S]*?`\$\{resultCount\} club\$\{resultCount === 1 \? "" : "s"\}`[\s\S]*?: `\$\{resultCount\} dancer\$\{resultCount === 1 \? "" : "s"\}\$\{hasMoreDiscovery\(city\) && dancerTotal === null \? " loaded" : ""\}`/,
  );
  assert.match(homeSource, /#homeLiveWorking\.is-empty \{[\s\S]*?rgba\(248, 250, 252, 0\.58\)/);
  assert.match(homeSource, /\.home-dancer-grid-venue span \{[\s\S]*?-webkit-line-clamp: 2;/);
  assert.match(homeSource, /\.home-dancer-grid-name \{\s*font-size: var\(--dancr-text-grid-name\);/);
  assert.match(homeSource, /height: clamp\(420px, calc\(100svh - 230px\), 540px\) !important;/);
});

test("bottom navigation keeps every destination on one uniform baseline", () => {
  assert.match(
    homeSource,
    /#discoveryTabs \.tab,\s*#discoveryTabs \.home-bottom-tv \{[\s\S]*?height: 56px !important[\s\S]*?grid-template-rows: 36px 16px !important[\s\S]*?background: transparent !important/,
  );
  assert.match(
    homeSource,
    /#discoveryTabs \.tab\.active \{[\s\S]*?background: transparent !important[\s\S]*?box-shadow: none !important/,
  );
  assert.match(
    homeSource,
    /#discoveryTabs \.tab-count \{[\s\S]*?top: 2px !important[\s\S]*?left: calc\(50% \+ 20px\) !important[\s\S]*?right: auto !important[\s\S]*?width: max-content !important[\s\S]*?min-width: 0 !important[\s\S]*?max-width: none !important[\s\S]*?padding: 0 !important[\s\S]*?font-size: 11px !important[\s\S]*?text-align: left[\s\S]*?overflow: visible !important/,
  );
  assert.match(
    homeSource,
    /\.home-bottom-tv-icon \{[\s\S]*?width: 36px !important[\s\S]*?height: 36px !important[\s\S]*?border: 0 !important[\s\S]*?background: transparent !important/,
  );
  assert.match(
    homeSource,
    /#discoveryTabs \.home-bottom-tv,[\s\S]*?#discoveryTabs \.home-bottom-tv\.active,[\s\S]*?#discoveryTabs \.home-bottom-tv\[aria-current="true"\] \{[\s\S]*?border: 0 !important;[\s\S]*?background: transparent !important;[\s\S]*?box-shadow: none !important;[\s\S]*?backdrop-filter: none !important;/,
  );
  assert.match(
    homeSource,
    /#discoveryTabs \.tab::before,[\s\S]*?#discoveryTabs \.home-bottom-tv::after \{[\s\S]*?content: none !important/,
  );
  assert.match(
    homeSource,
    /#discoveryTabs \.home-nav-icon \{[\s\S]*?width: 36px !important[\s\S]*?height: 36px !important[\s\S]*?border: 0 !important[\s\S]*?background: transparent !important/,
  );
  assert.match(
    homeSource,
    /#discoveryTabs \.tab,\s*#discoveryTabs \.home-bottom-tv \{[\s\S]*?--home-nav-accent: rgba\(244,242,248,.86\)[\s\S]*?--home-nav-accent-soft: rgba\(244,242,248,.78\)[\s\S]*?--home-nav-active: #6d28ff[\s\S]*?--home-nav-active-violet-core: rgba\(109,40,255,.36\)[\s\S]*?--home-nav-active-violet-glow: rgba\(109,40,255,.20\)[\s\S]*?--home-nav-active-violet-depth: rgba\(109,40,255,.12\)/,
  );
  assert.match(
    homeSource,
    /#discoveryTabs \.home-nav-icon \{[\s\S]*?color: var\(--home-nav-accent\) !important[\s\S]*?filter: none;/,
  );
  assert.match(
    homeSource,
    /#discoveryTabs \.tab\.active \.home-nav-icon \{[\s\S]*?border: 0 !important[\s\S]*?border-radius: 0 !important[\s\S]*?color: var\(--home-nav-active\) !important[\s\S]*?background: transparent !important[\s\S]*?box-shadow: none !important[\s\S]*?filter: none !important/,
  );
  assert.match(
    homeSource,
    /#discoveryTabs \.tab\.active \.home-nav-icon svg,[\s\S]*?#discoveryTabs \.home-bottom-tv\.active \.home-bottom-tv-icon \.mydancr-tv-mark \{[\s\S]*?drop-shadow\(0 0 2px var\(--home-nav-active-violet-core\)\)[\s\S]*?drop-shadow\(0 0 5px var\(--home-nav-active-violet-glow\)\)[\s\S]*?drop-shadow\(0 0 9px var\(--home-nav-active-violet-depth\)\)/,
  );
  assert.match(
    homeSource,
    /#discoveryTabs \.tab\.active \.home-nav-label,[\s\S]*?color: #fff[\s\S]*?text-shadow: 0 1px 2px rgba\(0,0,0,.96\)/,
  );
  assert.match(
    homeSource,
    /#discoveryTabs \.tab-count \{[\s\S]*?border: 0 !important[\s\S]*?color: #fff !important[\s\S]*?background: transparent !important[\s\S]*?text-shadow: 0 1px 2px rgba\(0,0,0,.96\)[\s\S]*?pointer-events: none/,
  );
  assert.doesNotMatch(homeSource, /#discoveryTabs \.tab\[data-tab="trending"\]/);
});

test("the account menu groups published policies behind one Legal and Privacy link", () => {
  const homeMain = homeSource.match(/<main class="stack">[\s\S]*?<\/main>/)?.[0] || "";
  const accountMenu = homeSource.match(
    /<div class="utility-menu-panel" id="moreMenuPanel"[\s\S]*?<\/nav>[\s\S]*?<\/div>/,
  )?.[0] || "";
  assert.doesNotMatch(homeMain, /legal-links|data-legal-page|contactAdminBtn|adminBtn/);
  assert.match(
    accountMenu,
    /class="utility-menu-support" aria-label="Legal and support"[\s\S]*?id="contactAdminBtn"[\s\S]*?id="adminBtn"[\s\S]*?href="\/legal">[\s\S]*?<span>Legal &amp; Privacy<\/span><\/a>/,
  );
  assert.equal((accountMenu.match(/href="\/legal"/g) || []).length, 1);
  assert.doesNotMatch(accountMenu, /href="\/(?:privacy(?:\/california)?|dmca)"/);
  assert.doesNotMatch(homeMain, /href="\/legal"/);
  assert.match(
    accountMenu,
    /class="utility-menu-item utility-menu-dashboard" id="dashboardBtn"[\s\S]*?<nav class="utility-menu-support"[\s\S]*?<div class="utility-menu-session-end" id="sessionMenuEnd" hidden>[\s\S]*?class="utility-menu-item utility-menu-logout" id="logoutBtn"/,
  );
  assert.doesNotMatch(homeSource, /termsPage|guidelinesPage|refundPage|data-legal-page/);
  assert.doesNotMatch(homeSource, /Terms of Service|Community Guidelines|Refund Policy/);
  assert.match(
    homeSource,
    /\.utility-menu-panel \{[\s\S]*?max-height: calc\(100dvh - 84px\)[\s\S]*?overflow-y: auto/,
  );
  assert.match(
    homeSource,
    /@media \(max-width: 720px\)[\s\S]*?header \{[\s\S]*?z-index: 120 !important[\s\S]*?header \.utility-menu-panel \{[\s\S]*?max-height: calc\(100dvh - 150px\) !important/,
  );
  assert.match(
    homeSource,
    /\.utility-menu-dashboard \{[\s\S]*?linear-gradient\(135deg, rgba\(109,40,255,.98\), rgba\(8,145,178,.94\)\)[\s\S]*?box-shadow:/,
  );
  assert.match(
    homeSource,
    /\.utility-menu-dashboard\[hidden\] \{[\s\S]*?display: none[\s\S]*?\.utility-menu-dashboard\[hidden\]::after \{[\s\S]*?content: none/,
  );
  assert.match(
    homeSource,
    /\.utility-menu-session-end \{[\s\S]*?border-top: 1px solid rgba\(255,255,255,.1\)/,
  );
  assert.match(
    homeSource,
    /dashboardBtn\.hidden = !loggedIn;[\s\S]*?dashboardBtn\.textContent = loggedIn \? `\$\{role\} dashboard` : "Dashboard";[\s\S]*?dashboardBtn\.setAttribute\("aria-label", loggedIn \? `Open \$\{role\.toLowerCase\(\)\} dashboard` : "Open dashboard"\);[\s\S]*?adminBtn\.hidden = loggedIn && sessionRole !== "admin";[\s\S]*?sessionMenuEnd\.hidden = !loggedIn;/,
  );
});

test("the Dancers grid is profile-first while production action handlers remain wired", () => {
  assert.match(homeSource, /#results\.home-dancer-grid\.home-dancer-three-column \{[\s\S]*grid-template-columns: repeat\(3, minmax\(0, 1fr\)\) !important/);
  assert.match(homeSource, /function homeDancerGridCard\([^)]*\)[\s\S]*?MydancrDancerGrid\.render\([\s\S]*?href: profileHref/);
  assert.match(gridSource, /class="home-dancer-grid-link" \$\{linkAttributes\}/);
  assert.match(
    homeSource,
    /options\.feedActions[\s\S]*data-feed-action="follow"[\s\S]*data-feed-action="notify"[\s\S]*data-feed-action="going"/,
  );
  assert.match(homeSource, /homeDancerGridSectionMarkup\([\s\S]*?section\.label,[\s\S]*?section\.className,[\s\S]*?section\.profiles,[\s\S]*?city,[\s\S]*?true,[\s\S]*?imageOffset/);
  assert.match(
    homeSource,
    /const feedActionButton = event\.target\.closest\("\[data-feed-action\]"\)[\s\S]*saveProfileFollow\(feedActionButton\)[\s\S]*saveProfileNotifications\(feedActionButton\)[\s\S]*saveProfileGoing\(feedActionButton\)/,
  );
  assert.match(
    homeSource,
    /grid-template-columns: minmax\(0, \.9fr\) minmax\(0, \.9fr\) minmax\(0, 1\.2fr\)/,
  );
  assert.match(homeSource, /\.feed-card-action \{[\s\S]*?min-height: 54px/);
  assert.match(
    homeSource,
    /const canMarkGoing = Boolean\(workingTonight && profile\.shiftId\)[\s\S]*?const goingActionMarkup = canMarkGoing[\s\S]*?data-shift-state="tonight"[\s\S]*?: "";/,
  );
  assert.match(
    homeSource,
    /\.feed-card-actions\.without-going \{[\s\S]*?grid-template-columns: repeat\(2,minmax\(0,1fr\)\)/,
  );
  assert.match(
    homeSource,
    /\.feed-card-action\[data-feed-action="going"\] \{[^}]*linear-gradient/,
  );
  const selectedGoing = homeSource.match(/\.feed-card-action\[data-feed-action="going"\]\.is-active \{([^}]*)\}/)?.[1];
  assert.match(selectedGoing, /background: [^;]*--dancr-color-control-selected/);
  assert.match(selectedGoing, /box-shadow: [^;]*0 0 12px rgba\(255,255,255,/);
  assert.match(homeSource, /isNotified \? "Notifications On" : "Notify"/);
  assert.match(homeSource, /homeFeedGoingActionMarkup\(profile, isGoing\)/);
  assert.match(homeSource, /postAuthenticatedJson\("\/api\/customer\/follows"/);
  assert.match(homeSource, /postOptionalAuthJson\("\/api\/customer\/going"/);
});

test("homepage omits top search and city shortcut controls", () => {
  assert.doesNotMatch(homeSource, /homeHeaderSearch(?:Toggle|Panel|Input|Clear)/);
  assert.doesNotMatch(homeSource, /class="desktop-search"/);
  assert.doesNotMatch(homeSource, /homeSearchQuery|applySearchValue|Search dancers or venues/);
  assert.doesNotMatch(homeSource, /homeHeaderCity|home-header-(?:discovery|city)/);
  assert.match(homeSource, /<select id="citySelect">/);
  assert.match(homeSource, /const allItems = getItems\(city, activeTab\)/);
  assert.doesNotMatch(homeSource, /\.brand \{\s*display: none;\s*\}/);
});

test("mobile dancer headings keep the selected city on one clean line", () => {
  assert.match(
    homeSource,
    /const keepDancerCityOnOneLine =\s*!userLocationOutsideMarkets && !selectedVenue && activeTab === "dancers" && venueFilter === "all";/,
  );
  assert.match(
    homeSource,
    /tabTitle\.classList\.toggle\("dancers-city-title", keepDancerCityOnOneLine\);/,
  );
  assert.match(
    homeSource,
    /cityTitle\.className = "tab-title-city";[\s\S]*?cityTitle\.textContent = city === ALL_CITIES \? "all cities" : city;[\s\S]*?tabTitle\.replaceChildren\(document\.createTextNode\("Dancers in "\), cityTitle\);/,
  );
  assert.match(
    homeSource,
    /#tabTitle\.dancers-city-title \{[\s\S]*?text-overflow: ellipsis;[\s\S]*?white-space: nowrap;/,
  );
  assert.match(homeSource, /#tabTitle \.tab-title-city \{[\s\S]*?white-space: nowrap;/);
});

test("the consolidated discovery titles use one typography system and consistent city wording", () => {
  assert.match(
    homeSource,
    /\.content-head h2,[\s\S]*?#tabTitle \{[\s\S]*?font-family: var\(--font-display\) !important;[\s\S]*?font-size: clamp\(24px, 6\.4vw, 30px\) !important;[\s\S]*?font-weight: 700 !important;[\s\S]*?line-height: 1\.02 !important;[\s\S]*?letter-spacing: -0\.01em !important;/,
  );
  assert.match(
    homeSource,
    /const locationPhrase = discoveryLocationPhrase\(city\);[\s\S]*?dancers: venueFilter === "all" \? `Dancers \$\{locationPhrase\}` : `Dancers at \$\{venueFilterLabel\}`,[\s\S]*?venues: `Clubs \$\{locationPhrase\}`/,
  );
  assert.match(
    homeSource,
    /tabTitle\.textContent = venueFilter \? `MyDancr TV at \$\{venueFilter\.name\}` : `MyDancr TV \$\{discoveryLocationPhrase\(city\)\}`;/,
  );
  assert.match(
    homeSource,
    /classList\.add\("discovery-section-head", "tv-section-head"\)/,
    "the TV heading must retain the compact discovery layout with a dedicated visual state",
  );
  assert.match(
    aesthetic,
    /\.content-head\.discovery-section-head > h2::before \{[\s\S]*?content: none !important;[\s\S]*?display: none !important;[\s\S]*?background: none !important;[\s\S]*?box-shadow: none !important;/,
    "discovery headings must not render the violet side beam",
  );
  const dancerTitleStyle = homeSource.match(/#tabTitle\.dancers-city-title \{[\s\S]*?\n      \}/)?.[0] || "";
  assert.doesNotMatch(dancerTitleStyle, /font-size|font-family|font-weight|line-height|letter-spacing/);
});

test("mobile discovery headings share a compact hierarchy across Android and iPhone", () => {
  assert.match(
    homeSource,
    /const usesDiscoverySectionHeader =\s*!selectedVenue && \(activeTab === "dancers" \|\| activeTab === "venues"\);[\s\S]*?classList\.toggle\("discovery-section-head", usesDiscoverySectionHeader\)/,
  );
  assert.match(
    aesthetic,
    /body\.dancer-directory-active[\s\S]*?> \.content-head\.discovery-section-head \{[\s\S]*?padding: 0 0 5px !important;[\s\S]*?border-bottom: 0 !important;/,
  );
  assert.match(
    aesthetic,
    /body\.dancer-directory-active[\s\S]*?> #tabTitle \{[\s\S]*?font-size: clamp\(20px, 5\.35vw, 24px\) !important;[\s\S]*?line-height: 1\.05 !important;/,
  );
  assert.match(
    homeSource,
    /\.home-dancer-grid-heading\.is-upcoming strong \{[\s\S]*?color: #b9f6ff;[\s\S]*?text-shadow: none;/,
  );
  assert.match(homeSource, /activeTab === "dancers"[\s\S]*?`\$\{resultCount\} dancer\$\{resultCount === 1 \? "" : "s"\}\$\{hasMoreDiscovery\(city\) && dancerTotal === null \? " loaded" : ""\}`/);
  assert.match(
    homeSource,
    /function renderHomeTvFeed\(city\)[\s\S]*?classList\.add\("discovery-section-head", "tv-section-head"\)/,
  );
});

test("venue search shows each active club's working-now count", () => {
  assert.match(
    homeSource,
    /id="venueSelect"[\s\S]*?id="venueSelectButton"[\s\S]*?id="venueSelectButtonLive"[^>]*>0 NOW<[\s\S]*?id="venueSelectDialog"[\s\S]*?id="venueSelectOptions"/,
  );
  assert.match(
    homeSource,
    /function venueWorkingNowCount\(venue, city = selectedCity\(\)\)[\s\S]*?venueDancers\(city, venue\.name, venue\.id\)[\s\S]*?isWorkingTonight\(profile, city\)/,
  );
  assert.match(
    homeSource,
    /data-working-now="\$\{Boolean\(workingNowCount\)\}"[\s\S]*?` · \$\{workingNowCount\} NOW`[\s\S]*?venuePickerOptionMarkup\([\s\S]*?workingNowCount/,
  );
  assert.match(
    homeSource,
    /class="venue-picker-now" aria-hidden="true">\$\{workingNowCount\} NOW<[\s\S]*?venueSelectButtonLive\.textContent = `\$\{workingNowCount\} NOW`/,
  );
  assert.match(
    homeSource,
    /\.venue-picker-trigger-live,[\s\S]*?\.venue-picker-now \{[\s\S]*?color: #10b981[\s\S]*?background: rgba\(16,185,129,\.12\)/,
  );
  assert.match(
    homeSource,
    /function applyVenuePickerSelection\(\)[\s\S]*?venueSelect\.value = pendingVenueSelection[\s\S]*?dispatchEvent\(new Event\("change", \{ bubbles: true \}\)\)/,
  );
  assert.match(
    homeSource,
    /function closeVenuePicker\(\) \{[\s\S]*?syncVenuePickerSelection\(venueSelect\?\.value \|\| "all"\)/,
  );
});
