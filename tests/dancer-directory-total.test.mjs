import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const html = await readFile(new URL("../outputs/index.html", import.meta.url), "utf8");
const renderSource = html.match(/function render\(\) \{[\s\S]*?(?=\n    async function renderHomeTvLaunch)/)[0];
const sectionsSource = html.match(/function dancerDirectorySections\(profiles, city\) \{[\s\S]*?(?=\n    function homeDancerGridContentKey)/)[0];
const tabCountsSource = html.match(/function discoveryWorkingNowCount\(city\) \{[\s\S]*?(?=\n    function updateHomeLiveSummary)/)[0];
const discoveryCountSource = html.match(/function discoveryDancerCount\(city, tab = "dancers"\) \{[\s\S]*?(?=\n    function discoveryPaginationMarkup)/)[0];
const noop = () => {};
const node = () => ({ classList: { toggle: noop, remove: noop }, setAttribute: noop, replaceChildren: noop, closest: () => node() });

function harness({ working = 7, off = 7, venue = "all", loading = false, error = false, more = false, pageFilter = "all", statusCounts = null } = {}) {
  const items = Array.from({ length: working + off }, (_, index) => ({ working: index < working }));
  let count;
  let visible;
  let pickerCount;
  const dancerTab = { dataset: { tab: "dancers", tabLabel: "Dancers" }, innerHTML: "" };
  const context = vm.createContext({
    activeTab: "dancers", citySelect: { value: "Las Vegas" }, ALL_CITIES: "All cities",
    dancerDirectoryFilter: "now", selectedVenueName: null, userLocationOutsideMarkets: false,
    homeTvLaunchScope: "Las Vegas:", homeDiscoveryFeedOpen: false,
    liveMarketState: { "Las Vegas": error ? "error" : "ready" },
    homeTvLandingPreload: { sync: noop }, homeClubFilters: node(), results: node(), tabTitle: node(), viewAllBtn: node(),
    document: { body: node(), getElementById: () => null, querySelectorAll: selector => selector === ".tab[data-tab]" ? [dancerTab] : [], createElement: node, createTextNode: value => value },
    queueHomeTvPageScrollIndicatorSync: noop, syncDiscoveryRefreshButtons: noop,
    syncDiscoveryCityScope: noop, syncCityPickerSelection: (_city, total) => { pickerCount = total; }, populateVenueSelect: noop,
    syncHomeDestinationLocation: noop, homeNavigationIconMarkup: () => "", updateHomeLiveSummary: noop,
    deactivateHomeTvFeed: noop, deactivateHomeDiscoveryFeed: noop,
    selectedVenueFilter: () => venue, selectedHomeTvVenueFilter: () => null,
    observeDiscoveryGrid: noop, observeDiscoveryPagination: noop, hasMoreDiscovery: () => more, liveDiscoveryIsLoading: () => loading,
    getItems: (_city, tab) => tab === "tonight" ? items.filter(p => p.working) : items,
    discoveryMarket: () => ({ pagination: { scopeKey: "scope", filter: pageFilter, statusCounts } }),
    discoveryRequestScope: () => ({ key: "scope" }),
    discoveryLocationPhrase: () => "in Las Vegas", resolveVenueByName: () => null,
    setHomeTvFeedCount: value => { count = value; },
    homeDiscoveryLoadingStateMarkup: () => "Loading", escapeHtml: value => value,
    dancerDirectoryGroups: profiles => ({ workingNow: profiles.filter(p => p.working), notWorkingNow: profiles.filter(p => !p.working) }),
    renderHomeDancerGrid: (city, profiles) => { visible = context.dancerDirectorySections(profiles, city)[0].profiles.length; },
  });
  vm.runInContext(`${sectionsSource}\n${discoveryCountSource}\n${tabCountsSource}\n${renderSource}`, context);
  return {
    pickerCount: () => pickerCount,
    navCount: () => dancerTab.innerHTML.match(/class="tab-count">([^<]+)</)?.[1],
    render(filter = "now") {
      context.dancerDirectoryFilter = filter;
      context.render();
      return { count, visible };
    },
  };
}

test("city total stays at 14 while either seven-dancer status tab is selected", () => {
  const h = harness();
  assert.deepEqual(h.render("now"), { count: "14 dancers", visible: 7 });
  assert.equal(h.navCount(), "7");
  assert.deepEqual(h.render("not_now"), { count: "14 dancers", visible: 7 });
  assert.equal(h.navCount(), "7");
});

test("an empty status tab does not erase the city total", () => {
  const h = harness({ working: 0, off: 4 });
  assert.deepEqual(h.render("now"), { count: "4 dancers", visible: 0 });
  assert.deepEqual(h.render("not_now"), { count: "4 dancers", visible: 4 });
});

test("a club-scoped single result retains its own total and singular label", () => {
  assert.deepEqual(harness({ working: 1, off: 0, venue: "Echo House" }).render(), { count: "1 dancer", visible: 1 });
});

test("loading and unavailable discovery never present a misleading numeric total", () => {
  assert.equal(harness({ working: 0, off: 0, loading: true }).render().count, "Dancers");
  assert.equal(harness({ working: 0, off: 0, error: true }).render().count, "Unavailable");
  assert.deepEqual(harness({ working: 0, off: 0 }).render(), { count: "0 dancers", visible: 0 });
});

test("partial directory counts explicitly describe loaded profiles", () => {
  const h = harness({ more: true });
  assert.equal(h.render().count, "14 dancers loaded");
  assert.equal(h.navCount(), "7+");
});

test("heading and bottom navigation show the actual complete count above 100", () => {
  const h = harness({ working: 237, off: 0 });
  assert.deepEqual(h.render(), { count: "237 dancers", visible: 237 });
  assert.equal(h.navCount(), "237");
});

test("first-page cards show the server's full total while the remaining cards are loading", () => {
  const h = harness({ working: 100, off: 0, more: true, statusCounts: { now: 498, not_now: 31, nowByVenue: { club: 498 } } });
  assert.deepEqual(h.render(), { count: "529 dancers", visible: 100 });
  assert.equal(h.navCount(), "498");
});

test("the picker gets whole city results only, including zero and complete counts on paginated lists", () => {
  for (const [options, expected] of [
    [{ working: 21, off: 11 }, 32], [{ working: 0, off: 0 }, 0],
    [{ more: true, statusCounts: { now: 21, not_now: 11 } }, 32],
    [{ pageFilter: "now", working: 21, off: 0, statusCounts: { now: 21, not_now: 11 } }, 32],
    [{ pageFilter: "not_now", working: 0, off: 11, statusCounts: { nowByVenue: { club: 21 } } }, 32],
    [{ pageFilter: "now", working: 21, off: 0, statusCounts: null }, null],
    [{ venue: "Echo House" }, null], [{ loading: true }, null], [{ error: true }, null], [{ more: true }, null],
  ]) {
    const page = harness(options);
    page.render();
    assert.equal(page.pickerCount(), expected);
  }
});
