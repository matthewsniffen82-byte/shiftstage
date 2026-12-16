import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";
import postcss from "postcss";
import mediaFullscreen from "../public/profile-media-fullscreen.js";

const live = fs.readFileSync("outputs/index.html", "utf8");
const carousel = fs.readFileSync("app/dancers/[slug]/DancerPhotoCarousel.tsx", "utf8");
const actions = fs.readFileSync("app/dancers/[slug]/DancerProfileActions.tsx", "utf8");
const css = fs.readFileSync("public/profile-media-card-feed.css", "utf8");
const source = (name) => {
  const result = live.match(new RegExp("    function " + name + "\\([^]*?\\n    \\}"))?.[0];
  assert.ok(result, name);
  return result;
};
const button = () => ({
  dataset: {}, attributes: {}, listeners: {},
  setAttribute(key, value) { this.attributes[key] = value; },
  addEventListener(key, value) { this.listeners[key] = value; },
  closest() { return null; },
});

test("both live rails follow TV action order and keep reports in the overflow", () => {
  for (const [kind, expected] of [
    ["tv", ["data-toggle-profile-tv-sound", "data-profile-tv-follow", "data-like-profile-tv", "data-share-profile-tv", "data-profile-tv-fullscreen"]],
    ["photo", ["data-profile-photo-follow", "profile-photo-viewer-like", "profile-photo-viewer-share", "data-profile-media-fullscreen"]],
  ]) {
    const rail = live.match(new RegExp(`<div class="profile-${kind}-viewer-actions">([^]*?)</div>`))?.[1];
    assert.ok(rail);
    const positions = expected.map((control) => rail.indexOf(control));
    assert.ok(positions.every((position, index) => position >= 0 && (!index || position > positions[index - 1])));
    assert.doesNotMatch(rail, /report|previous|next/);
  }
  assert.match(carousel, /profile-media-viewer-sound[^]*?<DancerMediaFollowButton[^]*?<MediaLikeButton[^]*?profile-media-viewer-share[^]*?profile-media-control-fullscreen/);
  assert.match(actions, /mediaFollowAction\.current = \(button\) => \{\s*accountTrigger\.current = token \? null : button;\s*if \(!preview && requireCustomerAccount\("follow"\)\) void updateFollow\(button\)/);
  assert.match(actions, /disabled: preview \|\| !savedLoaded \|\| followSaving/);
});

test("sound updates all profile videos and exposes the correct accessible state", () => {
  const videos = [{ muted: true, dataset: { autoplayMuted: "true" } }, { muted: true, dataset: {} }];
  const sound = button();
  const context = vm.createContext({
    profileTvViewerMuted: true,
    activeProfileTvViewerVideo: () => videos[0],
    document: { querySelector: () => sound, querySelectorAll: () => videos },
  });
  vm.runInContext(["profileTvSoundIcon", "syncProfileTvSoundControl", "toggleProfileTvSound"].map(source).join("\n"), context);
  context.toggleProfileTvSound();
  assert.ok(videos.every((video) => !video.muted));
  assert.equal(sound.attributes["aria-pressed"], "true");
  assert.equal(sound.attributes["aria-label"], "Mute video");
  assert.match(sound.innerHTML, /M15 9a4/);
  context.toggleProfileTvSound();
  assert.ok(videos.every((video) => video.muted));
  assert.equal(sound.attributes["aria-label"], "Turn sound on");
  assert.match(sound.innerHTML, /m16 9 5 5m0-5-5 5/);
});

test("expanding and collapsing preserves the selected photo or video", () => {
  const fullscreen = button();
  const classes = new Set();
  const overlay = {
    isConnected: true,
    ownerDocument: { addEventListener() {}, removeEventListener() {} },
    addEventListener() {}, removeEventListener() {},
    hidden: false, dataset: { videoIndex: "12", profilePhotoIndex: "8" },
    classList: { toggle(name, active) { if (active) classes.add(name); else classes.delete(name); } },
    querySelector: () => fullscreen,
    querySelectorAll: () => [fullscreen],
  };
  const selected = [];
  const context = vm.createContext({
    document: { getElementById: () => overlay },
    window: { MyDancrMediaFullscreen: mediaFullscreen },
    profilePhotoViewer: overlay,
    syncProfilePhotoViewerPosition: (index) => selected.push(["photo", index]),
    scrollProfilePhotoViewerTo: (index, options) => selected.push(["photo-scroll", index, options.instant]),
    scrollProfileTvViewerTo: (index, options) => selected.push(["video-scroll", index, options.instant]),
  });
  vm.runInContext(["profileMediaFullscreenController", "setProfilePhotoFullscreen", "setProfileTvFullscreen"].map(source).join("\n"), context);
  for (const toggle of [context.setProfilePhotoFullscreen, context.setProfileTvFullscreen]) {
    overlay.profileFullscreenController?.dispose();
    delete overlay.profileFullscreenController;
    toggle(true);
    assert.ok(classes.has("is-media-fullscreen"));
    assert.equal(fullscreen.attributes["aria-pressed"], "true");
    toggle(false);
    assert.equal(classes.size, 0);
    assert.equal(fullscreen.attributes["aria-pressed"], "false");
  }
  assert.deepEqual(selected, [["photo", 8], ["photo-scroll", 8, true], ["photo", 8], ["photo-scroll", 8, true], ["video-scroll", 12, true], ["video-scroll", 12, true]]);
});

test("photo rail actions and reports target their own card after scrolling", () => {
  const nodes = new Map();
  const slide = { querySelector(selector) {
    if (!nodes.has(selector)) nodes.set(selector, button());
    return nodes.get(selector);
  } };
  const calls = [];
  let customerAllowed = false;
  const context = vm.createContext({
    profilePhotoViewer: { dataset: { publicDancerId: "dancer-id" } },
    profileMediaCardControls: () => [],
    renderProfileMediaIdentity() {},
    closeProfilePhotoViewer() {},
    closeProfileMediaOptions() {},
    modalGallery: { dataset: { profileMediaProfile: "dancer-id" } },
    actionIconMarkup: (icon) => icon,
    findProfile: () => null,
    requireCustomerAccountForProfileAction: () => customerAllowed,
    saveProfileFollow: (control) => calls.push(["follow", control.dataset.profile]),
    togglePublicMediaLike: (kind, id) => calls.push(["like", kind, id]),
    preparePublicMediaLikeButton() {},
    shareProfilePhoto: (index) => calls.push(["share", index]),
    isReportableContentId: () => true,
    prepareContentReportButton() {},
    openContentReportDialog: (target) => calls.push(["report", target.targetType, target.targetId, target.targetLabel]),
  });
  vm.runInContext(source("mountProfilePhotoCardControls"), context);
  context.mountProfilePhotoCardControls(slide, { id: "photo-7" }, 7, "Star");
  const click = (selector) => nodes.get(selector).listeners.click({ preventDefault() {}, stopPropagation() {} });
  click("[data-profile-photo-follow]");
  assert.equal(calls.length, 0, "the account gate prevents unauthenticated follows");
  customerAllowed = true;
  click("[data-profile-photo-follow]");
  click(".profile-photo-viewer-like");
  click(".profile-photo-viewer-share");
  click(".profile-photo-viewer-report");
  assert.deepEqual(calls, [["follow", "dancer-id"], ["like", "photo", "photo-7"], ["share", 7], ["report", "profile_photo", "photo-7", "Star profile photo 8"]]);
});

test("portrait and media actions stay in the same 44px column as their menus", () => {
  const media = postcss.parse(css);
  const portrait = postcss.parse(fs.readFileSync("public/dancer-profile-details.css", "utf8"));
  const owner = postcss.parse(fs.readFileSync("public/profile-media-owner-controls.css", "utf8"));
  const tv = postcss.parse(fs.readFileSync("public/dancr-aesthetic.v1.css", "utf8"));
  const values = (root, selector, prop) => {
    const found = [];
    root.walkRules(selector, rule => {
      for (const node of rule.nodes) if (node.prop === prop) found.push(node.value);
    });
    return found;
  };

  // The phone's 9px photo margin + 7px inset preserves the original 16px edge.
  assert.deepEqual(values(media, ":root", "--dancr-card-control-inset"), ["7px"]);
  assert.deepEqual(values(media, ":root", "--dancr-card-control-top"), ["12px"]);
  assert.deepEqual(values(portrait, /\.profile-titlebar-controls\)$/, "inset"),
    ["calc(8px + var(--dancr-card-control-top)) calc(var(--profile-photo-inset, 5px) + var(--dancr-card-control-inset)) auto"]);
  const action = /\.profile-actions-compact \.profile-action-icon-control:not\(\[data-internal-table-request\]\)$/;
  assert.deepEqual(values(portrait, action, "inset"),
    ["auto var(--dancr-card-control-inset) calc(var(--profile-action-bottom) - 12px) auto"]);
  assert.deepEqual(values(portrait, action, "right"), []);
  for (const [sheet, tools] of [[media, /\.profile-media-control-tools$/], [tv, /\.home-tv-feed-tools$/]]) {
    assert.deepEqual(values(sheet, tools, "top"), ["var(--dancr-media-control-top)"]);
    assert.deepEqual(values(sheet, tools, "right"), [
      sheet === tv ? "var(--home-tv-action-inset-right)" : "var(--dancr-media-control-right)",
    ]);
  }
  assert.deepEqual(values(media, /\.profile-media-viewer-actions\)$/, "right"), ["var(--dancr-media-control-right)"]);
  for (const dimension of ["width", "height"]) {
    assert.deepEqual(values(media, /\.profile-media-viewer-actions\) > button$/, dimension), ["44px"]);
  }
  assert.deepEqual(values(owner, /details\.dancer-media-menu\.is-right$/, "right"), ["var(--dancr-card-control-inset)"]);
  assert.deepEqual(values(owner, /\.is-right ~ :is\(.*\.profile-upload-delete\)$/, "right"), ["var(--dancr-card-control-inset)"]);
});

test("profile rails retain TV dimensions, spacing and glass material", () => {
  const root = postcss.parse(css);
  const rail = root.nodes.find((node) => node.type === "rule" && node.selector === ".profile-media-card-feed :is(.profile-photo-viewer-actions, .profile-tv-viewer-actions, .profile-media-viewer-actions)");
  const values = Object.fromEntries(rail.nodes.map((node) => [node.prop, node.value]));
  assert.equal(values.width, "44px");
  assert.equal(values.gap, "var(--dancr-action-gap)");
  assert.match(fs.readFileSync("public/dancr-brand-tokens.v1.css", "utf8"), /--dancr-action-gap:\s*10px;/);
  assert.equal(values.bottom, "var(--dancr-media-actions-bottom, 92px)");
  assert.match(css, /background-color: rgba\(18, 18, 28, 0\.38\)/);
  assert.match(css, /backdrop-filter: blur\(16px\) saturate\(1\.18\)/);
});

test("dancer profiles and media share a darker circle tint without changing club controls", () => {
  const shared = postcss.parse(fs.readFileSync("public/dancr-ui-consistency.v1.css", "utf8"));
  const tints = new Map();
  shared.walkDecls("--dancr-circle-background", (decl) => tints.set(decl.parent.selector, decl.value));
  assert.equal(tints.get(":root"), "rgba(0, 0, 0, .45)");
  const dancerScope = [...tints.keys()].find((selector) => selector.includes(".profile-split-layout"));
  assert.equal(tints.get(dancerScope), "rgba(0, 0, 0, .52)");
  for (const target of [".home-dancer-grid-quick-follow", ".profile-media-card-feed", ".home-tv-feed", ".tv-media-actions", ".tv-video-viewer"]) {
    assert.ok(dancerScope.includes(target), target);
  }
  assert.doesNotMatch(dancerScope, /\.club-|\.venue-/);
});

test("profile, photo and video icons use full white and stronger lines without repainting their circles or liked hearts", () => {
  const shared = postcss.parse(fs.readFileSync("public/dancr-ui-consistency.v1.css", "utf8"));
  const layer = shared.nodes.find(node => node.params === "dancr-palette.circle-controls");
  const ink = layer.nodes.find(rule => rule.selector?.includes(".profile-media-control-overflow"));
  const value = (rule, prop) => rule.nodes.find(node => node.prop === prop && node.important)?.value;
  for (const target of [".profile-action-icon-control", "#modalClose", ".public-profile-close", ".profile-options > summary",
    ".profile-media-card-back", ".profile-photo-viewer-actions", ".profile-tv-viewer-actions", ".profile-media-viewer-actions",
    ".home-tv-feed-action", ".home-tv-feed-overflow-action", ".tv-media-actions", ".tv-video-viewer-actions"]) {
    assert.ok(ink.selector.includes(target), target);
  }
  assert.equal(value(ink, "color"), "#fff");
  assert.equal(value(ink, "opacity"), "1");
  const lines = ink.nodes.find(node => node.selector?.includes("svg, svg *"));
  assert.equal(value(lines, "stroke-width"), "2.25");
  assert.equal(value(lines, "stroke-opacity"), "1");
  ink.walkDecls(/^(background.*|border.*|box-shadow|width|height|position|fill|stroke)$/, decl => assert.fail(decl.toString()));
  const android = ink.nodes.find(node => node.params === "screen and (forced-colors: none)").nodes[0];
  assert.match(android.selector, /svg > \*, summary > span/);
  assert.match(android.selector, /data-android-dimmed/);
  assert.match(value(android, "filter"), /var\(--dancr-circle-icon-filter, contrast\(0\) brightness\(2\)\)/);
  const liked = layer.nodes.find(rule => rule.selector?.includes(".profile-photo-viewer-like"));
  assert.equal(value(liked, "color"), "#ff304f");
  assert.ok(liked.nodes.some(node => node.prop === "--dancr-circle-icon-filter" && node.value === "none"));
});

test("public media action icons stay neutral while preserving text and reaction colors", () => {
  const root = postcss.parse(css);
  const rules = [];
  root.walkRules((rule) => {
    if (rule.parent.type === "atrule" && rule.parent.params === "dancr-follow-controls") rules.push(rule);
  });
  const values = (rule) => Object.fromEntries(rule.nodes.map((node) => [node.prop, node.value]));
  const normal = rules.find((rule) => values(rule)["--public-media-icon-color"]?.startsWith("var("));
  assert.ok(normal);
  assert.equal(values(normal)["--public-media-icon-color"], "var(--dancr-color-text-primary)");
  assert.equal(values(normal).color, "#f5f2fa", "labels and counts keep their neutral text color");
  assert.equal(values(normal).background, "var(--dancr-circle-background)");
  assert.equal(values(normal)["box-shadow"], "0 2px 8px rgba(0, 0, 0, .24)");
  for (const target of ["#results.home-tv-feed", "#profilePhotoViewer.profile-media-card-feed",
    "#profileTvViewer.profile-media-card-feed", ".public-profile-shell[data-public-profile-page] .profile-media-viewer.profile-media-card-feed",
    ".home-tv-feed-actions > .home-tv-feed-action", ".profile-photo-viewer-actions > button",
    ".profile-tv-viewer-actions > button", ".profile-media-viewer-actions > button"]) assert.ok(normal.selector.includes(target), target);
  assert.doesNotMatch(normal.selector, /:not\(:disabled\)|:not\(\[aria-disabled/, "saving a like must not restore the legacy inset rings");
  const icons = rules.find((rule) => values(rule).color === "var(--public-media-icon-color)");
  assert.ok(icons.selector.endsWith(":is(.action-icon, svg)"));
  assert.ok(icons.nodes.find((node) => node.prop === "color").important);
  const follow = rules.find((rule) => rule.selector.includes('.profile-media-control-follow)[aria-pressed="true"]'));
  const like = rules.find((rule) => rule.selector.includes('.profile-media-viewer-like)[aria-pressed="true"]'));
  assert.equal(values(follow)["--public-media-icon-color"], "#fff");
  assert.equal(values(follow).background, values(normal).background);
  assert.equal(values(like)["--public-media-icon-color"], "#ff304f");
  assert.doesNotMatch(like.selector, /:not\(:disabled\)|:not\(\[aria-disabled/, "the optimistic liked heart keeps its color while saving");
});

test("photo, video and TV menu dots share the back button circle over the compact menu reset", () => {
  const root = postcss.parse(css);
  const back = root.nodes.find(rule => rule.selector?.endsWith(".profile-media-card-feed .profile-media-card-back"));
  const menu = root.nodes.find(node => node.type === "atrule" && node.params === "dancr-palette.menu-controls");
  const circle = menu.nodes.find(rule => rule.selector?.endsWith("summary.home-tv-feed-overflow-action"));
  assert.match(circle.selector, /\.profile-media-card-feed summary\.profile-media-control-overflow/);
  assert.match(circle.selector, /\.home-tv-feed summary\.home-tv-feed-overflow-action/);
  const value = (rule, prop) => rule.nodes.find(decl => decl.prop === prop && decl.important)?.value;
  for (const prop of ["width", "height", "border-radius"]) {
    assert.ok(value(back, prop));
    assert.equal(value(circle, prop), value(back, prop), prop);
  }
  assert.equal(value(circle, "background"), "var(--dancr-circle-background)");
  assert.equal(value(circle, "box-shadow"), "var(--dancr-circle-shadow)");
  assert.equal(value(circle, "color"), "#fff");
  const dots = menu.nodes.find(rule => rule.selector?.endsWith("summary.home-tv-feed-overflow-action > span"));
  assert.equal(value(dots, "text-shadow"), "none");
});

test("media button borders stay invisible in every state without changing transparency or focus rings", () => {
  const root = postcss.parse(css);
  const borders = [];
  root.walkDecls(/^border(?!.*radius)/, (decl) => {
    if (decl.parent.parent.type === "atrule" && decl.parent.parent.params === "dancr-follow-controls") borders.push(decl);
  });
  assert.equal(borders.length, 1, "selected states must not restore a visible border");
  const border = borders[0];
  assert.equal(border.prop, "border-color", "keep the reserved border width and button size");
  assert.equal(border.value, "transparent");
  assert.ok(border.important);
  assert.equal(border.parent.nodes.length, 1, "the border rule must not change fills, opacity, blur or shadows");
  assert.doesNotMatch(border.parent.selector, /:not\(|aria-pressed|aria-disabled|:hover|:focus|:disabled/);
  for (const target of [".home-tv-feed-actions > .home-tv-feed-action", ".home-tv-feed-full-view-close", ".profile-media-card-back",
    ".profile-photo-viewer-actions > button", ".profile-tv-viewer-actions > button", ".profile-media-viewer-actions > button"]) {
    assert.ok(border.parent.selector.includes(target), target);
  }
  assert.match(css, /> button:focus-visible \{\s*outline: 2px solid var\(--venue-brand-light, #c4b5fd\) !important;/);
  assert.match(css, /outline: 1px solid var\(--venue-brand-edge, #4a365f\) !important;/, "media card edges remain unchanged");
});
