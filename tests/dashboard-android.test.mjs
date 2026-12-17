import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import postcss from "postcss";
import sharp from "sharp";
import { mountDashboardDisplay } from "../src/lib/dancr/venue-guest-display.ts";

const read = file => readFileSync(new URL("../" + file, import.meta.url), "utf8");
const sheet = postcss.parse(read("app/components/dashboard-android.css"));
const shared = postcss.parse(read("public/dancr-ui-consistency.v1.css"));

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
    base: "--dancr-color-background", surface: "--dancr-color-surface", card: "--dash-card", raised: "--dash-raised", count: "--dash-hover",
    field: "--dash-field", button: "--dash-button", control: "--dancr-color-control-secondary",
    dialog: "--dancr-color-surface-card", brand: "--dancr-color-brand-primary",
  };
  const tiles = new Map();
  for (const styles of [sheet, shared]) styles.walkDecls(/^--android-/, declaration => tiles.set(declaration.prop, declaration.value));
  for (const [name, token] of Object.entries(tokens)) {
    const encoded = tiles.get("--android-" + name).match(/base64,([^"]+)/)[1];
    const pixel = await sharp(Buffer.from(encoded, "base64")).raw().toBuffer();
    assert.equal(pixel.length, 3);
    const rgb = pixel.map(channel => name === "brand" ? channel : channel / 2);
    assert.equal("#" + rgb.toString("hex"), palette.get(token), name);
  }
  assert.match(sheet.toString(), /background: var\(--android-brand\)[^}]*brightness\(2\)/);
});

function dancerRule(selector) {
  const matches = [];
  sheet.walkRules(rule => {
    if (rule.selector.includes("#dancer-dashboard") && rule.selector.includes(selector)) matches.push(rule);
  });
  assert.equal(matches.length, 1, selector);
  return matches[0];
}

const important = (rule, prop) => rule.nodes.find(node => node.prop === prop && node.important)?.value;

test("dimmed dancer setup corrects guidance and empty slots without filtering uploaded media", () => {
  const setup = dancerRule("[data-guided-signup]");
  assert.ok(setup.selector.startsWith("html[data-android-dimmed]"));
  const find = selector => setup.nodes.find(node => node.selector?.includes(selector));
  for (const text of [".dancer-setup-identity-hint", ".dancer-media-required-summary > span",
    ".dancer-setup-photo-hint", "small:not([data-complete])", ".dancer-profile-agreement-check > span"]) {
    assert.equal(important(find(text), "color"), "var(--dash-copy)");
  }
  assert.equal(important(find(".dancer-media-empty-slot"), "background-image"), "var(--android-card)");
  setup.walkDecls("filter", decl => assert.fail("Unexpected setup filter on " + decl.parent.selector));
});

test("dimmed first check-in restores the card, phone outline and help without filtering the panel", () => {
  const panel = dancerRule("#dancer-venue-verification[data-first-tap]");
  assert.ok(panel.selector.startsWith("html[data-android-dimmed]"));
  const part = selector => panel.nodes.find(node => node.selector === selector);
  assert.equal(important(panel, "background-image"), "var(--android-card)");
  const notice = part("& .dancer-nfc-next-step");
  assert.equal(important(notice, "background-image"), "var(--android-surface)");
  assert.equal(important(notice, "position"), "relative");
  const stripe = part("& .dancer-nfc-next-step::before");
  assert.equal(stripe.nodes.find(node => node.prop === "width").value, "3px");
  assert.equal(stripe.nodes.find(node => node.prop === "pointer-events").value, "none");
  const artwork = part("& .dancer-nfc-next-step::before, & svg.dancer-nfc-next-step-icon");
  assert.equal(important(artwork, "filter"), 'url("#auth-brand-violet")');
  panel.walkDecls("filter", decl => assert.equal(decl.parent, artwork));
  assert.equal(important(part("& .dancer-nfc-phone > rect"), "fill"), "none");
  assert.equal(important(part("& :is(.dancer-nfc-next-step, .dancer-nfc-details) > p"), "color"), "var(--dash-copy)");
  assert.equal(important(part("& .dancer-nfc-details"), "border-top-color"), "rgb(255 255 255 / 18%)");
});

test("dimmed age verification restores the consent text and keeps primary, secondary and disabled actions distinct", () => {
  const rules = [];
  sheet.walkRules(rule => rules.push(rule));
  const gate = rules.find(rule => rule.selector === "html[data-android-dimmed] .dancer-age-verification");
  const part = selector => gate.nodes.find(node => node.selector?.includes(selector));
  assert.equal(important(gate, "filter"), undefined);
  assert.equal(important(part(".dancer-age-consent > span"), "color"), "var(--dancr-color-text-body)");
  assert.equal(important(part(".dancer-age-note"), "color"), "var(--dancr-color-text-secondary)");
  assert.equal(important(part("a, summary"), "color"), "#fff");
  assert.equal(important(part("input:not(:checked)"), "border-color"), "var(--dancr-color-text-secondary)");
  assert.equal(important(part("input:checked:enabled"), "filter"), "brightness(1.42)");

  for (const [selector, tile] of [
    ['.dancer-age-actions > .primary:enabled:not([aria-busy="true"])', "brand"],
    [".dancer-age-verification .button.secondary:enabled", "control"],
    [".dancer-setup-edit:enabled", "control"],
    [".dancer-age-verification .button:disabled", "card"],
  ]) {
    const rule = rules.find(item => item.selector.includes(selector));
    assert.equal(rule.parent.params, "dancr-actions");
    assert.match(rule.selector, /html\[data-android-dimmed\]/);
    assert.equal(important(rule, "background-image"), `var(--android-${tile})`);
    assert.equal(important(rule, "filter"), tile === "brand" ? "brightness(2)" : undefined);
    assert.doesNotMatch(rule.toString(), /::before|::after/);
  }
});

test("dimmed Save & continue paints the button directly even when its mobile position is static", () => {
  const id = "#dancer-onboarding-agreement-button";
  let enabled, disabled;
  sheet.walkRules(rule => {
    if (!rule.selector.includes(id) && !rule.selector.includes(".dancer-onboarding-primary")) return;
    assert.doesNotMatch(rule.toString(), /::before|::after|position:\s*absolute/);
    if (rule.selector.includes(":disabled")) disabled = rule;
    if (rule.selector.includes(id + ':enabled:not([aria-busy="true"])')) enabled = rule;
  });
  assert.equal(enabled.parent.params, "dancr-actions");
  assert.equal(important(enabled, "background-image"), "var(--android-brand)");
  assert.equal(important(enabled, "filter"), "brightness(2)");
  assert.equal(important(enabled, "color"), "#fff");
  assert.equal(disabled.parent.params, "dancr-actions");
  assert.equal(important(disabled, "background-image"), "var(--android-card)");
  assert.equal(important(disabled, "filter"), undefined);
});

test("dimmed upload and crop actions keep violet behind enabled labels and separate from inactive controls", () => {
  let primary;
  sheet.walkRules(rule => {
    if (rule.selector.includes(".dancr-video-crop .video-crop-confirm")) primary = rule;
  });
  for (const selector of ['.dancer-photo-batch-choice button[data-dancr-action="primary"]',
    ".dancr-photo-crop button[data-crop-confirm]", ".dancr-video-crop .video-crop-confirm"]) {
    assert.ok(primary.selector.includes(selector), selector);
  }
  assert.match(primary.selector, /\.video-crop-confirm\):enabled:not\(\[aria-busy="true"\]\)/);
  const face = primary.nodes.find(node => node.selector === "&::before");
  assert.equal(important(face, "background"), "var(--android-brand)");
  assert.equal(important(face, "filter"), "brightness(2)");
  assert.equal(important(face, "z-index"), "-1");
  assert.equal(important(dancerRule(".dancer-photo-batch-choice button:not"), "background-image"), "var(--android-glass)");
  assert.equal(important(dancerRule('.dancer-photo-batch-choice button[data-dancr-action="tertiary"]'), "border-color"), "transparent");
});

test("dimmed crop dialogs protect instructions and trim controls without filtering the media or zoom slider", () => {
  const rules = new Map();
  sheet.walkRules(rule => rules.set(rule.selector, rule));
  const dialog = rules.get("html[data-android-dimmed] dialog:is(.dancr-photo-crop, .dancr-video-crop)");
  assert.equal(important(dialog, "background-image"), "var(--android-dialog)");
  assert.equal(important(dialog.nodes.find(node => node.selector?.startsWith("& button:not")), "background-image"), "var(--android-control)");
  assert.equal(important(dancerRule(".dancer-photo-batch-choice > p"), "color"), "rgb(255 255 255 / 76%)");
  const trim = rules.get("html[data-android-dimmed] .dancr-video-crop .video-crop-trim input");
  assert.equal(important(trim, "filter"), "brightness(2)");
  for (const thumb of ["&::-webkit-slider-thumb", "&::-moz-range-thumb"]) {
    assert.equal(important(trim.nodes.find(node => node.selector === thumb), "background-image"), "var(--android-brand)");
  }
  for (const rule of rules.values()) {
    if (rule.selector.includes(".dancr-video-crop") || rule.selector.includes(".dancr-photo-crop")) {
      assert.doesNotMatch(rule.selector, /\s(?:video|canvas)\b|\.video-crop-tools|\[data-crop-zoom\]/);
    }
  }
});

test("dimmed dancer uploads restore review labels, photo previews and progress independently", () => {
  const review = dancerRule("[data-media-status]");
  assert.equal(important(review, "filter"), "brightness(1.42)");
  assert.ok(review.selector.includes("html[data-android-dimmed] .tv-studio-page [data-media-status]"));
  assert.doesNotMatch(review.selector, /thumbnail|profile-upload-preview|dancer-media-status-badge/);
  assert.ok(review.selector.includes(".dancer-profile-agreement-check > input:checked:enabled"));
  assert.equal(important(dancerRule(".dancer-photo-batch-previews"), "filter"), "brightness(1.42)");
  const fill = dancerRule(".dancer-upload-progress > span");
  assert.ok(fill.selector.includes(".video-crop-trim-track::after"));
  assert.equal(important(fill, "filter"), 'url("#auth-brand-violet")');
  assert.doesNotMatch(fill.toString(), /width:|animation:|transform:/);
});

test("dimmed dashboard confirmations restore the message, field and separate Cancel and submit colors", () => {
  let panel, copy, submit;
  sheet.walkRules(rule => {
    if (!rule.selector.includes("dialog.dashboard-decision")) return;
    if (rule.selector === "html[data-android-dimmed] dialog.dashboard-decision") panel = rule;
    if (rule.selector.includes('dialog.dashboard-decision button[type="submit"]:enabled')) submit = rule;
    if (important(rule, "--dancr-color-text-body")) copy = rule;
  });
  const part = selector => panel.nodes.find(node => node.selector === selector);
  assert.equal(important(panel, "background-image"), "var(--android-card)");
  assert.equal(important(copy, "--dancr-color-text-body"), "rgb(255 255 255 / 91%)");
  assert.equal(important(part("& :is(p, label)"), "color"), "var(--dash-copy)");
  assert.equal(important(part("& input"), "background-image"), "var(--android-field)");
  assert.equal(important(part('& button[type="button"]'), "background-image"), "var(--android-button)");
  const face = submit.nodes.find(node => node.selector === "&::before");
  assert.equal(important(face, "background"), "var(--android-brand)");
  assert.equal(important(face, "filter"), "brightness(2)");
  assert.equal(important(face, "z-index"), "-1");
  assert.doesNotMatch(panel.toString(), /::backdrop|filter:|opacity:|outline:/);
});

test("dimmed dancer setup keeps Account settings on one surface with distinct actions", () => {
  const selector = "html[data-android-dimmed] #dancer-dashboard details#dancer-account";
  const rules = [];
  sheet.walkRules(rule => { if (rule.selector.includes(selector)) rules.push(rule); });
  const panel = rules.find(rule => rule.selector === selector);
  const part = name => panel.nodes.find(node => node.selector === name);
  assert.equal(important(panel, "background-image"), "var(--android-card)");
  assert.equal(important(part("& > summary"), "background"), "transparent");
  const body = part("& > .venue-dashboard-section-body");
  assert.equal(important(body, "background-image"), important(panel, "background-image"));
  assert.equal(important(body.nodes.find(node => node.selector === "& > .account-form-surface"), "background"), "transparent");
  assert.equal(important(part("& .account-status-pill"), "background-image"), "var(--android-raised)");
  assert.equal(important(part("& .account-status-pill"), "color"), "var(--dash-muted)");
  assert.equal(important(part("& .account-action-icon.is-delete > svg"), "filter"), 'url("#auth-brand-violet")');
  assert.equal(important(panel.nodes.find(node => node.selector?.includes(".account-action-row")), "border-top-color"), "var(--dash-divider)");
  const buttons = rules.find(rule => rule.parent.params === "dancr-actions");
  assert.ok(buttons.selector.replace(/\s+/g, " ").includes(selector + " :is(.account-action-button, .customer-credential-option"));
  assert.match(buttons.selector, /:enabled:not\(\s*\.is-complete, \[aria-expanded="true"\], \[aria-disabled="true"\], \[aria-busy="true"\]\)/);
  assert.equal(important(buttons, "background-image"), "var(--android-field)");
  assert.equal(important(buttons, "border-color"), "var(--dancr-action-outline)");
  const credential = buttons.nodes.find(node => node.selector === "&.customer-credential-option");
  assert.equal(important(credential, "background-image"), "var(--android-button)");
  const danger = buttons.nodes.find(node => node.selector === "&.danger-button");
  assert.equal(important(danger, "background"), "transparent");
  assert.equal(important(danger, "color"), "var(--dash-error)");
  assert.equal(important(danger, "border-color"), "rgb(255 115 125 / 28%)");
});

test("dimmed Guest Account and Alerts share a single card per disclosure and legible controls", () => {
  const guest = sheet.nodes.find(node => node.name === "media").nodes
    .find(node => node.params === "dancr-dashboard").nodes
    .find(node => node.selector === "html[data-android-dimmed] #customer-dashboard");
  const card = guest.nodes.find(node => node.selector?.includes(".customer-account-details"));
  for (const selector of [".dashboard-settings-link", ".customer-account-disclosure", "#customer-support", "#customer-notification-preferences"]) {
    assert.ok(card.selector.includes(selector), selector);
  }
  assert.equal(important(card, "background-image"), "var(--android-card)");
  const inset = guest.nodes.find(node => node.selector?.includes(".customer-privacy-content"));
  assert.ok(inset.selector.includes(".info-panel"));
  assert.equal(important(inset, "background"), "transparent");
  assert.equal(important(inset, "padding"), "var(--dash-pad)");
  const title = guest.nodes.find(node => node.selector?.includes("#customer-notification-preferences .customer-alert-preferences-heading h2"));
  assert.equal(important(title, "display"), "none");
  const disclosure = guest.nodes.find(node => node.selector?.includes(".customer-privacy-about"));
  const arrow = disclosure.nodes.find(node => node.selector === "& > summary::after");
  assert.equal(arrow.nodes.find(node => node.prop === "filter").value, "contrast(0) brightness(2)");
  assert.equal(important(disclosure.nodes.find(node => node.selector === "&[open] > summary::after"), "transform"), "rotate(225deg)");

  const actions = [];
  sheet.walkRules(/#customer-view-account/, rule => actions.push(rule));
  const buttons = actions.find(rule => rule.selector.includes(".customer-credential-option"));
  assert.equal(buttons.parent.params, "dancr-actions");
  assert.ok(buttons.selector.includes(".account-action-button"));
  assert.match(buttons.selector, /button:not\(\.account-form-primary\)/);
  assert.doesNotMatch(buttons.selector, /\.customer-privacy-choice/);
  assert.equal(important(buttons.nodes.find(node => node.selector === "&::before"), "content"), "none");
  const neutral = buttons.nodes.find(node => important(node, "background-image") === "var(--android-control)");
  assert.ok(neutral.selector.includes(":is(:enabled, a[href])"));
  assert.match(neutral.selector, /:not\(\.danger-button/);
  assert.match(neutral.selector, /\[aria-disabled="true"\].*\[aria-busy="true"\]/);
});

test("dimmed Guest permission and alert switches share track colors and leave the label area clear", () => {
  const controls = [];
  sheet.walkRules(/\.customer-privacy-choice > button\[role="switch"\]/, rule => controls.push(rule));
  const control = controls.find(rule => rule.selector.includes("#customer-dashboard"));
  assert.equal(important(control, "background"), "transparent");
  assert.equal(important(control.nodes.find(node => node.selector === "&::before"), "content"), "none");
  const tracks = [];
  sheet.walkRules(/\.customer-notification-switch\[aria-checked=/, rule => tracks.push(rule));
  for (const checked of [true, false]) {
    const track = tracks.find(rule => rule.selector.includes(`.customer-notification-switch[aria-checked="${checked}"] > .customer-switch-track`));
    assert.ok(track.selector.includes("#customer-notification-preferences"));
    assert.ok(track.selector.includes(`.customer-privacy-choice > [role="switch"][aria-checked="${checked}"] > .customer-switch-track`));
    if (checked) assert.equal(important(track.nodes.find(node => node.selector === "&::before"), "background"), "var(--android-brand)");
    else assert.equal(important(track, "background-image"), "var(--android-button)");
  }
});

test("dimmed Guest Alerts restores header and link contrast and aligns the email shortcut", () => {
  const rules = [];
  sheet.walkRules(rule => rules.push(rule));
  const shortcut = rules.find(rule => rule.selector.includes(".customer-email-choice > .account-action-button"));
  assert.equal(important(shortcut, "margin-inline-start"), "auto");
  const alerts = rules.find(rule => rule.selector.includes("#customer-alerts-panel .notification-settings-button"));
  assert.equal(alerts.parent.params, "dancr-actions");
  assert.equal(important(alerts, "background-image"), "var(--android-raised)");
  assert.equal(important(alerts, "color"), "var(--dash-main)");
  assert.equal(important(alerts, "border-color"), "var(--dash-edge)");
  assert.ok(alerts.selector.includes('.dashboard-identity-back-row > button[aria-haspopup="dialog"]'));
  assert.ok(rules.some(rule => rule.selector.includes(".customer-dashboard-avatar") && important(rule, "background-image") === "var(--android-raised)"));
  const chevron = rules.find(rule => rule.selector.includes(".customer-privacy-about"));
  assert.doesNotMatch(chevron.selector, /#customer-notification-preferences/);
  const indicator = rules.find(rule => rule.selector === "& #customer-notification-preferences > summary::after");
  assert.equal(indicator.nodes.find(node => node.prop === "filter").value, "contrast(0) brightness(2)");
});

test("dimmed Saved clubs apply the brand violet only to the directions pin artwork", () => {
  const pins = [];
  sheet.walkRules(/#customer-view-saved .*\[data-action-icon="pin"\]/, rule => pins.push(rule));
  assert.equal(pins.length, 1);
  assert.equal(pins[0].selector, 'html[data-android-dimmed] #customer-view-saved .club-secondary-actions [data-action-icon="pin"] > svg');
  assert.equal(important(pins[0], "filter"), 'url("#auth-brand-violet")');
  assert.match(read("app/layout.tsx"), /<filter id="auth-brand-violet"/);
  assert.match(read("app/dashboard/CustomerDashboardPanels.tsx"), /data-action-icon="pin"[^>]*><VenueCardIcon icon="pin"/);
});

test("Free Entry and ride forms restore dimmed cards, violet controls and distinct radio states", () => {
  const paint = read("app/components/DashboardAndroidPaint.tsx");
  assert.ok(paint.includes("deals\\/transportation"));
  assert.match(paint, /\|rides\|/);
  const css = postcss.parse(read("app/deals/transportation/[dealId]/transportation.css"));
  const rules = new Map();
  css.walkRules(rule => {
    if (rule.selector !== "html[data-android-dimmed] .club-transport-page") return;
    assert.equal(rule.parent.parent.params, "screen and (forced-colors: none)");
    rule.walkRules(child => {
      for (const name of child.selectors) rules.set(name, child);
    });
  });
  const card = [...rules.values()].find(rule => rule.selector.includes(".club-transport-card"));
  assert.equal(important(card, "background-image"), "var(--android-dialog)");
  assert.equal(important(rules.get("& .club-entry-toggle[aria-expanded=false]"), "background"), "transparent var(--android-glass)");
  assert.equal(important(rules.get("& .club-entry-toggle[aria-expanded=true]"), "background-image"), "var(--android-picker-selected)");
  for (const icon of [".club-entry-toggle .club-entry-icon", ".club-entry-toggle[aria-expanded=true] .club-entry-chevron"]) {
    assert.equal(important(rules.get("& " + icon), "filter"), 'url("#auth-brand-violet")');
  }
  const radio = rules.get("& .club-transport-options input[type=radio]");
  assert.equal(important(radio, "background"), "transparent var(--android-base)");
  assert.equal(rules.get("&:checked::before").parent, radio);
  const submit = rules.get("& .club-transport-submit:not(:disabled, [aria-disabled=true], [aria-busy=true])");
  for (const face of [rules.get("&:checked::before"), submit.nodes.find(node => node.selector === "&::before")]) {
    assert.ok(face.nodes.some(node => node.prop === "filter" && node.value === 'url("#auth-brand-violet")'));
  }
});

test("club check-in uses full-width visibility rows separated by dividers", () => {
  const tap = postcss.parse(read("app/nfc/[token]/nfc-tap.css"));
  const rules = new Map();
  tap.walkRules(rule => {
    rules.set(rule.selector, rule);
    if (rule.selector.includes(".nfc-visibility label")) {
      rule.walkDecls(/^(background.*|border|border-radius|box-shadow)$/, decl => assert.fail(decl.toString()));
    }
  });
  const value = (selector, prop) => rules.get(selector).nodes.find(node => node.prop === prop)?.value;
  const outer = rules.get("html body.dancr-button-system .nfc-page .nfc-card:has(.nfc-visibility)");
  assert.equal(important(outer, "background"), "transparent");
  assert.equal(important(outer, "border"), "0");
  assert.equal(value("& > .nfc-card", "padding"), "0");
  assert.equal(value("& > .nfc-card", "gap"), "24px");
  assert.equal(value("& .nfc-action-copy", "gap"), "var(--dancr-form-gap)");
  assert.equal(value(".nfc-visibility-options", "background"), "var(--dancr-color-surface-card)");
  assert.equal(value(".nfc-visibility", "display"), "block");
  assert.equal(value(".nfc-visibility label", "display"), "flex");
  assert.ok(parseFloat(value(".nfc-visibility label", "min-height")) >= 44);
  assert.equal(value(".nfc-visibility label + label", "border-top"), "1px solid var(--dancr-color-border)");
  const radio = rules.get('html body.dancr-button-system .nfc-visibility input[type="radio"]');
  assert.equal(important(radio, "border"), "2px solid var(--dancr-color-text-muted)");
});

test("check-in keeps disabled, selected and active controls visually distinct on dimmed screens", () => {
  assert.match(read("app/components/DashboardAndroidPaint.tsx"), /\|nfc\)/);
  const tap = postcss.parse(read("app/nfc/[token]/nfc-tap.css"));
  const media = tap.nodes.find(node => node.name === "media" && node.params === "screen and (forced-colors: none)");
  const page = media.first.first;
  assert.equal(page.selector, "html[data-android-dimmed] .nfc-page");
  assert.equal(important(page, "background-image"), "var(--android-base)");
  const disabled = media.nodes.find(layer => layer.params === "dancr-actions").first;
  assert.ok(disabled.selector.includes('.nfc-card[data-phase="ready"] .nfc-primary:disabled'));
  assert.equal(important(disabled, "background-image"), "var(--android-dialog)");
  const part = selector => page.nodes.find(rule => rule.selectors?.includes(selector));
  assert.equal(important(part("& .nfc-symbol"), "background-image"), "var(--android-control)");
  assert.equal(important(part("& .nfc-symbol svg"), "filter"), 'url("#auth-brand-violet")');
  const surface = page.nodes.find(rule => rule.selector?.includes(".nfc-visibility-options"));
  assert.equal(important(surface, "background-image"), "var(--android-dialog)");
  assert.ok(surface.selector.includes(".nfc-card:not(:has(.nfc-visibility))"));
  const card = part("& .nfc-card:has(.nfc-visibility)");
  assert.equal(card.nodes.find(node => node.prop === "--dancr-color-text-muted").value, "rgb(255 255 255 / 76%)");
  assert.equal(card.nodes.find(node => node.prop === "--dancr-color-border").value, "rgb(255 255 255 / 18%)");
  for (const selector of ["& .nfc-visibility input:checked", "& .nfc-visibility input:checked + span strong"]) {
    assert.equal(important(part(selector), "filter"), 'url("#profile-label-violet")');
  }
});

test("activation, profile save, check-in and share restore violet behind the label and skip disabled or busy actions", () => {
  const media = shared.nodes.find(node => node.name === "media" && node.params.includes("forced-colors: none") && node.toString().includes(".nfc-primary"));
  const rules = media.first.nodes.filter(node => node.type === "rule");
  const primary = rules.find(rule => rule.selector.includes(".nfc-primary"));
  for (const selector of ["html[data-android-dimmed]", ".dancer-activation-actions > a:first-child",
    ".dancer-profile-workspace:not([data-onboarding]) > .dancer-workspace-footer > .dancer-workspace-save",
    "#profileShareChoiceOverlay .profile-qr-action.primary", ".profile-share-dialog-actions > button.primary",
    ':not(:disabled, [aria-disabled="true"], [aria-busy="true"])']) assert.ok(primary.selector.includes(selector), selector);
  assert.equal(important(primary, "isolation"), "isolate");
  assert.equal(important(primary.nodes.find(node => node.selector === "&::before"), "filter"), 'url("#auth-brand-violet")');
  assert.equal(important(dancerRule(".dancer-activation-confirmation"), "background-image"), "var(--android-surface)");
  assert.equal(important(dancerRule(".dancer-workspace-footer"), "background-image"), "var(--android-card)");
  assert.equal(important(dancerRule(".dancer-activation-actions > a + a"), "background-image"), "var(--android-button)");
  assert.equal(important(dancerRule(".shift-checkin-card.ready > button"), "background-image"), "var(--android-control)");
  assert.equal(important(rules.find(rule => rule.selector.includes(".profile-qr-sheet")), "background-image"), "var(--android-dialog)");
  assert.doesNotMatch(media.toString(), /profile-qr-frame|profile-qr-overlay-image/);
});

test("dimmed Media updates shares the Recent activity fill without repainting Needs attention", () => {
  const rules = [];
  sheet.walkRules(/\.dancer-overview-attention/, rule => rules.push(rule));
  assert.equal(rules.length, 1);
  const [card] = rules;
  assert.ok(card.selector.includes(".dancer-overview-attention:not([data-needs-attention])"));
  assert.ok(card.selector.includes(".dancer-daily-card"));
  assert.equal(important(card, "background-image"), "var(--android-card)");
  assert.equal(important(card, "filter"), undefined);
});

test("dimmed Profile uses the same gray for all shortcuts, media actions and editor headers", () => {
  const shortcuts = dancerRule(".dancer-profile-shortcuts > a");
  assert.equal(shortcuts.parent.params, "dancr-actions");
  assert.ok(shortcuts.selector.includes(".dancer-setup-media-actions > .dancer-media-slot-add:enabled"));
  assert.doesNotMatch(sheet.toString(), /dancer-profile-public-link/);
  assert.doesNotMatch(shortcuts.selector, /dancer-setup-view-all/);
  const editor = dancerRule(".dancer-media-club-picker");
  assert.ok(editor.selector.includes(".dancer-media-identity-controls"));
  for (const rule of [shortcuts, editor]) assert.equal(important(rule, "background-image"), "var(--android-control)");
  assert.match(sheet.toString(), /\.dancer-workspace-card:not\(\.dancer-workspace-media\)/);
});

test("View all and Show less restore only the outline on dimmed Android media strips", () => {
  const toggle = dancerRule(".dancer-setup-view-all");
  assert.equal(toggle.parent.params, "dancr-actions");
  assert.match(toggle.selector, /\.dancer-setup-media-actions\s+> \.dancer-setup-view-all:enabled/);
  assert.doesNotMatch(toggle.selector, /aria-expanded/);
  assert.equal(important(toggle, "border-color"), "transparent");
  const edge = toggle.nodes.find(node => node.selector === "&::before");
  const paint = Object.fromEntries(edge.nodes.map(node => [node.prop, node.value]));
  assert.equal(paint.border, "1px solid var(--dancr-action-outline)");
  assert.equal(paint.filter, "contrast(0) brightness(2)");
  assert.equal(paint["pointer-events"], "none");
  assert.doesNotMatch(toggle.toString(), /(?:background[\w-]*|outline)\s*:/);
  assert.ok(!toggle.nodes.some(node => node.prop === "filter"));
});

test("dimmed Visibility & sharing and Account restore nested surfaces and secondary actions", () => {
  const panels = dancerRule(".dashboard-section > summary");
  assert.ok(panels.selector.includes(":is(#dancer-visibility-sharing, #dancer-destination-account)"));
  for (const selector of [".dancer-dashboard-section-icon", ".venue-dashboard-section-body", ".info-panel",
    ".share-link-row", ".dancer-preference-master", ".dashboard-account-controls"]) {
    assert.ok(panels.selector.includes(selector), selector);
  }
  assert.equal(important(panels, "background-image"), "var(--android-card)");
  assert.ok(!panels.nodes.some(node => node.prop === "filter"));

  const actions = dancerRule("#dancer-visibility-sharing .share-actions");
  assert.equal(actions.parent.params, "dancr-actions");
  assert.equal(important(actions, "background-image"), "var(--android-control)");
  for (const selector of ["#dancer-notifications > button", ".dancer-preferences-action", ".info-panel > a.secondary-action",
    ':not(:disabled, [aria-disabled="true"], [aria-busy="true"])']) {
    assert.ok(actions.selector.includes(selector), selector);
  }
});

test("dimmed Account keeps switch labels separate from the active and inactive tracks", () => {
  const labels = dancerRule(".dancer-preference-row small");
  assert.ok(labels.selector.includes(".dancer-preferences-essential"));
  assert.equal(important(labels, "color"), "var(--dash-secondary)");
  const track = checked => dancerRule(`.dancer-notification-switch[aria-checked="${checked}"] > .dancer-switch-track`);
  assert.equal(important(track(false), "background-image"), "var(--android-button)");
  const on = track(true);
  const face = on.nodes.find(node => node.selector === "&::before");
  assert.equal(important(face, "background"), "var(--android-brand)");
  assert.equal(important(face, "filter"), "brightness(2)");
  assert.ok(!on.nodes.some(node => node.prop === "filter"));
});

test("Dancer Results separates the date and club controls with the page background", () => {
  const appearance = postcss.parse(read("app/dashboard/dancer-appearance.css"));
  const toolbar = [];
  appearance.walkRules(".dancer-analytics-toolbar", rule => toolbar.push(rule));
  assert.equal(important(toolbar[0], "background"), "var(--dancr-color-background)");
  const backgrounds = [];
  sheet.walkRules(/\.dancer-analytics-toolbar[,)]/, rule => backgrounds.push(important(rule, "background-image")));
  assert.deepEqual(backgrounds, ["var(--android-base)"]);
  const controls = dancerRule(".dancer-analytics-toolbar > .dancer-analytics-period,");
  assert.ok(controls.selector.includes(".dancer-results-club,"));
  assert.equal(important(controls, "background-image"), "var(--android-card)");
});

test("dimmed Results highlights just the selected date range and keeps data cards neutral", () => {
  const period = ".dancer-analytics-toolbar > .dancer-analytics-period > button";
  const active = dancerRule(period + '[aria-pressed="true"]::before');
  const inactive = dancerRule(period + '[aria-pressed="false"]::before');
  assert.equal(important(active, "background-image"), "var(--android-brand)");
  assert.equal(important(active, "filter"), 'url("#auth-brand-violet")');
  assert.equal(important(dancerRule(".dancer-results-trend > .dancer-analytics-period"), "background-image"), "var(--android-card)");
  assert.equal(important(dancerRule(".dancer-audience-trend > summary"), "color"), "var(--dash-secondary)");
  assert.equal(important(inactive, "background-image"), "var(--android-button)");
  for (const selector of [".dancer-results-club,", ".dancer-results-channels", ".dancer-analytics-audience > dl",
    ".dancer-results-shifts dl > div", ".dancer-analytics-content > ul > li"]) {
    assert.equal(important(dancerRule(selector), "background-image"), "var(--android-card)");
  }
});

test("Profile and Results restore image brightness without brightening overlays or playing video", () => {
  const images = dancerRule(".dancer-dashboard-avatar");
  assert.match(images.selector, /\) img$/);
  assert.equal(important(images, "filter"), "brightness(1.42)");
  for (const selector of [".dancer-dashboard-avatar", ".dancer-setup-avatar", ".profile-upload-thumbnail", ".dancer-analytics-thumbnail",
    ".dancer-main-photo-preview", ".dancer-avatar-preview", ".dancer-saved-photo-choice"]) {
    assert.ok(images.selector.includes(selector), selector);
  }
  const controls = dancerRule(".dancer-avatar-upload-controls > button");
  assert.ok(controls.selector.includes(".dancer-setup-replace-photo"));
  assert.ok(controls.selector.includes(".dancer-saved-photo-crop > button:not(.dancer-saved-photo-choice)"));
  assert.doesNotMatch(controls.selector, /remove-photo/);
  assert.equal(important(controls, "background-image"), "var(--android-control)");
});

test("account controls and dancer resources override the shared action gradient on dimmed Android", () => {
  const actions = dancerRule(".dancer-resource-links > a.secondary-action");
  assert.equal(actions.parent.params, "dancr-actions");
  assert.match(actions.selector, /\.account-controls-panel\s+\.account-action-button:not\(\.danger-button,/);
  assert.ok(actions.selector.includes("#dancer-support > button"));
  for (const selector of actions.selectors) {
    assert.ok(selector.includes(':disabled, [aria-disabled="true"], [aria-busy="true"]'));
  }
  assert.equal(important(actions, "background-image"), "var(--android-control)");
  assert.equal(important(actions, "border-color"), "transparent");
  assert.equal(important(actions, "color"), "#fff");
  assert.equal(important(actions, "-webkit-text-fill-color"), "currentColor");
});

test("the shared dimmed account controls default to a red trash icon and other violet icons", () => {
  const icons = [];
  sheet.walkRules(/\.account-security-icon/, rule => icons.push(rule));
  assert.equal(icons.length, 1);
  assert.match(icons[0].selector, /\.account-action-icon:not\(\.is-delete\)/);
  assert.equal(important(icons[0], "background-image"), "var(--android-dialog)");
  const svg = icons[0].nodes.find(node => node.selector === "& > svg");
  assert.equal(important(svg, "filter"), 'url("#auth-brand-violet")');
  const trash = [];
  sheet.walkRules(/\.account-action-icon\.is-delete > svg/, rule => trash.push(rule));
  assert.equal(important(trash.find(rule => rule.selector.includes(".dashboard-shell .account-controls-panel")), "filter"), 'url("#dashboard-delete-ink")');
  const matrix = read("app/layout.tsx").split('id="dashboard-delete-ink"')[1].match(/values="([^"]+)"/)[1].split(/\s+/).map(Number);
  const red = Buffer.from([4, 9, 14].map(i => Math.round(matrix[i] * 255))).toString("hex");
  assert.ok(read("app/components/dashboard-tokens.css").includes("--dash-error: #" + red));
  assert.deepEqual(matrix.slice(15), [0, 0, 0, 1, 0]);
  const chevron = dancerRule("> summary::after");
  assert.ok(chevron.selector.includes(".dancer-account-disclosure"));
  assert.ok(chevron.selector.includes(".dashboard-account-controls"));
  assert.equal(chevron.nodes.find(node => node.prop === "filter").value, "contrast(0) brightness(2)");
});

test("dimmed VIP sign-in matches the regular sign-in surface and keeps recovery centered", () => {
  const auth = postcss.parse(read("public/dancr-auth.v1.css"));
  let status, shell;
  auth.walkRules(rule => {
    if (!rule.selector.startsWith("html[data-android-dimmed]")) return;
    if (rule.selector.includes("#customerAuthStatus")) status = rule;
    if (rule.selector.endsWith(" .vip-auth-shell")) shell = rule;
  });
  assert.equal(status.parent.parent.params, "screen and (forced-colors: none)");
  assert.match(status.selector, /\[role="status"\]:not\(\.error, \.is-error, \.vip-error\)/);
  assert.equal(important(status, "background"), "transparent var(--android-glass)");
  assert.equal(important(status, "color"), "rgb(255 255 255 / 86%)");
  const paint = shell.nodes.find(node => node.name === "media");
  assert.equal(paint.params, "screen and (forced-colors: none)");
  const card = paint.nodes.find(node => node.selector === "& .vip-entry-card");
  const fields = paint.nodes.find(node => node.selector === '& .vip-auth input:is([type="email"], [type="password"], [type="text"])');
  assert.equal(important(card, "background-image"), "var(--android-surface)");
  assert.equal(important(card, "border-color"), "rgb(255 255 255 / 13%)");
  assert.equal(important(fields, "background-image"), "var(--android-surface)");
  assert.equal(fields.nodes.find(node => node.prop === "--dancr-action-outline").value, "rgb(255 255 255 / 32%)");
  assert.equal(important(fields, "border-color"), undefined);
  let idleBorder;
  auth.walkRules('&:not(:focus, :user-invalid, [aria-invalid="true"])', rule => {
    if (rule.parent.parent.selector?.includes(".vip-auth-shell")) idleBorder = important(rule, "border-color");
  });
  assert.equal(idleBorder, "var(--dancr-action-outline)");
  assert.match(paint.toString(), /--dancr-color-text-secondary: rgb\(255 255 255 \/ 76%\)/);
  assert.doesNotMatch(paint.toString(), /--dancr-color-success:/);
  const vip = postcss.parse(read("app/vip/vip-premium.css"));
  const button = vip.nodes.find(rule => rule.selectors?.includes(".vip-auth-shell .vip-auth-help .vip-text-button"));
  assert.ok(button.selectors.includes(".vip-auth-shell .vip-email-step .vip-text-button"));
  const props = Object.fromEntries(button.nodes.map(node => [node.prop, node.value]));
  assert.equal(props["justify-content"], "center");
  assert.equal(props["text-align"], "center");
  assert.equal(props["min-height"], "44px");
});

test("VIP email confirmation preserves the light violet envelope, wraps long addresses and fills both action rows", () => {
  const vip = postcss.parse(read("app/vip/vip-premium.css"));
  const value = (selector, property) => vip.nodes.find(rule => rule.selectors?.includes(selector))
    .nodes.find(node => node.prop === property).value;
  assert.equal(value(".vip-email-mark", "color"), "var(--dancr-color-section-label)");
  const android = vip.nodes.find(rule => rule.params === "screen and (forced-colors: none)" &&
    rule.nodes.some(child => child.selector?.endsWith(" .vip-email-mark")));
  const icon = android.nodes.find(rule => rule.selector?.endsWith(" .vip-email-mark"));
  assert.match(icon.selector, /\[data-android-dimmed\].*\.is-samsung-browser/);
  assert.equal(icon.nodes.find(node => node.prop === "filter").value, 'url("#profile-label-violet")');
  assert.equal(value(".vip-email-address", "display"), "block");
  assert.equal(value(".vip-email-address", "overflow-wrap"), "anywhere");
  assert.equal(value(".vip-email-step > button:not(.vip-text-button)", "width"), "100%");
});

test("dimmed sign-in uses the standard surface color and leaves the active tab alone", async () => {
  const auth = postcss.parse(read("public/dancr-auth.v1.css"));
  let surface;
  auth.walkDecls("background-image", decl => {
    if (decl.parent.selector?.includes("#customerEmail")) surface = decl;
  });
  assert.equal(surface.parent.parent.params, "screen and (forced-colors: none)");
  assert.match(surface.parent.parent.parent.selector, /^html\[data-android-dimmed\].*#authSignInTab\.active/);
  assert.match(surface.parent.selector, /\.auth-choice-card.*\.auth-entry-tab:not\(\.active\).*#customerPassword/);
  assert.equal(surface.value, "var(--android-surface)");
  let encoded;
  shared.walkDecls("--android-surface", decl => { encoded = decl.value.match(/base64,([^"]+)/)[1]; });
  const pixel = await sharp(Buffer.from(encoded, "base64")).raw().toBuffer();
  const expected = read("public/dancr-brand-tokens.v1.css").match(/--dancr-color-surface: #([0-9a-f]{6});/)[1];
  assert.equal(pixel.map(channel => channel / 2).toString("hex"), expected);
});

test("signup restores account choices, form fields and current steps without coloring future steps", () => {
  const auth = postcss.parse(read("public/dancr-auth.v1.css"));
  const rules = new Map();
  auth.walkRules(rule => {
    if (rule.selector.includes("#authPage:has(#authCreateTab.active)")) {
      assert.match(rule.selector, /^html\[data-android-dimmed\]/);
      assert.ok(rule.selector.includes("#dancerSignupPage"));
      assert.equal(rule.parent.parent.params, "screen and (forced-colors: none)");
      rule.walkRules(child => {
        for (const selector of child.selectors) rules.set(selector, child);
      });
    }
  });
  let cards, violetIcons;
  auth.walkRules(rule => {
    if (rule.selector.includes("#authOverview > button, #vipInviteOnly")) cards = rule;
  });
  shared.walkRules(rule => {
    if (rule.selectors.includes("& #authPage button.auth-account-choice > .auth-account-choice-icon")) violetIcons = rule;
  });
  assert.equal(important(cards, "background"), "var(--dancr-color-surface-card) var(--android-dialog, none)");
  assert.equal(important(violetIcons, "filter"), 'url("#auth-brand-violet")');
  assert.equal(important(rules.get("& #vipInviteOnly .auth-account-choice-icon"), "filter"), 'url("#auth-vip-gold")');
  const dancerFields = rules.get('& .dancer-signup-card input:is([type="email"], [type="text"], [type="password"])');
  assert.equal(important(dancerFields, "background"), "transparent var(--android-glass)");
  assert.equal(rules.get('& :is(.vip-credentials, .vip-entry-card[data-invitation]) input:is([type="email"], [type="text"], [type="password"])'), dancerFields);
  const signupCards = rules.get("& :is(.dancer-signup-card, .signup-benefits, .vip-setup-card, .vip-entry-card[data-invitation])");
  assert.equal(important(signupCards, "background-image"), "var(--android-dialog)");
  const clubSelects = rules.get("& #venueRequestForm :is(#venueRequestCity, #venueRequestStateButton)");
  assert.equal(important(clubSelects, "background"), "transparent var(--android-glass)");
  for (const arrow of [".field:has(> #venueRequestCity)", "#venueRequestStateButton"]) {
    assert.equal(important(rules.get(`& #venueRequestForm ${arrow}::after`), "filter"), 'url("#auth-brand-violet")');
  }
  const fields = [...rules.values()].find(rule => rule.selector.includes("#venueRequestForm, #venueLoginForm"));
  assert.equal(important(fields, "background-image"), "var(--android-surface)");
  assert.equal(important(fields, "border-color"), undefined);
});

test("guest prompts and popup actions restore the card and button independently of text and media", () => {
  const cards = [], actions = [];
  shared.walkRules(rule => {
    if (!rule.selector.startsWith("html[data-android-dimmed]")) return;
    if (["var(--android-surface)", "var(--android-dialog)"].includes(important(rule, "background-image"))) {
      cards.push(rule.selector);
    }
    if (rule.nodes.some(node => node.selector === "&::before" && important(node, "filter") === 'url("#auth-brand-violet")')) {
      actions.push(rule.selector);
      if (rule.selector.includes(".guest-account-primary")) {
        const edge = rule.nodes.find(node => node.selector?.includes(".guest-account-primary"));
        assert.equal(important(edge, "inset"), "-1px");
        assert.doesNotMatch(edge.selector, /venueSelectDone|distanceSelectApply/);
        assert.equal(important(rule.nodes.find(node => node.selector === "&::before"), "inset"), "0");
      }
    }
  });
  for (const panel of [".guest-account-prompt", ".profile-qr-sheet", ".profile-share-dialog", ".content-report-sheet",
    ".public-contact-sheet", ".recovery-popover-surface", ".dancer-identity-explanation", "#signupEmailConfirmation"]) {
    assert.ok(cards.some(selector => selector.includes(panel)), panel);
  }
  for (const button of [".guest-account-primary", "#venueSelectDone", "#distanceSelectApply", ".profile-qr-action.primary",
    ".dancer-identity-explanation button", "#contentReportSubmit", "#passwordRecoverySubmit", ".public-contact-actions"]) {
    assert.ok(actions.some(selector => selector.includes(button) && selector.includes(':not(:disabled, [aria-disabled="true"], [aria-busy="true"])')), button);
  }
  assert.doesNotMatch(cards.join(" "), /media-card-feed|profile-tv-viewer|profile-photo-viewer/);
  for (const file of ["src/live-shell/shell.html", "app/dancers/[slug]/DancerProfileActions.tsx"]) {
    assert.match(read(file), /guest-account-prompt[\s\S]*?guest-account-primary/);
  }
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

test("dimmed Help & Messages badges put corrected violet behind the white unread number", () => {
  const selector = "[data-dashboard-help-unread]";
  let badge, face;
  sheet.walkRules(rule => {
    if (rule.selector === "html[data-android-dimmed] " + selector) badge = rule;
    if (rule.selector === "&::before" && rule.parent.selector?.includes(selector)) face = rule;
  });
  assert.equal(important(badge, "background"), "transparent");
  assert.equal(important(badge, "color"), "#fff");
  assert.equal(important(badge, "-webkit-text-fill-color"), "currentColor");
  assert.equal(important(face, "background"), "var(--android-brand)");
  assert.equal(important(face, "filter"), "brightness(2)");
  assert.equal(important(face, "border-radius"), "inherit");
  assert.equal(important(face, "z-index"), "-1");
});

test("dimmed Quick Help restores the disabled Ask surface and puts violet behind the enabled label", () => {
  const selector = "button[data-dashboard-ask]";
  const actions = new Map();
  let face;
  sheet.walkRules(rule => {
    if (rule.parent.params === "dancr-actions") actions.set(rule.selector, rule);
    if (rule.selector === "&::before" && rule.parent.selector?.includes(selector + ":enabled")) face = rule;
  });
  const disabled = actions.get("html[data-android-dimmed] " + selector + ":disabled");
  const enabled = actions.get("html[data-android-dimmed] " + selector + ":enabled");
  assert.equal(important(disabled, "background-image"), "var(--android-control)");
  assert.equal(important(disabled, "color"), "var(--dancr-color-text-secondary)");
  assert.equal(important(enabled, "background"), "transparent");
  assert.equal(important(enabled, "color"), "var(--dancr-color-text-primary)");
  assert.equal(important(face, "background"), "var(--android-brand)");
  assert.equal(important(face, "z-index"), "-1");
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

test("dimmed Club VIP access uses one charcoal face for management and the inactive request filter", () => {
  const rules = [];
  sheet.walkRules(rule => {
    if (rule.parent.params === "dancr-actions" && rule.selector.startsWith("html[data-android-dimmed]")) rules.push(rule);
  });
  for (const selector of [
    '.venue-vip > button[aria-controls="venue-vip-management"]:enabled',
    '.venue-vip-request-filters > button[aria-pressed="false"]:enabled',
  ]) {
    const control = rules.find(rule => rule.selector.includes(selector));
    assert.ok(control, selector);
    assert.equal(important(control, "background-image"), "var(--android-button)");
    assert.equal(important(control, "border"), "1px solid var(--dash-edge)");
    assert.equal(important(control.nodes.find(node => node.selector === "&::before"), "content"), "none");
    assert.ok(!control.selector.includes('[aria-pressed="true"]'));
  }
  const invite = rules.find(rule => rule.selector.includes("#venue-vip .venue-vip-header .vip-primary:enabled"));
  assert.ok(invite);
  assert.equal(important(invite, "background"), "transparent");
  assert.equal(important(invite, "border"), "0");
});

test("dimmed Club dashboard keeps the correct section surfaces, icons and selected Results period", () => {
  const rules = [];
  sheet.walkRules(rule => rules.push(rule));
  const matches = (selector, prop, value) => rules.some(rule =>
    rule.selector.includes(selector) && important(rule, prop) === value);
  for (const selector of [".venue-icon-heading", ".dancer-dashboard-section-icon"]) {
    assert.ok(matches(selector, "filter", 'url("#auth-brand-violet")'), selector);
  }
  for (const selector of [".venue-approvals > .media-batch-review", ".venue-value-methodology", ".venue-auto-category"]) {
    assert.ok(matches(selector, "background-image", "var(--android-card)"), selector);
  }
  for (const selector of [".venue-results-panel > #venue-overview", "#venue-workspace-venue > .dashboard-section > summary"]) {
    assert.ok(matches(selector, "background", "transparent"), selector);
  }
  const copy = rules.find(rule => rule.selector.includes("#venue-page-previews .venue-publication-actions > button:enabled"));
  assert.equal(copy.parent.params, "dancr-actions");
  assert.equal(important(copy, "background-image"), "var(--android-button)");
  const period = rules.find(rule => rule.selector.includes('.venue-workspace-toolbar > .venue-analytics-period > button[aria-pressed="true"]'));
  for (const selector of ['.venue-contacts .venue-search-form', '.venue-team-role-card.is-selected',
    '.venue-notification-switch[aria-checked="true"] > .venue-switch-track']) assert.ok(period.selector.includes(selector), selector);
  assert.equal(important(period.nodes.find(node => node.selector === "&::before"), "background"), "var(--android-brand)");
  assert.ok(matches('.venue-notification-switch[aria-checked="false"] > .venue-switch-track', "background-image", "var(--android-button)"));
  for (const selector of [".venue-team-role-card:not(.is-selected)", ".venue-activity-list > div",
    ".dashboard-account-controls", ".venue-preference-row", ".venue-roster-stickers", ".venue-tv-launch-button"]) {
    assert.ok(matches(selector, "background-image", "var(--android-card)"), selector);
  }
});

test("Android dark keeps the page visible between Club reports and brightens the disclosure arrows", () => {
  const cards = [];
  const arrows = [];
  sheet.walkRules(rule => {
    if (important(rule, "background-image") === "var(--android-card)") cards.push(rule.selector);
    if (rule.selector.includes("html[data-android-dimmed] #venue-overview .venue-report-chevron")) arrows.push(rule);
  });
  const sections = cards.filter(selector => selector.includes(".venue-dashboard-section:"));
  assert.ok(sections.length);
  for (const selector of sections) {
    assert.match(selector, /\.venue-dashboard-section:not\(\.venue-roster-panel,\s*\.venue-results-panel\)/);
  }
  for (const name of [".venue-auto-category", ".venue-supporting-disclosure", ".venue-value-methodology"]) {
    assert.ok(cards.some(selector => selector.includes(name)), name);
  }
  assert.ok(arrows.some(rule => important(rule, "filter") === "contrast(0) brightness(2)"));
});

test("Club table alerts and Results let the corrected parent card show through", () => {
  const rules = [];
  sheet.walkRules(rule => rules.push(rule));
  const ruleFor = selector => rules.find(rule => rule.selector.includes(selector));
  for (const selector of ["#table-requests .ir-push-settings", ".venue-results-summary"]) {
    assert.equal(important(ruleFor(selector), "background"), "transparent", selector);
  }
  const inbox = ruleFor("#table-requests .ir-empty::before");
  assert.ok(inbox.selector.includes(".venue-guest-empty::before"));
  assert.match(important(inbox, "background-image"), /^url\("data:image\/png/);
  const buttons = ruleFor("#table-requests .ir-alert-controls > button");
  assert.equal(important(buttons, "width"), "100%");
  assert.equal(important(buttons, "margin-block-start"), "8px");
});

test("Club information, hours and real deal sections keep their Android surfaces and states", () => {
  const source = read("app/dashboard/VenueDashboardPanels.tsx");
  assert.match(source, /className="venue-contract-deal-list"[^]*?<section className=\{deal\.isActive/);
  const rules = [];
  sheet.walkRules(rule => rules.push(rule));
  const matches = (selector, property, value) => rules.some(rule =>
    rule.selector.includes(selector) && important(rule, property) === value);
  for (const selector of [".venue-review-package dl > div", ".venue-club-deals .venue-contract-deal-list > section"]) {
    assert.ok(matches(selector, "background-image", "var(--android-raised)"), selector);
  }
  assert.ok(matches(".venue-review-hours :is(th, td)", "background", "transparent"));
  assert.ok(matches(".venue-review-hours th", "white-space", "nowrap"));
  const live = rules.find(rule => rule.selector.includes(".is-live .venue-contract-deal-state"));
  assert.ok(live.selector.includes(".venue-live-pill:not(.is-draft)"));
  assert.ok(matches("section:not(.is-live) .venue-contract-deal-state", "background-image", "var(--android-button)"));
});

test("Club controls and notification buttons cannot repaint over the corrected Android colors", () => {
  const rules = [];
  sheet.walkRules(rule => rules.push(rule));
  const face = rules.find(rule => rule.selector.includes("#table-requests .ir-alert-controls > button:enabled"));
  assert.equal(face.parent.params, "dancr-actions");
  assert.equal(important(face, "background-image"), "var(--android-button)");
  assert.equal(important(face.nodes.find(node => node.selector === "&::before"), "content"), "none");
  for (const selector of [".venue-contract-preview", '.venue-deal-request-actions > button[aria-expanded="false"][data-action-state="idle"]:enabled',
    ".venue-campaign-toggle:enabled", "#venue-support > button", ".notification-mark-read-button:enabled", "#venue-guides"]) {
    assert.ok(face.selector.includes(selector), selector);
  }
  const disabled = rules.find(rule => rule.selector.includes(".venue-campaign-content form") && rule.selector.endsWith(":disabled"));
  assert.equal(important(disabled, "background-image"), "var(--android-raised)");
  assert.equal(important(disabled.nodes.find(node => node.selector === "&::before"), "content"), "none");
  assert.equal(important(rules.find(rule => rule.selector.includes(".venue-campaign-content label")), "color"), "var(--dash-secondary)");
  const support = rules.find(rule => rule.selector === "& #venue-support");
  assert.equal(support.parent.params, "(max-width: 480px)");
  assert.equal(important(support, "grid-template-columns"), "minmax(0, 1fr)");
  const primary = rules.find(rule => rule.selector.includes('.venue-campaign-content form button[type="submit"]:enabled'));
  assert.equal(important(primary.nodes.find(node => node.selector === "&::before"), "background"), "var(--android-brand)");
  assert.equal(important(rules.find(rule => rule.selector === "& button.notification-row::before"), "content"), "none");
  assert.ok(rules.some(rule => rule.selector.includes(".notification-row") && important(rule, "background-image") === "var(--android-raised)"));
});

test("the dimmed VIP lounge keeps champagne accents, charcoal controls and separate photo corrections", () => {
  const rules = [];
  sheet.walkRules(rule => { if (rule.selector.includes("#vip-dashboard")) rules.push(rule); });
  const matches = (selector, prop, value) => rules.some(rule =>
    rule.selector.includes(selector) && important(rule, prop) === value);
  for (const selector of [".vip-identity-mark", ".vip-calendar-mark", ".vip-summary-card", ".vip-credentials-credential-icon"]) {
    assert.ok(matches(selector, "filter", 'url("#vip-champagne")'), selector);
  }
  const matrix = read("app/vip/VipDashboard.tsx").match(/id="vip-champagne"[^>]*>\s*<feColorMatrix type="matrix" values="([^"]+)"/);
  const values = matrix[1].split(/\s+/).map(Number);
  assert.deepEqual([4, 9, 14].map(i => Math.round(values[i] * 255)), [216, 186, 122]);
  assert.deepEqual(values.slice(15), [0, 0, 0, 1, 0]);
  assert.ok(matches(".vip-selection-icon", "filter", "brightness(1.42)"));
  assert.ok(matches(".vip-mobile-continue strong", "filter", 'url("#vip-champagne")'));
  assert.ok(matches(".vip-mobile-continue .vip-primary:enabled", "border", "0"));
  for (const selector of [".vip-roster-header::before", ".vip-selected-summary"]) {
    assert.ok(matches(selector, "background-image", "var(--android-card)"), selector);
  }
  for (const selector of [".vip-request-actions", ".vip-credentials-credential-option", ".vip-memberships button"]) {
    assert.ok(matches(selector, "background-image", "var(--android-glass)"), selector);
  }
});

test("dancer and VIP badges retain amber numbers on brown alongside VIP controls on dimmed Android", async () => {
  const rules = sheet.nodes.find(node => node.name === "media").nodes
    .find(node => node.params === "dancr-dashboard").nodes;
  const root = rules.find(node => node.selector === "html[data-android-dimmed] #vip-dashboard");
  const badge = rules.find(node => node.selector?.includes(".dashboard-nav-count"));
  assert.ok(badge.selector.includes(".dancer-dashboard-nav") && badge.selector.includes(".vip-dashboard-nav"));
  assert.doesNotMatch(badge.selector, /aria-current|aria-selected/);
  for (const [rule, name, hex] of [[badge, "--android-nav-badge", "382e1b"], [root, "--android-vip-edge", "434349"]]) {
    const tile = rule.nodes.find(node => node.prop === name);
    const encoded = tile.value.match(/base64,([^"]+)/)[1];
    const pixel = await sharp(Buffer.from(encoded, "base64")).raw().toBuffer();
    assert.equal(pixel.map(value => value / 2).toString("hex"), hex);
  }
  const edges = root.nodes.find(node => node.selector?.includes(".dashboard-settings-link"));
  for (const selector of [".vip-mobile-continue", ".dashboard-account-controls", ".dashboard-settings-link"]) {
    assert.ok(edges.selector.includes(selector));
  }
  assert.equal(important(edges, "background-image"), "var(--android-card), var(--android-vip-edge)");
  assert.equal(important(edges, "background-clip"), "padding-box, border-box");
  assert.equal(important(badge, "background-image"), "var(--android-nav-badge)");
  assert.equal(important(badge.nodes.find(node => node.selector === "& > span"), "filter"), 'url("#dashboard-count-ink")');
  const follow = root.nodes.filter(node => node.selector?.includes(".vip-dancer-follow"));
  assert.equal(important(follow.find(node => node.selector.endsWith('[aria-pressed="true"] svg')), "filter"), 'url("#vip-following-ink")');
  assert.equal(important(follow.find(node => node.selector.endsWith('[aria-pressed="false"] svg')), "filter"), "contrast(0) brightness(2)");
  for (const [file, id, rgb] of [
    ["app/layout.tsx", "dashboard-count-ink", [245, 185, 66]],
    ["app/vip/VipDashboard.tsx", "vip-following-ink", [34, 197, 94]],
  ]) {
    const values = read(file).split('id="' + id + '"')[1].match(/values="([^"]+)"/)[1].split(/\s+/).map(Number);
    assert.deepEqual([4, 9, 14].map(i => Math.round(values[i] * 255)), rgb);
    assert.deepEqual(values.slice(15), [0, 0, 0, 1, 0]);
  }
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

test("guides use the Android dimming probe with protected cards, copy and available downloads", () => {
  assert.match(read("app/components/DashboardAndroidPaint.tsx"), /\|guides\|/);
  const styles = postcss.parse(read("app/guides/guides.css"));
  const protectedStyles = styles.nodes.find(node => node.params === "screen and (forced-colors: none)");
  assert.ok(protectedStyles);
  protectedStyles.walkRules(rule => assert.match(rule.selector, /^(html\[data-android-dimmed\]|&)/));
  const css = protectedStyles.toString();
  assert.match(css, /\.guide-card, \.guides-reference[\s\S]*?var\(--android-dialog\)/);
  assert.match(css, /\.guide-card p, \.guide-card-top/);
  assert.match(css, /button:enabled:not\(\.guide-cheat\)[\s\S]*?auth-brand-violet/);
});

test("the Guides back link overrides the transparent action only on dimmed Android screens", () => {
  const styles = postcss.parse(read("app/guides/guides.css"));
  const rules = [];
  styles.walkRules(/\.dancr-home-back/, rule => rules.push(rule));
  assert.equal(rules.length, 1);
  const [back] = rules;
  assert.equal(back.parent.parent.params, "screen and (forced-colors: none)");
  assert.equal(back.parent.params, "dancr-actions");
  assert.equal(back.selector, "html[data-android-dimmed] .operations-guides .guides-topline .dancr-home-back");
  assert.equal(important(back, "background-image"), "var(--android-control)");
  assert.equal(important(back, "border-color"), "transparent");
  assert.equal(important(back, "color"), "#fff");
  assert.equal(important(back, "-webkit-text-fill-color"), "currentColor");
});
