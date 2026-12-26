import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import postcss from "postcss";
import sharp from "sharp";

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

test("mobile profile portraits follow TV while both galleries use Home's centered dancer columns", () => {
  const home = postcss.parse(read("public/dancr-ui-consistency.v1.css"));
  const directory = home.nodes.find(rule => rule.selector?.includes("#results.home-dancer-grid.home-dancer-three-column")
    && rule.nodes.some(node => node.prop === "grid-template-columns"));
  const gallery = findRule(/^& :is\(#modalGallery, \.profile-media-grid\)$/);
  const frame = gallery.parent;
  assert.equal(frame.parent.params, "(max-width: 720px)");
  assert.match(frame.selector, /#profileBackdrop #profileModal, \.public-profile-shell/);
  assert.match(frame.selector, /:not\(\.dancer-profile-preview-shell\)/);
  assert.equal(value(frame, "--profile-frame-inset"), "inherit");
  assert.equal(value(frame, "--profile-photo-width"), "calc(min(100vw - 2 * var(--profile-frame-inset, 8px), 700px) - 2px)");
  assert.equal(value(frame, "padding-inline"), "var(--profile-photo-inset)");
  const media = frame.nodes.find(rule => rule.selector?.includes(".profile-modal-media, .profile-media-section"));
  assert.equal(value(media, "margin-inline"), "calc(var(--profile-frame-inset, 8px) - var(--profile-photo-inset))");
  for (const property of ["grid-template-columns", "justify-content"]) {
    assert.equal(value(gallery, property), value(directory, property));
    assert.ok(gallery.nodes.find(node => node.prop === property).important, "override legacy modal alignment");
  }
});

test("dimmed Android restores the same Working Now fill on profiles and TV without filtering the text or dot", async () => {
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

test("profiles and TV share the avatar row gap and keep the deal centered", () => {
  const feed = postcss.parse(read("public/profile-media-card-feed.css"));
  const gap = "--dancr-profile-status-venue-gap";
  const live = feed.nodes.find(rule => rule.selectors?.includes(".home-tv-feed-context:has(> .home-tv-feed-live-profile)"));
  assert.equal(value(feed.nodes.find(rule => rule.selector === ":root"), gap), "6px");
  assert.equal(value(live, gap), "2px");
  assert.deepEqual(live.selectors, [
    ".home-tv-feed-context:has(> .home-tv-feed-live-profile)",
    ".home-tv-feed-context:has(> .home-tv-feed-inactive-profile)",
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

test("both TV states lift the same three rows without moving Free Entry", () => {
  const feed = postcss.parse(read("public/profile-media-card-feed.css"));
  const lift = feed.nodes.find(rule => rule.selector?.includes(".profile-portrait-copy:has(> .profile-shift-card"));
  assert.equal(value(lift, "translate"), "0 -10px");
  const [portrait, tv] = lift.selectors.map(selector => selector.replace(/\s+/g, " "));
  assert.match(portrait, /:is\(\.schedule-live, \.is-now\)/);
  assert.ok(portrait.includes(":has(> .profile-tonight-deal button:not([hidden]).free-entry-cta)"));
  assert.ok(portrait.endsWith("> :is(.profile-portrait-person, .profile-titlebar-person, .profile-shift-card)"));
  assert.ok(tv.startsWith(".home-tv-feed-copy:has(.home-tv-feed-live-profile, .home-tv-feed-inactive-profile) "));
  assert.ok(tv.endsWith(" :is(.home-tv-feed-dancer, .home-tv-feed-live-profile, .home-tv-feed-inactive-profile, .home-tv-feed-venue, .home-tv-feed-working-alert)"));
});

test("Home and standalone profiles keep club names and shift alerts 4px from the icon under the avatar", () => {
  const status = findRule(/^& \.profile-empty-state/);
  const row = findRule(/^& :is\(\.profile-venue-destination, \.profile-working-copy, \.profile-working-alert:not\(\[hidden\]\)\)$/);
  assert.equal(status.parent, row.parent);
  assert.match(row.parent.selector, /:is\(#profileBackdrop #profileModal, \.public-profile-shell\).*\.profile-portrait-copy > \.profile-shift-card$/);
  assert.equal(value(status, "align-items"), "center");
  assert.equal(value(status, "gap"), "var(--dancr-profile-icon-gap)");
  assert.equal(value(row, "display"), "grid");
  assert.equal(value(row, "align-items"), "center");
  assert.equal(value(row, "grid-template-columns"), "calc((var(--dancr-profile-avatar-size) + var(--dancr-profile-icon-size)) / 2) minmax(0, 1fr)");
  assert.equal(value(row, "column-gap"), "4px");
  const icons = row.nodes.find(node => node.selector === "& > :is(.venue-dot, svg, .action-icon)");
  assert.equal(value(icons, "justify-self"), "end");
  const size = icons.nodes.find(node => node.selector === "&, & > svg");
  for (const prop of ["width", "min-width", "height"]) assert.equal(value(size, prop), "var(--dancr-profile-icon-size)");
  const club = row.nodes.find(node => node.selector === "& :is(.profile-venue-name, strong)");
  assert.equal(value(club, "-webkit-line-clamp"), "2");
  const distance = row.nodes.find(node => node.selector === "&:has(.profile-venue-distance)");
  assert.equal(value(distance, "grid-template-areas"), '"pin name" ". distance"');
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
  assert.ok(rail.selectors.includes("#results.home-tv-feed .home-tv-feed-slide:has(.home-tv-feed-live-profile, .home-tv-feed-inactive-profile)"));
  const tvDistance = rail.nodes.find(node => node.selector?.includes(".home-tv-feed-venue-distance:not([hidden])"));
  assert.match(value(rail, "--dancr-media-actions-bottom"), /\+ 74px\)$/);
  assert.match(value(tvDistance, "--dancr-media-actions-bottom"), /\+ 88px\)$/);
});

test("portrait club and follow copy match TV typography, row height and notification link sizing", () => {
  const feed = postcss.parse(read("public/profile-media-card-feed.css"));
  const tv = feed.nodes.find(node => node.selector?.endsWith(".home-tv-feed-club-row .home-tv-feed-venue"));
  const row = findRule(/:is\(\.profile-venue-destination, \.profile-working-copy, \.profile-working-alert\)$/);
  const label = findRule(/:is\(\.profile-venue-name, \.profile-working-copy strong, \.profile-working-alert > span:last-child\)$/);
  assert.equal(value(row, "min-height"), value(tv, "min-height"));
  for (const prop of ["color", "-webkit-text-fill-color", "font-family", "font-size", "font-weight", "line-height", "text-shadow", "overflow-wrap"]) {
    assert.equal(value(label, prop), value(tv, prop));
  }
  assert.equal(value(label, "white-space"), "normal");
  const alert = findRule(/^& \.profile-working-alert$/);
  assert.equal(value(alert.nodes.find(node => node.selector === "& svg"), "display"), "block");
  assert.equal(value(alert.nodes.find(node => node.selector === "& > .action-icon"), "place-items"), "center");
  const link = alert.nodes.find(node => node.selector === "& a");
  assert.equal(value(link, "min-height"), "var(--dancr-target)");
  assert.equal(value(link, "margin-block"), "calc((var(--dancr-profile-venue-min-height) - var(--dancr-target)) / 2)");
});

test("the follow prompt and bell share the TV bell color until the dancer is followed", () => {
  const feed = postcss.parse(read("public/profile-media-card-feed.css"));
  const token = "--dancr-profile-shift-prompt-color";
  assert.equal(value(feed.nodes.find(node => node.selector === ":root"), token), "rgb(255 255 255 / 70%)");
  const promptBell = feed.nodes.find(node => node.selector === ':is(.profile-working-alert, .home-tv-feed-working-alert):not(:has(> [data-shift-alert-following="true"])) svg');
  assert.equal(value(promptBell, "stroke-width"), "2.4");
  assert.ok(promptBell.nodes.find(node => node.prop === "stroke-width").important);
  const paths = promptBell.nodes.find(node => node.selector === "& > path");
  assert.equal(value(paths, "stroke"), `var(${token})`);
  assert.equal(value(paths, "stroke-opacity"), "1");
  const screens = paths.nodes.find(node => node.name === "media" && node.params === "screen and (forced-colors: none)");
  const dimmed = screens.nodes.find(node => node.selector?.includes("html.is-samsung-browser"));
  assert.match(dimmed.selector, /data-android-dimmed/);
  assert.equal(value(dimmed, "filter"), "contrast(0) brightness(2)");
  const portrait = findRule(/^& \.profile-working-alert$/);
  const tvCopy = feed.nodes.find(node => node.selector?.endsWith(".home-tv-feed-copy:has(.home-tv-feed-inactive-profile)"));
  const tv = tvCopy.nodes.find(node => node.selector === "& .home-tv-feed-working-alert");
  for (const alert of [portrait, tv]) {
    const prompt = alert.nodes.find(node => node.selector === '&:not(:has(> [data-shift-alert-following="true"])) :is(span, svg)');
    assert.equal(value(prompt, "color"), `var(${token})`);
    assert.equal(value(prompt, "-webkit-text-fill-color"), "currentColor");
    const bell = alert.nodes.find(node => node.selectors?.includes("& svg"));
    assert.equal(value(bell, "stroke"), "currentColor");
  }
});

test("the shift follow button stretches across the bell on TV and profiles without changing the label", () => {
  const feed = postcss.parse(read("public/profile-media-card-feed.css"));
  const row = feed.nodes.find(rule => rule.selector?.includes(":is(.profile-working-alert, .home-tv-feed-working-alert):has(.shift-alert-follow)"));
  assert.equal(value(row, "position"), "relative");
  const button = row.nodes.find(rule => rule.selector === "& button.shift-alert-follow");
  assert.equal(value(button, "all"), "unset");
  assert.equal(value(button, "pointer-events"), "auto");
  const target = row.nodes.find(rule => rule.selector === "& button.shift-alert-follow::after");
  assert.equal(value(target, "position"), "absolute");
  assert.equal(value(target, "inset"), "50% 0 auto");
  assert.equal(value(target, "height"), "max(100%, var(--dancr-target, 44px))");
  assert.match(value(row.nodes.find(rule => rule.selector?.includes(":focus-visible")), "outline"), /solid/);
});

test("the live avatar sits 8px outside the centered Working Now pill and replaces the dot", () => {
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

test("Working Now and its avatar share a green ring, including the modal photo brightness adjustment", () => {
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
  saved["1"] = true;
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
