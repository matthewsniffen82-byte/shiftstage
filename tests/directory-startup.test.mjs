import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import test from "node:test";
import vm from "node:vm";
import { liveShellRoute } from "./helpers/live-shell-route.mjs";
import { directoryStyleSubset } from "../src/lib/dancr/compact-live-shell-styles.mjs";
import { directorySheets } from "../src/lib/dancr/live-shell-styles.mjs";
import { versionedStaticAssetUrl } from "../src/lib/dancr/static-asset-cache.mjs";
import { sha256Source } from "../src/lib/security/root-content-security-policy.mjs";

const bootstrap = readFileSync("src/live-shell/directory-bootstrap.js", "utf8");
function start({ path = "/", hash = "", search = "", saved = {}, frame = false, hidden = false } = {}) {
  const requests = [];
  const window = { setTimeout() {} };
  window.top = frame ? {} : window;
  const storage = { getItem: key => saved[key], setItem: (key, value) => { saved[key] = value; } };
  vm.runInNewContext(bootstrap, {
    window, location: { pathname: path, hash, search }, document: { visibilityState: hidden ? "hidden" : "visible" },
    crypto: { randomUUID }, URLSearchParams, AbortController, localStorage: storage, sessionStorage: storage,
    fetch: async (url, options) => { requests.push({ url, options }); return Response.json({ ok: true }); },
  });
  return { requests, window };
}

test("only plain visible home documents start an early public request", () => {
  for (const options of [{ path: "/site-unlock" }, { frame: true }, { hidden: true }, { search: "?view=tv" },
    { hash: "#recovery" }, { saved: { dancrAuthSessionV1: "present" } }, { saved: { mydancrPublicDiscoveryRefreshV1: "1" } },
    { saved: { mydancrLastDiscoveryCity: "unlisted" } }]) {
    assert.equal(start(options).requests.length, 0);
  }
  const saved = {};
  const first = start({ saved });
  assert.equal(first.requests.length, 1);
  assert.equal(first.requests[0].url, "/api/public/discovery?city=Las+Vegas&filter=now&part=dancers&cards=1");
  assert.equal(first.requests[0].options.cache, "no-store");
  assert.equal(first.requests[0].options.headers.Authorization, undefined);
  saved.mydancrLastDiscoveryCity = "Miami";
  const next = start({ saved });
  assert.match(next.requests[0].url, /city=Miami/);
  assert.equal(first.window.mydancrOpeningGrid.viewer, next.window.mydancrOpeningGrid.viewer);
  assert.notEqual(first.window.mydancrOpeningGrid.visit, next.window.mydancrOpeningGrid.visit);
});

test("a slim home document and direct links retain the same CSP and video helpers", async () => {
  const { route } = liveShellRoute();
  const response = await route.GET(new Request("https://fixture.invalid/"));
  const opening = await response.text();
  const direct = await route.GET(new Request("https://fixture.invalid/?profile=fixture"));
  const full = await direct.text();
  const csp = response.headers.get("content-security-policy");
  assert.equal(csp, direct.headers.get("content-security-policy"));
  const early = [...opening.matchAll(/<script>([^]*?)<\/script>/g)].find(m => m[1].includes("mydancrOpeningGrid"));
  assert.ok(early && csp.includes(sha256Source(early[1])));
  assert.ok(early.index < opening.indexOf('rel="stylesheet"'));
  assert.doesNotMatch(full, /data-directory-styles/);
  assert.equal((opening.match(/data-directory-styles/g) || []).length, 4);
  for (const [original, subset] of Object.entries(directorySheets)) {
    assert.ok(opening.includes(versionedStaticAssetUrl(subset)));
    assert.ok(full.includes(versionedStaticAssetUrl(original)));
    assert.ok(readFileSync("public" + subset).length < readFileSync("public" + original).length);
  }
  const videoScripts = html => [...html.matchAll(/<script[^>]+src="([^"]*video[^"]*)"/g)].map(m => m[1]);
  assert.ok(videoScripts(opening).length >= 4);
  assert.deepEqual(videoScripts(opening), videoScripts(full));
  assert.ok(opening.includes(versionedStaticAssetUrl("/outputs/home-helpers.js")));
});

test("a late gallery cannot overwrite a new profile at a different club", async () => {
  const script = readFileSync("src/live-shell/app/13-open-profile-modal.js", "utf8");
  const requests = [];
  const modalGallery = { parentElement: { querySelector: () => null }, profileTvVideos: [] };
  const ctx = vm.createContext({
    modalGallery, profileModal: { dataset: { publicDancerId: "same-id" } },
    profilePhotoViewer: {hidden:true}, modalMediaTvTab: {getAttribute:()=>null},
    fetchJson: url => {
      const request = Promise.withResolvers();
      requests.push({ ...request, url });
      return request.promise;
    },
    AbortController, URLSearchParams, PROFILE_MEDIA_PAGE_SIZE: 12, PUBLIC_DISCOVERY_REQUEST_RETRIES: 0,
    profilePhotoGalleryItems: profile => profile.galleryPhotoUrls,
    window: { requestAnimationFrame() {} }, observeProfileMediaSentinel() {},
    renderProfileMediaLibrary() {}, syncProfileMediaTabCounts() {},
  });
  vm.runInContext(script.slice(script.indexOf("async function loadDirectoryGallery("), script.indexOf("function openProfileModal(")), ctx);
  const profile = { id: "same-id", slug: "fixture", mainPhotoUrl: "main" };
  const first = ctx.loadDirectoryGallery({ ...profile, galleryVenueId: "a" }, 0);
  const second = ctx.loadDirectoryGallery({ ...profile, galleryVenueId: "b" }, 0);
  assert.match(requests[1].url, /gallery=same-id&venue=b/);
  const reply = venueId => ({ gallery: { id: profile.id, venueId, primaryPhotoUrl: "main", galleryPhotoUrls: [venueId] } });
  requests[1].resolve(reply("b"));
  await second;
  requests[0].resolve(reply("a"));
  await first;
  assert.deepEqual(modalGallery.profilePhotoItems, ["b"]);
});

test("mixed lists, negations, media rules and visibility guards survive extraction", () => {
  const subset = directoryStyleSubset(".page-panel{display:none}#adminDashboard .row{color:red}" +
    ".home-discovery-feed-photo,.venue-card-logo{margin:3px}.grid:not(.venue-card){padding:1px}" +
    ".home-discovery-feed,.home-dancer-grid{gap:2px}.venue-card video{height:99%}" +
    ".card:not(#adminDashboard){color:blue}.card,#profileModal{margin:0}" +
    "@media(max-width:600px){#profileBackdrop video{width:100%}.home-tv-feed{width:90%}}");
  assert.doesNotMatch(subset, /color:red|margin:3px/);
  assert.match(subset, /padding:1px/);
  assert.match(subset, /gap:2px/);
  assert.match(subset, /height:99%/);
  assert.match(subset, /display:none/);
  assert.match(subset, /color:blue/);
  assert.match(subset, /margin:0/);
  assert.match(subset, /@media.*width:100%.*width:90%/);
});

test("an open portrait adopts the deferred gallery and keeps the selected image by ID",async()=>{
  const script = readFileSync("src/live-shell/app/13-open-profile-modal.js","utf8");
  const items=[{id:"a"},{id:"main"},{id:"b"}], calls=[];
  const modalGallery={parentElement:{querySelector:()=>null}, profileTvVideos:[],profilePhotoItems:[items[1]]};
  const ctx=vm.createContext({modalGallery,profileModal:{dataset:{publicDancerId:"one"}},
    profilePhotoViewer:{hidden:false,dataset:{publicDancerId:"one",profilePhotoIndex:"0"}},
    fetchJson:async()=>({gallery:{primaryPhotoUrl:"main",id:"one"}}),
    AbortController,URLSearchParams,PROFILE_MEDIA_PAGE_SIZE:12,PUBLIC_DISCOVERY_REQUEST_RETRIES:0,
    profilePhotoGalleryItems:()=>items,window:{requestAnimationFrame(){}},observeProfileMediaSentinel(){},
    renderProfileMediaLibrary(){},syncProfileMediaTabCounts(){},modalMediaTvTab:{getAttribute:()=>null},
    renderProfilePhotoViewerSlides(){calls.push(modalGallery.profilePhotoItems.length)},
    syncProfilePhotoViewerPosition:i=>calls.push(i),scrollProfilePhotoViewerTo:i=>calls.push(i),
    loadPublicMediaLikes:rows=>calls.push(rows.length)});
  vm.runInContext(script.slice(script.indexOf("async function loadDirectoryGallery("),script.indexOf("function openProfileModal(")),ctx);
  await ctx.loadDirectoryGallery({id:"one",slug:"one",galleryVenueId:"",mainPhotoUrl:"main"},0);
  assert.deepEqual(calls,[3,1,1,3]);
});

test("a shared photo waits for deferred content, survives reordering, and never substitutes a removed photo",()=>{
  const script=readFileSync("src/live-shell/app/26-sync-discovery-city-scope.js","utf8"), calls=[];
  const modalGallery={profilePendingPhotoIds:["one"],querySelectorAll:()=>[],profilePhotoItems:[{id:"one"},{id:"three"},{id:"two"}]};
  const ctx=vm.createContext({modalGallery,modalImage:{},showToast:message=>calls.push(message),
    openPhotoViewerFromElement:(_,index)=>calls.push(index)});
  vm.runInContext(script.slice(script.indexOf("function openSharedProfileMedia("),script.indexOf("async function openSharedProfileFromUrl(")),ctx);
  const params=new URLSearchParams("media=photo&mediaIndex=2&photoId=three");
  ctx.openSharedProfileMedia(params);
  assert.equal(calls.length,0);
  modalGallery.profilePendingPhotoIds=null;
  ctx.openSharedProfileMedia(modalGallery.pendingSharedMedia);
  modalGallery.profilePhotoItems.splice(1,1);
  ctx.openSharedProfileMedia(params);
  ctx.openSharedProfileMedia(new URLSearchParams("media=photo&mediaIndex=0"));
  assert.deepEqual(calls,[1,"This photo is no longer available.",0]);
});
