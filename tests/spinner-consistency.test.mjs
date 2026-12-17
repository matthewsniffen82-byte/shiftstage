import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import postcss from "postcss";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("page, section and action indicators share rotation and stop for reduced motion", () => {
  const tokens = postcss.parse(read("public/dancr-brand-tokens.v1.css"));
  const values = {};
  tokens.walkDecls(/^--dancr-spinner-/, declaration => {
    const media = declaration.parent.parent.params;
    values[media ? media + declaration.prop : declaration.prop] = declaration.value;
  });
  assert.equal(values["--dancr-spinner-page"], "26px");
  assert.equal(values["--dancr-spinner-content"], "20px");
  assert.equal(values["--dancr-spinner-compact"], "16px");
  assert.equal(values["--dancr-spinner-motion"], "mydancr-spin .8s linear infinite");
  assert.equal(values["(prefers-reduced-motion: reduce)--dancr-spinner-motion"], "none");
  assert.match(tokens.toString(), /@keyframes mydancr-spin\s*\{\s*to\s*\{\s*rotate: 1turn/);

  for (const path of [
    "outputs/index.html", "public/dashboard-base.css", "public/venue-grid-embed.css",
    "app/internal/internal-guest.css", "public/dancr-button-system.v1.css",
    "public/dancr-ui-consistency.v1.css", "app/admin/AdminTvPanel.tsx",
  ]) {
    const source = read(path);
    assert.match(source, /animation: var\(--dancr-spinner-motion\)/, path);
    assert.doesNotMatch(source, /@keyframes [\w-]*(?:spin|qrLoading|action-pending)/i, path);
  }
});

test("pagination markers never spin just because more items exist", () => {
  for (const path of ["app/dancers/[slug]/PublicDancerProfile.tsx", "outputs/index.html", "public/dancr-palette.v1.css"]) {
    assert.doesNotMatch(read(path), /profile-media-(?:grid|lazy)-sentinel::after|@keyframes profile-media-loading/, path);
  }
  const ui = read("public/dancr-ui-consistency.v1.css");
  for (const kind of ["photo", "video"]) {
    assert.ok(ui.includes(`[data-media-tab="${kind}"][data-${kind}-loading]`));
  }
});

test("only outstanding media requests show progress, even when the final marker is hidden", async () => {
  const source = read("src/live-shell/app/12-sync-profile-photo-viewer-window.js");
  const sentinel = {};
  const gallery = { dataset: {}, profilePhotoItems: [1, 2, 3], profileTvVideos: [1] };
  const context = {
    modalGallery: gallery, profileModal: {}, PROFILE_MEDIA_PAGE_SIZE: 1,
    profileMediaSentinel: () => sentinel, renderProfileMediaLibrary() {},
  };
  vm.runInNewContext(source.slice(source.indexOf("function profileMediaHasMore("),
    source.indexOf("function observeProfileMediaSentinel(")), context);
  const append = tab => context.appendNextProfileMediaBatch(tab, { skipObserve: true });
  append("photo");
  assert.equal(sentinel.hidden, false);
  assert.equal(gallery.dataset.photoLoading, undefined);

  const first = Promise.withResolvers();
  const second = Promise.withResolvers();
  gallery.loadPhotoPage = end => end === 2 ? first.promise : second.promise;
  append("photo");
  append("photo");
  assert.equal(sentinel.hidden, true);
  assert.equal(gallery.dataset.photoLoading, "true");
  second.resolve();
  await second.promise;
  assert.equal(gallery.dataset.photoLoading, "true");
  gallery.loadRemainingPosters = () => Promise.reject(new Error("Unavailable"));
  append("video");
  assert.equal(gallery.dataset.videoLoading, "true");
  await Promise.resolve();
  assert.equal(gallery.dataset.videoLoading, undefined);
  first.resolve();
  await first.promise;
  assert.deepEqual(gallery.dataset, {});
});
