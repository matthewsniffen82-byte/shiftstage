import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import postcss from "postcss";

const root = postcss.parse(readFileSync(new URL("../app/dashboard/dancer-results.css", import.meta.url), "utf8"));
const prefix = "body.dancr-button-system #dancer-dashboard .dancer-analytics-toolbar";
const compact = "body.dancr-button-system main#dancer-dashboard.dashboard-shell.dashboard-shell-dancer #dancer-performance ";
function values(selector) {
  const result = {};
  root.walkRules(selector, rule => {
    rule.walkDecls(decl => { result[decl.prop] = decl.value; });
  });
  return result;
}

test("Results sticks flush below the measured nav with safe-area and banner clearance", () => {
  const toolbar = values(prefix);
  assert.equal(toolbar.position, "sticky");
  assert.equal(toolbar["--dancer-results-sticky-gap"], "0px");
  assert.equal(toolbar.top, "calc(max(var(--mydancr-preview-banner-offset, 0px), var(--mydancr-demo-banner-height, 0px), env(safe-area-inset-top, 0px)) + var(--dancer-dashboard-nav-height, 94px) + var(--dancer-results-sticky-gap))");
  assert.equal(toolbar["z-index"], "30");
});

test("the toolbar has no opaque strip above its rounded border", () => {
  assert.deepEqual(values(prefix + "::before"), {});
});

test("the results summary shares the report card surface and groups its lines without extra margins", () => {
  const styles = postcss.parse(readFileSync(new URL("../app/dashboard/dancer-dashboard-refinements.css", import.meta.url), "utf8"));
  const rules = [];
  styles.walkRules("#dancer-dashboard #dancer-performance .dancer-analytics", rule => rules.push(...rule.nodes));
  const card = rules.find(rule => rule.selector?.includes(".dancer-results-summary") && rule.selector.includes(".dancer-analytics-audience"));
  const value = (rule, prop) => rule.nodes.find(node => node.prop === prop)?.value;
  assert.equal(value(card, "background"), "var(--dash-card) var(--android-card, none)");
  assert.equal(value(card, "padding"), "var(--dash-pad)");
  assert.equal(value(card, "border-radius"), "var(--dash-radius)");
  const summary = rules.find(rule => rule.selector === "& > .dancer-results-summary");
  assert.equal(value(summary, "gap"), "6px");
  assert.equal(value(summary.nodes.find(node => node.selector === "& > .dancer-results-note"), "margin"), "0");
});

test("tightening the gap preserves the control dimensions and navigation-aligned toolbar width", () => {
  const toolbar = { ...values(prefix), ...values(compact + ".dancer-analytics-toolbar") };
  assert.equal(toolbar.width, "100%");
  assert.equal(toolbar.margin, "0");
  assert.equal(toolbar["margin-inline"], undefined);
  assert.equal(toolbar.gap, "8px");
  const periodPrefix = compact.replace("#dancer-performance ", "") + ".dancer-analytics-toolbar > .dancer-analytics-period";
  assert.equal(values(periodPrefix + " > button")["min-height"], "44px");
  assert.deepEqual(values(compact + ".dancer-analytics-toolbar > .dancer-analytics-period > button"), {});
  assert.equal(values(compact + ".dancer-results-club select")["min-height"], "44px");
});
