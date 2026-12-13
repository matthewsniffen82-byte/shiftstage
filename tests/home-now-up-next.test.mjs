import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const homeSource = await readFile(new URL("../outputs/index.html", import.meta.url), "utf8");

test("the Now dancer filter contains only approved dancers with confirmed active check-ins", () => {
  assert.match(
    homeSource,
    /function workingNowItems\(city\)[\s\S]*isApprovedPublicProfile\(profile\)[\s\S]*isWorkingTonight\(profile, city\)[\s\S]*profileMatchesVenueFilter\(profile\)/,
  );
  assert.match(
    homeSource,
    /if \(dancerDirectoryFilter === "now" \|\| selectedVenueFilter\(\) !== "all"\)[\s\S]*?profiles: groups\.workingNow/,
  );
  assert.doesNotMatch(
    homeSource,
    /function upNextTonightItems\(|function homeTonightDiscovery\(/,
  );
});

test("the Dancers directory groups every profile once as Working Now or Not Working Now", () => {
  assert.match(
    homeSource,
    /function dancerDirectoryGroups\(profiles, city = selectedCity\(\)\) \{[\s\S]*const workingNow = profiles[\s\S]*const notWorkingNow = profiles[\s\S]*!isWorkingTonight\(profile, city\)[\s\S]*return \{ workingNow, notWorkingNow \}/,
  );
  assert.match(
    homeSource,
    /function dancerDirectoryProfiles\(profiles, city = selectedCity\(\)\) \{[\s\S]*return \[\.\.\.groups\.workingNow, \.\.\.groups\.notWorkingNow\]/,
  );
  assert.match(
    homeSource,
    /if \(tab === "dancers"\) \{[\s\S]*isApprovedPublicProfile\(profile\)[\s\S]*profileMatchesVenueFilter\(profile\)[\s\S]*return dancerDirectoryProfiles\(profiles, city\)/,
  );
  assert.match(
    homeSource,
    /function dancerDirectorySections\(profiles, city\)[\s\S]*label: "Working Now"[\s\S]*label: "Not Working Now"/,
  );
  const groupedSource = homeSource.match(
    /function dancerDirectoryGroups\(profiles, city = selectedCity\(\)\)[\s\S]*?(?=\n    function dancerDirectoryProfiles)/,
  )?.[0] || "";
  assert.doesNotMatch(groupedSource, /groups\.trending|trendingDirectoryProfiles/);
});

test("the consolidated Dancers destination exposes equal-width Working Now and Not Working Now filters", () => {
  assert.match(
    homeSource,
    /class="tab active" data-tab="dancers" data-tab-label="Dancers" aria-current="page">Dancers<\/button>/,
  );
  assert.match(homeSource, /const label = tab\.dataset\.tabLabel \|\| tab\.textContent\.trim\(\)/);
  assert.doesNotMatch(homeSource, /Now &amp; Next|Now & Next in|Up Next Tonight in/);
  assert.doesNotMatch(homeSource, /class="home-app-bottom-nav"/);
  assert.ok(homeSource.includes('`${workingNow.count}${workingNow.partial ? "+" : ""} Working Now`'));
  assert.match(
    homeSource,
    /filters = clubSelected \? \[[^\n]+\] : \[\s*\{ id: "now", label: "Working Now" \},\s*\{ id: "not_now", label: "Not Working Now" \}\s*\]/,
  );
  assert.doesNotMatch(homeSource, /id: "trending", label: "Trending"/);
  assert.match(homeSource, /\.dancer-directory-filters \{[\s\S]*?grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/);
  assert.match(
    homeSource,
    /role="tab"[\s\S]*?data-dancer-directory-filter="\$\{filter\.id\}"[\s\S]*?aria-selected="\$\{active\}"[\s\S]*?aria-pressed="\$\{active\}"/,
  );
  assert.match(
    homeSource,
    /const empty = filter\.id === "now" \? workingNow\.count === 0 : countKnown && count === 0;[\s\S]*?\$\{empty \? " is-empty" : ""\}/,
  );
  assert.match(homeSource, /dancerDirectoryFilter = nextFilter;[\s\S]*?syncHomeDestinationLocation\("dancers"\)[\s\S]*?render\(\)/);
  assert.match(homeSource, /No dancers working now \$\{locationPhrase\}\./);
  assert.doesNotMatch(homeSource, /No dancers are trending in \$\{city\} yet\./);
  assert.match(homeSource, /data-dancer-directory-filter="\$\{filter\.id\}"/);
  assert.match(homeSource, /No off-shift dancers \$\{locationPhrase\}\./);
});

test("visible homepages refresh public discovery without retaining deleted venues", () => {
  assert.match(homeSource, /const HOME_DISCOVERY_REFRESH_MS = 30000/);
  assert.match(
    homeSource,
    /async function refreshVisibleHomeDiscovery\(\{ bypassCache = false \} = \{\}\)[\s\S]*document\.visibilityState !== "visible"[\s\S]*loadLiveDiscovery\(citySelect\.value, \{ force: true, cacheBust: bypassCache, background: true \}\)/,
  );
  assert.match(homeSource, /window\.setInterval\(\(\) => \{ void refreshVisibleHomeDiscovery\(\); \}, HOME_DISCOVERY_REFRESH_MS\)/);
  assert.match(homeSource, /document\.addEventListener\("visibilitychange"/);
  assert.match(homeSource, /window\.addEventListener\("focus"/);
  assert.match(homeSource, /refreshVisibleHomeDiscovery\(\{ bypassCache: true \}\)/);
  assert.match(homeSource, /const cacheBust = Boolean\(options\.force && options\.cacheBust !== false\)/);
  assert.match(homeSource, /if \(cacheBust\) params\.set\("refresh", String\(Date\.now\(\)\)\)/);
  assert.match(homeSource, /const liveMarketRefreshes = new Set\(\)/);
  assert.match(homeSource, /Live discovery refresh failed; keeping the current public results/);
});
