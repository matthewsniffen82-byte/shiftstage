import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import postcss from "postcss";

const [
  tokens,
  aesthetic,
  buttons,
  layout,
  liveShell,
  manifest,
  appIcon,
] =
  await Promise.all([
    readFile(
      new URL("../public/dancr-brand-tokens.v1.css", import.meta.url),
      "utf8",
    ),
    readFile(new URL("../public/dancr-aesthetic.v1.css", import.meta.url), "utf8"),
    readFile(
      new URL("../public/dancr-button-system.v1.css", import.meta.url),
      "utf8",
    ),
    readFile(new URL("../app/layout.tsx", import.meta.url), "utf8"),
    readFile(new URL("../outputs/index.html", import.meta.url), "utf8"),
    readFile(new URL("../public/manifest.webmanifest", import.meta.url), "utf8"),
    readFile(new URL("../public/mydancr-icon.svg", import.meta.url), "utf8"),
  ]);

const requiredTokens = new Map([
  ["--dancr-color-brand-primary", "#6d28ff"],
  ["--dancr-color-text-primary", "#fafafc"],
  ["--dancr-color-text-body", "#e8e8ed"],
  ["--dancr-color-background", "#000000"],
  ["--dancr-color-section-label", "#a688ff"],
  ["--dancr-color-surface-card", "#14141b"],
  ["--dancr-color-surface", "#191820"],
  ["--dancr-color-text-secondary", "#c4c4ce"],
  ["--dancr-color-text-muted", "#a1a1ad"],
  ["--dancr-color-text-disabled", "#777783"],
  ["--dancr-color-text-on-photo", "#ffffff"],
  ["--dancr-color-border", "#35313f"],
  ["--dancr-color-info", "#aaa6b5"],
  ["--dancr-color-verification", "#2563eb"],
  ["--dancr-color-verification-foreground", "#ffffff"],
  ["--dancr-color-verification-outline", "#1d4ed8"],
  ["--dancr-color-success", "#22c55e"],
  ["--dancr-color-live", "#22c55e"],
  ["--dancr-color-live-surface-emphasis", "#246b3e"],
  ["--dancr-color-featured", "#fbbf24"],
  ["--dancr-color-danger", "#fb7185"],
]);

const frozenNavigation = await readFile(
  new URL("../app/components/GlobalMobileBottomNav.tsx", import.meta.url),
  "utf8",
);

function relativeLuminance(hex) {
  const channels = hex
    .slice(1)
    .match(/.{2}/g)
    .map((channel) => Number.parseInt(channel, 16) / 255)
    .map((channel) =>
      channel <= 0.04045
        ? channel / 12.92
        : ((channel + 0.055) / 1.055) ** 2.4,
    );
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}

function contrastRatio(first, second) {
  const lighter = Math.max(relativeLuminance(first), relativeLuminance(second));
  const darker = Math.min(relativeLuminance(first), relativeLuminance(second));
  return (lighter + 0.05) / (darker + 0.05);
}

test("the exact production palette is centralized in one shared token file", () => {
  for (const [name, value] of requiredTokens) {
    assert.match(tokens, new RegExp(`${name}: ${value};`));
  }
});

test("legacy beam aliases resolve to the single Electric Violet accent", () => {
  assert.match(
    tokens,
    /--dancr-color-beam-violet: var\(--dancr-color-brand-primary\);/,
  );
  assert.match(
    tokens,
    /--dancr-color-beam-blue: var\(--dancr-color-beam-glow\);/,
  );
  assert.doesNotMatch(tokens, /#985fff|#346eff/);
});

test("location pins use the brand violet without lavender icons, indigo glows or plum surfaces", () => {
  assert.match(tokens, /--dancr-color-icon-location: var\(--dancr-color-brand-primary\);/);
  assert.match(tokens, /--dancr-color-icon-accent-active: #f5f3f7;/);
  assert.match(tokens, /--dancr-color-brand-glow: #6d28ff;/);
  assert.match(tokens, /--dancr-color-brand-primary-soft: var\(--dancr-color-surface\);/);
  assert.match(tokens, /--dancr-color-info-surface-glass: var\(--dancr-color-surface-translucent\);/);
  assert.doesNotMatch(tokens, /#b69aef|#a78bfa|#c4b5fd|#312e81|rgba\(182, 154, 239|rgba\(49, 46, 129/);
});

test("brand text and status combinations meet normal-text contrast", () => {
  const combinations = [
    ["#fafafc", "#6d28ff"],
    ["#fafafc", "#000000"],
    ["#a688ff", "#000000"],
    ["#a688ff", "#14141b"],
    ["#e8e8ed", "#191820"],
    ["#c4c4ce", "#191820"],
    ["#a1a1ad", "#191820"],
    ["#a1a1ad", "#000000"],
    ["#fafafc", "#246b3e"],
    ["#ffffff", "#2563eb"],
    ["#22c55e", "#191820"],
    ["#fbbf24", "#191820"],
    ["#fb7185", "#191820"],
  ];

  for (const [foreground, background] of combinations) {
    assert.ok(
      contrastRatio(foreground, background) >= 4.5,
      `${foreground} on ${background} must meet WCAG AA contrast`,
    );
  }
});

test("browser chrome uses true black and installed logo artwork is preserved", () => {
  assert.match(layout, /themeColor: "#000000"/);
  assert.match(liveShell, /<meta name="theme-color" content="#000000">/);
  assert.match(manifest, /"background_color": "#000000"/);
  assert.match(manifest, /"theme_color": "#000000"/);
  assert.match(appIcon, /fill="#050507"/);
  assert.match(appIcon, /stroke="#6D28FF"/);
  assert.match(appIcon, /fill="#F8FAFC"/);
});

test("Next pages and the live shell load tokens before shared component styling", () => {
  const tokenImport = layout.indexOf('import "../public/dancr-brand-tokens.v1.css";');
  const buttonImport = layout.indexOf('import "../public/dancr-button-system.v1.css";');
  const aestheticImport = layout.indexOf('import "../public/dancr-aesthetic.v1.css";');

  assert.ok(tokenImport >= 0);
  assert.ok(tokenImport < buttonImport);
  assert.ok(buttonImport < aestheticImport);

  const tokenLink = liveShell.indexOf(
    '<link href="/dancr-brand-tokens.v1.css?v=13" rel="stylesheet">',
  );
  const buttonLink = liveShell.indexOf(
    '<link href="/dancr-button-system.v1.css" rel="stylesheet">',
  );
  const aestheticLink = liveShell.search(
    /<link href="\/outputs\/dancr-aesthetic\.css" rel="stylesheet">/,
  );

  assert.ok(tokenLink >= 0);
  assert.ok(tokenLink < buttonLink);
  assert.ok(buttonLink < aestheticLink);
});

test("interactive, informational, live, success, featured, and danger states consume semantic tokens", () => {
  assert.match(buttons, /var\(--dancr-color-brand-primary\)/);
  assert.match(buttons, /var\(--dancr-color-success\)/);
  assert.match(buttons, /var\(--dancr-color-featured\)/);
  assert.match(buttons, /var\(--dancr-color-danger\)/);
  assert.match(aesthetic, /var\(--dancr-color-info\)/);
  assert.match(aesthetic, /var\(--dancr-color-success\)/);
  assert.match(aesthetic, /var\(--dancr-color-live\)/);
  assert.match(aesthetic, /var\(--dancr-color-featured\)/);
  assert.match(aesthetic, /var\(--dancr-color-danger\)/);
});

test("the shared palette does not target the frozen navigation systems", () => {
  for (const source of [tokens, aesthetic]) {
    assert.doesNotMatch(
      source,
      /global-mobile-bottom-nav|#discoveryTabs|home-bottom-tv|home-nav-/,
    );
  }
  assert.doesNotMatch(
    frozenNavigation,
    /--dancr-color-|var\(--dancr-color-/,
  );
});

function assertInsetFocus(rule, color, important = false) {
  assert.ok(rule, "expected a field focus rule");
  for (const [prop, value] of Object.entries({
    "border-color": color,
    outline: "2px solid " + color,
    "outline-offset": "-2px",
    "box-shadow": "none",
  })) {
    const declaration = rule.nodes.find(node => node.prop === prop);
    assert.equal(declaration?.value, value, prop);
    assert.equal(Boolean(declaration.important), important, prop);
  }
}

test("text fields and custom pickers share an inset focus border above general keyboard styles", () => {
  assert.match(
    aesthetic,
    /border-color: var\(--dancr-color-border\) !important;[\s\S]*?box-shadow: none !important;/,
  );
  const layer = postcss.parse(aesthetic).nodes.find(node => node.params === "dancr-actions.fields");
  const focus = layer.nodes.find(rule => rule.selector?.includes("):focus,"));
  assertInsetFocus(focus, "var(--dancr-field-focus, var(--dancr-color-brand-primary))", true);
  for (const field of [
    "input:not(", "select", "textarea", '[role="combobox"]', "#citySelectButton",
    "#distanceSelectButton", "#venueSelectButton", ".dancer-results-club):focus-within",
  ]) {
    assert.ok(focus.selector.includes(field), field);
  }
  for (const type of ["checkbox", "radio", "range", "file", "submit"]) {
    assert.ok(focus.selector.includes('[type="' + type + '"]'), type);
  }
  const invalid = layer.nodes.find(rule => rule.selector?.includes('[aria-invalid="true"]'));
  assert.match(invalid.selector, /:user-invalid/);
  assert.equal(
    invalid.nodes.find(node => node.prop === "--dancr-field-focus")?.value,
    "var(--dancr-field-error, var(--dash-error, var(--dancr-color-danger)))",
  );
  assert.match(
    liveShell,
    /<link href="\/outputs\/dancr-aesthetic\.css" rel="stylesheet">/,
  );
});

test("VIP keeps champagne focus and invalid fields retain their local error colors", async () => {
  const vip = await readFile(new URL("../app/vip/vip-appearance.css", import.meta.url), "utf8");
  const auth = await readFile(new URL("../public/dancr-auth.v1.css", import.meta.url), "utf8");
  const entry = await readFile(new URL("../app/deals/transportation/[dealId]/transportation.css", import.meta.url), "utf8");
  assert.match(vip, /\.vip-dashboard-shell \{[^}]*--vip-champagne: #d8ba7a;[^}]*--dancr-field-focus: var\(--vip-champagne\)/);
  assert.match(auth, /#venueRequestStateButton\[aria-invalid="true"\] \{[^}]*--dancr-field-error: #fca5a5/);
  assert.match(entry, /input\[aria-invalid=true\] \{[^}]*--dancr-field-error: #e998a5/);
});

test("standalone email confirmation and private access fields match the shared focus style", async () => {
  for (const path of ["../app/auth/callback/route.ts", "../src/lib/security/site-lock-page.ts"]) {
    const source = await readFile(new URL(path, import.meta.url), "utf8");
    const rules = postcss.parse(source.match(/<style[^>]*>([\s\S]*?)<\/style>/)[1]).nodes;
    assertInsetFocus(rules.find(rule => rule.selector?.endsWith("input:focus")), "#6d28ff");
    const invalid = rules.find(rule => rule.selector?.includes(":user-invalid"));
    assert.equal(invalid.nodes.find(node => node.prop === "outline-color")?.value, "#fb7185");
  }
});

test("live-shell dancer schedule venue and date controls share one compact field height", () => {
  assert.match(
    aesthetic,
    /\.dancer-schedule-control \{[\s\S]*?height: 44px !important;[\s\S]*?min-height: 44px !important;[\s\S]*?max-height: 44px !important;/,
  );
  assert.match(liveShell, /class="dancer-schedule-control" id="shiftClub"/);
  assert.match(liveShell, /class="dancer-schedule-control" id="shiftDate" type="date"/);
});

test("brand emphasis is crisp on stateful and keyboard-focused UI", () => {
  assert.match(
    buttons,
    /button\[type="submit"\][\s\S]*?var\(--dancr-shadow-brand-control\)/,
  );
  assert.match(tokens, /--dancr-shadow-beam-active:[\s\S]*?--dancr-shadow-beam-card:/);
  assert.match(
    aesthetic,
    /#profileBackdrop \.gallery \.thumb\.active \{[\s\S]*?border-color: var\(--dancr-color-text-secondary\) !important;[\s\S]*?0 0 0 1px var\(--dancr-color-white-medium\) !important;/,
  );
  assert.match(aesthetic, /\.public-profile-shell \.profile-media-grid-item[\s\S]*?:focus-visible \{[\s\S]*?var\(--dancr-color-beam-violet\)/);
  assert.doesNotMatch(
    aesthetic,
    /\.home-filter-toggle\[aria-expanded="true"\][\s\S]{0,500}var\(--dancr-shadow-beam-active\)/,
  );
  assert.doesNotMatch(
    aesthetic,
    /\.(?:home-dancer-grid-card|home-venue-discovery-slide):has\(:focus-visible\)/,
  );
  assert.doesNotMatch(
    aesthetic,
    /\.tv-verified-mark[\s\S]{0,500}var\(--dancr-shadow-beam-active\)/,
  );
});
