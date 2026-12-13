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
  assert.equal(value(check, "color"), "var(--dancr-color-control-selected, #6d28ff)");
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

test("the entrance runs on the portrait, excluding loading placeholders and respecting reduced motion", () => {
  const entry = findRule(/\.profile-portrait-info > \.profile-portrait-copy$/);
  assert.equal(entry.parent.params, "(prefers-reduced-motion: no-preference)");
  assert.match(entry.selector, /#profileBackdrop\.show #profileModal/);
  assert.match(entry.selector, /\.public-profile-shell:not\(\[aria-busy="true"\]\)/);
  assert.doesNotMatch(entry.selector, /is-internal|data-public-profile-page/);
  const stages = value(entry, "animation").split(",").map(stage => stage.trim());
  assert.deepEqual(stages, [
    "profile-identity-in 210ms ease-out backwards",
    "profile-shift-in 210ms ease-out 80ms backwards",
    "profile-actions-in 210ms ease-out 170ms backwards",
  ]);
});

test("replacement controls and live metrics inherit the current stage without replaying it", () => {
  for (const [stage, selector] of [
    ["identity", /profile-portrait-person, \.profile-titlebar-person/],
    ["shift", /\.profile-portrait-copy > \.profile-shift-card$/],
    ["actions", /profile-tonight-deal.*profile-action-icon-control.*profile-activity-metrics.*profile-header-metrics/],
  ]) {
    const property = "--profile-" + stage + "-opacity";
    const registration = css.nodes.find(node => node.name === "property" && node.params === property);
    assert.equal(value(registration, "inherits"), "true");
    assert.equal(value(registration, "initial-value"), "1");
    const rule = rules.find(rule => selector.test(rule.selector) && rule.nodes.some(node => node.prop === "opacity"));
    assert.equal(value(rule, "opacity"), "var(" + property + ", 1)");
    assert.ok(!rule.nodes.some(node => node.prop === "animation"));
  }
});
