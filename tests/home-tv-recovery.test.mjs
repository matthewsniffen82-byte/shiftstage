import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { publicVideoLoaders } from "./helpers/public-video-loaders.mjs";

const source = readFileSync(new URL("../outputs/index.html", import.meta.url), "utf8");
const renderSource = source.slice(source.indexOf("    function renderHomeTvFeedMessage("), source.indexOf("    async function loadHomeTvFeed("));

function element() {
  return {
    dataset: {}, children: [], attributes: {}, listeners: {},
    classList: { add() {}, remove() {}, toggle() {} },
    setAttribute(name, value) { this.attributes[name] = value; },
    removeAttribute(name) { delete this.attributes[name]; },
    appendChild(child) { this.children.push(child); },
    replaceChildren(...children) { this.children = children; },
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener(name, listener) { this.listeners[name] = listener; },
    closest: () => null,
  };
}

function fixture() {
  const { context } = publicVideoLoaders();
  const navigations = [];
  Object.assign(context, {
    URL, tabTitle: element(), viewAllBtn: element(), results: element(), ALL_CITIES: "All cities",
    selectedHomeTvVenueFilter: () => context.homeTvFeedVenueId ? { id: context.homeTvFeedVenueId, name: "Fixture Club" } : null,
    selectedHomeTvVideoId: () => context.homeTvFeedSelectedVideoId,
    userLocationOutsideMarkets: false,
    setHomeTvFeedCount() {}, syncHomeTvPageSnapState() {}, settleHomeTvFeedLanding() {},
    syncHomeTvFeedSoundButtons() {}, loadPublicMediaLikes() {}, setupHomeTvFeedObserver() {},
    homeTvFeedActiveSlide: () => null,
    createHomeTvFeedSlide: video => ({ video, dataset: {} }),
  });
  context.document.createElement = element;
  context.window.location = { href: "https://www.mydancr.com/?city=Vegas&view=tv#results", replace: url => navigations.push(url) };
  context.window.requestAnimationFrame = callback => callback();
  const locationPhrase = source.match(/    function discoveryLocationPhrase\([^\n]*\) \{[\s\S]*?\n    \}/)[0];
  vm.runInContext(locationPhrase + "\n" + renderSource, context);
  const load = () => context.loadHomeTvFeed("Vegas", context.homeTvFeedVenueId, context.homeTvFeedSelectedVideoId);
  const button = () => context.results.children.find(child => child.listeners?.click);
  return { context, navigations, load, button };
}

test("TV uses the compact all-cities heading and preserves city and club titles", () => {
  const { context } = fixture();
  context.homeTvFeedStatus = "loading";
  for (const [city, expected] of [["All cities", "MyDancr TV in all cities"], ["Las Vegas", "MyDancr TV in Las Vegas"]]) {
    context.homeTvFeedCity = city;
    context.renderHomeTvFeed(city);
    assert.equal(context.tabTitle.textContent, expected);
  }
  context.homeTvFeedVenueId = "fixture-club";
  context.renderHomeTvFeed("Las Vegas");
  assert.equal(context.tabTitle.textContent, "MyDancr TV at Fixture Club");
  context.results.dataset.tvFeed = "following";
  context.selectedHomeTvVideoId = () => "direct-link";
  const loads = [];
  context.loadHomeTvFeed = (...args) => loads.push(args);
  context.renderHomeTvFeed("Las Vegas");
  assert.equal(context.tabTitle.textContent, "MyDancr TV in all cities");
  assert.deepEqual(loads, [["Las Vegas", "", ""]]);
});

test("a challenged TV request offers document verification instead of replaying the blocked API", async () => {
  const f = fixture(); let calls = 0;
  f.context.homeTvFeedVenueId = "fixture-club";
  f.context.homeTvFeedSelectedVideoId = "fixture-video";
  f.context.fetch = async () => { calls++; return new Response("<html>Vercel Security Checkpoint</html>", {
    status: 403, headers: { "x-vercel-mitigated": "challenge", "content-type": "text/html" },
  }); };
  await f.load();
  assert.equal(calls, 1, "API retries cannot complete a document challenge");
  assert.equal(f.context.homeTvFeedStatus, "verification-required");
  assert.match(f.context.results.children[0].textContent, /browser check/i);
  assert.equal(f.button().textContent, "Reload MyDancr TV");
  assert.equal(f.navigations.length, 0, "never force navigation or create a reload loop");
  f.button().listeners.click();
  assert.equal(calls, 1);
  const destination = new URL(f.navigations[0]);
  assert.equal(destination.origin, "https://www.mydancr.com");
  assert.equal(destination.pathname, "/");
  assert.equal(destination.searchParams.get("view"), "tv");
  assert.equal(destination.searchParams.get("city"), "Vegas");
  assert.equal(destination.searchParams.get("tv_venue"), "fixture-club");
  assert.equal(destination.searchParams.get("tv_video"), "fixture-video");
  assert.ok(destination.searchParams.get("tv_refresh"));
  assert.equal(destination.hash, "#results");
});

test("ordinary forbidden responses remain ordinary errors without initiating verification", async () => {
  const f = fixture();
  f.context.fetch = async () => Response.json({ ok: false }, { status: 403 });
  assert.equal(await f.load(), false);
  assert.equal(f.context.homeTvFeedStatus, "error");
  assert.equal(f.context.results.children[0].className, "locked");
  assert.equal(f.context.results.children[0].attributes.role, "alert");
  assert.equal(f.button().textContent, "Retry MyDancr TV");
  assert.equal(f.navigations.length, 0);
});

test("an empty TV response uses a neutral status, not a clipped warning badge", async () => {
  const f = fixture();
  f.context.fetch = async () => Response.json({ ok: true, videos: [] });
  assert.equal(await f.load(), true);
  assert.equal(f.context.homeTvFeedStatus, "ready");
  assert.equal(f.context.results.children.length, 1);
  const state = f.context.results.children[0];
  assert.equal(state.className, "home-results-empty");
  assert.equal(state.attributes.role, "status");
  assert.equal(state.textContent, "No videos in Vegas yet.");
  assert.equal(f.button(), undefined, "empty results are not a failed request");
});

test("an empty club-filtered TV feed names the club and retains its working-now scope", async () => {
  const f = fixture();
  f.context.homeTvFeedVenueId = "fixture-club";
  f.context.fetch = async () => Response.json({ ok: true, videos: [] });
  await f.load();
  assert.equal(f.context.results.children[0].className, "home-results-empty");
  assert.equal(f.context.results.children[0].textContent, "No videos from dancers working now at Fixture Club.");
});

test("an unavailable TV chunk offers a user-requested page reload with the current feed scope", async () => {
  const f = fixture();
  f.context.loadLiveShellFeature = async () => { throw Object.assign(new Error("chunk unavailable"), { code: "SHELL_FEATURE_UNAVAILABLE" }); };
  f.context.fetch = async () => Response.json({ ok: true, videos: [] });
  await f.load();
  assert.equal(f.context.homeTvFeedStatus, "shell-reload-required");
  assert.match(f.context.results.children[0].textContent, /Reload the page/);
  assert.equal(f.navigations.length, 0);
  f.button().listeners.click();
  assert.equal(new URL(f.navigations[0]).searchParams.get("view"), "tv");
});

test("manual TV retry bypasses a stale response and renders recovered videos", async () => {
  const f = fixture(); const requests = [];
  f.context.fetch = async (url, options) => {
    requests.push({ url, cache: options.cache });
    return options.cache === "no-store" && new URL(url, "https://www.mydancr.com").searchParams.has("refresh")
      ? Response.json({ ok: true, videos: [{ id: "recovered", videoUrl: "/video.mp4", dancer: { stageName: "Fixture" } }] })
      : Response.json({ ok: false }, { status: 403 });
  };
  await f.load();
  assert.equal(requests[0].cache, "default");
  assert.equal(await f.button().listeners.click(), true);
  assert.equal(f.context.homeTvFeedStatus, "ready");
  assert.equal(f.context.results.children[0].video.id, "recovered");
  assert.equal(requests[1].cache, "no-store");
  assert.equal(f.navigations.length, 0);
});

test("automatic retries use a fresh HTTP response after a transient failure", async () => {
  const { context } = publicVideoLoaders(); const cacheModes = [];
  context.fetch = async (_url, options) => {
    cacheModes.push(options.cache);
    return options.cache === "no-store" ? Response.json({ ok: true }) : Response.json({ ok: false }, { status: 503 });
  };
  assert.equal((await context.fetchJson("/api/public/tv", { retries: 1 })).ok, true);
  assert.deepEqual(cacheModes, ["default", "no-store"]);
});

test("recovered unchanged videos replace a prior loading or error message", () => {
  const f = fixture();
  f.context.homeTvFeedStatus = "ready";
  f.context.homeTvFeedVideos = [{ id: "same", videoUrl: "/video.mp4", dancer: { stageName: "Fixture" } }];
  f.context.renderHomeTvFeed("Vegas");
  f.context.homeTvFeedStatus = "error";
  f.context.renderHomeTvFeed("Vegas");
  f.context.homeTvFeedStatus = "loading";
  f.context.renderHomeTvFeed("Vegas");
  f.context.homeTvFeedStatus = "ready";
  f.context.renderHomeTvFeed("Vegas");
  assert.equal(f.context.results.children[0].video?.id, "same");
});

const workerSource = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
for (const cache of ["default", "no-store", "no-cache", "reload"]) {
  test(`the service worker leaves a public request's ${cache} cache mode to the browser`, () => {
    let fetchHandler;
    vm.runInNewContext(workerSource, {
      URL,
      self: { location: { origin: "https://www.mydancr.com" }, addEventListener: (name, fn) => { if (name === "fetch") fetchHandler = fn; } },
      fetch: () => assert.fail("Public requests must use the browser's native loading path"),
    });
    fetchHandler({ request: { method: "GET", url: "https://www.mydancr.com/api/public/tv", mode: "cors", cache }, respondWith: () => assert.fail("Public requests must not be intercepted") });
  });
}

test("the service worker still forces private document navigation to no-store", async () => {
  let fetchHandler, forwarded, response;
  vm.runInNewContext(workerSource, {
    URL,
    self: { location: { origin: "https://www.mydancr.com" }, addEventListener: (name, fn) => { if (name === "fetch") fetchHandler = fn; } },
    fetch: async (_request, options) => { forwarded = options.cache; return new Response("ok"); },
  });
  fetchHandler({ request: { method: "GET", url: "https://www.mydancr.com/account", mode: "navigate", cache: "reload" }, respondWith: pending => { response = pending; } });
  await response;
  assert.equal(forwarded, "no-store");
});
