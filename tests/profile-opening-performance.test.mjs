import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const source = ["03-submit-password-recovery-form", "05-real-dancer-dashboard-metrics", "11-post-verified-shift", "12-sync-profile-photo-viewer-window", "13-open-profile-modal"]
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

test("a dedicated avatar without sizes never borrows the main portrait or a previous owner crop", () => {
  const own = { id: "one", avatarPhotoUrl: "new-crop", mainPhotoUrl: "hero", mainPhotoSrcSet: "hero-small 320w" };
  const { mapLiveDancer, mergeAuthenticatedDancerIntoDiscovery } = functions(
    ["mapLiveDancer", "mergeAuthenticatedDancerIntoDiscovery"],
    { formatLiveDistance: () => "", isDancerSession: () => true, activeDancerCity: () => "Vegas", activeDancerProfile: () => own },
  );
  const row = { id: own.id, primaryPhotoUrl: "hero", primaryPhotoSrcSet: "hero-small 320w" };
  const map = fields => mapLiveDancer({ ...row, ...fields }, false, 0, {});
  assert.equal(map({}).avatarPhotoSrcSet, "hero-small 320w");
  assert.equal(map({ avatarPhotoUrl: "separate" }).avatarPhotoSrcSet, "");
  const previous = map({ avatarPhotoUrl: "old-crop", avatarPhotoSrcSet: "old-crop-small 96w" });
  const [merged] = mergeAuthenticatedDancerIntoDiscovery("Vegas", [previous]);
  assert.equal(merged.avatarPhotoUrl, "new-crop");
  assert.equal(merged.avatarPhotoSrcSet, "");
});

test("a late video stream cannot populate a new dancer or override a fresh club snapshot", async () => {
  const carousel = readFileSync("app/dancers/[slug]/DancerPhotoCarousel.tsx", "utf8");
  const hook = ts.transpile(carousel.match(/function useProfileVideos\([^]*?\n\}/)[0], { target: ts.ScriptTarget.ES2022 });
  let result = null, cleanup, current;
  const read = vm.runInNewContext(hook + "\nuseProfileVideos", {
    useState: () => [result, next => { result = next; }],
    useEffect: (effect, [request]) => {
      if (current !== request) { cleanup?.(); current = request; cleanup = effect(); }
    },
  });
  const first = Promise.withResolvers(), second = Promise.withResolvers();
  assert.equal(read(first.promise), null);
  assert.equal(read(second.promise), null);
  first.resolve({ tvVideos: [{ id: "old" }] });
  await first.promise;
  assert.equal(result, null);
  second.resolve({ tvVideos: [{ id: "current" }] });
  await second.promise;
  assert.equal(read(second.promise).tvVideos[0].id, "current");
  assert.equal(read(undefined), null, "a newer complete snapshot takes precedence");
  const failure = Promise.reject(new Error("stream error"));
  assert.equal(read(failure), null);
  await failure.catch(() => {});
  assert.equal(read(failure).unavailable, true);
  assert.equal(read(failure).tvVideos.length, 0);
});

test("the opening avatar reuses only the tapped dancer's selected responsive image", () => {
  const { profileAvatarPreview } = functions(["profileAvatarPreview"], { safeCssUrl: value => value });
  const image = { src: "master", currentSrc: "loaded-thumbnail" };
  const card = { dataset: { publicDancerId: "one" }, querySelector: selector => selector.includes("img.home-dancer-grid-photo") ? image : null };
  assert.equal(profileAvatarPreview(card, { id: "one" }), "url('loaded-thumbnail')");
  assert.equal(profileAvatarPreview(card, { id: "one", mainPhotoUrl: "master", avatarPhotoUrl: "dedicated-crop" }), "");
  assert.equal(profileAvatarPreview(card, { id: "two" }), "");
  assert.equal(profileAvatarPreview(null, { id: "one" }), "");
  card.querySelector = selector => selector.includes(".portrait.has-custom-photo")
    ? { style: { getPropertyValue: key => key === "--custom-photo" ? "url('cached')" : "" } } : null;
  assert.equal(profileAvatarPreview(card, { id: "one" }), "url('cached')");
});

test("public and branded avatars reuse only matching portraits at the saved focal position", () => {
  const carousel = readFileSync("app/dancers/[slug]/DancerPhotoCarousel.tsx", "utf8");
  const prepare = vm.runInNewContext(ts.transpile(carousel.match(/function prepareFeaturedPhoto\([^]*?\n\}/)[0],
    { target: ts.ScriptTarget.ES2022 }) + "\nprepareFeaturedPhoto", { settleImageElement() {} });
  for (const mode of ["cached", "portrait-first", "avatar-first", "switched", "different-crop"]) {
    const style = { objectPosition: "0% 23%", removeProperty(key) { delete this[key]; } };
    const avatar = Object.assign(new EventTarget(), { style, src: mode === "different-crop" ? "crop" : "hero", complete: false, naturalWidth: 0 });
    const photo = Object.assign(new EventTarget(), { src: "hero", currentSrc: "https://cdn.example/hero-640", naturalWidth: 640,
      complete: mode === "cached", closest: () => ({ querySelector: () => avatar }) });
    const cleanup = prepare(photo);
    if (mode === "switched") cleanup();
    if (mode === "avatar-first") Object.assign(avatar, { complete: true, naturalWidth: 96 });
    if (!photo.complete) photo.dispatchEvent(new Event("load"));
    if (mode === "cached" || mode === "portrait-first") {
      assert.match(style.background, /0% 23%.*hero-640/);
      avatar.dispatchEvent(new Event("load"));
    }
    assert.equal(style.background, undefined);
    cleanup?.();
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

test("Home, shared links and embeds agree on the main photo, pins and dedicated face", () => {
  const { profilePhotoGalleryItems, profileMediaIdentityMarkup, publicAvatarPhotoUrl } = functions([
    "uploadedProfilePhotoUrls", "profilePhotoSrcSet", "profilePhotoLikeMetadata", "profilePhotoGalleryItems",
    "publicProfilePhotoUrl", "publicAvatarPhotoUrl", "publicAvatarPhotoSrcSet", "profileMediaIdentityMarkup",
  ], {
    safePublicMediaLikeCount: n => Number(n || 0), portraitClass: String, profileDiscoveryCity: () => "",
    isWorkingTonight: () => false, escapeHtml: String, avatarPhotoPosition: (x, y) => x + "% " + y + "%",
  });
  const carousel = readFileSync("app/dancers/[slug]/DancerPhotoCarousel.tsx", "utf8");
  const sort = vm.runInNewContext(ts.transpile(carousel.match(/function orderPinnedMedia[^]*?\n\}/)[0],
    { target: ts.ScriptTarget.ES2022 }) + "\norderPinnedMedia");
  const ids = ["pin", "main", "third"];
  const dancer = { id: "one", status: "Verified", photoStatus: "Approved", mainPhotoUrl: "main.jpg", avatarPhotoUrl: "face.jpg",
    avatarPhotoFocalX: 0, avatarPhotoFocalY: 23, galleryPhotoIds: ids, galleryPhotoUrls: ids.map(id => id + ".jpg"),
    galleryPhotoPins: [true, false, false] };
  const home = Array.from(profilePhotoGalleryItems(dancer, 0), item => item.id);
  assert.deepEqual(home, ["main", "pin", "third"]);
  const tiles = ids.map(id => ({ kind: "photo", id, isPrimary: id === "main", isPinned: id === "pin" }));
  assert.deepEqual(Array.from(sort(tiles), tile => tile.id), home);
  assert.equal(publicAvatarPhotoUrl(dancer), "face.jpg");
  const pending = { ...dancer, internalRoster: true, avatarPhotoUrl: "", mediaAvatarPending: true };
  assert.doesNotMatch(profileMediaIdentityMarkup(pending, "Star"), /main\.jpg/);
  for (const source of [dancer, { ...pending, openingAvatar: "face.jpg" }, { ...dancer, internalRoster: true }]) {
    const identity = profileMediaIdentityMarkup(source, "Star");
    assert.match(identity, /src="face\.jpg"/);
    assert.match(identity, /object-position:0% 23%/);
    assert.doesNotMatch(identity, /main\.jpg/);
  }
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
