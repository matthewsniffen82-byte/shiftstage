import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const source = ["11-post-verified-shift", "12-sync-profile-photo-viewer-window", "13-open-profile-modal"]
  .map(name => readFileSync(`src/live-shell/app/${name}.js`, "utf8")).join("\n");
function functions(names, globals) {
  const context = vm.createContext(globals);
  for (const name of names) {
    const start = source.indexOf(`    function ${name}(`);
    assert.ok(start >= 0, name);
    vm.runInContext(source.slice(start, source.indexOf("\n    }", start) + 6), context);
  }
  return context;
}

test("the opening avatar reuses only the tapped dancer's selected responsive image", () => {
  const { profileAvatarPreview } = functions(["profileAvatarPreview"], { safeCssUrl: value => value });
  const image = { src: "master", currentSrc: "loaded-thumbnail" };
  const card = { dataset: { publicDancerId: "one" }, querySelector: selector => selector.includes("img.home-dancer-grid-photo") ? image : null };
  assert.equal(profileAvatarPreview(card, { id: "one" }), "url('loaded-thumbnail')");
  assert.equal(profileAvatarPreview(card, { id: "two" }), "");
  assert.equal(profileAvatarPreview(null, { id: "one" }), "");
  card.querySelector = selector => selector.includes(".portrait.has-custom-photo")
    ? { style: { getPropertyValue: key => key === "--custom-photo" ? "url('cached')" : "" } } : null;
  assert.equal(profileAvatarPreview(card, { id: "one" }), "url('cached')");
});

test("public and branded avatars use the loaded portrait until the avatar wins, including cached images", () => {
  const carousel = readFileSync("app/dancers/[slug]/DancerPhotoCarousel.tsx", "utf8");
  const prepare = vm.runInNewContext(ts.transpile(carousel.match(/function prepareFeaturedPhoto\([^]*?\n\}/)[0],
    { target: ts.ScriptTarget.ES2022 }) + "\nprepareFeaturedPhoto", { settleImageElement() {} });
  for (const mode of ["cached", "portrait-first", "avatar-first", "switched"]) {
    const style = { removeProperty(key) { delete this[key]; } };
    const avatar = Object.assign(new EventTarget(), { style, complete: false, naturalWidth: 0 });
    const photo = Object.assign(new EventTarget(), { currentSrc: "https://cdn.example/hero-640", naturalWidth: 640,
      complete: mode === "cached", closest: () => ({ querySelector: () => avatar }) });
    const cleanup = prepare(photo);
    if (mode === "switched") cleanup();
    if (mode === "avatar-first") Object.assign(avatar, { complete: true, naturalWidth: 96 });
    if (!photo.complete) photo.dispatchEvent(new Event("load"));
    if (mode === "cached" || mode === "portrait-first") {
      assert.match(style.background, /hero-640/);
      avatar.dispatchEvent(new Event("load"));
    }
    assert.equal(style.background, undefined);
    cleanup();
  }
});

test("opening or warming a card checks visibility only on matching profiles and preserves ID precedence", () => {
  const profiles = Array.from({ length: 1000 }, (_, i) => ({ id: String(i), name: "Dancer " + i }));
  profiles[0].name = "target";
  profiles[999].slug = "target";
  const checked = [], calls = [];
  let warm = true;
  const f = functions(["findDirectoryProfile", "findProfile", "publicProfileForNavigation", "prefetchProfileNavigation"], {
    citySelect: { value: "Las Vegas" }, discoveryMarket: () => ({ dancers: profiles }),
    internalProfileMatches: () => null, withTrendingRank: row => row,
    isApprovedPublicProfile(row) { checked.push(row.id); return !row.hidden; },
    canWarmAdjacentVideo: () => warm,
    loadShellStyles: async group => calls.push(group), requestProfileTvPayload: row => calls.push(row.id),
  });
  assert.equal(f.findProfile("target").id, "999");
  assert.deepEqual(checked, ["999"]);
  f.prefetchProfileNavigation("target");
  assert.deepEqual(calls, ["profile", "999"]);
  profiles[999].hidden = true;
  assert.equal(f.findProfile("target").id, "0");
  assert.equal(f.publicProfileForNavigation("999"), null);
  f.prefetchProfileNavigation("999");
  warm = false;
  f.prefetchProfileNavigation("0");
  assert.deepEqual(calls, ["profile", "999"]);
});

test("gallery preparation keeps approved order, variants, pins and like IDs without repeated scans", () => {
  const f = functions(["uploadedProfilePhotoUrls", "profilePhotoSrcSet", "profilePhotoLikeMetadata", "profilePhotoGalleryItems"], {
    normalizedReviewStatus: value => value, safePublicMediaLikeCount: n => Number(n || 0), portraitClass: i => String(i),
  });
  const urls = Array.from({ length: 50 }, (_, i) => `photo-${i}`);
  const profile = {
    mainPhotoUrl: urls[20], mainPhotoSrcSet: "hero 640w", galleryPhotoUrls: urls,
    galleryPhotoIds: urls.map(url => url + "-id"), galleryPhotoSrcSets: urls.map(url => url + " 320w"),
    galleryPhotoLikeCounts: urls.map((_, i) => i), galleryPhotoPins: [false, true],
    submittedPhotos: [
      { id: "custom", image_url: urls[3], review_status: "approved", like_count: 7, is_pinned: true, image_src_set: "custom 640w" },
      { id: "hidden", imageUrl: urls[4], reviewStatus: "pending" },
    ],
  };
  profile.submittedPhotos.find = profile.galleryPhotoUrls.findIndex = () => assert.fail("per-photo scan");
  const items = f.profilePhotoGalleryItems(profile, 0);
  assert.equal(items.length, 49);
  assert.equal(items[0].id, "photo-20-id");
  assert.equal(items[0].photoSrcSet, "hero 640w");
  assert.equal(items[2].isPinned, true);
  assert.equal(items[4].id, "custom");
  assert.equal(items[4].likeCount, 7);
  assert.equal(items[4].photoSrcSet, "custom 640w");
  assert.equal(items[5].id, "photo-5-id");
  profile.galleryPhotoLikeCounts[5] = 42;
  assert.equal(f.profilePhotoGalleryItems(profile, 0)[5].likeCount, 42);
});
