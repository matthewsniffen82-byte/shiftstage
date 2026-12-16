import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import postcss from "postcss";
import feedback from "../public/profile-action-feedback.js";

const read = path => readFileSync(new URL("../src/live-shell/" + path, import.meta.url), "utf8");
const script = read("app/discovery-motion.js");
const counts = read("app/18-keep-admin-approval-card-open.js");
const css = postcss.parse(read("styles/discovery-motion.css"));

function element(left = 0, top = 0, width = 390, height = 800) {
  const animations = [];
  const classes = new Set();
  return {
    animations, classes, isConnected: true,
    ownerDocument: { defaultView: {} },
    classList: { add: name => classes.add(name), remove: name => classes.delete(name) },
    getBoundingClientRect: () => ({ left, top, width, height, right: left + width, bottom: top + height }),
    animate(frames, options) {
      const animation = { frames, options, cancel() { this.cancelled = true; } };
      animations.push(animation);
      return animation;
    }
  };
}

function fixture() {
  const reduced = { matches: false };
  const pending = [];
  const targets = [element(), element(), element()];
  const context = vm.createContext({
    document: { hidden: false, querySelectorAll: () => targets },
    window: { MyDancrActionFeedback: feedback, matchMedia: () => reduced, requestAnimationFrame: callback => pending.push(callback) }
  });
  vm.runInContext(script, context);
  return {
    context, motion: context.MyDancrDiscoveryMotion, reduced, targets,
    paint() { pending.splice(0).forEach(callback => callback()); }
  };
}

test("profile moves from the selected card and releases its visual exit on finish or rapid reopen", () => {
  const { motion } = fixture();
  const card = element(20, 240, 130, 230);
  const backdrop = element();
  motion.profile(backdrop, card);
  const opening = backdrop.animations[0];
  assert.equal(opening.frames[0].translate, "-110px -45px");
  assert.equal(Number(opening.frames[0].scale), 1 / 3);
  assert.equal(opening.frames[1].scale, "1");
  motion.profile(backdrop);
  const exit = backdrop.animations[1];
  assert.deepEqual(exit.frames, [opening.frames[1], { ...opening.frames[0], opacity: 0 }]);
  assert.equal(exit.options.fill, "forwards");
  assert.ok(backdrop.inert && backdrop.classes.has("is-returning"));
  motion.profile(backdrop, card);
  assert.ok(exit.cancelled);
  assert.equal(backdrop.inert, false);
  motion.profile(backdrop);
  exit.oncancel();
  assert.ok(backdrop.inert);
  backdrop.animations.at(-1).onfinish();
  assert.ok(backdrop.animations.at(-1).cancelled, "the hidden backdrop releases its exit before it is reused");
  assert.equal(backdrop.inert, false);
  assert.equal(backdrop.classes.size, 0);
});

test("Back during expansion closes from the current frame and never jumps to full size", () => {
  const { motion } = fixture();
  const card = element(30, 180, 110, 200), backdrop = element();
  const halfway = { opacity: "0.62", scale: "0.65", translate: "-55px -60px", clipPath: "inset(10px round 12px)" };
  const style = { ...halfway };
  backdrop.ownerDocument.defaultView.getComputedStyle = () => style;
  motion.profile(backdrop, card);
  const opening = backdrop.animations[0];
  opening.playState = "running";
  opening.cancel = () => Object.assign(style, opening.frames[1]);
  motion.profile(backdrop);
  const exit = backdrop.animations[1];
  assert.deepEqual(style, opening.frames[1]);
  assert.deepEqual(exit.frames[0], halfway, "copy computed values before cancelling the opening");
  assert.equal(exit.frames[1].opacity, 0);
  assert.equal(exit.options.fill, "forwards");
  exit.onfinish();
  motion.profile(backdrop, card);
  assert.equal(backdrop.animations[2].frames[1].opacity, 1);
});

test("a profile handoff keeps the tap's timing and never replays completed details", () => {
  const fade = animationName => ({ animationName, currentTime: 0, cancel() { this.cancelled = true; } });
  const incoming = ["profile-identity-in", "profile-shift-in", "profile-actions-in", "unrelated"].map(fade);
  const ongoing = incoming.slice(1, 3).map(item => ({ ...item, currentTime: 242 }));
  // Only the layout roots own these CSS animations. Selecting the nested
  // portrait copy returns no fades, even though it inherits their opacity.
  const root = '[data-profile-layout="portrait-details"]';
  const dialog = { querySelector: selector => selector === root ? { getAnimations: () => ongoing } : null };
  const styles = [];
  const frame = { contentDocument: { querySelector: selector => selector === root ? {
    getAnimations: () => incoming, style: { setProperty: (...args) => styles.push(args) },
  } : null } };
  feedback.continueProfileEntrance(dialog, frame);
  assert.equal(incoming[0].cancelled, true);
  assert.equal(incoming[1].currentTime, 242);
  assert.equal(incoming[2].currentTime, 242);
  assert.equal(incoming[3].cancelled, undefined);
  assert.equal(incoming[3].currentTime, 0);
  assert.deepEqual(styles, []);
  ongoing.length = 0;
  feedback.continueProfileEntrance(dialog, frame);
  assert.ok(incoming.slice(0, 3).every(item => item.cancelled), "a late viewer cannot restart the fades");
  assert.equal(incoming[3].cancelled, undefined);
  assert.deepEqual(styles, [], "a late handoff cannot disable the next entrance on the reusable viewer");
  incoming[1] = fade("profile-shift-in");
  ongoing.push({ animationName: "profile-shift-in", currentTime: 90 });
  feedback.continueProfileEntrance(dialog, frame);
  assert.equal(incoming[1].currentTime, 90);
  assert.equal(incoming[1].cancelled, undefined);
});

test("every grid in the discovery shell opens its dancer from the selected element", () => {
  const results = read("app/22-create-home-tv-landing-preloader.js");
  const customer = read("app/24-events.js");
  const club = read("app/23-events.js");
  const tv = read("app/21-deactivate-home-tv-feed.js");
  for (const source of [results, customer, club, tv]) {
    const openers = [...source.matchAll(/openProfileModal\(([\s\S]*?)\);/g)].filter(match => !match[1].includes("preview: true"));
    assert.ok(openers.length > 0);
    for (const [, args] of openers) assert.match(args, /sourceCard:/);
  }
  assert.match(results, /\[customerDashboard, venueDashboard\][\s\S]*dashboard\.addEventListener\("touchstart", handleProfileNavigationIntent/);
});

test("opening a scrolled grid row expands from the tapped position before scroll lock moves the page", () => {
  const source = read("app/13-open-profile-modal.js");
  const start = source.indexOf("      syncProfilePortraitDetails(");
  const end = source.indexOf("      if (lastDancer &&", start);
  assert.ok(start > 0 && end > start);
  for (const top of [20, 320, 675]) {
    const { context } = fixture();
    const card = element(130, top, 120, 220);
    const backdrop = element();
    backdrop.setAttribute = () => {};
    const expected = feedback.profileTransition(element(), card.getBoundingClientRect());
    let locked = false;
    Object.assign(context, {
      profileBackdrop: backdrop, options: { sourceCard: card },
      syncProfilePortraitDetails() {}, resetProfileModalScroll() {},
      refreshOpenProfileWorkingAlert() {}, focusProfileModalStart() {},
      syncOverlayScrollLock() {
        locked = true;
        // The overlay can clamp scrollY to zero and move a lower card below the viewport.
        card.getBoundingClientRect = element(130, top + 1600, 120, 220).getBoundingClientRect;
      },
    });
    vm.runInContext(`(() => {${source.slice(start, end)}})()`, context);
    assert.equal(locked, true);
    assert.equal(backdrop.animations.length, 1, `missing expansion at y=${top}`);
    assert.deepEqual(backdrop.animations[0].frames, expected.frames);
  }
});

test("deep links, removed dancers and off-screen origins never leave an exit overlay", () => {
  const { motion } = fixture();
  const backdrop = element(), card = element();
  motion.profile(backdrop, null);
  motion.profile(backdrop);
  motion.profile(backdrop, element(0, 900));
  motion.profile(backdrop);
  assert.equal(backdrop.animations.length, 0);
  motion.profile(backdrop, card);
  card.isConnected = false;
  motion.profile(backdrop);
  assert.equal(backdrop.animations.length, 1);
  assert.equal(backdrop.inert, false);
});

function clubFixture() {
  const f = fixture();
  const name = element(), street = element(), city = element(), actions = element(), entry = element();
  const groups = new Map([
    [".club-brand-name", [name]],
    [".club-brand-address, .club-brand-location", [street, city]],
    [".club-card-entry, .club-secondary-actions", [entry, actions]],
  ]);
  const hero = { querySelectorAll: selector => groups.get(selector) };
  const results = { ...element(), querySelector: selector => selector === ".venue-detail .club-brand-hero" ? hero : null };
  return { ...f, results, name, street, city, actions, entry };
}

test("a club expands from the original card before revealing its details on the dancer timeline", () => {
  const { context, results, motion, name, street, city, actions, entry } = clubFixture();
  const card = element(12, 180, 366, 348);
  const expected = feedback.profileTransition(element(), card.getBoundingClientRect());
  const navigation = read("app/22-create-home-tv-landing-preloader.js");
  Object.assign(context, {
    URL, results, selectedVenueName: null, citySelect: { value: "Las Vegas" }, homeBottomTv: null,
    resolveVenueByName: () => ({ id: "rhino", slug: "rhino" }), discoveryPosition: () => ({}), captureProfileReturnContext: () => null,
    loadLiveDiscovery() {}, syncOverlayScrollLock() {}, focusVenueProfileStart() {},
    deactivateHomeDiscoveryFeed() { card.getBoundingClientRect = () => assert.fail("measure before removing the card"); },
    render() { assert.equal(results.animations.length, 0); },
  });
  Object.assign(context.window, { location: { href: "https://example.test/" }, history: { replaceState() {} } });
  context.document.querySelectorAll = () => [];
  vm.runInContext(navigation.slice(navigation.indexOf("    function openVenueFromName("), navigation.indexOf("    function focusVenueProfileStart(")), context);
  context.openVenueFromName("rhino", { sourceCard: card });
  const [opening] = results.animations;
  assert.deepEqual(opening.frames, expected.frames);
  assert.deepEqual(opening.options, expected.options);
  for (const [node, delay] of [[name, 0], [street, 80], [city, 80], [actions, 170], [entry, 170]]) {
    const [fade] = node.animations;
    assert.deepEqual({ ...fade.options }, { duration: 210, delay, easing: "ease-out", fill: "backwards" });
    assert.equal(fade.frames[0].opacity, 0);
    assert.equal(fade.frames[1].opacity, 1);
  }
  assert.doesNotMatch(read("app/20-render.js"), /\.clubProfile\b/, "refreshes never trigger a second entrance");
  motion.cancelClubProfile();
  assert.ok(opening.cancelled, "an immediate exit releases the shared results surface");
});

test("club deep links only fade the details and reduced motion or hidden pages skip the entrance", () => {
  const { motion, results, name, reduced, context } = clubFixture();
  motion.clubProfile(results);
  assert.equal(results.animations.length, 0);
  assert.equal(name.animations.length, 1);
  reduced.matches = true;
  motion.clubProfile(results, element().getBoundingClientRect());
  reduced.matches = false;
  context.document.hidden = true;
  motion.clubProfile(results, element().getBoundingClientRect());
  assert.equal(results.animations.length, 0);
  assert.equal(name.animations.length, 1);
});

test("only complete live increases highlight counts, after the filter render and within the same scope", () => {
  const f = fixture();
  const badge = f.targets[2];
  const tab = { dataset: { tab: "dancers", tabLabel: "Dancers" }, querySelector: () => badge,
    set innerHTML(_) { assert.fail("replacing the icon interrupts the active glow"); } };
  const summary = { toggleAttribute() {}, classList: { toggle() {} } };
  Object.assign(f.context, {
    ALL_CITIES: "All cities", userLocationOutsideMarkets: false, distanceSelect: { value: "25 mi" },
    liveMarketState: { Vegas: "ready", Miami: "ready" }, liveDiscoveryIsLoading: () => false,
    selectedVenueFilter: () => "all", discoveryMarket: () => ({}), syncHomeFilterToggleState() {},
    getItems: () => [], discoveryWorkingNowCount: () => f.context.data
  });
  f.context.document.getElementById = () => summary;
  f.context.document.querySelectorAll = selector => selector === ".tab[data-tab]" ? [tab] : f.targets;
  vm.runInContext(counts.slice(counts.indexOf("    function updateTabCounts("), counts.indexOf("    function syncHomeFilterToggleState(")), f.context);
  function render(count, city = "Vegas", partial = false) {
    f.context.data = { count, partial };
    f.context.updateTabCounts(city);
    f.context.updateHomeLiveSummary(city);
  }
  render(7);
  render(7);
  render(6);
  render(null);
  render(15, "Vegas", true);
  assert.equal(badge.textContent, "15+");
  render(6);
  render(12, "Miami");
  f.context.distanceSelect.value = "50 mi";
  render(20, "Miami");
  f.paint();
  assert.ok(f.targets.every(node => !node.animations.length));
  render(21, "Miami");
  assert.equal(badge.textContent, "21");
  assert.equal(badge.animations.length, 0);
  f.paint();
  assert.ok(f.targets.every(node => node.animations.length === 1));
  render(22, "Miami");
  render(12);
  f.paint();
  assert.equal(badge.animations.length, 1);
});

test("a new check-in fades once per club, independent of reordering and rebuilt avatars", () => {
  const { motion } = fixture();
  const avatar = dancerId => ({ ...element(), dataset: { dancerId } });
  const club = { avatars: [avatar("a"), avatar("b")], querySelectorAll() { return this.avatars; } };
  const second = { ...club, avatars: [] };
  const results = { querySelectorAll: () => [club, second] };
  motion.clubs(results);
  assert.ok(club.avatars.every(node => !node.animations.length));
  club.avatars = [avatar("b"), avatar("c"), avatar("a")];
  second.avatars = [avatar("a")];
  motion.clubs(results);
  motion.clubs(results);
  assert.deepEqual(club.avatars.map(node => node.animations.length), [0, 1, 0]);
  assert.equal(second.avatars[0].animations.length, 1);
});

test("deals expand from the tapped card and a saved pass settles after a white lift", () => {
  const sheet = element(10, 100, 360, 500);
  sheet.ownerDocument.defaultView = { innerWidth: 390, innerHeight: 800 };
  const opening = feedback.openDeal(sheet, element(10, 200, 180, 80));
  assert.equal(opening.frames[0].translate, "-90px -110px");
  assert.equal(opening.frames[0].scale, "0.5");
  assert.equal(opening.frames[0].clipPath, "inset(170px 0px round 18px)");
  assert.equal(opening.frames.at(-1).scale, "1");
  const saved = feedback.savedPass(sheet);
  assert.ok(opening.cancelled);
  assert.equal(saved.frames[1].translate, "0 -5px");
  assert.match(saved.frames[1].filter, /255 255 255/);
  assert.equal(saved.frames.at(-1).filter, "none");
  const linked = feedback.openDeal(sheet, element(10, 900, 180, 80));
  assert.equal(linked.frames[0].translate, "0px 12px");
  assert.equal(feedback.switchDancer(sheet).frames.at(-1).translate, "0 0");
  sheet.ownerDocument.defaultView.matchMedia = () => ({ matches: true });
  assert.equal(feedback.openDeal(sheet), undefined);
  assert.equal(feedback.savedPass(sheet), undefined);
  assert.equal(feedback.switchDancer(sheet), undefined);
});

test("filter and city changes only move visible results, without replaying on refresh", () => {
  const { context, motion, reduced } = fixture();
  context.window.innerHeight = 800;
  const card = (id, top) => ({ ...element(0, top, 140, 150), dataset: { publicDancerId: id } });
  let grid = [card("same", 0), card("before", 160), card("move", 320)];
  const container = { querySelectorAll: () => grid };
  const change = (city, filter) => motion.resultsChange(container, "dancers", city, filter, "");
  assert.equal(change("Vegas", "all"), undefined);
  const apply = change("Vegas", "working");
  grid = [card("same", 0), card("move", 160), card("new", 320), card("below", 900)];
  apply();
  assert.equal(grid[0].animations.length, 0);
  assert.equal(grid[1].animations[0].frames[0].translate, "0px 160px");
  assert.equal(grid[2].animations[0].frames[0].opacity, 0);
  assert.equal(grid[3].animations.length, 0);
  assert.equal(change("Vegas", "working"), undefined);
  const update = change("Miami", "working");
  grid = [card("Miami", 0)];
  update();
  assert.equal(grid[0].animations.length, 1);
  reduced.matches = true;
  assert.equal(change("Vegas", "all"), undefined);
  reduced.matches = false;
  assert.equal(change("Vegas", "all"), undefined);
});

function tvFixture() {
  const f = fixture(), { context } = f;
  const nodes = {}, requests = [];
  context.document.getElementById = id => nodes[id] ||= {
    ...element(), setAttribute(key, value) { this[key] = value; },
    removeAttribute(key) { delete this[key]; }, getAttribute(key) { return this[key]; }
  };
  Object.assign(context, {
    URLSearchParams, homeTvLaunchScope: "", homeTvLaunchRequest: 0, homeTvApprovedCount: null,
    homeTvFeeds: { publication() {} },
    selectedHomeTvVenueFilter: () => context.filter,
    fetch(url) {
      const { promise, resolve } = Promise.withResolvers();
      requests.push({ url, respond: n => resolve({ ok: true, json: async () => ({ ok: true, approvedVideoCount: n }) }) });
      return promise;
    }
  });
  const render = read("app/20-render.js");
  const start = render.indexOf("    async function renderHomeTvLaunch(");
  vm.runInContext(render.slice(start, render.indexOf("    function trackHomeTvFeedEvent(", start)), context);
  const scope = render.slice(render.indexOf("      const tvVenueFilter ="), render.indexOf('      document.querySelectorAll("[data-city-label]'));
  const select = (city, filter = null) => {
    Object.assign(context, { city, filter });
    vm.runInContext("{" + scope + "}", context);
  };
  const refresh = () => context.renderHomeTvLaunch(context.city, context.filter, true);
  const finish = async (n, index = requests.length - 1) => {
    requests[index].respond(n);
    await new Promise(resolve => setImmediate(resolve));
  };
  return { ...f, select, refresh, finish, nodes, requests };
}

test("the TV dock caps only the mobile total and glows on real increases, including above 99", async () => {
  const { select, refresh, finish, nodes, requests, reduced } = tvFixture();
  select("Las Vegas"); select("Las Vegas"); await refresh();
  assert.equal(requests.length, 1);
  const badge = nodes.homeTvMobileCount;
  assert.equal(badge.textContent, "...");
  await finish(99);
  assert.equal(badge.textContent, "99");
  assert.equal(badge.animations.length, 0);
  void refresh(); await finish(100);
  assert.equal(badge.textContent, "99+");
  assert.equal(nodes.homeTvDesktopCount.textContent, "100");
  assert.match(nodes.homeBottomTv["aria-label"], /Las Vegas.*100 videos$/);
  assert.match(badge.animations[0].frames[1].textShadow, /#fff/);
  void refresh(); await finish(101);
  assert.equal(badge.animations.length, 2);
  for (const count of [101, 1, null]) { void refresh(); await finish(count); }
  assert.equal(badge.textContent, "1");
  assert.match(nodes.homeBottomTv["aria-label"], /1 video$/);
  reduced.matches = true;
  void refresh(); await finish(22);
  assert.equal(badge.textContent, "22");
  assert.equal(badge.animations.length, 2);
});

test("TV count rejects stale city responses, retries unavailable totals and honors a club filter", async () => {
  const { select, refresh, finish, nodes, requests } = tvFixture();
  select("Las Vegas"); select("Miami");
  await finish(null);
  assert.equal(nodes.homeTvMobileCount.textContent, "—");
  assert.equal(nodes.homeTvLaunch["aria-busy"], "false");
  void refresh(); await finish(0);
  await finish(200, 0);
  assert.equal(nodes.homeTvMobileCount.textContent, "0");
  select("Miami", { id: "club", name: "Test Club" });
  assert.equal(requests.at(-1).url, "/api/public/tv/count?city=Miami&venue=club");
  await finish(4);
  assert.equal(nodes.homeTvMobileCount.textContent, "4");
  assert.match(nodes.homeBottomTv["aria-label"], /at Test Club.*4 videos/);
  assert.equal(nodes.homeTvMobileCount.animations.length, 0);
});

test("bell and badge move for a new unread ID even at the badge limit, never on initial sync or account switch", () => {
  const { motion } = fixture();
  const icon = element(), badge = element(), bell = { querySelector: () => icon };
  const notify = (items, account = "account") => motion.notifications(bell, account, items, badge);
  const items = Array.from({ length: 10 }, (_, i) => ({ id: String(i) }));
  notify(items);
  notify([...items].reverse());
  items[0].readAt = "today";
  notify(items);
  notify([{ id: "read", readAt: "today" }, ...items]);
  assert.equal(icon.animations.length, 0);
  notify([{ id: "new" }, ...items]);
  notify([{ id: "new" }, ...items]);
  notify([{ id: "different" }], "other");
  assert.equal(icon.animations.length, 1);
  assert.equal(badge.animations.length, 1);
  assert.equal(badge.animations[0].frames.at(-1).scale, "1");
});

test("motion preference is checked at interaction time and repeat notifications replace pending motion", () => {
  const f = fixture(), button = element();
  const bell = { querySelector: () => button };
  const notify = id => f.motion.notifications(bell, "guest", [{ id }]);
  notify("initial");
  notify("first");
  notify("second");
  assert.ok(button.animations[0].cancelled);
  assert.equal(button.animations[1].frames.at(-1).rotate, "0deg");
  f.reduced.matches = true;
  notify("reduced");
  f.motion.profile(button, element());
  f.motion.profile(button);
  f.motion.working("Vegas", 1);
  f.motion.working("Vegas", 2);
  f.paint();
  f.reduced.matches = false;
  f.context.document.hidden = true;
  notify("hidden");
  assert.equal(button.animations.length, 2);
  assert.equal(button.inert, false);
  assert.ok(f.targets.every(node => !node.animations.length));
});

test("CSS motion is opt-in, keeps the hero untouched and only fades ready portraits", () => {
  const motion = css.nodes.find(node => node.params === "(prefers-reduced-motion: no-preference)");
  const selectors = [];
  motion.walkRules(rule => selectors.push(rule.selector));
  const filters = motion.nodes.find(rule => rule.selectors?.includes("#results .dancer-directory-filter::before"));
  assert.ok(filters.selectors.includes("#homeClubFilters button[data-club-hours]::before"));
  assert.ok(filters.selectors.includes("#homeTvFeeds button[data-tv-mode]::before"));
  assert.match(filters.nodes.find(node => node.prop === "transition").value, /background-color 180ms ease/);
  for (const control of [".mobile-nav-selection-halo", ".free-entry-cta", ".home-tv-feed-deal-action",
    "#citySelectPanel", "#homeAdvancedFilters", "#distanceSelectDialog", "#venueSelectDialog"]) {
    assert.ok(selectors.some(selector => selector.includes(control)), control);
  }
  assert.ok(selectors.some(selector => selector.includes('img.home-dancer-grid-photo[data-image-state="ready"]')));
  assert.doesNotMatch(css.toString(), /hero|infinite|will-change/);
  css.walkDecls("transition", declaration => {
    if (declaration.value !== "none") assert.ok(declaration.parent.parent === motion || declaration.parent.parent.parent === motion);
  });
});
