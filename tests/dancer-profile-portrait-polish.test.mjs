import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import postcss from "postcss";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const css = postcss.parse(read("public/dancer-profile-details.css"));
const rules = [];
css.walkRules(rule => { rules.push(rule); });

function findRule(pattern) {
  const rule = rules.find(rule => pattern.test(rule.selector));
  assert.ok(rule, "Missing profile rule for " + pattern);
  return rule;
}

function value(rule, property) {
  const declaration = rule.nodes.find(node => node.prop === property);
  assert.ok(declaration, "Missing " + property + " on " + rule.selector);
  return declaration.value;
}

test("Going keeps both the calendar and saved check icon-only between confirmations", () => {
  const shell = read("src/live-shell/app/07-shift-window-for-date.js") +
    read("src/live-shell/app/12-sync-profile-photo-viewer-window.js");
  const helpers = ["actionIconMarkup", "actionButtonLabel", "profileActionButtonMarkup", "liveProfileGoingActionsMarkup"]
    .map(name => shell.match(new RegExp("function " + name + "\\([\\s\\S]*?\\n    }"))[0]);
  const saved = {};
  const render = vm.runInNewContext(helpers.join("\n") + "\nliveProfileGoingActionsMarkup", {
    goingTonightSavedByProfile: saved, escapeHtml: text => text,
  });
  const shift = { name: "Demo", shiftId: "1", scheduled: true };
  assert.match(render(shift), /aria-pressed="false".*data-action-icon="calendar".*<span>I'm Going<\/span>/);
  saved.Demo = true;
  assert.match(render(shift), /aria-pressed="true".*data-action-icon="check".*<span>Going<\/span>/);
  assert.doesNotMatch(render({ name: "Demo" }), /aria-pressed/);

  const direct = read("app/dancers/[slug]/DancerProfileActions.tsx");
  assert.match(direct, /isGoing \? "check" : "calendar"[\s\S]*?isGoing \? "Going" : "I’m Going"/);
  const caption = findRule(/\.profile-action-icon-control:not\(\[data-internal-table-request\]\) \.profile-action-main > span:last-child$/);
  assert.equal(value(caption, "clip-path"), "inset(50%)");
  assert.equal(value(caption, "overflow"), "hidden");
  assert.ok(!rules.some(rule => /(?:#goingBtn|\.profile-action-going).*\.profile-action-main > span:last-child/.test(rule.selector)));
  const check = findRule(/:is\(#goingBtn, \.profile-action-going\)\[aria-pressed="true"\]/);
  assert.match(value(check, "color"), /--dancr-color-live/);
  assert.equal(value(check, "--dancr-circle-icon-filter"), "none");
});

test("the portrait menu shares the circular controls and emphasis stays on metric values", () => {
  const menu = findRule(/\.profile-options\[data-compact-menu\] > summary$/);
  assert.equal(menu.parent.params, "dancr-palette.menu-controls");
  assert.equal(value(menu, "background"), "var(--dancr-circle-background)");
  assert.equal(value(menu, "border-radius"), "50%");
  const counts = findRule(/\[data-profile-metric\] dd$/);
  assert.equal(value(counts, "font-size"), "18px");
  assert.equal(value(counts, "font-weight"), "800");
  assert.equal(value(findRule(/\[data-profile-metric\] dt$/), "font-weight"), "400");
});

test("both portrait entrances respect reduced motion and finish within 400 ms", () => {
  const entry = rules.find(rule => rule.nodes.some(node => node.prop === "animation" && node.value.startsWith("profile-details-in ")));
  assert.equal(entry.parent.params, "(prefers-reduced-motion: no-preference)");
  assert.match(entry.selector, /#profileBackdrop\.show #profileModal/);
  assert.match(entry.selector, /\.public-profile-shell\[data-public-profile-page\]/);
  assert.match(entry.selector, /profile-portrait-person, \.profile-titlebar-person/);
  const duration = Number(value(entry, "animation").match(/(\d+)ms/)[1]);
  const delays = rules.flatMap(rule => rule.nodes.filter(node => node.prop === "--profile-detail-delay"));
  const [shift, actions] = delays.map(node => parseInt(node.value, 10));
  assert.match(delays[0].parent.selector, /profile-shift-card/);
  assert.match(delays[1].parent.selector, /profile-action-icon-control.*profile-activity-metrics.*profile-header-metrics/);
  assert.ok(shift > 0 && actions > shift && actions + duration <= 400);
});
