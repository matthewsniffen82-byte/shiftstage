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
  assert.deepEqual(exit.frames, opening.frames.slice().reverse());
  assert.ok(backdrop.inert && backdrop.classes.has("is-returning"));
  motion.profile(backdrop, card);
  assert.ok(exit.cancelled);
  assert.equal(backdrop.inert, false);
  motion.profile(backdrop);
  exit.oncancel();
  assert.ok(backdrop.inert);
  backdrop.animations.at(-1).onfinish();
  assert.equal(backdrop.inert, false);
  assert.equal(backdrop.classes.size, 0);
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

test("bell moves for a new unread ID even at the badge limit, never on initial sync or account switch", () => {
  const { motion } = fixture();
  const icon = element(), bell = { querySelector: () => icon };
  const items = Array.from({ length: 10 }, (_, i) => ({ id: String(i) }));
  motion.notifications(bell, "account", items);
  motion.notifications(bell, "account", [...items].reverse());
  items[0].readAt = "today";
  motion.notifications(bell, "account", items);
  motion.notifications(bell, "account", [{ id: "read", readAt: "today" }, ...items]);
  assert.equal(icon.animations.length, 0);
  motion.notifications(bell, "account", [{ id: "new" }, ...items]);
  motion.notifications(bell, "account", [{ id: "new" }, ...items]);
  motion.notifications(bell, "other", [{ id: "different" }]);
  assert.equal(icon.animations.length, 1);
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
  for (const control of [".dancer-directory-filter", ".mobile-nav-selection-halo", ".free-entry-cta", ".home-tv-feed-deal-action",
    "#citySelectPanel", "#homeAdvancedFilters", "#distanceSelectDialog", "#venueSelectDialog"]) {
    assert.ok(selectors.some(selector => selector.includes(control)), control);
  }
  assert.ok(selectors.some(selector => selector.includes('img.home-dancer-grid-photo[data-image-state="ready"]')));
  assert.doesNotMatch(css.toString(), /hero|infinite|will-change/);
  css.walkDecls("transition", declaration => {
    if (declaration.value !== "none") assert.ok(declaration.parent.parent === motion || declaration.parent.parent.parent === motion);
  });
});
