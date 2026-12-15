import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

const homeSource = fs.readFileSync(new URL("../outputs/index.html", import.meta.url), "utf8");

test("mobile TV aligns with the inside of the bottom bar and keeps fullscreen edge to edge", () => {
  const styles = fs.readFileSync(new URL("../public/dancr-ui-consistency.v1.css", import.meta.url), "utf8");
  const rowWidth = styles.match(/--dancer-row-width: ([^;]+);/)?.[1];
  assert.ok(rowWidth);
  const feed = homeSource.match(/#results\.home-tv-feed \{[^}]*--home-tv-feed-width:[^}]*\}/)?.[0];
  const bar = homeSource.match(/#discoveryTabs \{[^}]*position: fixed !important;[^}]*\}/)?.[0];
  assert.match(bar, /width: min\(calc\(100% - 16px\), 700px\) !important;/);
  assert.match(bar, /border: 1px solid/);
  assert.ok(feed?.includes("--home-tv-feed-width: min(" + rowWidth + ", 700px);"));
  assert.match(feed, /box-sizing: border-box;/);
  assert.match(feed, /padding: 0 1px;/);
  assert.match(feed, /margin-inline: calc\(\(100% - var\(--home-tv-feed-width\)\) \/ 2\) !important;/);
  assert.match(homeSource, /#results\.home-tv-feed\.is-fullscreen-feed \{[^}]*width: 100vw !important;[^}]*margin: 0 !important;[^}]*padding: 0 !important;/);
});

test("MyDancr TV removes dancer-grid presentation before rendering its page feed", () => {
  assert.match(
    homeSource,
    /function deactivateHomeDiscoveryFeed\(\) \{[\s\S]*?results\.classList\.remove\("home-discovery-feed", "home-venue-discovery-feed", "home-dancer-grid"\)/,
  );
  assert.match(
    homeSource,
    /function renderHomeTvFeed\(city\) \{[\s\S]*?results\.classList\.remove\("card-grid", "home-dancer-grid", "home-discovery-feed", "home-venue-discovery-feed", "venue-card-grid"\);[\s\S]*?results\.classList\.add\("home-tv-feed"\)/,
  );
});

test("MyDancr TV uses one page scroller with stable mobile proximity snapping", () => {
  assert.match(
    homeSource,
    /#results\.home-tv-feed \{[\s\S]*?display: grid;[\s\S]*?overflow: visible;[\s\S]*?scroll-snap-type: none;[\s\S]*?touch-action: pan-y;/,
  );
  assert.match(
    homeSource,
    /\.home-tv-feed-slide \{[\s\S]*?width: 100%;[\s\S]*?height: var\(--dancr-scroll-card-height\);[\s\S]*?min-height: var\(--dancr-scroll-card-height\);[\s\S]*?max-height: var\(--dancr-scroll-card-height\);/,
  );
  assert.match(
    homeSource,
    /@media \(max-width: 720px\) \{[\s\S]*?html\.home-tv-page-snap \{[\s\S]*?scroll-snap-type: y proximity;[\s\S]*?scroll-padding-bottom: calc\(80px \+ env\(safe-area-inset-bottom, 0px\)\);[\s\S]*?html\.home-tv-page-snap \.hero\.reference-hero,[\s\S]*?html\.home-tv-page-snap \.home-discovery-controls,[\s\S]*?html\.home-tv-page-snap #results\.home-tv-feed > \.home-tv-feed-slide \{[\s\S]*?scroll-snap-align: start;[\s\S]*?scroll-snap-stop: normal;/,
  );
  assert.match(
    homeSource,
    /#results\.home-tv-feed \{[\s\S]*?width: var\(--home-tv-feed-width\) !important;[\s\S]*?height: auto !important;[\s\S]*?margin-block: 0 calc\(112px \+ env\(safe-area-inset-bottom, 0px\)\) !important;[\s\S]*?grid-auto-rows: auto;[\s\S]*?overflow: visible !important;[\s\S]*?scroll-snap-type: none;[\s\S]*?#results\.home-tv-feed > \.home-tv-feed-loading,[\s\S]*?#results\.home-tv-feed > \.home-tv-feed-slide \{[\s\S]*?height: var\(--dancr-scroll-card-height\) !important;[\s\S]*?scroll-snap-align: start;[\s\S]*?scroll-snap-stop: normal;/,
  );
  assert.match(homeSource, /function syncHomeTvPageSnapState\(\) \{[\s\S]*?activeTab === "tv" && homeTvFeedUsesSnapViewport\(\)[\s\S]*?classList\.toggle\("home-tv-page-snap", shouldSnap\)/);
  assert.match(homeSource, /function deactivateHomeTvFeed\(cancelPendingRequest = true\) \{[\s\S]*?classList\.remove\("home-tv-page-snap"\)/);
  assert.match(homeSource, /new IntersectionObserver[\s\S]*?root: null,[\s\S]*?rootMargin: "-72px 0px -88px"/);
  assert.match(homeSource, /function showRelativeHomeTvFeedSlide[\s\S]*?nextSlide\.scrollIntoView\(\{ block: "start", behavior: "smooth" \}\)/);
  assert.doesNotMatch(homeSource, /results\.scrollTo\(\{ top: nextSlide\.offsetTop/);
  assert.match(homeSource, /\.home-tv-feed-video \{[\s\S]*?inset: 0;[\s\S]*?width: 100%;[\s\S]*?height: 100%;[\s\S]*?object-fit: cover;/);
  assert.doesNotMatch(homeSource, /\.home-tv-feed-slide \+ \.home-tv-feed-slide \{[\s\S]*?border-top:/);
  assert.doesNotMatch(homeSource, /home-tv-feed-locked|home-destination-immersive/);
});
