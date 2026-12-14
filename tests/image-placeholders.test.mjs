import assert from "node:assert/strict";
import { readFile } from "./helpers/dashboard-test-fs-promises.mjs";
import test from "node:test";
import postcss from "postcss";

const [liveShell, aesthetic, profilePage, profileCarousel, dashboard] = await Promise.all([
  readFile(new URL("../outputs/index.html", import.meta.url), "utf8"),
  readFile(new URL("../public/dancr-aesthetic.v1.css", import.meta.url), "utf8"),
  readFile(new URL("../app/dancers/[slug]/page.tsx", import.meta.url), "utf8"),
  readFile(
    new URL("../app/dancers/[slug]/DancerPhotoCarousel.tsx", import.meta.url),
    "utf8",
  ),
  readFile(new URL("../public/dashboard-base.css", import.meta.url), "utf8"),
]);

test("the critical hero reserves its final box and paints without waiting for application JavaScript", () => {
  assert.match(
    liveShell,
    /class="hero-art"[\s\S]*?width="1590"[\s\S]*?height="889"[\s\S]*?data-image-state="ready"/,
  );
  const heroTag = liveShell.match(/<img\s+class="hero-art"[\s\S]*?>/)?.[0] || "";
  assert.doesNotMatch(heroTag, /onload=|onerror=|data-image-state="loading"/);
  assert.match(
    liveShell,
    /Final hero fit:[\s\S]*?aspect-ratio: 1590 \/ 889 !important;[\s\S]*?radial-gradient\(circle at 74% 22%[\s\S]*?linear-gradient\(145deg,#101018,#050507\)/,
  );
  assert.match(
    liveShell,
    /\.hero\.reference-hero \.hero-art\[data-image-state="ready"\] \{\s*opacity: 1;/,
  );
  assert.match(
    liveShell,
    /\.hero\.reference-hero \.hero-art\[data-image-state="error"\] \{\s*visibility: hidden;/,
  );
  assert.match(
    aesthetic,
    /hero\.reference-hero > \.hero-art\[data-image-state="loading"\][\s\S]*?opacity: 0 !important;/,
  );
});

test("the responsive hero fits its image without exposing the placeholder along the edges", () => {
  const hero = "body > .app main.stack > .hero.reference-hero";
  const styles = postcss.parse(aesthetic);
  const frame = {};
  const image = {};
  const gradients = [];
  styles.walkDecls(decl => {
    const selector = decl.parent.selector;
    if (selector === hero) frame[decl.prop] = decl.value;
    if (selector === hero + " > .hero-art") image[decl.prop] = decl.value;
    if (selector?.includes(".hero.reference-hero") && decl.value.includes("radial-gradient")) gradients.push(selector);
  });
  assert.equal(frame["aspect-ratio"], "auto");
  assert.equal(frame.background, "transparent");
  assert.equal(image.position, "static");
  assert.equal(image.height, "auto");
  assert.equal(image["object-fit"], "contain");
  assert.deepEqual(gradients, [hero + ':has(> .hero-art:is([data-image-state="loading"], [data-image-state="error"]))']);
});

test("home card photography keeps final geometry and never exposes an empty rectangle", () => {
  assert.match(
    liveShell,
    /#results\.home-dancer-grid\.home-dancer-three-column > \.home-dancer-grid-card \{[\s\S]*?aspect-ratio: 9 \/ 16 !important;/,
  );
  assert.match(
    liveShell,
    /<img class="home-dancer-grid-photo has-custom-photo"[^>]*width="360" height="640"[^>]*data-image-state="loading"/,
  );
  assert.match(
    liveShell,
    /home-dancer-grid-link:has\(img\[data-image-state\]\)::before \{[\s\S]*?background: var\(--dancr-color-surface-card\);/,
  );
  assert.match(
    liveShell,
    /img\.home-dancer-grid-photo\.has-custom-photo\[data-image-state="loading"\],[\s\S]*?data-image-state="error"[\s\S]*?opacity: 0 !important;[\s\S]*?data-image-state="ready"[\s\S]*?opacity: 1 !important;/,
  );
  assert.match(
    aesthetic,
    /img\.home-dancer-grid-photo\.has-custom-photo\[data-image-state="loading"\],[\s\S]*?opacity: 0 !important;/,
  );
  assert.match(
    liveShell,
    /function settleCompletedStableImages[\s\S]*?image\.complete[\s\S]*?settleCompletedStableImages\(\);/,
  );
});

test("profile photo grids and viewers reveal decoded images over stable placeholders", () => {
  assert.match(
    profileCarousel,
    /data-image-state="loading"[\s\S]*?onError=\{markImageUnavailable\}[\s\S]*?onLoad=\{markImageReady\}/,
  );
  assert.match(profileCarousel, /function markImageReady[\s\S]*?dataset\.imageState = "ready"/);
  assert.match(profileCarousel, /function markImageUnavailable[\s\S]*?dataset\.imageState = "error"/);
  assert.match(profilePage, /\.profile-media-grid-item \{[\s\S]*?aspect-ratio: 9 \/ 16;/);
  assert.match(
    profilePage,
    /\.profile-media-grid-item:is\(\.is-photo,\.is-video\)::before[\s\S]*?background: var\(--dancr-color-surface-card\);[\s\S]*?\.profile-media-grid-item img\[data-image-state="ready"\] \{ opacity: 1;/,
  );
  assert.match(
    profilePage,
    /\.profile-media-viewer-slide::before[\s\S]*?linear-gradient[\s\S]*?\.profile-media-viewer-slide > img\[data-image-state="error"\] \{ visibility: hidden;/,
  );
  assert.match(
    profilePage,
    /@media \(prefers-reduced-motion: no-preference\)[\s\S]*?transition: opacity 160ms ease-out/,
  );
});

test("live modal and dashboard previews use the same stable photo treatment", () => {
  assert.match(
    liveShell,
    /function profilePhotoThumbMarkup[\s\S]*?width="360" height="504"[^>]*data-image-state="loading"/,
  );
  assert.match(
    liveShell,
    /#profileBackdrop \.gallery \.thumb::before[\s\S]*?background: var\(--dancr-color-surface-card\);[\s\S]*?#profileBackdrop \.gallery \.thumb img\.portrait\[data-image-state="ready"\][\s\S]*?opacity: 1 !important;/,
  );
  assert.match(
    liveShell,
    /image\.style\.backgroundImage = `url\('\$\{safeUrl\}'\)`/,
  );
  assert.match(
    dashboard,
    /\.dancer-profile-preview-overlay \.profile-media-grid-item:is\(\.is-photo,\.is-video\)::before[\s\S]*?\.profile-media-grid-item img\[data-image-state="ready"\] \{ opacity:1;/,
  );
  assert.match(
    dashboard,
    /\.dancer-profile-preview-overlay \.profile-media-viewer-slide::before[\s\S]*?\.profile-media-viewer-slide > img\[data-image-state="error"\] \{ visibility:hidden;/,
  );
});
