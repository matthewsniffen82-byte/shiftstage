import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import postcss from "postcss";

const shell = await readFile(new URL("../outputs/index.html", import.meta.url), "utf8");
const carousel = await readFile(new URL("../app/dancers/[slug]/DancerPhotoCarousel.tsx", import.meta.url), "utf8");
const start = shell.indexOf("    function profileVideoPosterUrl(item)");
const end = shell.indexOf("    function profileMediaSentinel", start);
assert.ok(start > 0 && end > start);
const context = vm.createContext({
  escapeHtml: (value) => String(value).replaceAll('"', "&quot;"),
  profileTvScheduleLabel: () => "No shift posted",
});
vm.runInContext(shell.slice(start, end), context);

test("first two video preview rows load before the hidden Videos tab is opened", () => {
  for (let index = 0; index < 12; index += 1) {
    const markup = context.profileVideoThumbMarkup({ posterUrl: "https://example.com/poster.webp" }, index, 12, "Dancer");
    assert.match(markup, new RegExp(`loading="${index < 6 ? "eager" : "lazy"}"`));
    assert.match(markup, /fetchpriority="low"/);
    assert.doesNotMatch(markup, /<video/);
  }
});

test("missing posters retain their playable placeholder without an empty image request", () => {
  const markup = context.profileVideoThumbMarkup({}, 0, 1, "Dancer");
  assert.doesNotMatch(markup, /<img/);
  assert.match(markup, /data-profile-tv-index="0"/);
  assert.match(markup, /profile-media-thumb-play/);
});

test("dimmed Android restores ready video thumbnails and play triangles without filtering the player", async () => {
  const layout = postcss.parse(await readFile(new URL("../public/dancer-profile-layout.css", import.meta.url), "utf8"));
  const markup = context.profileVideoThumbMarkup({ posterUrl: "/preview.webp" }, 0, 1, "Dancer");
  assert.match(markup, /profile-media-thumb is-video[^>]*>\s*<img [^>]*data-image-state="loading"/);
  assert.match(markup, /class="profile-media-thumb-play"/);
  assert.match(carousel, /profile-media-grid-item is-\$\{item.kind\}[\s\S]*?src=\{item.posterUrl\}[\s\S]*?className="profile-media-play"/);

  const filters = new Map();
  layout.walkRules(/#modalGallery \.profile-media-thumb\.is-video > img\[data-image-state="ready"\]/, rule => {
    const scope = rule.parent;
    assert.match(scope.selector, /html\[data-android-dimmed\]/);
    assert.match(scope.selector, /\.venue-embed-profile-page\[data-guest-dimmed\]/);
    assert.doesNotMatch(scope.selector, /is-samsung-browser/, "poster brightness requires measured dimming");
    assert.equal(scope.parent.parent.params, "screen and (forced-colors: none)");
    scope.walkDecls("filter", decl => {
      assert.ok(decl.important);
      filters.set(decl.parent.selector, decl.value);
    });
  });
  assert.deepEqual(filters, new Map([
    ['& #modalGallery .profile-media-thumb.is-video > img[data-image-state="ready"]', "brightness(1.43)"],
    ['& .profile-media-grid-item.is-video > img[data-image-state="ready"]', "brightness(1.77) contrast(1.03)"],
  ]));

  const triangles = [];
  layout.walkRules(/\.profile-media-thumb-play/, rule => {
    assert.equal(rule.parent.parent.params, "screen and (forced-colors: none)");
    assert.match(rule.selector, /html\[data-android-dimmed\]/);
    assert.match(rule.selector, /html\.is-samsung-browser/);
    assert.match(rule.selector, /\.venue-embed-profile-page\[data-guest-dimmed\]/);
    assert.match(rule.selector, /:is\(\.profile-media-thumb-play, \.profile-media-play\)::after$/);
    rule.walkDecls("filter", decl => {
      assert.ok(decl.important);
      triangles.push(decl.value);
    });
  });
  assert.deepEqual(triangles, ["contrast(0) brightness(2)"]);
});

test("direct profiles preload only the first six poster images across media tabs", () => {
  assert.match(carousel, /videoMedia\.slice\(0, 6\)\.forEach/);
  assert.match(carousel, /if \(video\.posterUrl\) preload\(video\.posterUrl, \{ as: "image", fetchPriority: "low" \}\)/);
  assert.match(carousel, /loading=\{index < 6 \? "eager" : "lazy"\}/);
});
