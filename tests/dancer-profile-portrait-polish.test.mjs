import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import postcss from "postcss";
import sharp from "sharp";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const css = postcss.parse(read("public/dancer-profile-details.css"));
const tokens = postcss.parse(read("public/dancr-brand-tokens.v1.css")).nodes.find(rule => rule.selector === ":root");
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

test("mobile portraits, controls and both media tabs share the home dancer grid edges", () => {
  const layout = postcss.parse(read("public/dancer-profile-layout.css"));
  const frame = layout.nodes.flatMap(node => node.nodes || []).find(rule =>
    rule.nodes?.some(d => d.prop === "--profile-frame-inset"));
  assert.equal(value(frame, "padding"), "8px var(--profile-frame-inset) 0");

  const photo = findRule(/^& > :is\(\.profile-featured-column, \.profile-portrait-info\)$/);
  assert.equal(value(photo, "width"), "auto");
  assert.equal(value(photo, "justify-self"), "stretch");
  const inset = findRule(/^& > :is\(\.profile-featured-column, \.profile-portrait-info\),/);
  assert.equal(inset.parent, photo.parent);
  assert.equal(inset.parent.params, "(max-width: 720px)");
  assert.match(inset.parent.parent.selector, /:is\(#profileBackdrop #profileModal, \.public-profile-shell\).*\[data-profile-layout="portrait-details"\]$/);
  assert.deepEqual(inset.selectors, [photo.selector, "& :is(.profile-modal-header-controls, .profile-titlebar-controls)"]);
  assert.equal(value(inset.parent, "--profile-discovery-offset"), "calc(var(--dancr-discovery-inset) - var(--profile-frame-inset))");
  assert.equal(value(inset, "margin-inline"), "var(--profile-discovery-offset)");

  const media = findRule(/> :is\(\.profile-modal-media, \.profile-media-section\)$/);
  assert.equal(value(media, "margin"), "var(--dancr-content-gap) var(--profile-discovery-offset, 0px) 0");
  assert.equal(value(media, "padding"), "0");
  const metrics = findRule(/:is\(\.profile-activity-metrics, \.profile-header-metrics\)$/);
  assert.match(value(metrics, "margin"), /var\(--profile-discovery-offset,/);
  const grid = layout.nodes.find(rule => rule.selector?.endsWith(":is(#modalGallery, .profile-media-grid)")
    && rule.nodes.some(node => node.prop === "grid-template-columns"));
  assert.equal(value(grid, "width"), "100%");
  assert.equal(value(grid, "grid-template-columns"), "repeat(3, var(--dancr-dancer-column-width, minmax(0, 1fr)))");
  assert.equal(value(grid, "justify-content"), "center");
  assert.equal(value(grid, "gap"), "var(--dancr-media-grid-gap, 7px)");
});

test("dimmed Android restores the same Working now fill on profiles and TV without filtering the text or dot", async () => {
  const badge = findRule(/\.schedule-live > \.profile-schedule-primary, \.profile-working-destination > \.profile-live-state\)$/);
  const feed = postcss.parse(read("public/profile-media-card-feed.css"));
  const tv = feed.nodes.find(node => node.selector?.endsWith(".home-tv-feed-schedule.is-now"));
  assert.match(tv.selector, /\.profile-media-schedule\.is-now/);
  for (const rule of [badge, tv]) {
    assert.match(value(rule, "background"), /var\(--dancr-color-background\) linear-gradient/);
    const media = rule.nodes.find(node => node.params === "screen and (forced-colors: none)");
    const correction = media.nodes.find(node => node.selector.includes("html[data-android-dimmed]"));
    assert.match(correction.selector, /\.venue-embed-profile-page\[data-guest-dimmed\]/);
    assert.deepEqual(correction.nodes.map(node => node.prop), ["background-image"]);
    assert.equal(value(correction, "background-image"), "var(--android-working-now)");
  }
  const shared = postcss.parse(read("public/dancr-ui-consistency.v1.css"));
  let png;
  shared.walkDecls("--android-working-now", decl => { png = decl.value.match(/base64,([^"]+)/)[1]; });
  const pixel = await sharp(Buffer.from(png, "base64")).raw().toBuffer();
  const tokens = read("public/dancr-brand-tokens.v1.css");
  const rgb = name => Buffer.from(tokens.match(new RegExp("--dancr-color-" + name + ": #([a-f0-9]{6});"))[1], "hex");
  const live = rgb("live");
  const tint = Number(value(badge, "--profile-working-pill-tint").match(/(\d+)%/)[1]) / 100;
  const face = rgb("background").map((channel, i) => Math.round(channel * (1 - tint) + live[i] * tint));
  assert.deepEqual(pixel.map(channel => channel / 2), face);
});

test("live profiles and TV tighten only the avatar-to-club gap and keep the deal centered", () => {
  const feed = postcss.parse(read("public/profile-media-card-feed.css"));
  const gap = "--dancr-profile-status-venue-gap";
  const live = feed.nodes.find(rule => rule.selectors?.includes(".home-tv-feed-context:has(> .home-tv-feed-live-profile)"));
  assert.equal(value(feed.nodes.find(rule => rule.selector === ":root"), gap), "6px");
  assert.equal(value(live, gap), "2px");
  assert.deepEqual(live.selectors, [
    ".home-tv-feed-context:has(> .home-tv-feed-live-profile)",
    ".profile-portrait-copy > .profile-shift-card:has(.profile-modal-avatar, .profile-titlebar-avatar)",
  ]);
  const tv = feed.nodes.find(rule => rule.selector?.endsWith("#results.home-tv-feed .home-tv-feed-context"));
  assert.equal(value(tv, "gap"), "var(--dancr-profile-status-venue-gap) var(--dancr-profile-column-gap)");
  const shift = findRule(/\.profile-portrait-copy > \.profile-shift-card$/);
  assert.equal(value(shift, "gap"), "var(--dancr-profile-status-venue-gap)");
  assert.equal(value(findRule(/\.profile-working-destination$/), "gap"), "var(--dancr-profile-status-venue-gap)");
  const overrides = [];
  css.walkDecls("--dancr-profile-status-venue-gap", decl => overrides.push(decl.value));
  assert.deepEqual(overrides, []);
  assert.equal(value(shift, "align-self"), "center");
  assert.equal(value(findRule(/\.profile-portrait-copy > \.profile-tonight-deal$/), "align-self"), "center");
});

test("Free Entry stays in place while the live identity, status and club move up together", () => {
  const feed = postcss.parse(read("public/profile-media-card-feed.css"));
  const lift = feed.nodes.find(rule => rule.selector?.includes(".profile-portrait-copy:has(> .profile-shift-card"));
  assert.equal(value(lift, "translate"), "0 -10px");
  const [portrait, tv] = lift.selectors.map(selector => selector.replace(/\s+/g, " "));
  assert.match(portrait, /:is\(\.schedule-live, \.is-now\)/);
  assert.ok(portrait.includes(":has(> .profile-tonight-deal button:not([hidden]).free-entry-cta)"));
  assert.ok(portrait.endsWith("> :is(.profile-portrait-person, .profile-titlebar-person, .profile-shift-card)"));
  assert.ok(tv.includes(":has(.home-tv-feed-live-profile):has(.home-tv-feed-deal-action:not([hidden]))"));
  assert.ok(tv.endsWith(" :is(.home-tv-feed-dancer, .home-tv-feed-live-profile, .home-tv-feed-venue)"));
});

test("mobile portraits and live TV leave space for Spearmint Rhino beside Free Entry", () => {
  const feed = postcss.parse(read("public/profile-media-card-feed.css"));
  const root = feed.nodes.find(rule => rule.selector === ":root");
  const mobile = feed.nodes.filter(rule => rule.params === "(max-width: 720px)").flatMap(rule => rule.nodes);
  const offer = mobile.find(rule => rule.nodes?.some(node => node.prop === "--dancr-profile-deal-column"));
  assert.deepEqual(offer.selectors, [
    ".profile-portrait-copy:has(> .profile-tonight-deal button.free-entry-cta:not([hidden]))",
    ".home-tv-feed-context:has(> .home-tv-feed-live-profile):has(.home-tv-feed-deal-action:not([hidden]))",
  ]);
  assert.equal(value(offer, "--dancr-profile-deal-column"), "max-content");
  assert.equal(value(offer, "--dancr-profile-column-gap"), "var(--dancr-profile-icon-gap)");

  // At 360 CSS pixels the name uses about 119px. Allow for different button fonts.
  const px = key => parseFloat(value(root, "--dancr-profile-" + key));
  const inset = parseFloat(read("public/dancr-aesthetic.v1.css").match(/--dancr-discovery-inset: max\(([\d.]+)px/)[1]);
  const pinGap = parseFloat(value(tokens, "--dancr-club-pin-gap"));
  const row = 360 - 2 * (inset + px("copy-inset")) - px("avatar-size") - px("icon-gap") - pinGap;
  for (const button of [101, 107, 112]) assert.ok(row - button >= 120);
});

test("off-shift profiles align the status and alert with the live avatar and club columns", () => {
  const status = findRule(/^& \.profile-empty-state/);
  const alert = status.nodes.find(node => node.selector?.startsWith("& + .profile-working-alert"));
  const club = findRule(/^&:has\(\.profile-modal-avatar, \.profile-titlebar-avatar\) :is\(\.profile-venue-destination/);
  assert.equal(status.parent, club.parent);
  assert.equal(value(status, "align-items"), "center");
  assert.equal(value(status, "gap"), "var(--dancr-profile-icon-gap)");
  assert.equal(value(alert, "grid-template-columns"), value(club, "grid-template-columns"));
  assert.equal(value(alert, "gap"), value(status, "gap"));
  assert.equal(value(alert.nodes.find(node => node.selector === "& > svg"), "justify-self"), "center");
  assert.equal(value(alert.nodes.find(node => node.selector === "& > span"), "white-space"), "normal");
});

test("full-profile variants match the Home baseline without moving controls or requiring a shift", () => {
  const feed = postcss.parse(read("public/profile-media-card-feed.css"));
  const home = feed.nodes.find(rule => rule.selector?.includes(".profile-portrait-copy:has(> .profile-shift-card"));
  const baseline = findRule(/^&:is\(\.public-profile-shell \*, html\.internal-profile-embed \*, #profileModal/);
  assert.match(baseline.selector, /data-public-dancer-id=""/);
  assert.match(baseline.selector, /\.profile-shift-card \.profile-empty-state/);
  assert.equal(value(baseline, "translate"), value(home, "translate"));
  assert.ok(baseline.selector.endsWith("> :is(.profile-portrait-person, .profile-titlebar-person, .profile-shift-card)"));
  const empty = findRule(/^&:has\(> \.profile-shift-card > \.profile-working-destination:empty\)/);
  assert.equal(value(empty, "grid-template-rows"), "auto");
  assert.equal(value(empty.nodes.find(node => node.selector === "& > .profile-shift-card"), "display"), "none");
  const feedback = findRule(/#vip-profile-feedback\)$/);
  assert.equal(value(feedback, "grid-area"), "2 / 1 / 3 / -1");
  assert.equal(value(feedback.nodes.find(node => node.selector === "&:empty"), "display"), "none");
  const preview = findRule(/^&:not\(:has\(> \.profile-shift-card\)\)/);
  assert.equal(value(preview, "row-gap"), "var(--dancr-profile-copy-gap)");
  assert.equal(value(preview.nodes.find(node => node.selector === "& > .profile-titlebar-avatar"), "grid-row"), "2");
  const request = findRule(/\.profile-portrait-copy :is\(\.vip-profile-queue-action, \.vip-profile-request-action\)$/);
  const offer = findRule(/\.profile-portrait-copy > \.profile-tonight-deal$/);
  for (const property of ["grid-area", "align-self", "justify-self"]) {
    assert.equal(value(request, property), value(offer, property));
  }
});

test("TV matches the Home portrait bottom inset and offer height while leaving the seek track clear", () => {
  const home = findRule(/> \.profile-portrait-info$/);
  const inset = value(home, "padding").split(" ")[2];
  const feed = postcss.parse(read("public/profile-media-card-feed.css"));
  const tv = feed.nodes.find(rule => rule.selector === "#results.home-tv-feed");
  const copy = feed.nodes.find(rule => rule.selector?.endsWith(".home-tv-feed .home-tv-feed-copy"));
  const fullscreen = feed.nodes.find(rule => rule.selector?.startsWith("#results.home-tv-feed:is(.is-fullscreen-feed"));
  assert.equal(value(tv, "--dancr-media-copy-bottom"), inset);
  assert.equal(value(copy, "bottom"), "0");
  assert.equal(value(copy, "padding-bottom"), "var(--dancr-media-copy-bottom)");
  assert.equal(value(fullscreen, "--dancr-media-copy-bottom"), "calc(" + inset + " + env(safe-area-inset-bottom, 0px))");

  const actions = feed.nodes.find(node => node.name === "layer" && node.params === "dancr-actions");
  const offer = actions.nodes.find(rule => rule.selector?.endsWith(".home-tv-feed-deal-action"));
  const homeOffer = findRule(/\.profile-portrait-copy :is\(\.free-entry-cta,/);
  for (const prop of ["min-height", "height"]) assert.equal(value(offer, prop), value(homeOffer, prop));

  const base = postcss.parse(read("src/live-shell/styles/override-styles-01-main-stack-main-stack.css"));
  const layer = selector => Number(value(base.nodes.find(rule => rule.selector === selector), "z-index"));
  const track = base.nodes.find(rule => rule.selector === ".home-tv-feed-progress");
  assert.ok(parseFloat(value(track, "bottom")) + parseFloat(value(track, "height")) < parseFloat(inset));
  const seek = Number(value(feed.nodes.find(rule => rule.selector?.endsWith(".home-tv-feed-scrubber")), "z-index"));
  assert.ok(layer(".home-tv-feed-poster") < seek && seek < layer(".home-tv-feed-copy"));
});

test("the action buttons clear a centered offer when a club wraps above its distance", () => {
  const shell = findRule(/\[data-profile-layout="portrait-details"\]$/);
  const distance = findRule(/^&:has\(> \.profile-tonight-deal\):has\(\.profile-venue-distance:not\(\[hidden\]\)\)$/);
  assert.equal(value(shell, "--profile-rail-bottom"), "84px");
  assert.equal(value(distance, "--profile-rail-bottom"), "104px");
  const tv = postcss.parse(read("public/profile-media-card-feed.css"));
  const rail = tv.nodes.find(node => node.selector?.endsWith(".home-tv-feed-slide:has(.home-tv-feed-deal-action)"));
  const tvDistance = rail.nodes.find(node => node.selector?.includes(".home-tv-feed-venue-distance:not([hidden])"));
  assert.match(value(rail, "--dancr-media-actions-bottom"), /\+ 74px\)$/);
  assert.match(value(tvDistance, "--dancr-media-actions-bottom"), /\+ 88px\)$/);
});

test("live portraits center the pin below the avatar and move just the club and distance 4px closer", () => {
  const shift = findRule(/\.profile-portrait-copy > \.profile-shift-card$/);
  const row = findRule(/^&:has\(\.profile-modal-avatar, \.profile-titlebar-avatar\) :is\(\.profile-venue-destination, \.profile-working-copy\)$/);
  const venue = findRule(/\[data-profile-layout="portrait-details"\] :is\(\.profile-venue-destination, \.profile-working-copy\)$/);
  const pin = row.nodes.find(node => node.selector === "& > :is(.venue-dot, svg)");
  const distance = row.nodes.find(node => node.selector === "&:has(.profile-venue-distance)");
  assert.equal(row.parent, shift);
  assert.equal(value(row, "display"), "grid");
  assert.equal(value(row, "grid-template-columns"), "var(--dancr-profile-avatar-size) minmax(0, 1fr)");
  assert.equal(value(pin, "justify-self"), "center");
  assert.equal(value(venue, "gap"), "var(--dancr-profile-icon-gap) var(--dancr-club-pin-gap)");
  assert.equal(value(tokens, "--dancr-club-pin-gap"), "4px");
  assert.equal(value(distance, "grid-template-areas"), '"pin name" ". distance"');
});

test("other dancer cards and standalone TV use the same club pin spacing", () => {
  const shared = postcss.parse(read("public/dancr-ui-consistency.v1.css"));
  const links = shared.nodes.filter(rule => rule.nodes?.some(node =>
    node.prop === "column-gap" && node.value === "var(--dancr-club-pin-gap)"));
  const selectors = links.flatMap(rule => rule.selectors).join(" ");
  for (const name of ["home-dancer-grid-venue", "tv-card-venue-line", "home-discovery-feed-venue", "card-venue-line"]) {
    assert.ok(selectors.includes("." + name), name);
  }
});

test("the live avatar sits 8px outside the centered Working now pill and replaces the dot", () => {
  const pill = findRule(/^&:has\(> :is\(\.profile-modal-avatar, \.profile-titlebar-avatar\)\)$/);
  const avatar = pill.nodes.find(rule => rule.selector?.startsWith("& > :is("));
  const dot = pill.nodes.find(rule => rule.selector === "&::before");
  assert.equal(value(dot, "display"), "none");
  const shared = postcss.parse(read("public/profile-media-card-feed.css")).nodes.find(node => node.selector === ":root");
  assert.equal(value(shared, "--dancr-profile-avatar-size"), "48px");
  assert.equal(value(shared, "--dancr-profile-pill-height"), "28px");
  assert.equal(value(shared, "--dancr-profile-icon-gap"), "8px");
  assert.equal(value(pill, "--avatar-space"), "calc(var(--dancr-profile-avatar-size) + var(--dancr-profile-icon-gap))");
  assert.equal(value(pill, "margin-inline-start"), "var(--avatar-space)");
  assert.equal(value(pill, "max-width"), "calc(100% - var(--avatar-space))");
  assert.equal(value(pill, "position"), "relative");
  assert.equal(value(pill, "overflow"), "visible");
  assert.equal(value(avatar, "position"), "absolute");
  assert.equal(value(avatar, "inset-inline-end"), "calc(100% + var(--dancr-profile-icon-gap))");
  assert.equal(value(avatar, "top"), "50%");
  assert.equal(value(avatar, "translate"), "0 -50%");
  const portrait = findRule(/\[data-profile-layout="portrait-details"\] :is\(\.profile-modal-avatar, \.profile-titlebar-avatar\)$/);
  for (const dimension of ["width", "min-width", "height"]) {
    assert.equal(value(portrait, dimension), "var(--dancr-profile-avatar-size)");
    assert.ok(!avatar.nodes.some(node => node.prop === dimension));
  }
  assert.equal(value(pill, "min-height"), "var(--dancr-profile-pill-height)");
  assert.equal(value(pill, "margin-block"), "calc((var(--dancr-profile-avatar-size) - var(--dancr-profile-pill-height)) / 2)");
});

test("Working now and its avatar share a green ring, including the modal photo brightness adjustment", () => {
  const pill = findRule(/^&:has\(> :is\(\.profile-modal-avatar, \.profile-titlebar-avatar\)\)$/);
  const outline = pill.nodes.find(node => node.selector === "&::after");
  const pair = pill.nodes.find(node => node.selector === "&::after, & > :is(.profile-modal-avatar, .profile-titlebar-avatar)");
  assert.equal(value(pill, "border"), "0");
  assert.equal(value(pill, "padding"), "0 12px");
  assert.equal(value(outline, "inset"), "0");
  assert.equal(value(outline, "border-radius"), "inherit");
  assert.equal(value(outline, "pointer-events"), "none");
  assert.equal(value(pair, "border"), "2px solid var(--dancr-color-live)");
  assert.equal(value(pair, "box-sizing"), "border-box");
  assert.equal(value(pair, "box-shadow"), "none");

  const theme = postcss.parse(read("public/dancr-aesthetic.v1.css"));
  const filters = [];
  theme.walkDecls("filter", decl => {
    if (!decl.parent.selector?.includes("#profileBackdrop .profile-modal-avatar.has-photo")) return;
    assert.ok(decl.parent.selector.includes(".profile-schedule-primary:where(:has(> .profile-modal-avatar.has-photo))::after"));
    filters.push(decl.value);
  });
  assert.equal(filters.length, 3, "standard, Android and dimmed Android exposure");
});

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
  assert.equal(value(check, "color"), "#fff");
  assert.ok(!check.nodes.some(node => node.prop === "--dancr-circle-icon-filter"), "Going uses the same Android white correction as the calendar");
});

test("the dashboard, public and branded Back arrows match the homepage through the profile handoff", () => {
  const shell = read("src/live-shell/shell.html");
  const path = shell.match(/id="modalClose"[^>]*>\s*<svg[^>]*><path d="([^"]+)"/)?.[1];
  assert.ok(path);
  const layout = postcss.parse(read("public/dancer-profile-layout.css"));
  let home;
  layout.walkRules(/#profileModal\.profile-split-layout #modalClose,.*\) > svg$/, rule => { home = rule; });
  assert.equal(value(home, "width"), "22px");
  assert.equal(value(home, "height"), "22px");
  assert.equal(value(home, "stroke-width"), "1.8");
  for (const file of ["app/internal/FullProfileDialog.tsx", "app/dancers/[slug]/ProfileNavigationActions.tsx", "app/embed/venues/[slug]/route.ts"]) {
    const arrow = read(file).match(/class(?:Name)?="public-profile-close"[^]*?<svg([^>]*)>\s*<path d="([^"]+)"/);
    assert.equal(arrow?.[2], path, file);
    assert.match(arrow[1], /stroke(?:Width|-width)="1\.8"/);
    assert.match(arrow[1], /width="22" height="22"/);
  }
  const icon = findRule(/:is\(#modalClose, \.public-profile-close\) > svg$/);
  assert.match(icon.selector, /html:is\(\.is-android, \.is-samsung-browser\)/);
  assert.match(icon.selector, /:is\(#profileModal, \.public-profile-shell\)\[data-profile-layout="portrait-details"\]/);
  assert.equal(icon.parent.params, "screen and (forced-colors: none)");
  assert.equal(icon.parent.parent.params, "dancr-palette.circle-controls");
  assert.equal(value(icon, "color"), "#fff");
  assert.equal(value(icon, "stroke"), "currentColor");
  assert.equal(value(icon, "color-scheme"), "only dark");
  assert.ok(!icon.nodes.some(node => node.prop === "filter" || node.prop === "--dancr-circle-icon-filter"));
  const shared = postcss.parse(read("public/dancr-ui-consistency.v1.css"));
  let glyphs;
  shared.walkRules(/:is\(#modalClose, \.public-profile-close\),[^]*?\.action-icon,/, rule => { glyphs = rule; });
  assert.match(glyphs.toString(), /html\[data-android-dimmed\]/);
  assert.match(glyphs.toString(), /contrast\(0\) brightness\(2\)/);
});

test("club labels stay above the name and use the profile accent without changing Home or TV", () => {
  const label = findRule(/^&:is\(\.public-profile-shell \*, html\.internal-profile-embed \*, .*::before$/);
  assert.match(label.parent.selector, /:is\(\.modal-identity, \.profile-titlebar-identity\)$/);
  assert.equal(value(label, "order"), "-1");
  assert.equal(value(label, "align-self"), "flex-start");
  assert.equal(value(label, "color"), "var(--profile-label-accent, var(--dancr-color-section-label))");
  const embed = findRule(/^&:is\(\.venue-embed-profile-page \*\)$/);
  assert.equal(value(embed, "--profile-label-accent"), "var(--embed-accent, var(--dancr-color-section-label))");
  const staff = findRule(/\[data-internal-profile-label\] .*\.modal-identity::before$/);
  assert.equal(value(staff, "filter"), 'url("#internal-profile-label") drop-shadow(0 1px 4px #000)');
  assert.match(read("src/live-shell/shell.html"), /id="internal-profile-label"[^>]*>\s*<feColorMatrix id="internal-profile-label-color"/);
  assert.match(read("app/embed/venues/[slug]/route.ts"), /class="profile-live-state"><span id="venue-profile-avatar"/);
});

test("Dancer appears in light violet on profiles and linked TV cards and keeps the shadow black on Android", () => {
  const shared = postcss.parse(read("public/dancr-ui-consistency.v1.css"));
  const colors = [];
  const tvLabel = '.home-tv-feed-dancer-copy:has([data-profile-reference]:not([data-profile-reference=""]))::before';
  let label, dimmed;
  shared.walkRules(/:is\(\.modal-identity, \.profile-titlebar-identity\)::before/, rule => {
    assert.ok(rule.selector.includes(tvLabel), "linked TV cards share the profile label and Android correction");
    rule.walkDecls("color", decl => colors.push(decl.value));
    if (rule.nodes.some(node => node.prop === "content" && node.value === '"Dancer" / ""')) label = rule;
    if (rule.nodes.some(node => node.prop === "filter")) dimmed = rule;
  });
  const labels = [];
  shared.walkDecls("content", decl => {
    if (decl.value === '"Dancer" / ""') labels.push(decl.parent);
  });
  assert.equal(labels.length, 1);
  assert.equal(labels[0], label);
  assert.deepEqual(colors, ["var(--dancr-color-section-label)"]);
  assert.equal(value(label, "text-shadow"), "0 1px 4px #000");
  assert.match(dimmed.selector, /\[data-android-dimmed\]/);
  assert.doesNotMatch(dimmed.selector, /:not\(\.internal-profile-embed\)/);
  assert.match(dimmed.selector, /:not\([^)]*\[data-internal-profile-branded\]/);
  assert.match(dimmed.selector, /:not\(:where\([^)]*\.venue-embed-profile-page/);
  assert.equal(value(dimmed, "text-shadow"), "none");
  assert.equal(value(dimmed, "filter"), 'url("#profile-label-violet") drop-shadow(0 1px 4px #000)');
  const embed = postcss.parse(read("public/venue-embed-profile.css"));
  const accents = [];
  embed.walkRules(/\.profile-titlebar-identity::before/, rule => accents.push(value(rule, "filter")));
  assert.deepEqual(accents, ['url("#venue-profile-accent")']);
  for (const file of ["app/layout.tsx", "src/live-shell/shell.html"]) {
    const filter = read(file).match(/<filter id="profile-label-violet" [^>]*="sRGB">\s*<feColorMatrix type="matrix" values="([^"]+)"/);
    assert.ok(filter, file);
    const matrix = filter[1].trim().split(/\s+/).map(Number);
    assert.deepEqual([4, 9, 14].map(i => Math.round(matrix[i] * 255)), [0xa6, 0x88, 0xff], file);
    assert.deepEqual(matrix.slice(15), [0, 0, 0, 1, 0], file);
  }
});

test("the activity panel sits below the portrait and uses masked violet icons", () => {
  const metrics = findRule(/:is\(\.profile-activity-metrics, \.profile-header-metrics\)$/);
  assert.equal(value(metrics, "grid-area"), "3 / 1 / 4 / -1");
  assert.equal(value(metrics, "grid-template-columns"), "repeat(3, minmax(0, 1fr))");
  const icon = findRule(/\[data-profile-metric\] dd::before$/);
  assert.equal(value(icon, "display"), "block");
  assert.match(value(icon, "background"), /var\(--dancr-color-icon-feature/);
  assert.match(value(icon, "mask"), /var\(--profile-metric-icon\)/);
  for (const file of ["public/venue-embed-profile.css", "src/live-shell/styles/internal-profile-embed.css"]) {
    assert.match(read(file), /(?:\.profile-header-metrics|\.is-internal-roster)\s*\{\s*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/);
  }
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
  const entry = findRule(/\.public-profile-shell:not\(\[aria-busy="true"\]\)\)\[data-profile-layout="portrait-details"\]$/);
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
