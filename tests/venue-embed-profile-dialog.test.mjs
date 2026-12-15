import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// Isolated DOM/history fixture: no application server, browser journey, or network.
function fixture() {
  const origin = "https://www.mydancr.com";
  const nodes = new Map(), timers = new Map(), intervals = [], messages = new Map(), scrolls = [], requests = [];
  let timerId = 0, index = 0, responder = () => ({ ok: true, venue: { slug: "rhino", name: "Rhino" }, dancers: [], nextCursor: null });
  const states = [{ unrelated: "retained" }];
  class Node extends EventTarget {
    hidden = false; open = false; isConnected = true; attributes = new Map(); children = [];
    dataset = {}; style = { setProperty() {}, removeProperty() {} }; innerHTML = "";
    setAttribute(key, value) { this.attributes.set(key, value); }
    getAttribute(key) { return this.attributes.get(key); }
    hasAttribute(key) { return this.attributes.has(key); }
    removeAttribute(key) { this.attributes.delete(key); }
    querySelectorAll(selector) { return selector === "a[href]" ? [link] : []; }
    contains(child) { return child === link; }
    closest() { return this; }
    focus(options) { this.focusOptions = options; document.activeElement = this; }
    showModal() { this.open = true; }
    close() { this.open = false; this.dispatchEvent(new Event("close")); }
    append(child) { this.children.push(child); }
    remove() { this.isConnected = false; }
  }
  const node = id => { if (!nodes.has(id)) nodes.set(id, new Node()); return nodes.get(id); };
  const classes = new Set(), styles = new Map();
  const document = new EventTarget();
  document.documentElement = new Node();
  document.getElementById = node;
  document.createElement = name => { const result = new Node(); if (name === "iframe") result.contentWindow = {}; return result; };
  document.body = {
    dataset: { venueSlug: "rhino", hasActiveDeal: "true" },
    classList: { add: name => classes.add(name), remove: name => classes.delete(name) },
    style: { setProperty: (key, value) => styles.set(key, value), removeProperty: key => styles.delete(key) },
  };
  const card = new Node(), link = new Node(), animations = [];
  card.dataset.profile = "Kelly";
  card.dataset.publicDancerId = "kelly";
  card.querySelector = () => ({ currentSrc: origin + "/kelly.jpg" });
  node("venue-name").textContent = "Rhino";
  node("venue-city").textContent = "Las Vegas";
  link.closest = selector => selector === ".home-dancer-grid-card" ? card : link;
  card.getBoundingClientRect = () => ({ left: 10, top: 110, right: 130, bottom: 310, width: 120, height: 200 });
  link.href = `${origin}/embed/venues/rhino/dancers/kelly?from=club-dashboard`;
  link.setAttribute("aria-label", "Open Kelly's full profile");
  const window = {
    location: { origin, href: `${origin}/embed/venues/rhino?from=club-dashboard` },
    scrollX: 0, scrollY: 940, crypto: { randomUUID: () => "session" },
    history: {
      get state() { return states[index]; },
      pushState(state) { this.gridLockedAtPush = classes.has("venue-profile-open"); states.splice(++index, Infinity, state); },
      replaceState(state) { states[index] = state; },
      back() { this.backCalls++; index--; queueMicrotask(() => messages.get("popstate")({ state: states[index] })); },
      backCalls: 0,
    },
    addEventListener: (name, callback) => messages.set(name, callback),
    setTimeout: fn => { timers.set(++timerId, fn); return timerId; }, clearTimeout: id => timers.delete(id),
    setInterval: fn => intervals.push(fn), scrollTo: options => scrolls.push(options),
    fetch: async (url, options) => { requests.push({ url, options }); return Response.json(await responder()); },
  };
  const context = { window, URL, URLSearchParams, AbortSignal };
  window.matchMedia = () => ({ matches: false });
  document.defaultView = window;
  const dialog = node("venue-profile-dialog");
  dialog.ownerDocument = document;
  dialog.getBoundingClientRect = () => ({ left: 0, top: 0, right: 390, bottom: 800, width: 390, height: 800 });
  dialog.animate = (frames, options) => {
    const run = { frames, options, cancel() { this.cancelled = true; } };
    animations.push(run);
    return run;
  };
  vm.runInNewContext(read("public/profile-action-feedback.js"), context);
  vm.runInNewContext(read("public/dancer-grid-card.js"), context);
  window.MydancrDancerGrid = { ...window.MydancrDancerGrid, update(element, markup) { element.innerHTML = markup; } };
  vm.runInNewContext(read("public/venue-grid-embed.js"), context);
  function click(options = {}) {
    const event = new Event("click", { cancelable: true });
    for (const [key, value] of Object.entries({ target: link, button: 0, ...options })) Object.defineProperty(event, key, { value });
    node("results").dispatchEvent(event);
    return event.defaultPrevented;
  }
  const frame = () => node("venue-profile-dialog").children.at(-1);
  function receive(type, options = {}) { messages.get("message")({ origin, source: frame().contentWindow, data: { type: `mydancr:embed-profile-${type}` }, ...options }); }
  return { window, document, node, classes, styles, scrolls, timers, intervals, requests, link, card, animations, click, frame, receive,
    mount: dancer => window.MydancrVenueEmbed.mountProfileDialog(document, undefined, id => id === dancer?.id ? dancer : null),
    respond: fn => { responder = fn; },
    pop(state) { window.history.replaceState(state); messages.get("popstate")({ state }); },
  };
}

test("the embedded portrait and media viewer use the host's stable card height while the profile is open", async () => {
  const f = fixture();
  const measure = f.node("venue-profile-card-size");
  const sizes = [];
  let resize, observed;
  f.window.ResizeObserver = class {
    constructor(callback) { resize = callback; }
    observe(node) { observed = node; }
    disconnect() { observed = null; }
  };
  assert.match(read("app/embed/venues/[slug]/route.ts"), /id="venue-profile-card-size" aria-hidden="true"/);
  assert.match(read("public/venue-grid-embed.css"), /#venue-profile-card-size \{[^}]*height: var\(--dancr-scroll-card-height\)/);
  assert.match(read("public/dancer-profile-details.css"), /\.profile-featured-column \{[^}]*height: var\(--dancr-scroll-card-height\)/);
  assert.match(read("public/profile-media-card-feed.css"), /--profile-media-card-height: var\(--dancr-scroll-card-height\)/);
  f.mount();
  f.click();
  const style = { setProperty: (...args) => sizes.push(args) };
  f.frame().contentDocument = { documentElement: { style }, querySelector: () => null };
  measure.offsetHeight = 620;
  f.receive("ready", { origin: "https://unrelated.example" });
  assert.equal(sizes.length, 0);
  f.receive("ready");
  assert.equal(observed, measure);
  assert.deepEqual(sizes, [["--dancr-scroll-card-height", "620px"]]);
  measure.offsetHeight = 580;
  resize();
  assert.deepEqual(sizes.at(-1), ["--dancr-scroll-card-height", "580px"]);
  f.receive("close");
  f.animations.at(-1).onfinish();
  await Promise.resolve();
  assert.equal(observed, null);
  resize();
  assert.equal(sizes.length, 2);
});

test("a card opens over the preserved grid and Back restores scroll and keyboard focus", async () => {
  const f = fixture(), viewer = f.mount();
  f.node("results").innerHTML = "existing cards and loaded pages";
  assert.equal(f.click(), true);
  assert.equal(viewer.isOpen(), true);
  assert.equal(f.node("venue-profile-dialog").open, true);
  assert.equal(f.link.hasAttribute("aria-busy"), false);
  assert.equal(f.animations.length, 1, "opening starts immediately, before the iframe replies");
  assert.equal(f.styles.get("--venue-profile-scroll-y"), "-940px");
  assert.equal(f.node("venue-profile-photo").src, "https://www.mydancr.com/kelly.jpg");
  assert.equal(f.node("venue-profile-avatar-photo").src, undefined, "never guess a crop from the portrait");
  assert.equal(f.node("venue-profile-avatar").style.visibility, "hidden");
  assert.equal(f.node("venue-profile-thumbnail").src, f.node("venue-profile-photo").src);
  assert.match(read("app/embed/venues/[slug]/route.ts"), /profile-opening-media[^]*?Photos[^]*?Videos[^]*?id="venue-profile-thumbnail"/);
  assert.equal(f.node("venue-profile-name").textContent, "Kelly");
  assert.equal(f.node("venue-profile-city").textContent, "Las Vegas");
  assert.equal(f.node("venue-profile-club").textContent, "Rhino");
  assert.match(read("app/embed/venues/[slug]/route.ts"), /id="venue-profile-name"[^]*?id="venue-profile-city"[^]*?Working now[^]*?id="venue-profile-club"/);
  assert.equal(f.node("venue-profile-status").textContent, "");
  const frame = f.frame();
  assert.equal(frame.src, "https://www.mydancr.com/embed/venues/rhino/dancers/kelly?from=club-dashboard&overlay=1");
  assert.equal(frame.dataset.loading, "true");
  assert.equal(f.window.history.state.unrelated, "retained");
  assert.equal(f.window.history.gridLockedAtPush, false, "browser Back must capture the grid scroll before locking it");
  const fade = { animationName: "profile-shift-in", currentTime: 0 };
  f.node("venue-profile-dialog").querySelector = () => ({ getAnimations: () => [{ animationName: fade.animationName, currentTime: 120 }] });
  frame.contentDocument = { querySelector: () => ({ getAnimations: () => [fade] }) };
  f.receive("ready");
  assert.equal(fade.currentTime, 120, "the club viewer continues the same status fade");
  assert.equal(f.node("venue-profile-dialog").open, true);
  assert.equal(f.styles.get("--venue-profile-scroll-y"), "-940px");
  assert.equal(f.link.hasAttribute("aria-busy"), false);
  assert.equal(f.animations[0].options.duration, 240);
  assert.equal(f.animations[0].options.easing, "ease-out");
  assert.equal(f.animations[0].frames[0].scale, String(120 / 390), "starts from the entire card, including name-link clicks");
  f.receive("ready");
  assert.equal(f.animations.length, 1);
  assert.equal(frame.dataset.loading, "false");
  assert.equal(f.document.activeElement, frame);
  assert.equal(f.timers.size, 0);
  f.receive("close");
  assert.equal(f.animations[1].options.duration, 180);
  assert.deepEqual({ ...f.animations[1].frames[1] }, { ...f.animations[0].frames[0], opacity: 0 });
  assert.equal(f.animations[1].options.fill, "forwards");
  assert.equal(frame.isConnected, true, "keep the live profile until it reaches its card");
  f.receive("close");
  assert.equal(f.animations.length, 2);
  f.animations[1].onfinish();
  await Promise.resolve();
  assert.equal(viewer.isOpen(), false);
  assert.equal(f.animations[0].cancelled, true);
  assert.equal(frame.isConnected, false);
  assert.equal(f.classes.has("venue-profile-open"), false);
  assert.equal(f.styles.has("--venue-profile-scroll-y"), false);
  assert.equal(f.scrolls.at(-1).top, 940);
  assert.equal(f.document.activeElement, f.link);
  assert.equal(f.link.focusOptions.preventScroll, true);
  assert.equal(f.node("results").innerHTML, "existing cards and loaded pages");
  assert.equal(f.window.history.backCalls, 1);
});

test("Free Entry appears with the opening card and an early tap uses the verified action once", () => {
  const f = fixture();
  f.document.documentElement.setAttribute("data-android-dimmed", "");
  f.mount();
  f.click();
  const entry = f.node("venue-profile-entry");
  assert.equal(f.node("venue-profile-deal").hidden, false);
  assert.equal(f.node("venue-profile-entry-label").textContent, "Free Entry");
  assert.equal(f.node("venue-profile-loading").dataset.guestDimmed, "");
  assert.equal(f.frame().dataset.loading, "true");
  let clicks = 0;
  f.frame().contentDocument = { querySelector(selector) {
    if (!selector.includes(".free-entry-cta")) return null;
    assert.match(selector, /\.profile-tonight-deal .*data-club-deal-state="available".*:enabled/);
    return { click() { clicks++; } };
  } };
  entry.dispatchEvent(new Event("click"));
  entry.dispatchEvent(new Event("click"));
  assert.equal(entry.getAttribute("aria-busy"), "true");
  f.receive("ready", { source: {} });
  assert.equal(clicks, 0);
  f.receive("ready");
  f.receive("ready");
  assert.equal(clicks, 1);
});

test("absent, withdrawn and timed-out deals never trigger a late action", () => {
  for (const state of ["absent", "withdrawn", "timeout"]) {
    const f = fixture();
    f.document.body.dataset.hasActiveDeal = String(state !== "absent");
    f.mount(); f.click();
    assert.equal(f.node("venue-profile-deal").hidden, state === "absent");
    f.node("venue-profile-entry").dispatchEvent(new Event("click"));
    if (state === "timeout") [...f.timers.values()][0]();
    let checks = 0;
    f.frame().contentDocument = { querySelector(selector) {
      if (selector.includes(".free-entry-cta")) checks++;
      return null;
    } };
    f.receive("ready");
    assert.equal(checks, state === "withdrawn" ? 1 : 0);
    assert.equal(f.frame().dataset.loading, "false");
  }
});

test("a quick second selection replaces the pending embed and Back returns directly to the grid", async () => {
  const f = fixture(), viewer = f.mount();
  f.click();
  const first = f.frame();
  f.node("venue-profile-entry").dispatchEvent(new Event("click"));
  f.click();
  assert.equal(f.frame(), first, "a second tap on one link does not restart it");
  const second = f.node("second");
  second.href = "/embed/venues/rhino/dancers/second";
  second.closest = selector => selector === ".home-dancer-grid-card" ? f.card : second;
  f.node("results").contains = child => [f.link, second].includes(child);
  assert.equal(f.click({ target: second }), true);
  assert.equal(first.isConnected, false);
  assert.equal(f.node("venue-profile-entry").hasAttribute("aria-busy"), false);
  assert.equal(f.node("venue-profile-entry-label").textContent, "Free Entry");
  f.frame().contentDocument = { querySelector(selector) {
    assert.doesNotMatch(selector, /free-entry-cta/, "the previous tap must not follow a different dancer");
    return null;
  } };
  assert.equal(f.link.hasAttribute("aria-busy"), false);
  f.receive("ready", { source: first.contentWindow });
  assert.equal(f.frame().dataset.loading, "true");
  assert.equal(f.animations[0].cancelled, true);
  assert.equal(f.animations.length, 2);
  f.receive("ready");
  assert.equal(f.animations.length, 2, "the new viewer takes over without a second expansion");
  f.receive("close");
  f.animations.at(-1).onfinish();
  await Promise.resolve();
  assert.equal(f.window.history.state.mydancrVenueProfile, undefined);
  assert.equal(viewer.isOpen(), false);
  assert.equal(f.document.activeElement, second);
});

test("the embed opens with its approved crop, metrics and first row, then clears them between dancers", () => {
  const f = fixture();
  f.mount({ id: "kelly", avatarUrl: "/crop.jpg", avatarFocalX: 0, avatarFocalY: 19,
    photoCount: 4, nextThumbnails: ["/pin.jpg", "/next.jpg"], goingCount: 0, profileViewsToday: 1234 });
  f.click();
  const face = f.node("venue-profile-avatar-photo");
  assert.equal(face.src, "https://www.mydancr.com/crop.jpg");
  assert.equal(face.style.objectPosition, "0% 19%");
  assert.equal(f.node("venue-profile-going").textContent, "0");
  assert.equal(f.node("venue-profile-views").textContent, "1,234");
  assert.equal(f.node("venue-profile-photo-count").textContent, "4");
  assert.deepEqual(["", "-2", "-3"].map(suffix => new URL(f.node("venue-profile-thumbnail" + suffix).src).pathname),
    ["/kelly.jpg", "/pin.jpg", "/next.jpg"]);
  f.card.dataset.publicDancerId = "different";
  f.link.href = "https://www.mydancr.com/embed/venues/rhino/dancers/different";
  f.click();
  assert.equal(face.style.visibility, "hidden");
  assert.equal(f.node("venue-profile-views").textContent, "");
  assert.equal(f.node("venue-profile-thumbnail-2").style.visibility, "hidden");
});

test("the embedded handoff keeps a matching decoded face and never lends it to a new crop", () => {
  for (const matches of [true, false]) {
    const f = fixture();
    f.mount({ id: "kelly", avatarUrl: "/crop-320.jpg" });
    f.click();
    Object.assign(f.node("venue-profile-avatar-photo"), { complete: true, naturalWidth: 320 });
    const face = Object.assign(new EventTarget(), {
      srcset: matches ? "/crop-320.jpg 320w" : "/replacement.jpg 320w",
      style: { objectPosition: "0% 19%", removeProperty(key) { delete this[key]; } },
    });
    f.frame().contentDocument = { querySelector: selector => selector === ".profile-titlebar-avatar img" ? face : null };
    f.receive("ready");
    if (matches) assert.match(face.style.background, /0% 19%.*crop-320/);
    else assert.equal(face.style.background, undefined);
    face.dispatchEvent(new Event("load"));
    assert.equal(face.style.background, undefined);
  }
});

test("the embed carries the painted card only into a matching slow portrait and featured tile", () => {
  const f = fixture(); f.mount(); f.click();
  Object.assign(f.node("venue-profile-photo"), { complete: true, naturalWidth: 320 });
  const images = [false, true, false, false].map((avatar, index) => {
    const image = new EventTarget();
    image.src = "https://www.mydancr.com/kelly.jpg";
    image.complete = index === 3;
    image.style = { setProperty(name, value) { this[name] = value; }, removeProperty(name) { delete this[name]; } };
    image.closest = selector => selector === "button" || avatar ? image : null;
    return image;
  });
  f.frame().contentDocument = { querySelector: () => null, querySelectorAll(selector) {
    assert.match(selector, /\[data-featured=true\] img/);
    assert.doesNotMatch(selector, /avatar/);
    return images.filter((_, index) => index !== 1);
  } };
  f.receive("ready");
  assert.equal(images[3].style.background, undefined, "never cover a loaded image");
  assert.equal(images[1].style.background, undefined);
  for (const image of [images[0], images[2]]) {
    assert.match(image.style.background, /kelly\.jpg/);
    image.dispatchEvent(new Event("load"));
    assert.equal(image.style.background, undefined);
  }
});

test("the embedded first row holds matching variants while a replaced thumbnail is never borrowed", () => {
  const f = fixture();
  f.mount({ id: "kelly", nextThumbnails: ["/pin.jpg", "/third.jpg"] });
  f.click();
  const photos = ["pin", "third"].map((name, i) => {
    Object.assign(f.node("venue-profile-thumbnail-" + (i + 2)), { complete: true, naturalWidth: 320 });
    const button = { dataset: { mediaThumbIndex: String(i + 1) },
      style: { setProperty(key, value) { this[key] = value; }, removeProperty(key) { delete this[key]; } } };
    const image = Object.assign(new EventTarget(), {
      src: "https://www.mydancr.com/full-" + name + ".jpg",
      srcset: i === 0 ? "/pin.jpg 320w" : "/replacement.jpg 320w", style: {}, closest: () => button,
    });
    return { button, image };
  });
  f.frame().contentDocument = { querySelector: () => null, querySelectorAll(selector) {
    assert.match(selector, /data-media-thumb-index='2'/);
    return photos.map(item => item.image);
  } };
  f.receive("ready");
  assert.match(photos[0].button.style.background, /pin\.jpg/);
  assert.equal(photos[1].button.style.background, undefined);
  photos[0].image.dispatchEvent(new Event("error"));
  assert.equal(photos[0].button.style.background, undefined);
});

test("Escape or Back ignores a late viewer while the pending embed returns to its card", async () => {
  for (const type of ["cancel", "back"]) {
    const f = fixture(), viewer = f.mount();
    f.click();
    if (type === "cancel") f.node("venue-profile-dialog").dispatchEvent(new Event("cancel", { cancelable: true }));
    else f.node("venue-profile-back").dispatchEvent(new Event("click"));
    await Promise.resolve();
    f.receive("ready");
    assert.equal(f.frame().dataset.loading, "true");
    assert.equal(f.animations.at(-1).options.duration, 180);
    f.animations.at(-1).onfinish();
    await Promise.resolve();
    assert.equal(viewer.isOpen(), false);
    assert.equal(f.link.hasAttribute("aria-busy"), false);
    assert.equal(f.scrolls.at(-1).top, 940);
    assert.equal(f.animations.length, 2);
    assert.equal(f.animations[0].cancelled, true);
    assert.equal(f.timers.size, 0);
  }
});

test("reduced motion and removed cards reveal the branded viewer without movement", () => {
  for (const reduced of [true, false]) {
    const f = fixture();
    f.window.matchMedia = () => ({ matches: reduced });
    f.card.isConnected = reduced;
    f.mount(); f.click();
    f.receive("ready");
    assert.equal(f.node("venue-profile-dialog").open, true);
    assert.equal(f.document.activeElement, f.frame());
    assert.equal(f.animations.length, 0);
  }
});

test("modified clicks, badge buttons and links outside this club keep normal behavior", () => {
  const f = fixture(); f.mount();
  for (const event of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }, { target: { closest: () => null } }]) assert.equal(f.click(event), false);
  for (const href of ["https://other.example/embed/venues/rhino/dancers/kelly", "/embed/venues/another/dancers/kelly", "/dashboard/venue", "/embed/venues/rhino/dancers/kelly/settings", "javascript:alert(1)"]) {
    f.link.href = href; assert.equal(f.click(), false);
  }
  f.link.href = "/embed/venues/rhino/dancers/kelly";
  f.link.target = "_blank"; assert.equal(f.click(), false);
  f.link.target = ""; f.link.setAttribute("download", ""); assert.equal(f.click(), false);
  assert.equal(f.frame(), undefined);
});

test("only the active same-origin frame can reveal or close a profile", () => {
  const f = fixture(), viewer = f.mount(); f.click();
  for (const type of ["ready", "close"]) {
    f.receive(type, { origin: "https://other.example" });
    f.receive(type, { source: {} });
    assert.equal(viewer.isOpen(), true);
    assert.equal(f.frame().dataset.loading, "true");
  }
  const oldFrame = f.frame();
  const entry = f.window.history.state;
  f.pop({});
  f.animations.at(-1).onfinish();
  assert.equal(viewer.isOpen(), false);
  assert.equal(f.window.history.backCalls, 0);
  f.pop(entry);
  assert.equal(viewer.isOpen(), true);
  assert.notEqual(f.frame(), oldFrame);
  f.receive("close", { source: oldFrame.contentWindow });
  assert.equal(viewer.isOpen(), true);
  f.pop({ mydancrVenueProfile: { href: "https://other.example/profile" } });
  assert.equal(viewer.isOpen(), false);
});

test("load failures keep a usable back control and direct-link fallback", async () => {
  const f = fixture(), viewer = f.mount(); f.click();
  [...f.timers.values()][0]();
  assert.equal(f.node("venue-profile-dialog").open, true);
  assert.equal(f.document.activeElement, f.node("venue-profile-back"));
  assert.match(f.node("venue-profile-status").textContent, /could not load/);
  assert.equal(f.node("venue-profile-fallback").hidden, false);
  assert.equal(f.node("venue-profile-fallback").href, "/embed/venues/rhino/dancers/kelly?from=club-dashboard");
  // A slow response can still recover after the timeout.
  f.receive("ready");
  assert.equal(f.node("venue-profile-loading").hidden, true);
  const cancel = new Event("cancel", { cancelable: true });
  f.node("venue-profile-dialog").dispatchEvent(cancel);
  f.animations.at(-1).onfinish();
  await Promise.resolve();
  assert.equal(cancel.defaultPrevented, true);
  assert.equal(viewer.isOpen(), false);
  assert.equal(f.timers.size, 0);
});

test("background roster refreshes cannot replace cards while a profile is open", async () => {
  const f = fixture();
  await f.window.MydancrVenueEmbed.mount(f.document);
  f.node("results").innerHTML = "loaded grid";
  let resolve;
  f.respond(() => new Promise(done => { resolve = done; }));
  const refresh = f.intervals[0]();
  f.click();
  resolve({ ok: true, venue: { slug: "rhino", name: "Rhino" }, dancers: [], nextCursor: null });
  await refresh;
  await new Promise(done => setImmediate(done));
  assert.equal(f.node("results").innerHTML, "loaded grid");
  const count = f.requests.length;
  f.intervals[0]();
  assert.equal(f.requests.length, count);
});
