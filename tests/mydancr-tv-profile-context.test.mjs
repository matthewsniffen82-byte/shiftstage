import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const [tvService, dancerStudio] = await Promise.all([
  readFile(new URL("../src/lib/dancr/tv.ts", import.meta.url), "utf8"),
  readFile(new URL("../app/dashboard/DancerTvStudio.tsx", import.meta.url), "utf8"),
]);

test("the dancer TV studio identifies and links its real public profile", () => {
  assert.match(
    tvService,
    /profile:\s*\{\s*id:\s*dancer\.id,\s*stageName:\s*dancer\.stage_name,\s*slug:\s*dancer\.slug,\s*\}/,
  );
  assert.match(
    dancerStudio,
    /<h2>[\s\S]*?MyDancr TV[\s\S]*?data-profile-id=\{workspace\.profile\.id\}[\s\S]*?href=\{dancerDashboardProfileHref\(workspace\.profile\.slug, "studio"\)\}[\s\S]*?\{workspace\.profile\.stageName\}[\s\S]*?<\/h2>/,
  );
  assert.match(
    dancerStudio,
    /Videos published here appear on your public \{workspace\.profile\.stageName\} profile\./,
  );
});

test("a verified TV dancer outside the loaded page opens on the tapped card and leaves the grid alone", async () => {
  const [tv, directory] = await Promise.all(["21-deactivate-home-tv-feed", "11-post-verified-shift"].map(file =>
    readFile(new URL(`../src/live-shell/app/${file}.js`, import.meta.url), "utf8")));
  const market = { dancers: [] }, opens = [], links = [], modal = {};
  const card = { isConnected: true, setAttribute() {}, removeAttribute() {} };
  const profile = { id: "one", slug: "aria", city: "Miami", verified: true };
  const context = vm.createContext({
    profileModal: modal, AbortController, results: {}, activeTab: "tv", document: {},
    window: { setTimeout, clearTimeout, location: { assign: href => links.push(href) } },
    citySelect: { value: "Miami" }, homeTvFeedCoveredByProfile: () => false,
    internalProfileMatches: () => null, discoveryMarket: () => market,
    readPublicProfile: async () => ({ ok: true, profile }), mapLiveDancer: source => source,
    isWorkingTonight: () => false, isApprovedPublicProfile: source => source.verified,
    openProfileModal: (id, options) => opens.push([context.findProfile(id), options.sourceCard]),
  });
  vm.runInContext(directory.slice(directory.indexOf("    function findDirectoryProfile("), directory.indexOf("    function modalVideoPlaybackIcon(")) +
    tv.slice(tv.indexOf("    async function openTvProfileFromLink("), tv.indexOf("    function createHomeTvFeedCopy(")), context);
  const open = () => context.openTvProfileFromLink("one", "aria", "Miami", card, "/link");
  await open();
  assert.deepEqual(opens, [[profile, card]]);
  assert.deepEqual(market.dancers, []);
  delete modal.tvDancer;
  assert.equal(context.findProfile("one"), null);
  const late = open();
  card.isConnected = false;
  await late;
  assert.equal(opens.length, 1);
  assert.deepEqual(links, []);
  card.isConnected = true;
  profile.verified = false;
  await open();
  assert.deepEqual(links, ["/link"]);
  assert.equal(opens.length, 1);
});
