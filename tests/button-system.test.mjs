import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import postcss from "postcss";

const [buttonCss, aestheticCss, layoutSource, liveSource, dealCardSource, brandTokens, profileCss, internalGuestCss] = await Promise.all([
  readFile(new URL("../public/dancr-button-system.v1.css", import.meta.url), "utf8"),
  readFile(new URL("../public/dancr-aesthetic.v1.css", import.meta.url), "utf8"),
  readFile(new URL("../app/layout.tsx", import.meta.url), "utf8"),
  readFile(new URL("../outputs/index.html", import.meta.url), "utf8"),
  readFile(new URL("../app/components/ClubDealCard.tsx", import.meta.url), "utf8"),
  readFile(new URL("../public/dancr-brand-tokens.v1.css", import.meta.url), "utf8"),
  readFile(new URL("../public/dancer-profile-layout.css", import.meta.url), "utf8"),
  readFile(new URL("../app/internal/internal-guest.css", import.meta.url), "utf8"),
]);

const actions = postcss.parse(buttonCss).nodes.find(node => node.name === "layer" && node.params === "dancr-actions")
  .nodes.find(node => node.selector === "body.dancr-button-system")
  .nodes.find(node => node.name === "media" && node.params === "screen");
const standard = actions.nodes.find(node => node.selector?.includes("[data-dancr-action]"));
const variant = selector => standard.nodes.find(node => node.selector?.includes(selector));
const properties = rule => Object.fromEntries(rule.nodes.filter(node => node.type === "decl").map(node => [node.prop, node.value]));

test("the live shell and every Next page load one shared production button system", () => {
  assert.match(
    layoutSource,
    /import "\.\.\/public\/dancr-button-system\.v1\.css";/,
  );
  assert.match(
    layoutSource,
    /<body className="dancr-button-system"(?: suppressHydrationWarning)?>/,
  );
  assert.match(
    liveSource,
    /<link href="\/dancr-button-system\.v1\.css" rel="stylesheet">/,
  );
  assert.match(liveSource, /<body class="dancr-button-system">/);
});

test("standard actions outrank legacy dashboard and shell paint without replacing the palette", async () => {
  for (const file of ["app/components/dashboard-tokens.css", "public/dancr-typography.v1.css"]) {
    const css = await readFile(new URL("../" + file, import.meta.url), "utf8");
    assert.equal(postcss.parse(css).nodes.find(node => node.name === "layer").params, "dancr-actions");
  }
  assert.match(buttonCss, /--dancr-action-radius: 12px/);
  const base = properties(standard);
  assert.equal(base["--action-height"], "44px");
  assert.equal(base["--action-fill"], "var(--dancr-action-glass, rgba(48, 48, 56, .58))");
  assert.match(base["--action-edge"], /--dancr-action-outline/);
  assert.match(base.font, /^600 /);
  assert.match(base.background, /linear-gradient\(var\(--action-fill\), var\(--action-fill\)\)/);
  const primary = variant('[data-dancr-action="primary"]');
  assert.equal(properties(primary)["--action-height"], "48px");
  assert.equal(properties(primary)["--action-fill"], "var(--dancr-color-brand-primary)");
  assert.match(primary.selector, /\.nfc-primary/);
  assert.match(standard.selector, /\.dancer-setup-media-actions > button/);
  assert.match(standard.selector, /\.dancer-setup-edit/);
  assert.doesNotMatch(primary.selector, /\.dancer-setup-(?:edit|replace-photo|media-actions)/);
  const tertiary = variant('[data-dancr-action="tertiary"]');
  assert.match(tertiary.selector, /\.dancr-home-back, \.dancer-setup-view-all/);
  assert.equal(properties(tertiary)["--action-fill"], "transparent");
  assert.equal(properties(variant(".dancer-setup-remove-photo"))["--action-ink"], "var(--dancr-color-danger)");
});

test("Share keeps the round Follow and Calendar styling even when marked secondary", async () => {
  assert.match(liveSource, /action-btn secondary profile-share-action profile-action-icon-control/);
  const direct = await readFile(new URL("../app/dancers/[slug]/ProfileNavigationActions.tsx", import.meta.url), "utf8");
  assert.match(direct, /profile-action-icon-control profile-share-trigger/);
  assert.match(standard.selector, /\):not\(:where\([\s\S]*?\.profile-action-icon-control\b/);
  const details = postcss.parse(await readFile(new URL("../public/dancer-profile-details.css", import.meta.url), "utf8"));
  const rail = ".profile-actions-compact .profile-action-icon-control:not([data-internal-table-request])";
  let size;
  details.walkRules(rule => {
    if (rule.selector.endsWith(rail) && properties(rule).width) size = properties(rule);
  });
  assert.equal(size.width, "44px");
  assert.equal(size.height, size.width);
  assert.equal(size["border-radius"], "50%");
  const shared = postcss.parse(await readFile(new URL("../public/dancr-ui-consistency.v1.css", import.meta.url), "utf8"));
  const circles = shared.nodes.find(node => node.params === "dancr-palette.circle-controls");
  const face = circles.nodes.find(node => node.selector?.includes(rail) && properties(node).background);
  assert.equal(properties(face).background, "var(--dancr-circle-background)");
});

test("disabled, loading and pressed states keep the same tap target and respect reduced motion", () => {
  const disabled = properties(variant("&:is(:disabled"));
  assert.equal(disabled["--action-fill"], "var(--dancr-color-surface-card)");
  assert.equal(disabled["--action-ink"], "var(--dancr-color-text-disabled)");
  assert.equal(disabled.opacity, "1");
  const motion = standard.nodes.filter(node => node.name === "media" && node.params.includes("no-preference"));
  assert.ok(motion.some(node => node.toString().includes(':active:not(:disabled, [aria-disabled="true"], [aria-busy="true"])')));
  const busy = motion.find(node => node.params.includes("forced-colors: none")).nodes[0];
  assert.match(busy.selector, /aria-busy="true".*:not\(\.mydancr-refresh-button\)/);
  const spinner = properties(busy.nodes.find(node => node.selector === "&::after"));
  assert.equal(spinner.position, "absolute");
  assert.equal(spinner.width, "var(--dancr-spinner-compact)");
  assert.equal(spinner.height, spinner.width);
  assert.equal(properties(actions.nodes.find(node => node.selector?.includes(".dancer-nfc-refresh.has-label:not"))).width, "144px");
});

test("Free Entry and Request share profile sizing while club colors and compact card targets are independent", () => {
  const profile = actions.nodes.find(node => node.selector?.includes(".club-deal-profile-action"));
  assert.match(profile.selector, /\.profile-media-entry/);
  assert.match(profile.selector, /\[data-internal-table-request\]/);
  assert.equal(properties(profile)["min-height"], "48px");
  assert.equal(properties(profile)["border-radius"], "var(--dancr-action-radius)");
  const roster = actions.nodes.find(node => node.selector?.endsWith("button.ir-table-request"));
  assert.equal(properties(roster)["min-height"], "44px");
  for (const rule of [profile, roster]) {
    assert.doesNotMatch(rule.toString(), /\b(?:background|color|filter|opacity):/);
  }
  const send = properties(variant('.ir-guest .ir-consent-actions > button[type="submit"]'));
  assert.match(send["--action-fill"], /--venue-guest-accent/);
  assert.match(send["--action-ink"], /--venue-guest-on-accent/);
});

test("the shared system covers native buttons and link-based actions without changing handlers", () => {
  assert.match(
    buttonCss,
    /\.dancr-button-system :where\(\s*button,[\s\S]*?input\[type="submit"\],[\s\S]*?\[role="button"\],[\s\S]*?a\[class\*="button"\],[\s\S]*?\.nav-links a/,
  );
  assert.match(buttonCss, /touch-action: manipulation/);
  assert.match(buttonCss, /-webkit-tap-highlight-color: transparent/);
  assert.match(
    buttonCss,
    /button:not\(\[aria-label\]\):not\(\.tv-strip-card\)[\s\S]*?min-height: 44px/,
  );
  assert.doesNotMatch(buttonCss, /pointer-events:\s*none/);
});

test("primary, selected, destructive, utility, disabled, and keyboard states remain distinct", () => {
  assert.match(
    buttonCss,
    /button\[type="submit"\][\s\S]*?\.primary-action,[\s\S]*?\[class\*="approve-btn"\][\s\S]*?linear-gradient/,
  );
  assert.match(
    buttonCss,
    /:is\(\.active, \[aria-pressed="true"\], \[aria-selected="true"\]\)/,
  );
  assert.match(
    buttonCss,
    /\.danger-action,[\s\S]*?\.photo-delete-button,[\s\S]*?\.reject,[\s\S]*?--dancr-color-danger/,
  );
  assert.match(
    buttonCss,
    /button\[class\*="close"\][\s\S]*?button\[aria-label\*="password" i\][\s\S]*?min-height: 40px[\s\S]*?border-radius: 999px/,
  );
  assert.match(
    buttonCss,
    /:focus-visible[\s\S]*?outline: 2px solid var\(--dancr-color-beam-violet\)/,
  );
  assert.match(buttonCss, /:disabled,[\s\S]*?cursor: not-allowed/);
  assert.match(buttonCss, /@media \(prefers-reduced-motion: reduce\)/);
});

test("venue-card Free Entry actions use the shared violet glow and retain availability and focus", () => {
  assert.match(
    liveSource,
    /venue\?\.id && venue\.activeDeal\?\.id[\s\S]*?home-card-qr-rail-action home-venue-discovery-rail-qr is-available[\s\S]*?data-club-deal-cta[\s\S]*?data-feed-venue-qr[\s\S]*?freeEntryButtonLabel\(\)/,
  );
  assert.match(
    aestheticCss,
    /\.free-entry-cta:not\(\.is-unavailable\) \{[^}]*var\(--dancr-color-brand-primary\)[^}]*box-shadow: var\(--dancr-shadow-brand-control\) !important;/,
  );
  assert.match(
    aestheticCss,
    /\.free-entry-cta:not\(:disabled\):not\(\.is-unavailable\):is\(:hover, :focus-visible\) \{[^}]*filter: brightness\(1\.08\)/,
  );
  assert.match(
    liveSource,
    /home-venue-discovery-rail-qr is-unavailable[^>]*data-club-deal-state="unavailable"/,
  );
  assert.match(
    aestheticCss,
    /\.free-entry-cta:focus-visible \{[^}]*outline: 2px solid #c4b5fd/,
  );
});

test("public offers and Internal requests share the dancer profile's primary shadow setting", () => {
  assert.match(
    liveSource,
    /home-tv-feed-deal-action is-available[\s\S]*?deal\.dataset\.clubDealCta = encodeDealPass/,
  );
  assert.match(
    brandTokens,
    /--dancr-shadow-brand-control: none;/,
  );
  assert.match(
    dealCardSource,
    /className="club-deal-launcher club-deal-active-action"[\s\S]*?data-club-deal-state="available"/,
  );
  assert.match(
    dealCardSource,
    /className="club-deal-sticky club-deal-active-action"[\s\S]*?data-club-deal-state="available"/,
  );
  assert.match(
    aestheticCss,
    /\.club-deal-launcher-action,\s*\.venue-detail-club-deal-cta,[\s\S]*?\.home-tv-feed-deal-action\.is-available,\s*\.venue-card-deal-action\s*\) \{[^}]*box-shadow: var\(--dancr-shadow-brand-control\) !important;/,
  );
  assert.match(profileCss, /\.free-entry-cta:not\(\.is-unavailable\) \{[^}]*box-shadow: var\(--dancr-shadow-brand-control\) !important;/);
  assert.match(internalGuestCss, /\.ir-table-request:enabled:not\(\[data-request-sent\]\)::before \{\s*box-shadow: var\(--dancr-shadow-brand-control\);/);
  assert.match(liveSource, /\[data-internal-table-request\]:enabled:not\(\[data-request-sent\]\)::before \{[^}]*var\(--dancr-shadow-brand-control\)/);
  assert.doesNotMatch(aestheticCss, /--free-entry-shadow\s*:/);
});

test("profile media thumbnails and play controls retain their gallery-specific shapes", () => {
  assert.match(
    buttonCss,
    /\.dancr-button-system \.public-media-thumbnail \{[\s\S]*?border-radius: 14px !important;[\s\S]*?box-shadow: none !important;/,
  );
  assert.match(
    buttonCss,
    /\.public-media-thumbnail\.is-selected \{[\s\S]*?border-color: var\(--dancr-color-text-secondary\) !important;[\s\S]*?box-shadow: 0 0 0 1px var\(--dancr-color-white-medium\) !important;/,
  );
  assert.match(
    buttonCss,
    /\.dancr-button-system \.public-profile-play \{[\s\S]*?border-radius: 50% !important;[\s\S]*?background: var\(--dancr-color-text-primary\) !important;/,
  );
  assert.match(buttonCss, /Media paging stays visually quiet while preserving a full mobile tap target/);
  assert.match(
    buttonCss,
    /\.profile-modal-media-previous,[\s\S]*?\.profile-modal-media-next[\s\S]*?border: 0 !important;[\s\S]*?border-radius: 12px !important;[\s\S]*?background: rgba\(0, 0, 0, 0\.06\) !important;[\s\S]*?box-shadow: none !important;[\s\S]*?backdrop-filter: none !important;/,
  );
  assert.match(
    buttonCss,
    /\.profile-modal-media-previous,[\s\S]*?\.profile-modal-media-next[\s\S]*?:disabled \{[\s\S]*?opacity: 0 !important;[\s\S]*?box-shadow: none !important;/,
  );
  assert.doesNotMatch(buttonCss, /modal-media-video-play/);
});

test("iPhone and Android touch controls share one lightweight compositor treatment", () => {
  const mobileTouchParity = buttonCss.match(
    /\/\* Mobile touch controls use one explicit compositor path\.[\s\S]*?(?=@media \(prefers-reduced-motion: reduce\))/,
  )?.[0] || "";

  assert.ok(mobileTouchParity, "shared mobile touch-control normalization must exist");
  assert.match(
    mobileTouchParity,
    /@media \(max-width: 899px\) and \(hover: none\) and \(pointer: coarse\)/,
  );
  assert.match(
    mobileTouchParity,
    /button:not\(\.tab\):not\(\.home-bottom-tv\)[\s\S]*?\[role="button"\]:not\(\.tab\):not\(\.home-bottom-tv\)/,
  );
  assert.match(mobileTouchParity, /-webkit-appearance: none !important;/);
  assert.match(mobileTouchParity, /appearance: none !important;/);
  assert.match(mobileTouchParity, /-webkit-backdrop-filter: none !important;/);
  assert.match(mobileTouchParity, /backdrop-filter: none !important;/);
  assert.match(mobileTouchParity, /-webkit-font-smoothing: antialiased;/);
  assert.match(mobileTouchParity, /text-shadow: none !important;/);
  assert.doesNotMatch(mobileTouchParity, /@supports \(-webkit-touch-callout/);
  const mobileDeclarations = mobileTouchParity.match(
    /\r?\n  \) \{\r?\n([\s\S]*?)\r?\n  \}\r?\n\}/,
  )?.[1] || "";
  assert.ok(mobileDeclarations, "mobile parity declarations must be isolated");
  assert.doesNotMatch(
    mobileDeclarations,
    /\b(?:width|height|padding|margin|position|transform|font-size|font-weight|box-shadow|background)\s*:/,
  );
});

test("page, club and TV Back controls keep the shared arrow separate from dancer profiles and media", async () => {
  const source = await readFile(new URL("../public/dancr-ui-consistency.v1.css", import.meta.url), "utf8");
  const layer = postcss.parse(source).nodes.find(node => node.params === "dancr-actions.back");
  const rules = layer.nodes.find(node => node.selector === "body.dancr-button-system").nodes;
  const circle = rules.find(rule => rule.selector?.includes(":not([data-close-control], [data-step-back])"));
  for (const selector of [".dancr-home-back", ".legal-hub-back", ".legal-document-back", ".nfc-exit",
    ".venue-detail-close", ".home-tv-feed-full-view-close"]) {
    assert.ok(circle.selector.includes(selector), selector);
  }
  assert.doesNotMatch(layer.toString(), /#modalClose|\.public-profile-close|\.profile-media-card-back/);
  const size = properties(circle);
  assert.equal(size.width, "44px");
  assert.equal(size.height, "44px");
  assert.equal(size["border-radius"], "50%");
  const icon = properties(circle.nodes.find(node => node.selector?.includes(".action-icon")));
  assert.equal(icon.width, "22px");
  assert.equal(icon.height, "22px");
  const stroke = properties(circle.nodes.find(node => node.selector?.includes("svg, path")));
  assert.equal(stroke["stroke-width"], "1.8");
  assert.equal(stroke.color, "#fff");
  assert.match(layer.toString(), /data-android-dimmed[\s\S]*?filter: contrast\(0\) brightness\(2\)/);
  assert.equal(properties(rules.find(rule => rule.selector === "& [data-step-back]"))["min-height"], "44px");
  assert.match(liveSource, /id="authClose"[^>]*>\s*<span aria-hidden="true">[^<]+<\/span> Back to MyDancr/);
  assert.match(liveSource, /id="authBackToTypes"[^>]*data-step-back[^>]*hidden/);
  const legalHub = await readFile(new URL("../app/legal/page.tsx", import.meta.url), "utf8");
  assert.match(legalHub, /legal-document-nav[^>]*>\s*<Link className="legal-hub-back"[^>]*aria-label="Back to MyDancr"/);
});
