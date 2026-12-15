import assert from "node:assert/strict";
import fs from "./helpers/dashboard-test-fs.mjs";
import test from "node:test";
import vm from "node:vm";
import postcss from "postcss";
import { externalizeLiveShellAppScript } from "../src/lib/dancr/live-shell-script.mjs";

const homeSource = fs.readFileSync(
  new URL("../outputs/index.html", import.meta.url),
  "utf8",
);
const publicProfileSource = fs.readFileSync(
  new URL("../app/dancers/[slug]/page.tsx", import.meta.url),
  "utf8",
);
const tvSource = fs.readFileSync(
  new URL("../app/tv/TvFeedClient.tsx", import.meta.url),
  "utf8",
);
const aestheticSource = fs.readFileSync(
  new URL("../public/dancr-aesthetic.v1.css", import.meta.url),
  "utf8",
);

test("current dancer cards brighten the approved photo without an image-wide dimming layer", () => {
  assert.match(
    homeSource,
    /#results \.home-dancer-grid-photo\.has-custom-photo,[\s\S]*?#results \.home-feed-card \.portrait\.has-custom-photo \{[\s\S]*?background-image: var\(--custom-photo\) !important;[\s\S]*?filter: brightness\(1\.14\) contrast\(1\.03\) !important;[\s\S]*?opacity: 1 !important;/,
  );
  assert.match(
    homeSource,
    /#results \.home-dancer-grid-photo\.has-custom-photo::after,[\s\S]*?#results \.home-feed-card \.portrait\.has-custom-photo::after \{[\s\S]*?content: none !important;[\s\S]*?background: none !important;/,
  );
});

test("legacy cards retain only a localized bottom text gradient", () => {
  assert.match(
    homeSource,
    /#results \.dancer-card:not\(\.home-dancer-grid-card\):not\(\.home-feed-card\) \.portrait\.has-custom-photo::after \{[\s\S]*?transparent 0 74%,[\s\S]*?rgba\(5,5,8,\.12\) 84%,[\s\S]*?rgba\(5,5,8,\.68\) 100%/,
  );
});

test("profile avatars, gallery thumbnails, and full-screen photos share the restrained brightness lift", () => {
  assert.match(
    homeSource,
    /#profileBackdrop \.modal-image\.has-custom-photo,[\s\S]*?#profileBackdrop \.profile-modal-avatar\.has-photo,[\s\S]*?#profileBackdrop \.gallery \.thumb \.portrait\.has-custom-photo,[\s\S]*?\.profile-photo-viewer-slide-image \{[\s\S]*?filter: brightness\(1\.14\) contrast\(1\.03\) !important;[\s\S]*?opacity: 1 !important;/,
  );
  assert.match(
    homeSource,
    /#profileBackdrop \.gallery \.thumb \.portrait\.has-custom-photo::after \{[\s\S]*?content: none !important;[\s\S]*?background: none !important;/,
  );
  assert.match(
    publicProfileSource,
    /\.profile-titlebar-avatar img \{[^}]*filter: brightness\(1\.14\) contrast\(1\.03\);/,
  );
  assert.match(
    publicProfileSource,
    /\.profile-media-grid-item img \{ filter: brightness\(1\.14\) contrast\(1\.03\); opacity: 0; mix-blend-mode: normal; \}[\s\S]*?\.profile-media-grid-item img\[data-image-state="ready"\] \{ opacity: 1; \}/,
  );
  assert.match(
    publicProfileSource,
    /\.profile-media-viewer-slide > img \{ filter: brightness\(1\.14\) contrast\(1\.03\); opacity: 0; mix-blend-mode: normal; \}[\s\S]*?\.profile-media-viewer-slide > img\[data-image-state="ready"\] \{ opacity: 1; \}/,
  );
  assert.match(
    tvSource,
    /\.tv-profile-photo\.has-photo \{[^}]*filter: none;[^}]*opacity: 1;[^}]*mix-blend-mode: normal;/,
  );
});

test("profile grid photos use the native responsive image path used by dancer discovery", () => {
  const profileThumbRenderer = homeSource.match(
    /function profilePhotoThumbMarkup\(item, total, galleryIndex = item\.index\) \{[\s\S]*?\n    \}/,
  )?.[0] || "";

  assert.ok(profileThumbRenderer, "the profile photo thumbnail renderer must exist");
  assert.match(
    profileThumbRenderer,
    /nativeResponsivePhotoAttrs\(item\.photoUrl, item\.photoSrcSet\)/,
  );
  assert.match(
    profileThumbRenderer,
    /<img class="portrait \$\{escapeHtml\(item\.photoClass\)\} has-custom-photo" \$\{photoAttrs\}[^>]*sizes="\(max-width: 720px\) calc\(\(100vw - 6px\) \/ 3\), 250px"[^>]*width="360" height="504"[^>]*loading="\$\{total <= PROFILE_MEDIA_PAGE_SIZE \|\| galleryIndex < 6 \? "eager" : "lazy"\}"[^>]*decoding="async"[^>]*draggable="false"[^>]*data-image-state="loading"[^>]*>/,
  );
  assert.doesNotMatch(profileThumbRenderer, /customPhotoAttrs\(/);
  assert.match(
    homeSource,
    /#profileBackdrop \.gallery \.thumb > img,[\s\S]*?object-fit: cover !important;[\s\S]*?object-position: center top !important;/,
  );
});

test("Android's final media layer outranks the coarse-pointer filter reset", () => {
  const androidMediaLayer = aestheticSource.match(
    /Android media luminance recovery must remain the final media layer[\s\S]*$/,
  )?.[0] || "";

  assert.ok(androidMediaLayer, "the final Android media correction must exist");
  assert.match(
    androidMediaLayer,
    /#results\.home-dancer-grid\.home-dancer-three-column[\s\S]*?\.home-dancer-grid-photo\.has-custom-photo/,
  );
  assert.match(
    androidMediaLayer,
    /#profileBackdrop \.modal-image\.has-custom-photo,[\s\S]*?#profileBackdrop \.profile-modal-avatar\.has-photo,[\s\S]*?#profileBackdrop \.profile-photo-viewer-slide-image/,
  );
  assert.match(
    androidMediaLayer,
    /\.tv-shell \.tv-profile-photo-image[\s\S]*?filter: brightness\(1\.24\) contrast\(1\.03\) !important;[\s\S]*?-webkit-filter: brightness\(1\.24\) contrast\(1\.03\) !important;/,
  );
});

test("Android discovery detects dimming with the deferred production grid", () => {
  const page = externalizeLiveShellAppScript(homeSource, "/live-shell.js?v=test");
  assert.match(page, /<script src="\/dancer-grid-card\.js" defer>/);
  checkAndroidExposure(page, true);
});

test("Android discovery also restores normal exposure when the grid loads first", () => {
  checkAndroidExposure(homeSource, false);
});

function checkAndroidExposure(page, deferred) {
  const source = fs.readFileSync(new URL("../src/live-shell/device-bootstrap.js", import.meta.url), "utf8").trim().replace(/\r\n/g, "\n");
  assert.ok(page.replace(/\r\n/g, "\n").includes(source), "the device bootstrap runs inline");
  const grid = fs.readFileSync(new URL("../public/dancer-grid-card.js", import.meta.url), "utf8");
  const attributes = new Set();
  const document = new EventTarget();
  document.readyState = "loading";
  let pixel = [255, 255, 255, 255];
  const swatch = { complete: true, naturalWidth: 1 };
  const paint = {
    drawImage(image) { assert.equal(image, swatch); },
    getImageData() { return { data: pixel }; },
  };
  document.documentElement = {
    classList: { add() {} },
    style: { setProperty() {} },
    toggleAttribute: (name, on) => on ? attributes.add(name) : attributes.delete(name),
  };
  document.getElementById = () => null;
  let probes = 0;
  document.createElement = tag => {
    if (tag === "canvas") return { getContext: () => paint };
    probes++;
    return swatch;
  };
  const window = { location: { search: "" }, addEventListener() {} };
  const context = vm.createContext({ document, window, navigator: { userAgent: "Android SamsungBrowser" }, URLSearchParams });
  if (!deferred) vm.runInContext(grid, context);
  vm.runInContext(source, context);
  document.readyState = "interactive";
  if (deferred) vm.runInContext(grid, context);
  document.dispatchEvent(new Event("DOMContentLoaded"));
  assert.equal(probes, 1, "the grid must start exactly one image dimming check");
  assert.match(decodeURIComponent(swatch.src), /^data:image\/svg\+xml,.*fill="white"/);
  swatch.onload();
  assert.equal(attributes.size, 0);
  for (const [value, alpha, dimmed] of [[0, 0, false], [178, 255, true], [127, 255, true], [255, 255, false]]) {
    pixel = [value, value, value, alpha];
    document.dispatchEvent(new Event("visibilitychange"));
    assert.equal(attributes.has("data-android-dimmed"), dimmed);
  }
  paint.getImageData = () => { throw new Error("blocked"); };
  swatch.onload();
  assert.equal(attributes.size, 0);
}

test("dimmed discovery corrects the photo once and isolates the stronger avatar adjustment", () => {
  const sheet = postcss.parse(aestheticSource);
  const filters = new Map();
  sheet.walkAtRules("layer", layer => {
    if (layer.params !== "dancr-palette.android-discovery") return;
    assert.match(layer.parent.params, /forced-colors: none/);
    layer.walkRules(rule => {
      if (rule.parent === layer) assert.match(rule.selector, /^html(?:\.is-samsung-browser)?\[data-android-dimmed\]/);
      rule.walkDecls("filter", decl => filters.set(decl.value, rule.selector));
    });
  });
  const photos = filters.get("brightness(1.77) contrast(1.03)");
  assert.match(photos, /#results img\.home-dancer-grid-photo/);
  assert.match(photos, /#customer-dashboard \.customer-followed-dancer-tile > img/);
  assert.match(photos, /#profileBackdrop \.modal-image\.has-custom-photo:not\(\.is-video-media\)/);
  assert.doesNotMatch(photos, /#profileBackdrop [^,]*\.profile-featured-photo/);
  assert.match(photos, /\.public-profile-shell \.profile-media-grid-item\.is-photo img/);
  assert.match(filters.get("brightness(2.48) contrast(1.03)"), /\.profile-modal-avatar\.has-photo/);
  const viewer = filters.get("brightness(2.28) contrast(1.03)");
  assert.match(viewer, /#profilePhotoViewer\s+\[data-profile-photo-card\] > \.profile-photo-viewer-slide-image\.has-custom-photo/);
  assert.doesNotMatch(viewer, /#profileBackdrop|video/);
  assert.match(homeSource, /document\.body\.appendChild\(profilePhotoViewer\)/);
  assert.match(filters.get("brightness(1.43)"), /home-dancer-grid-quick-follow svg/);
  assert.match(filters.get("brightness(1.43)"), /#customer-dashboard :is\(\.home-dancer-grid-quick-follow, \.home-dancer-grid-venue\)/);
});

test("venue-card heroes avoid Android-only logo correction and whole-card backdrop compositing", () => {
  assert.match(
    homeSource,
    /home-venue-discovery-slide club-brand-card[\s\S]*?class="club-brand-visual venue-card-link"[^>]*data-venue-visual-source="logo"[^>]*>\s*\$\{logoMarkup\}<span class="club-logo-fallback"/,
  );
  assert.match(
    aestheticSource,
    /The legacy \.venue glass rule applies backdrop blur[\s\S]*?> #results\.home-venue-discovery-feed > \.home-venue-discovery-slide \{[\s\S]*?-webkit-backdrop-filter: none !important;[\s\S]*?backdrop-filter: none !important;/,
  );
  assert.doesNotMatch(
    aestheticSource,
    /\.home-venue-discovery-logo,[\s\S]*?\.venue-card-logo,[\s\S]*?\.venue-detail-logo[\s\S]*?brightness\(1\.12\)/,
  );
  assert.doesNotMatch(aestheticSource, /\.home-venue-discovery-art\.has-venue-logo \{[\s\S]*?z-index: 2 !important;/);
});

test("iPhone compact grid photos avoid filtered momentum-scroll layers", () => {
  const iosPaintLayer = aestheticSource.match(
    /iOS Safari can evict filtered photo layers[\s\S]*$/,
  )?.[0] || "";

  assert.ok(iosPaintLayer, "the final iOS compact-grid paint correction must exist");
  assert.match(iosPaintLayer, /@supports \(-webkit-touch-callout: none\)/);
  assert.match(
    iosPaintLayer,
    /#results\.home-dancer-grid\.home-dancer-three-column[\s\S]*?img\.home-dancer-grid-photo[\s\S]*?filter: none !important;[\s\S]*?-webkit-filter: none !important;[\s\S]*?will-change: auto !important;/,
  );
  assert.match(iosPaintLayer, /isolation: auto !important;[\s\S]*?opacity: 1 !important;/);
});
