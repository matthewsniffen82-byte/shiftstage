import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import postcss from "postcss";
import sharp from "sharp";
import { mountDashboardDisplay } from "../src/lib/dancr/venue-guest-display.ts";

const read = file => readFileSync(new URL("../" + file, import.meta.url), "utf8");
const sheet = postcss.parse(read("app/components/dashboard-android.css"));

test("dashboard correction follows actual dimming and is removed when leaving the dashboard", () => {
  const attributes = new Set();
  const doc = new EventTarget();
  let device = ".desktop", pixel = [255, 255, 255, 255];
  doc.documentElement = {
    ownerDocument: doc,
    matches: selector => selector.includes(device),
    hasAttribute: name => attributes.has(name),
    toggleAttribute: (name, on) => on ? attributes.add(name) : attributes.delete(name),
    removeAttribute: name => attributes.delete(name),
  };
  assert.equal(mountDashboardDisplay(doc), undefined);
  const probe = { complete: true, naturalWidth: 1 };
  const paint = {
    clearRect() {}, drawImage(image) { assert.equal(image, probe); },
    getImageData() { return { data: pixel }; },
  };
  doc.createElement = tag => tag === "canvas" ? { getContext: () => paint } : probe;
  for (device of [".is-android", ".is-samsung-browser"]) {
    const stop = mountDashboardDisplay(doc);
    assert.match(decodeURIComponent(probe.src), /^data:image\/svg\+xml,.*fill="white"/);
    probe.onload();
    assert.equal(attributes.size, 0);
    for (const [value, alpha, dimmed] of [[0, 0, false], [178, 255, true], [255, 255, false], [127, 255, true]]) {
      pixel = [value, value, value, alpha];
      doc.dispatchEvent(new Event("visibilitychange"));
      assert.equal(attributes.has("data-android-dimmed"), dimmed);
    }
    stop();
    assert.equal(attributes.size, 0);
    assert.equal(probe.onload, null);
    doc.dispatchEvent(new Event("visibilitychange"));
    assert.equal(attributes.size, 0);
    pixel = [255, 255, 255, 255];
  }
  paint.getImageData = () => { throw new Error("Canvas unavailable"); };
  const stop = mountDashboardDisplay(doc);
  probe.onload();
  assert.equal(attributes.size, 0);
  stop();
});

test("compensated tiles reproduce the standard dashboard colors after background dimming", async () => {
  const palette = new Map();
  postcss.parse(read("app/components/dashboard-tokens.css") + read("public/dancr-brand-tokens.v1.css"))
    .walkDecls(/^--/, declaration => palette.set(declaration.prop, declaration.value));
  const tokens = {
    base: "--dancr-color-background", card: "--dash-card", raised: "--dash-raised", count: "--dash-hover",
    field: "--dash-field", button: "--dash-button", control: "--dancr-color-control-secondary",
    dialog: "--dancr-color-surface-card", brand: "--dancr-color-brand-primary",
  };
  const tiles = new Map();
  sheet.walkDecls(/^--android-/, declaration => tiles.set(declaration.prop, declaration.value));
  for (const [name, token] of Object.entries(tokens)) {
    const encoded = tiles.get("--android-" + name).match(/base64,([^"]+)/)[1];
    const pixel = await sharp(Buffer.from(encoded, "base64")).raw().toBuffer();
    assert.equal(pixel.length, 3);
    const rgb = pixel.map(channel => name === "brand" ? channel : channel / 2);
    assert.equal("#" + rgb.toString("hex"), palette.get(token), name);
  }
  assert.match(sheet.toString(), /background: var\(--android-brand\)[^}]*brightness\(2\)/);
});

test("Help & Messages restores the secondary fill on dimmed dashboards without filtering the label or badge", () => {
  const help = read("app/components/DashboardHelp.tsx");
  assert.match(help, /<button[^>]*data-dancr-action="secondary"[^>]*styles\.compactLauncher[^>]*aria-label=\{unreadCount/);
  const css = postcss.parse(read("app/components/dashboard-help.module.css"));
  const media = css.nodes.find(node => node.name === "media" && node.params === "screen and (forced-colors: none)");
  const layer = media.nodes.find(node => node.name === "layer" && node.params === "dancr-actions");
  const selector = ":global(html[data-android-dimmed] body.dancr-button-system) .compactLauncher";
  const overrides = suffix => Object.fromEntries(layer.nodes.find(rule => rule.selector === selector + suffix)
    .nodes.filter(decl => decl.important).map(decl => [decl.prop, decl.value]));
  assert.deepEqual(overrides(""), { "background-image": "var(--android-control)", "border-color": "transparent" });
  assert.equal(overrides("::before").content, "none");
});

test("Tonight restores all three guest panels, active controls and contrasting counts", () => {
  const faces = new Map();
  sheet.walkDecls("background-image", decl => {
    const selectors = faces.get(decl.value) || [];
    selectors.push(decl.parent.selector);
    faces.set(decl.value, selectors);
  });
  const cards = faces.get("var(--android-card)").join(" ");
  for (const name of ["venue-guest-tab-panel", "venue-guest-scroll", "venue-vip-tabs", "venue-guest-count", "venue-vip-count"]) {
    assert.ok(cards.includes("." + name), name);
  }
  const primary = [];
  sheet.walkDecls("background", decl => {
    if (decl.value === "var(--android-brand)" && decl.parent.selector === "&::before") primary.push(decl.parent.parent.selector);
  });
  for (const selector of ['.venue-search-form button[type="submit"]', '.venue-vip-tabs button[aria-selected="true"]',
    ':is(.venue-guest-filters, .venue-vip-request-filters) button[aria-pressed="true"]']) {
    assert.ok(primary.some(rule => rule.includes(selector)), selector);
  }
  assert.match(faces.get("var(--android-control)").join(" "), /venue-guest-filters button\[aria-pressed="false"\]::before/);
});

test("all dashboard routes share the Android layer without changing native high contrast or media layout", () => {
  assert.match(read("app/layout.tsx"), /<DashboardAndroidPaint \/>/);
  assert.match(read("app/components/dashboard-surfaces.css"), /@import "\.\/dashboard-android.css"/);
  assert.equal(sheet.nodes.find(node => node.name === "media").params, "screen and (forced-colors: none)");
  sheet.walkRules(rule => {
    if (rule.selector.startsWith("&")) return;
    assert.match(rule.selector, /^html\[data-android-dimmed\]/);
    if (rule.selector.includes("img")) assert.ok(rule.nodes.every(node => node.prop === "filter"));
  });
  const css = sheet.toString();
  for (const name of ["customer-workspace-nav", "dancer-dashboard-nav", "venue-workspace-tabs",
    "vip-dashboard-nav", "admin-workspace-nav", "ir-staff", "pickup-inbox", "venue-page-preview",
    "venue-roster-filters", "venue-tab-count", "venue-roster-controls"]) assert.ok(css.includes("." + name), name);
});
