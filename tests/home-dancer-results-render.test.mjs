import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const homeSource = fs.readFileSync(new URL("../outputs/index.html", import.meta.url), "utf8");
const clubFilters = homeSource.match(/<div id="homeClubFilters"[^>]*>([\s\S]*?)<\/div>/)[1];
const hoursOrder = Array.from(clubFilters.matchAll(/data-club-hours="([^"]+)"/g), match => match[1]);
const initialClubHours = homeSource.match(/let clubHoursFilter = "([^"]+)";/)[1];

test("populated Dancers results render without the removed list-limit state", () => {
  assert.doesNotMatch(homeSource, /\bshouldLimit\b/);
  assert.match(
    homeSource,
    /const showsVenueDirectoryLink = activeTab === "venues" && !selectedVenue;[\s\S]*?viewAllBtn\.hidden = !showsVenueDirectoryLink \|\| !allItems\.length;/,
  );
  assert.match(
    homeSource,
    /if \(activeTab === "dancers"\) \{\s*const changed = renderHomeDancerGrid\(city, items\);\s*observeDiscoveryPagination\(\);\s*if \(changed !== false\) observeDiscoveryGrid\(\);\s*return;/,
  );
});

function directoryFixture(profiles) {
  const classes = { add() {}, remove() {}, toggle() {} };
  const element = () => ({
    classList: classes, textContent: "", attributes: {}, setAttribute(name, value) { this.attributes[name] = value; },
    closest: () => null, replaceChildren(...children) { this.textContent = children.map(child => child.textContent).join(""); },
  });
  let markup = "";
  let writes = 0;
  const results = {
    ...element(),
    get innerHTML() { return markup; },
    set innerHTML(value) { markup = value; writes++; },
    querySelector: () => markup.includes('class="dancer-directory-filters') ? {} : null,
  };
  const hoursButtons = hoursOrder.map(clubHours => ({ ...element(), dataset: { clubHours } }));
  const state = {
    profiles, results, activeTab: "dancers", dancerDirectoryFilter: "now",
    homeClubFilters: { querySelectorAll: () => hoursButtons }, clubHoursFilter: initialClubHours,
    headerCount: "", loading: false, venueFilter: "all", ALL_CITIES: "All cities",
    citySelect: { value: "Las Vegas" }, liveMarketState: { "Las Vegas": "ready" },
    selectedVenueName: null, userLocationOutsideMarkets: false,
    homeTvLaunchScope: "Las Vegas:", homeDiscoveryFeedOpen: false,
    homeDancerGridRenderKey: "", tabTitle: element(), viewAllBtn: element(),
    document: {
      body: element(), querySelectorAll: () => [], createElement: element,
      getElementById: () => null,
      createTextNode: (text) => ({ textContent: text }),
    },
    window: { requestAnimationFrame() {} },
    homeTvLandingPreload: { sync() {} },
    revealDancerGridRows() {},
    prefetchDancerDirectory() {},
    observeDiscoveryGrid() {},
    observeDiscoveryPagination() {},
    renderStableMediaMarkup: (container, content) => { container.innerHTML = content; },
    getItems: (_city, tab) => tab === "tonight" ? state.profiles.filter(profile => profile.now) : state.profiles,
    selectedVenueFilter: () => state.venueFilter, selectedHomeTvVenueFilter: () => null,
    syncHomeDestinationLocation: () => { state.syncedFilter = state.dancerDirectoryFilter; },
    resolveVenueByName: () => null, liveDiscoveryIsLoading: () => state.loading,
    hasMoreDiscovery: () => false, discoveryMarket: () => null, discoveryDancerCount: () => null,
    discoveryPaginationMarkup: () => "",
    isWorkingTonight: (profile) => Boolean(profile.now),
    shiftStartMinutes: () => 0, dailyRotationScore: () => 0, upcomingSortValue: () => 0,
    homeDiscoveryFeedUsesInlineLayout: () => false,
    setHomeTvFeedCount: (text) => { state.headerCount = text; },
    homeDiscoveryLoadingStateMarkup: () => "Loading dancers",
    homeDancerGridCard: (profile) => `<article data-profile="${profile.name}"></article>`,
    publicProfilePhotoUrl: (profile) => profile.mainPhotoUrl || "",
    escapeHtml: String,
  };
  for (const name of [
    "syncDiscoveryCityScope", "syncCityPickerSelection", "populateVenueSelect",
    "updateTabCounts", "updateHomeLiveSummary", "syncDiscoveryRefreshButtons", "deactivateHomeTvFeed", "deactivateHomeDiscoveryFeed",
    "queueHomeTvPageScrollIndicatorSync",
  ]) state[name] = () => {};
  const functions = [
    "discoveryLocationPhrase", "openClubsNow", "venueOperatingStatus", "homeClubEmptyStateMarkup",
    "dancerGridPosition", "dancerDirectoryGroups", "dancerDirectorySections", "discoveryWorkingNowCount", "dancerDirectoryFilterMarkup",
    "spreadDancerGridPhotos", "homeDancerGridSectionMarkup", "homeDancerGridContentKey", "renderHomeDancerGrid", "render",
  ].map((name) => {
    const source = homeSource.match(new RegExp(`    function ${name}\\([^\\n]*\\) \\{[\\s\\S]*?(?=\\r?\\n    (?:async )?function )`))?.[0];
    assert.ok(source, `${name} must come from the production renderer`);
    return source;
  }).join("\n");
  vm.runInNewContext(functions, state);
  return { state, get markup() { return markup; }, get writes() { return writes; } };
}

test("Clubs opens on Open Now, switches counts on both layouts and leaves profiles unfiltered", () => {
  assert.deepEqual(hoursOrder, ["open", "all"]);
  assert.deepEqual(Array.from(clubFilters.matchAll(/aria-pressed="(true|false)"/g), match => match[1]), ["true", "false"]);
  const allDay = { name: "Always", hours: "24 hours" };
  const closed = { name: "Later", weeklyHours: Array(7).fill({ mode: "closed" }) };
  const unknown = { name: "Unlisted" };
  for (const inline of [true, false]) {
    const fixture = directoryFixture([closed, allDay, unknown]);
    const { state } = fixture;
    const buttons = state.homeClubFilters.querySelectorAll();
    state.homeClubFilters.addEventListener = (name, listener) => {
      assert.equal(name, "click");
      state.selectHours = index => listener({ target: { closest: () => buttons[index] } });
    };
    vm.runInNewContext(homeSource.match(/    homeClubFilters\.addEventListener\("click",[\s\S]*?\n    \}\);/)[0], state);
    Object.assign(state, {
      activeTab: "venues", homeDiscoveryFeedUsesInlineLayout: () => inline,
      cityWallClock: date => date, displayShiftTime: hours => hours || "",
      venueCard: club => club.name, venueDetailPage: club => "Profile " + club.name,
      renderHomeDiscoveryFeed(city, clubs, options) {
        state.results.innerHTML = clubs.length ? clubs.map(state.venueCard).join("") : state.homeClubEmptyStateMarkup(city, options.noOpenClubs);
      },
    });
    state.render();
    assert.equal(state.homeClubFilters.hidden, false);
    assert.equal(fixture.markup, "Always");
    assert.equal(state.headerCount, "1 club");
    assert.deepEqual(buttons.map(b => b.attributes["aria-pressed"]), ["true", "false"]);
    state.selectHours(1);
    state.render();
    assert.equal(fixture.markup, "LaterAlwaysUnlisted");
    assert.equal(state.headerCount, "3 clubs");
    assert.deepEqual(buttons.map(b => b.attributes["aria-pressed"]), ["false", "true"]);
    state.selectHours(0);
    assert.equal(fixture.markup, "Always");
    assert.equal(state.headerCount, "1 club");
    assert.deepEqual(buttons.map(b => b.attributes["aria-pressed"]), ["true", "false"]);
    state.profiles = [closed, unknown];
    state.render();
    assert.equal(state.headerCount, "0 clubs");
    assert.match(fixture.markup, /No clubs listed as open right now[\s\S]*Select All Clubs/);
    state.selectedVenueName = closed.name;
    state.resolveVenueByName = () => closed;
    state.render();
    assert.equal(state.homeClubFilters.hidden, true);
    assert.equal(fixture.markup, "Profile Later");
    state.selectedVenueName = null;
    state.render();
    state.selectHours(1);
    assert.equal(fixture.markup, "LaterUnlisted");
    assert.equal(state.headerCount, "2 clubs");
    assert.deepEqual(buttons.map(b => b.attributes["aria-pressed"]), ["false", "true"]);
    state.activeTab = "tv";
    state.renderHomeTvFeed = () => {};
    state.render();
    assert.equal(state.homeClubFilters.hidden, true);
  }
});

test("Open Now uses each club's local overnight hours up to closing time", () => {
  const { state } = directoryFixture([]);
  const week = Array(7).fill({ mode: "closed" });
  week[1] = { mode: "custom", opensAt: "21:00", closesAt: "03:00" };
  const west = { city: "Las Vegas", weeklyHours: week };
  const east = { city: "Miami", weeklyHours: week };
  state.cityWallClock = (date, city) => new Date(date.getTime() - (city === "Las Vegas" ? 8 : 5) * 3600000);
  const matches = instant => state.openClubsNow([east, west], "All cities", new Date(instant));
  assert.deepEqual(matches("2026-12-15T10:59:00Z"), [west]);
  assert.deepEqual(matches("2026-12-15T11:00:00Z"), []);
});

test("failed dancer and club loads offer Retry, including the inline phone club feed", () => {
  for (const tab of ["dancers", "venues"]) {
    const fixture = directoryFixture([]);
    const { state } = fixture;
    state.activeTab = tab;
    state.homeDiscoveryFeedUsesInlineLayout = () => true;
    state.liveMarketState["Las Vegas"] = "error";
    state.render();
    assert.match(fixture.markup, /data-retry-live-discovery="Las Vegas">Retry<\/button>/);
    state.liveMarketState["Las Vegas"] = "loading";
    state.loading = true;
    state.renderHomeDiscoveryFeed = () => { state.results.innerHTML = "Loading clubs"; };
    state.render();
    assert.doesNotMatch(fixture.markup, /data-retry-live-discovery/);
  }
});

test("all-city headings use the same preposition as single-city headings", () => {
  const { state } = directoryFixture([]);
  state.loading = true;
  for (const [city, location] of [["All cities", "in all cities"], ["Las Vegas", "in Las Vegas"]]) {
    state.citySelect.value = city;
    state.homeTvLaunchScope = `${city}:`;
    for (const [tab, label] of [["dancers", "Dancers"], ["venues", "Clubs"]]) {
      state.activeTab = tab;
      state.render();
      assert.equal(state.tabTitle.textContent, `${label} ${location}`);
    }
  }
});

test("the grid and Working Now count include all 237 loaded dancers", () => {
  const profiles = Array.from({ length: 237 }, (_, index) => ({ name: `Dancer ${index}`, now: true }));
  const fixture = directoryFixture(profiles);
  fixture.state.render();
  assert.equal(fixture.state.headerCount, "237 dancers");
  assert.equal((fixture.markup.match(/<article /g) || []).length, 237);
  assert.doesNotMatch(fixture.markup, /home-results-empty/);
  assert.match(fixture.markup, /dancer-directory-filter-count">237<\/span>/);
  assert.doesNotMatch(fixture.markup, /100\+|Load more dancers/);
});

test("status tabs count their cards while the heading keeps the whole discovery scope", () => {
  const profiles = Array.from({ length: 14 }, (_, index) => ({
    name: `Dancer ${index}`, now: index < 7, scheduled: index < 9,
  }));
  const fixture = directoryFixture(profiles);
  for (const [filter, count, labels] of [
    ["now", 7, ["Working Now"]],
    ["not_now", 7, ["Not Working Now"]],
    ["now", 7, ["Working Now"]],
  ]) {
    fixture.state.dancerDirectoryFilter = filter;
    fixture.state.render();
    assert.equal(fixture.state.headerCount, "14 dancers");
    assert.doesNotMatch(fixture.markup, /Only participating MyDancr dancers are shown\.|Additional dancers may be working at each club\./,
      "switching status tabs must not duplicate the shared notice below the filters");
    assert.match(fixture.markup, /^\s*<div class="dancer-directory-filters"/);
    assert.equal((fixture.markup.match(/<article /g) || []).length, count);
    assert.deepEqual([...fixture.markup.matchAll(/<strong>([^<]+)<\/strong>/g)].map((match) => match[1]), labels);
    assert.deepEqual([...fixture.markup.matchAll(/<article data-profile="([^"]+)"/g)].map(match => match[1]),
      profiles.filter(profile => filter === "now" ? profile.now : !profile.now).map(profile => profile.name));
    assert.deepEqual([...fixture.markup.matchAll(/dancer-directory-filter-label">([^<]+)/g)].map(match => match[1]),
      ["Working Now", "Not Working Now"]);
    assert.deepEqual([...fixture.markup.matchAll(/dancer-directory-filter-count">(\d+)/g)].map(match => Number(match[1])), [7, 7]);
  }
  fixture.state.dancerDirectoryFilter = "now";
  fixture.state.profiles = profiles.slice(1);
  fixture.state.render();
  assert.equal(fixture.state.headerCount, "13 dancers");
  assert.match(fixture.markup, /<strong>Working Now<\/strong>\s*<span>6<\/span>/);
  const writes = fixture.writes;
  fixture.state.headerCount = "stale count";
  fixture.state.render();
  assert.equal(fixture.state.headerCount, "13 dancers");
  assert.equal(fixture.writes, writes, "an unchanged refresh must reuse the cards");
});

test("both filter counts appear from the first scoped response and remain visible when selection changes", () => {
  for (const filter of ["now", "not_now"]) {
    const fixture = directoryFixture([{ name: "Loaded dancer", now: filter === "now" }]);
    fixture.state.dancerDirectoryFilter = filter;
    fixture.state.discoveryMarket = () => ({ pagination: { filter, statusCounts: { now: 498, not_now: 31, nowByVenue: { club: 498 } } } });
    fixture.state.hasMoreDiscovery = () => true;
    fixture.state.render();
    assert.equal(fixture.state.headerCount, "529 dancers");
    assert.deepEqual([...fixture.markup.matchAll(/dancer-directory-filter-count">([^<]+)/g)].map(match => match[1]), ["498", "31"]);
    assert.match(fixture.markup, /aria-selected="false"[^]*?dancer-directory-filter-count">\d+/);
  }
});

test("a single page of filtered dancers shows the combined city total above the status counts", () => {
  for (const filter of ["now", "not_now"]) {
    const fixture = directoryFixture(Array.from({ length: filter === "now" ? 21 : 10 }, (_, index) => ({
      name: String(index), now: filter === "now",
    })));
    fixture.state.dancerDirectoryFilter = filter;
    fixture.state.discoveryMarket = () => ({ pagination: { filter, statusCounts: { now: 21, not_now: 10, nowByVenue: { club: 21 } } } });
    fixture.state.render();
    assert.equal(fixture.state.headerCount, "31 dancers");
    assert.doesNotMatch(fixture.markup, /Additional dancers may be working/);
  }
});

test("an incomplete dancer search stays a checking status until pagination finishes", () => {
  const fixture = directoryFixture([]);
  fixture.state.hasMoreDiscovery = () => true;
  fixture.state.render();
  assert.match(fixture.markup, /home-results-empty" role="status">Checking the remaining dancers/);
  assert.doesNotMatch(fixture.markup, /No dancers working now/);
  fixture.state.hasMoreDiscovery = () => false;
  fixture.state.render();
  assert.match(fixture.markup, /No dancers working now in Las Vegas/);
  assert.doesNotMatch(fixture.markup, /Checking the remaining dancers/);
});

test("inactive zero is visible, unknown is not invented, and completed active counts follow the actual cards", () => {
  const fixture = directoryFixture([{ name: "Working dancer", now: true }]);
  let statusCounts = { now: 2, not_now: 0 };
  fixture.state.discoveryMarket = () => ({ pagination: { filter: "now", statusCounts } });
  const counts = () => [...fixture.markup.matchAll(/dancer-directory-filter-count">([^<]+)/g)].map(match => match[1]);
  fixture.state.render();
  assert.deepEqual(counts(), ["1", "0"]);
  statusCounts = null;
  fixture.state.hasMoreDiscovery = () => true;
  fixture.state.render();
  assert.deepEqual(counts(), ["1+", "…"]);
});

test("filtered totals handle one or zero dancers without hiding the selected status or masking loading errors", () => {
  const fixture = directoryFixture([{ name: "Future dancer", scheduled: true, now: false }]);
  fixture.state.dancerDirectoryFilter = "not_now";
  fixture.state.render();
  assert.equal(fixture.state.headerCount, "1 dancer");
  assert.match(fixture.markup, /<strong>Not Working Now<\/strong>\s*<span>1<\/span>/);
  fixture.state.dancerDirectoryFilter = "now";
  fixture.state.render();
  assert.equal(fixture.state.headerCount, "1 dancer");
  assert.match(fixture.markup, /<strong>Working Now<\/strong>\s*<span>0<\/span>/);
  assert.match(fixture.markup, /class="dancer-directory-filter-empty home-results-empty" role="status">No dancers working now in Las Vegas\./);
  fixture.state.profiles = [{ name: "Working dancer", scheduled: true, now: true }];
  fixture.state.dancerDirectoryFilter = "not_now";
  fixture.state.render();
  assert.equal(fixture.state.headerCount, "1 dancer");
  assert.match(fixture.markup, /<strong>Not Working Now<\/strong>\s*<span>0<\/span>/);
  assert.match(fixture.markup, /No off-shift dancers in Las Vegas/);
  fixture.state.profiles = [];
  fixture.state.loading = true;
  fixture.state.render();
  assert.equal(fixture.state.headerCount, "Dancers");
  fixture.state.loading = false;
  fixture.state.liveMarketState["Las Vegas"] = "error";
  fixture.state.render();
  assert.equal(fixture.state.headerCount, "Unavailable");
});

test("ending a shift moves a dancer to the other tab and updates both counts", () => {
  const dancer = { name: "Checked-in dancer", scheduled: true, now: true };
  const fixture = directoryFixture([dancer]);
  fixture.state.render();
  assert.match(fixture.markup, /<article data-profile="Checked-in dancer"/);
  dancer.now = false;
  fixture.state.render();
  assert.equal(fixture.state.headerCount, "1 dancer");
  assert.doesNotMatch(fixture.markup, /<article /);
  assert.deepEqual([...fixture.markup.matchAll(/dancer-directory-filter-count">(\d+)/g)].map(match => Number(match[1])), [0, 1]);
  fixture.state.dancerDirectoryFilter = "not_now";
  fixture.state.render();
  assert.equal(fixture.state.headerCount, "1 dancer");
  assert.match(fixture.markup, /<article data-profile="Checked-in dancer"/);
});

test("a pending status switch preserves cards, tabs and counts until the replacement list is ready", () => {
  const fixture = directoryFixture([{ name: "Working dancer", now: true }]);
  fixture.state.render();
  const original = fixture.markup;
  const count = fixture.state.headerCount;
  const writes = fixture.writes;
  const market = { directoryFilterPending: true };
  fixture.state.discoveryMarket = () => market;
  fixture.state.dancerDirectoryFilter = "not_now";
  fixture.state.render();
  assert.equal(fixture.markup, original);
  assert.equal(fixture.writes, writes);
  assert.equal(fixture.state.headerCount, count);
  assert.equal(fixture.state.results.attributes["aria-busy"], "true");
  assert.doesNotMatch(fixture.markup, /Loading dancers|No dancers are off shift/);
  delete market.directoryFilterPending;
  fixture.state.profiles = [{ name: "Off-shift dancer", now: false }];
  fixture.state.render();
  assert.match(fixture.markup, /data-profile="Off-shift dancer"/);
  assert.doesNotMatch(fixture.markup, /data-profile="Working dancer"/);
  assert.equal(fixture.state.results.attributes["aria-busy"], "false");
  assert.match(fixture.markup, /data-dancer-directory-filter="not_now"[^>]*aria-selected="true"/);
});

test("pins Star first within the selected status while preserving all other dancer ordering", () => {
  const star = { id: "70e50bad-b7be-45ad-bc7a-64f1cba6b5e2", name: "Star", now: false };
  const profiles = [
    { name: "A", now: true, mainPhotoUrl: "https://images.test/same.webp" },
    { name: "B", now: true, mainPhotoUrl: "https://images.test/same.webp" },
    { name: "C", now: true, mainPhotoUrl: "https://images.test/other.webp" },
    star,
  ];
  const fixture = directoryFixture(profiles);
  const names = () => [...fixture.markup.matchAll(/<article data-profile="([^"]+)"/g)].map(match => match[1]);
  fixture.state.render();
  assert.deepEqual(names(), ["A", "B", "C"]);
  assert.equal(fixture.state.headerCount, "4 dancers");
  fixture.state.dancerDirectoryFilter = "not_now";
  fixture.state.render();
  assert.deepEqual(names(), ["Star"]);
  star.now = true;
  star.discovery = { position: 2 };
  profiles[0].discovery = { position: 0 };
  profiles[1].discovery = { position: 1 };
  profiles[2].discovery = { position: 3 };
  fixture.state.dancerDirectoryFilter = "now";
  fixture.state.render();
  assert.deepEqual(names(), ["Star", "A", "B", "C"]);
  assert.equal(names().length, 4);
  assert.equal(star.discovery.position, 2, "pinning must not rewrite earned placement data");
  star.discovery.position = 99;
  fixture.state.render();
  assert.deepEqual(names(), ["Star", "A", "B", "C"], "refreshes keep Star in the top-left slot");
  const demo = { id: "08f67659-7e7c-4c15-a97b-7831051e7ef2", name: "Demo", now: true, directoryPosition: 14 };
  fixture.state.profiles = [...profiles, demo];
  fixture.state.render();
  assert.deepEqual(names(), ["Demo", "Star", "A", "B", "C"]);
  demo.now = false;
  fixture.state.render();
  assert.deepEqual(names(), ["Star", "A", "B", "C"]);
  fixture.state.profiles = profiles.filter(profile => profile !== star);
  fixture.state.render();
  assert.deepEqual(names(), ["A", "B", "C"], "do not inject Star into a scope she does not belong to");
  assert.doesNotMatch(fixture.markup, /roster-participation-note/);
});

test("pinning uses Star's exact identity rather than a matching name or photo", () => {
  const fixture = directoryFixture([
    { id: "other-star", name: "Star", now: true, discovery: { position: 4 } },
    { id: "first", name: "First by score", now: true, discovery: { position: 0 } },
  ]);
  fixture.state.render();
  assert.deepEqual([...fixture.markup.matchAll(/<article data-profile="([^"]+)"/g)].map(match => match[1]), ["First by score", "Star"]);
});

test("choosing a specific club resets Not Working Now and shows only the Working Now tab", () => {
  const fixture = directoryFixture([
    { name: "Working dancer", now: true }, { name: "Off-shift dancer", now: false },
  ]);
  fixture.state.dancerDirectoryFilter = "not_now";
  fixture.state.venueFilter = "Test Club";
  fixture.state.render();
  assert.equal(fixture.state.dancerDirectoryFilter, "now");
  assert.equal(fixture.state.syncedFilter, "now");
  assert.equal(fixture.state.headerCount, "2 dancers");
  assert.match(fixture.markup, /dancer-directory-filters is-club-specific/);
  assert.deepEqual([...fixture.markup.matchAll(/dancer-directory-filter-label">([^<]+)/g)].map(match => match[1]), ["Working Now"]);
  assert.match(fixture.markup, /data-dancer-directory-filter="now"[^>]+aria-selected="true"/);
  assert.match(fixture.markup, /<article data-profile="Working dancer"/);
  assert.doesNotMatch(fixture.markup, /<article data-profile="Off-shift dancer"/);
  fixture.state.profiles = [];
  fixture.state.render();
  assert.equal(fixture.state.headerCount, "0 dancers");
  assert.match(fixture.markup, /No dancers working now at Test Club/);
  fixture.state.venueFilter = "all";
  fixture.state.render();
  assert.equal((fixture.markup.match(/role="tab"/g) || []).length, 2);
  assert.doesNotMatch(fixture.markup, /is-club-specific/);
});
